/**
 * Tests de l'adapter Kimi K2 (J8-SEC / US-SEC-04) : lift & shift fidèle de
 * `services/kimiService.ts` — golden fixtures (mêmes lignes SSE amont → chunks
 * `UnifiedStreamChunk` attendus, même payload), response_format json,
 * erreurs, validateKey. Aucun secret réel : clés factices.
 */
import { createKimiProviderAdapter, KIMI_PROVIDER_ID } from '../adapters/kimi.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `sk-${'g'.repeat(24)}`;

const GOLDEN_SSE_LINES = [
  'data: {"id":"kimi-1","choices":[{"index":0,"delta":{"role":"assistant","content":"你好"},"finish_reason":null}]}',
  'data: {"id":"kimi-1","choices":[{"index":0,"delta":{"content":" !"},"finish_reason":null}]}',
  'data: {"id":"kimi-1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
  'data: {"id":"kimi-1","choices":[],"usage":{"prompt_tokens":7,"completion_tokens":2}}',
  'data: [DONE]',
  '',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: '你好' },
  { type: 'delta', text: ' !' },
  { type: 'usage', provider: KIMI_PROVIDER_ID, model: 'kimi-k2-x', tokensIn: 7, tokensOut: 2 },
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
  provider: KIMI_PROVIDER_ID,
  model: 'kimi-k2-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('KimiProviderAdapter (US-SEC-04)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('déclare le provider et ses capabilities, et est enregistré dans le registre (alias Kimi K2)', () => {
    const adapter = createKimiProviderAdapter();
    expect(adapter.provider).toBe('kimi');
    expect(adapter.capabilities).toEqual(['chat', 'stream', 'tools']);
    expect(llmProviderRegistry.get('kimi')?.provider).toBe('kimi');
    expect(llmProviderRegistry.get('Kimi K2')?.provider).toBe('kimi');
    expect(new LLMProviderRegistryImpl().list()).toEqual(expect.arrayContaining(['perplexity', 'kimi']));
  });

  it('golden : mêmes lignes SSE amont → chunks UnifiedStreamChunk attendus', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_LINES));
    const adapter = createKimiProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden payload : endpoint kimi-k2.ai/api/v1 + Bearer ; format=json → response_format json_object', async () => {
    fetchMock.mockResolvedValue(
      sseStreamResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]', '']),
    );
    const adapter = createKimiProviderAdapter();

    await collect(adapter.streamChat({ ...baseRequest, outputConfig: { format: 'json' } }, FIXTURE_KEY, new AbortController().signal));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://kimi-k2.ai/api/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FIXTURE_KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body.stream).toBe(true);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });

  it('erreur amont 401 → UpstreamHttpError(401) ; clé vide → LlmProxyError sans réseau', async () => {
    const adapter = createKimiProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'invalid key' } }), { status: 401 }));
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('Kimi API error: 401'),
    });

    fetchMock.mockClear();
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validateKey : GET /api/v1/models Bearer ; 200 → valid + capabilities, 401 → invalid', async () => {
    const adapter = createKimiProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://kimi-k2.ai/api/v1/models');
    fetchMock.mockResolvedValue(new Response('nope', { status: 401 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});
