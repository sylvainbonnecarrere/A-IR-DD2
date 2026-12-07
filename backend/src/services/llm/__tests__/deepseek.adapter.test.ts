/**
 * Tests de l'adapter DeepSeek (J8-SEC / US-SEC-04) : lift & shift fidèle de
 * `services/deepSeekService.ts` (chemin streaming) — golden fixtures (mêmes
 * lignes SSE amont → chunks `UnifiedStreamChunk` attendus, même payload avec
 * temperature 0.1 / max_tokens reasoning / tools hors reasoning), retry 429,
 * erreurs, validateKey. Aucun secret réel : clés factices.
 */
import { createDeepSeekProviderAdapter, DEEPSEEK_PROVIDER_ID, deepseekBuildBody, isReasoningModel } from '../adapters/deepseek.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `sk-${'h'.repeat(24)}`;

const GOLDEN_SSE_LINES = [
  'data: {"id":"ds-1","choices":[{"index":0,"delta":{"role":"assistant","content":"Deep"},"finish_reason":null}]}',
  'data: {"id":"ds-1","choices":[{"index":0,"delta":{"content":"Seek"},"finish_reason":null}]}',
  'data: {"id":"ds-1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
  'data: {"id":"ds-1","choices":[],"usage":{"prompt_tokens":10,"completion_tokens":4}}',
  'data: [DONE]',
  '',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Deep' },
  { type: 'delta', text: 'Seek' },
  { type: 'usage', provider: DEEPSEEK_PROVIDER_ID, model: 'deepseek-chat', tokensIn: 10, tokensOut: 4 },
  { type: 'done', finishReason: 'stop' },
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
  provider: DEEPSEEK_PROVIDER_ID,
  model: 'deepseek-chat',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('DeepSeekProviderAdapter (US-SEC-04)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('déclare le provider et ses capabilities, et est enregistré dans le registre — les 10 providers cloud sont enregistrés (US-J9-07 : + glm)', () => {
    const adapter = createDeepSeekProviderAdapter();
    expect(adapter.provider).toBe('deepseek');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'reasoning']));
    expect(llmProviderRegistry.get('deepseek')?.provider).toBe('deepseek');
    expect(llmProviderRegistry.get('DeepSeek')?.provider).toBe('deepseek');
    expect(new LLMProviderRegistryImpl().list().sort()).toEqual(
      ['anthropic', 'bedrock', 'deepseek', 'gemini', 'glm', 'grok', 'kimi', 'mistral', 'openai', 'perplexity', 'qwen'].sort(),
    );
  });

  it('golden : mêmes lignes SSE amont → chunks UnifiedStreamChunk attendus', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_LINES));
    const adapter = createDeepSeekProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden payload : endpoint deepseek.com + Bearer + User-Agent ; temperature 0.1, max_tokens 4000 (chat) ; tools présents (non-reasoning)', async () => {
    fetchMock.mockResolvedValue(
      sseStreamResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]', '']),
    );
    const adapter = createDeepSeekProviderAdapter();

    await collect(
      adapter.streamChat(
        { ...baseRequest, tools: [{ name: 'calc', description: 'calcule', inputSchema: { type: 'object' } }] },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${FIXTURE_KEY}`);
    expect(headers['User-Agent']).toBe('A-IR-DD2/1.0');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: 'deepseek-chat',
      stream: true,
      temperature: 0.1,
      max_tokens: 4000,
      tool_choice: 'auto',
    });
    expect(body.tools).toHaveLength(1);
  });

  it('modèle reasoning : max_tokens 32000, AUCUN tool envoyé (doc DeepSeek, idem front) ; US-J9-07 : reasoning_content -> canal thinking (jamais dans delta)', async () => {
    expect(isReasoningModel('deepseek-reasoner')).toBe(true);
    expect(isReasoningModel('deepseek-chat')).toBe(false);

    const reasoningLines = [
      'data: {"choices":[{"index":0,"delta":{"reasoning_content":"je réfléchis"},"finish_reason":null}]}',
      'data: {"choices":[{"index":0,"delta":{"content":"réponse"},"finish_reason":"stop"}]}',
      'data: [DONE]',
      '',
    ];
    fetchMock.mockResolvedValue(sseStreamResponse(reasoningLines));
    const adapter = createDeepSeekProviderAdapter();

    const req: UnifiedChatRequest = {
      ...baseRequest,
      model: 'deepseek-reasoner',
      tools: [{ name: 'calc', description: 'calcule', inputSchema: { type: 'object' } }],
    };
    const chunks = await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body));
    expect(body.max_tokens).toBe(32000);
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();

    // US-J9-07 (report J8-SEC §10) : reasoning_content mappé sur le canal `thinking`.
    expect(chunks.filter((c) => c.type === 'delta')).toEqual([{ type: 'delta', text: 'réponse' }]);
    expect(chunks.filter((c) => c.type === 'thinking')).toEqual([{ type: 'thinking', text: 'je réfléchis' }]);
    expect(chunks[chunks.length - 1]).toEqual({ type: 'done', finishReason: 'stop' });
  });

  it('deepseekBuildBody : outputConfig.temperature/maxTokens prioritaires sur les défauts front', () => {
    const body = deepseekBuildBody({ ...baseRequest, outputConfig: { temperature: 0.7, maxTokens: 512 } }, []);
    expect(body.temperature).toBe(0.7);
    expect(body.max_tokens).toBe(512);
  });

  it('retry 429 (x3) puis succès ; clé vide → LlmProxyError sans réseau', async () => {
    const adapter = createDeepSeekProviderAdapter();
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429 }))
      .mockResolvedValueOnce(
        sseStreamResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]', '']),
      );
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks[0]).toEqual({ type: 'delta', text: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockClear();
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(fetchMock).not.toHaveBeenCalled();
  }, 15000);

  it('erreur amont 401 → UpstreamHttpError(401) ; validateKey GET /models', async () => {
    const adapter = createDeepSeekProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Authentication Fails' } }), { status: 401 }));
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('DeepSeek API error: 401'),
    });

    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://api.deepseek.com/models');
    expect((fetchMock.mock.calls[1][1] as RequestInit).headers).toMatchObject({ 'User-Agent': 'A-IR-DD2/1.0' });
    fetchMock.mockResolvedValue(new Response('nope', { status: 401 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});
