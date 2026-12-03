/**
 * Tests de l'adapter Mistral (J8-SEC / US-SEC-04) : lift & shift fidèle de
 * `services/mistralService.ts` via `OpenAICompatibleAdapter` — golden fixtures
 * (mêmes lignes SSE amont → chunks `UnifiedStreamChunk` attendus, même payload
 * envoyé), quirk `formatMessages` (tool_result natif vs émulé), retry 429,
 * erreurs amont, abort, validateKey. Aucun secret réel : clés factices.
 */
import { createMistralProviderAdapter, MISTRAL_PROVIDER_ID, mistralFormatMessages } from '../adapters/mistral.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = 'm'.repeat(32);

const GOLDEN_SSE_LINES = [
  'data: {"id":"cmpl-1","choices":[{"index":0,"delta":{"role":"assistant","content":"Bonjour"},"finish_reason":null}]}',
  'data: {"id":"cmpl-1","choices":[{"index":0,"delta":{"content":" le monde"},"finish_reason":null}]}',
  'data: {"id":"cmpl-1","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_9","type":"function","function":{"name":"calc","arguments":""}}]},"finish_reason":null}]}',
  'data: {"id":"cmpl-1","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"a\\":1}"}}]},"finish_reason":null}]}',
  'data: {"id":"cmpl-1","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}',
  'data: {"id":"cmpl-1","choices":[],"usage":{"prompt_tokens":11,"completion_tokens":6}}',
  'data: [DONE]',
  '',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Bonjour' },
  { type: 'delta', text: ' le monde' },
  { type: 'tool_call_start', id: 'call_9', name: 'calc' },
  { type: 'tool_call_delta', id: 'call_9', argumentsDelta: '{"a":1}' },
  { type: 'tool_call_end', id: 'call_9', arguments: { a: 1 } },
  { type: 'usage', provider: MISTRAL_PROVIDER_ID, model: 'mistral-x', tokensIn: 11, tokensOut: 6 },
  { type: 'done', finishReason: 'tool_calls' },
];

function sseStreamResponse(lines: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(`${line}\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

const baseRequest: UnifiedChatRequest = {
  provider: MISTRAL_PROVIDER_ID,
  model: 'mistral-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('MistralProviderAdapter (US-SEC-04)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('déclare le provider et ses capabilities, et est enregistré dans le registre', () => {
    const adapter = createMistralProviderAdapter();
    expect(adapter.provider).toBe('mistral');
    expect(adapter.capabilities).toEqual(['chat', 'stream', 'tools']);
    expect(llmProviderRegistry.get('mistral')?.provider).toBe('mistral');
    expect(llmProviderRegistry.get('Mistral')?.provider).toBe('mistral');
    expect(new LLMProviderRegistryImpl().list()).toEqual(expect.arrayContaining(['anthropic', 'openai', 'gemini', 'mistral']));
  });

  it('golden : mêmes lignes SSE amont → chunks UnifiedStreamChunk attendus', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_LINES));
    const adapter = createMistralProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden payload : endpoint Bearer + body standard ; quirk formatMessages (tool_result natif si tool_call en attente, sinon émulé en user)', async () => {
    fetchMock.mockResolvedValue(
      sseStreamResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]', '']),
    );
    const adapter = createMistralProviderAdapter();

    const req: UnifiedChatRequest = {
      provider: 'mistral',
      model: 'mistral-x',
      stream: true,
      systemPrompt: 'Sys',
      messages: [
        { role: 'user', content: 'Salut' },
        { role: 'assistant', content: '', toolCalls: [{ id: 'call_1', name: 'calc', arguments: { a: 1 } }] },
        { role: 'tool', content: '42', toolCallId: 'call_1', name: 'calc' },
        { role: 'tool', content: 'résultat orphelin', toolCallId: 'call_inconnu', name: 'autre' },
      ],
      tools: [{ name: 'calc', description: 'calcule', inputSchema: { type: 'object' } }],
      outputConfig: { format: 'json' },
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.mistral.ai/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${FIXTURE_KEY}`);

    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('mistral-x');
    expect(body.stream).toBe(true);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.tools).toEqual([{ type: 'function', function: { name: 'calc', description: 'calcule', parameters: { type: 'object' } } }]);
    expect(body.tool_choice).toBe('auto');
    expect(body.messages).toEqual([
      { role: 'system', content: 'Sys' },
      { role: 'user', content: 'Salut' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'calc', arguments: '{"a":1}' } }],
      },
      { role: 'tool', tool_call_id: 'call_1', name: 'calc', content: '42' },
      { role: 'user', content: '[TOOL RESULT: autre]\nrésultat orphelin' },
    ]);
  });

  it('formatMessages : bloc tool sans toolCallId → émulé `[TOOL RESULT: tool]`', () => {
    const messages = mistralFormatMessages({
      provider: 'mistral',
      model: 'mistral-x',
      stream: true,
      messages: [{ role: 'tool', content: 'trace UI' }],
    });
    expect(messages).toEqual([{ role: 'user', content: '[TOOL RESULT: tool]\ntrace UI' }]);
  });

  it('retry 429 (x5, backoff 1500 ms) puis succès → flux parsé ; 429 persistant → UpstreamHttpError(429)', async () => {
    const adapter = createMistralProviderAdapter();
    const rateLimited = new Response(JSON.stringify({ message: 'rate limited' }), { status: 429 });
    fetchMock
      .mockResolvedValueOnce(rateLimited)
      .mockResolvedValueOnce(
        sseStreamResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]', '']),
      );
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks[0]).toEqual({ type: 'delta', text: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'rate limited' }), { status: 429 }));
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 429,
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  }, 30000);

  it('erreur amont 401 → UpstreamHttpError(401) avec le message du fournisseur', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Invalid API key' }), { status: 401 }));
    const adapter = createMistralProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('Mistral API error: 401 - Invalid API key'),
    });
  });

  it('clé vide → LlmProxyError PROVIDER_KEY_INVALID sans appel réseau', async () => {
    const adapter = createMistralProviderAdapter();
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
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"a"},"finish_reason":null}]}\n'));
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')), { once: true });
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    }) as typeof fetch);

    const adapter = createMistralProviderAdapter();
    const controller = new AbortController();
    const iterator = adapter.streamChat(baseRequest, FIXTURE_KEY, controller.signal)[Symbol.asyncIterator]();
    const pending = iterator.next();
    controller.abort();
    const result = await pending;
    expect(result.done).toBe(true);
    expect(upstreamSignal?.aborted).toBe(true);
  });

  it('validateKey : GET /v1/models Bearer ; 200 → valid + capabilities, 401/réseau → invalid', async () => {
    const adapter = createMistralProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.mistral.ai/v1/models');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FIXTURE_KEY}`);

    fetchMock.mockResolvedValue(new Response('nope', { status: 401 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    fetchMock.mockRejectedValue(new Error('network down'));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});

describe('MistralProviderAdapter (US-J9-07 : réévaluation quirk mistralFormatMessages, insight-03 §3)', () => {
  it('décision conservée : `content: null` avec tool_calls (fix 422 documenté) — le golden Mistral reste byte-identique', () => {
    const messages = mistralFormatMessages({
      provider: 'mistral',
      model: 'mistral-large-latest',
      stream: true,
      messages: [
        { role: 'user', content: 'Calcule' },
        { role: 'assistant', content: 'Je vais calculer.', toolCalls: [{ id: 'call_1', name: 'calc', arguments: { a: 1 } }] },
        { role: 'tool', content: '2', toolCallId: 'call_1', name: 'calc' },
      ],
    });
    // Le texte de l'assistant est volontairement non émis avec les tool_calls :
    // `content: null` requis par l'API Mistral (422 sinon) — quirk documenté, inchangé.
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'calc', arguments: '{"a":1}' } }],
    });
    expect(messages[2]).toEqual({ role: 'tool', tool_call_id: 'call_1', name: 'calc', content: '2' });
  });
});
