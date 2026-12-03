/**
 * Tests de l'adapter Anthropic (J8-SEC / US-SEC-03) : lift & shift fidèle de
 * `services/anthropicService.ts` — golden fixtures (mêmes entrées SSE amont →
 * chunks `UnifiedStreamChunk` attendus, même payload envoyé), erreurs amont,
 * abort, validateKey. Aucun secret réel : clés factices uniquement.
 */
import { AnthropicProviderAdapter, ANTHROPIC_PROVIDER_ID } from '../adapters/anthropic.adapter';
import { UpstreamHttpError } from '../adapters/upstreamHttpError';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `sk-ant-${'a'.repeat(24)}`;

const GOLDEN_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_01","usage":{"input_tokens":25,"output_tokens":1}}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Bonjour"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" le monde"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_01","name":"web_search","input":{}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":\\"ia\\"}"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":42}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Bonjour' },
  { type: 'delta', text: ' le monde' },
  { type: 'tool_call_start', id: 'toolu_01', name: 'web_search' },
  { type: 'tool_call_delta', id: 'toolu_01', argumentsDelta: '{"query":"ia"}' },
  { type: 'tool_call_end', id: 'toolu_01', arguments: { query: 'ia' } },
  { type: 'usage', provider: ANTHROPIC_PROVIDER_ID, model: 'claude-x', tokensIn: 25, tokensOut: 42 },
  { type: 'done', finishReason: 'tool_calls' },
];

const GOLDEN_THINKING_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_02","usage":{"input_tokens":30,"output_tokens":1}}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Je réfléchis"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":" à la question."}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Réponse finale"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":77}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

const GOLDEN_THINKING_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'thinking', text: 'Je réfléchis à la question.' },
  { type: 'delta', text: 'Réponse finale' },
  { type: 'usage', provider: ANTHROPIC_PROVIDER_ID, model: 'claude-x', tokensIn: 30, tokensOut: 77 },
  { type: 'done', finishReason: 'stop' },
];

function sseStreamResponse(events: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(event));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function jsonErrorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { message } }), { status });
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

const baseRequest: UnifiedChatRequest = {
  provider: ANTHROPIC_PROVIDER_ID,
  model: 'claude-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('AnthropicProviderAdapter (US-SEC-03)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('déclare le provider et ses capabilities', () => {
    const adapter = new AnthropicProviderAdapter();
    expect(adapter.provider).toBe('anthropic');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'web_search', 'web_fetch', 'json_schema']));
  });

  it('golden : mêmes événements SSE amont → chunks UnifiedStreamChunk attendus', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));

    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden extended-thinking (US-SEC-03b) : thinking_delta émis via le chunk thinking, jamais dans delta', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_THINKING_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));

    expect(chunks).toEqual(GOLDEN_THINKING_EXPECTED_CHUNKS);
    const deltaText = chunks
      .filter((chunk) => chunk.type === 'delta')
      .map((chunk) => chunk.text)
      .join('');
    expect(deltaText).toBe('Réponse finale');
  });

  it('golden payload : endpoint, headers et body identiques au lift & shift du front', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const req: UnifiedChatRequest = {
      provider: 'anthropic',
      model: 'claude-x',
      stream: true,
      systemPrompt: 'Tu es un robot.',
      messages: [
        { role: 'user', content: 'Salut' },
        { role: 'assistant', content: 'Bonjour !' },
        { role: 'assistant', content: '', toolCalls: [{ id: 'toolu_00', name: 'web_search', arguments: { q: 'x' } }] },
        { role: 'tool', content: 'résultat', toolCallId: 'toolu_00', name: 'web_search' },
      ],
      tools: [
        { name: 'web_search', description: '', inputSchema: {} },
        { name: 'calc', description: 'calcule', inputSchema: { type: 'object' } },
      ],
      outputConfig: { jsonSchema: { type: 'object' } },
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe(FIXTURE_KEY);
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(headers['anthropic-beta']).toContain('web-search-2025-01-31');
    expect(init.method).toBe('POST');

    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      model: 'claude-x',
      system: 'Tu es un robot.',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Salut' }] },
        { role: 'assistant', content: 'Bonjour !' },
        { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_00', name: 'web_search', input: { q: 'x' } }] },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_00', content: 'résultat' }] },
      ],
      max_tokens: 4096,
      stream: true,
      tools: [
        {
          type: 'web_search_20250305',
          name: 'web_search',
          description: 'Searches the web and returns relevant results',
          allowed_callers: ['direct'],
        },
        { name: 'calc', description: 'calcule', input_schema: { type: 'object' } },
      ],
      output_config: { format: { type: 'json_schema', schema: { type: 'object' } } },
    });
  });

  it('outputConfig.format (sans jsonSchema) → instruction XML dans system, pas de response_format (idem front)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    await collect(
      adapter.streamChat(
        { ...baseRequest, systemPrompt: 'Sys', outputConfig: { format: 'json' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.system).toContain('Sys');
    expect(body.system).toContain('<json>');
    expect(body.response_format).toBeUndefined();
    expect(body.output_config).toBeUndefined();
  });

  it('erreur amont 401 → UpstreamHttpError(401) (mappée PROVIDER_KEY_INVALID par le proxy)', async () => {
    fetchMock.mockResolvedValue(jsonErrorResponse(401, 'invalid x-api-key'));
    const adapter = new AnthropicProviderAdapter();

    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('Anthropic API error: 401'),
    });
  });

  it('erreurs amont 429 / 500 → UpstreamHttpError avec le statut', async () => {
    const adapter = new AnthropicProviderAdapter();
    fetchMock.mockResolvedValue(jsonErrorResponse(429, 'rate limited'));
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      status: 429,
    });
    fetchMock.mockResolvedValue(jsonErrorResponse(500, 'boom'));
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toBeInstanceOf(
      UpstreamHttpError,
    );
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      status: 500,
    });
  });

  it('clé vide → LlmProxyError PROVIDER_KEY_INVALID sans appel réseau', async () => {
    const adapter = new AnthropicProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('abort du signal → le générateur se termine sans erreur et le fetch amont reçoit le signal', async () => {
    const encoder = new TextEncoder();
    let upstreamSignal: AbortSignal | undefined;
    fetchMock.mockImplementation(((_url: string, init?: RequestInit) => {
      upstreamSignal = init?.signal ?? undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":1,"output_tokens":1}}}\n\n',
            ),
          );
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    }) as typeof fetch);

    const adapter = new AnthropicProviderAdapter();
    const controller = new AbortController();
    const iterator = adapter.streamChat(baseRequest, FIXTURE_KEY, controller.signal)[Symbol.asyncIterator]();
    const pending = iterator.next();
    controller.abort();
    const result = await pending;

    expect(result.done).toBe(true);
    expect(upstreamSignal?.aborted).toBe(true);
  });

  it('validateKey : GET /v1/models?limit=1 avec la clé en header ; 200 → valid + capabilities, 401/réseau → invalid', async () => {
    const adapter = new AnthropicProviderAdapter();

    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/models?limit=1');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe(FIXTURE_KEY);

    fetchMock.mockResolvedValue(jsonErrorResponse(401, 'invalid x-api-key'));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });

    fetchMock.mockRejectedValue(new Error('network down'));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });

    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});

const GOLDEN_SIGNED_THINKING_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_03","usage":{"input_tokens":31,"output_tokens":1}}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Je réfléchis"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"abc123"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Réponse"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":12}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

describe('AnthropicProviderAdapter — US-J9-03 (contrat étendu + round-trip)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('golden extended-thinking signé : signature_delta → chunk thinking_signed (jamais dans delta)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SIGNED_THINKING_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));

    expect(chunks).toEqual([
      { type: 'thinking_signed', text: 'Je réfléchis', signature: 'sig-abc123' },
      { type: 'delta', text: 'Réponse' },
      { type: 'usage', provider: ANTHROPIC_PROVIDER_ID, model: 'claude-x', tokensIn: 31, tokensOut: 12 },
      { type: 'done', finishReason: 'stop' },
    ]);
  });

  it('golden round-trip multi-tour (CA US-J9-03) : texte conservé + thinking signé + tool_use + blocs serveur, encrypted_content tel quel', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const req: UnifiedChatRequest = {
      provider: 'anthropic',
      model: 'claude-x',
      stream: true,
      messages: [
        { role: 'user', content: 'Quel temps fait-il à Paris ?' },
        {
          role: 'assistant',
          content: 'Je vais chercher la météo.',
          blocks: [
            { type: 'thinking', thinking: 'Il me faut la météo courante.', signature: 'sig-abc123' },
            { type: 'server_tool_use', id: 'srvtoolu_01', name: 'web_search', input: { query: 'météo Paris' } },
          ],
          toolCalls: [{ id: 'toolu_01', name: 'web_search', arguments: { query: 'météo Paris' } }],
        },
        {
          role: 'user',
          content: '',
          blocks: [
            {
              type: 'web_search_tool_result',
              toolUseId: 'srvtoolu_01',
              encryptedContent: 'ENC-opaque-blob-123',
              content: [{ type: 'text', text: 'résultats' }],
            },
            { type: 'tool_result', toolUseId: 'toolu_01', content: '{"temp": 21}' },
          ],
        },
        { role: 'assistant', content: 'Il fait 21°C à Paris.' },
        { role: 'user', content: 'Merci !' },
      ],
      tools: [{ name: 'web_search', description: '', inputSchema: {} }],
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Quel temps fait-il à Paris ?' }] },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Je vais chercher la météo.' },
          { type: 'thinking', thinking: 'Il me faut la météo courante.', signature: 'sig-abc123' },
          { type: 'server_tool_use', id: 'srvtoolu_01', name: 'web_search', input: { query: 'météo Paris' } },
          { type: 'tool_use', id: 'toolu_01', name: 'web_search', input: { query: 'météo Paris' } },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'web_search_tool_result',
            tool_use_id: 'srvtoolu_01',
            encrypted_content: 'ENC-opaque-blob-123',
            content: [{ type: 'text', text: 'résultats' }],
          },
          { type: 'tool_result', tool_use_id: 'toolu_01', content: '{"temp": 21}' },
        ],
      },
      { role: 'assistant', content: 'Il fait 21°C à Paris.' },
      { role: 'user', content: [{ type: 'text', text: 'Merci !' }] },
    ]);
  });

  it("golden round-trip legacy : assistant toolCalls avec content vide → payload identique à l'ancien lift & shift", async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const req: UnifiedChatRequest = {
      ...baseRequest,
      messages: [
        { role: 'user', content: 'Salut' },
        { role: 'assistant', content: '', toolCalls: [{ id: 'toolu_00', name: 'web_search', arguments: { q: 'x' } }] },
        { role: 'tool', content: 'résultat', toolCallId: 'toolu_00', name: 'web_search' },
      ],
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Salut' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_00', name: 'web_search', input: { q: 'x' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_00', content: 'résultat' }] },
    ]);
  });

  it('golden payload multimodal : contentParts image/pdf mappés en parts Anthropic (texte en tête)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const req: UnifiedChatRequest = {
      ...baseRequest,
      messages: [
        {
          role: 'user',
          content: 'Analyse ces documents',
          contentParts: [
            { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'aW1hZ2U=' }, metadata: { filename: 'schema.png' } },
            { type: 'pdf', source: { type: 'url', mediaType: 'application/pdf', url: 'https://example.test/doc.pdf' } },
          ],
        },
      ],
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Analyse ces documents' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aW1hZ2U=' } },
          { type: 'document', source: { type: 'url', url: 'https://example.test/doc.pdf' } },
        ],
      },
    ]);
  });
});

const GOLDEN_SERVER_TOOL_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_04","usage":{"input_tokens":40,"output_tokens":1}}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"server_tool_use","id":"srvtoolu_01","name":"web_search","input":{}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":\\"meteo\\"}"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"web_search_tool_result","tool_use_id":"srvtoolu_01","content":[]}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":55}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

describe('AnthropicProviderAdapter — US-J9-05 (correctifs revue archis + paramètres modernes)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('outils serveur à jour : web_search_20250305 / web_fetch_20250910 + allowed_callers ["direct"] (plus jamais computer_2025_01)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    await collect(
      adapter.streamChat(
        {
          ...baseRequest,
          tools: [
            { name: 'web_search', description: '', inputSchema: {} },
            { name: 'web_fetch', description: '', inputSchema: {} },
          ],
        },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.tools).toEqual([
      {
        type: 'web_search_20250305',
        name: 'web_search',
        description: 'Searches the web and returns relevant results',
        allowed_callers: ['direct'],
      },
      {
        type: 'web_fetch_20250910',
        name: 'web_fetch',
        description: 'Fetches content from a URL and returns the text content',
        allowed_callers: ['direct'],
      },
    ]);
    expect(JSON.stringify(body.tools)).not.toContain('computer_2025_01');
  });

  it('max_tokens configurable via outputConfig.maxTokens (défaut 4096 inchangé)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    await collect(
      adapter.streamChat({ ...baseRequest, outputConfig: { maxTokens: 8_192 } }, FIXTURE_KEY, new AbortController().signal),
    );
    let body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body));
    expect(body.max_tokens).toBe(8_192);

    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    body = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body));
    expect(body.max_tokens).toBe(4_096);
  });

  it('thinking natif : thinkingBudgetTokens → thinking { type: enabled, budget_tokens }', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    await collect(
      adapter.streamChat(
        { ...baseRequest, model: 'claude-sonnet-5-5', outputConfig: { thinkingBudgetTokens: 10_000 } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 10_000 });
    expect(body.temperature).toBeUndefined();
  });

  it('prompt caching explicite : enablePromptCaching → system en bloc avec cache_control ephemeral (défaut = system string inchangé)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    await collect(
      adapter.streamChat(
        { ...baseRequest, systemPrompt: 'Sys', outputConfig: { enablePromptCaching: true } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    let body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body));
    expect(body.system).toEqual([{ type: 'text', text: 'Sys', cache_control: { type: 'ephemeral' } }]);

    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    await collect(
      adapter.streamChat({ ...baseRequest, systemPrompt: 'Sys' }, FIXTURE_KEY, new AbortController().signal),
    );
    body = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body));
    expect(body.system).toBe('Sys');
  });

  it('golden stream : blocs server_tool_use / web_search_tool_result amont → tool_call unifiés, sans erreur', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SERVER_TOOL_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));

    expect(chunks).toEqual([
      { type: 'tool_call_start', id: 'srvtoolu_01', name: 'web_search' },
      { type: 'tool_call_delta', id: 'srvtoolu_01', argumentsDelta: '{"query":"meteo"}' },
      { type: 'tool_call_end', id: 'srvtoolu_01', arguments: { query: 'meteo' } },
      { type: 'usage', provider: ANTHROPIC_PROVIDER_ID, model: 'claude-x', tokensIn: 40, tokensOut: 55 },
      { type: 'done', finishReason: 'tool_calls' },
    ]);
  });

  it('json_schema strict : output_config.format (jamais response_format)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_EVENTS));
    const adapter = new AnthropicProviderAdapter();

    await collect(
      adapter.streamChat(
        { ...baseRequest, outputConfig: { jsonSchema: { type: 'object', properties: { a: { type: 'string' } } } } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.output_config).toEqual({
      format: { type: 'json_schema', schema: { type: 'object', properties: { a: { type: 'string' } } } },
    });
    expect(body.response_format).toBeUndefined();
  });
});
