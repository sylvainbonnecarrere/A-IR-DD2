/**
 * Tests de l'adapter Perplexity (J8-SEC / US-SEC-04) : lift & shift fidèle de
 * `services/perplexityService.ts` — golden fixtures (mêmes lignes SSE amont →
 * chunks `UnifiedStreamChunk` attendus, même payload), quirk jsonMode
 * 'system_prompt' (wrap pour tout format, jamais de response_format), erreurs,
 * validateKey. Aucun secret réel : clés factices.
 */
import { createPerplexityProviderAdapter, PERPLEXITY_PROVIDER_ID } from '../adapters/perplexity.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `pplx-${'f'.repeat(24)}`;

const GOLDEN_SSE_LINES = [
  'data: {"id":"pplx-1","choices":[{"index":0,"delta":{"role":"assistant","content":"Réponse"},"finish_reason":null}]}',
  'data: {"id":"pplx-1","choices":[{"index":0,"delta":{"content":" citée."},"finish_reason":null}]}',
  'data: {"id":"pplx-1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
  'data: {"id":"pplx-1","choices":[],"usage":{"prompt_tokens":21,"completion_tokens":8}}',
  'data: [DONE]',
  '',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Réponse' },
  { type: 'delta', text: ' citée.' },
  { type: 'usage', provider: PERPLEXITY_PROVIDER_ID, model: 'sonar-x', tokensIn: 21, tokensOut: 8 },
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
  provider: PERPLEXITY_PROVIDER_ID,
  model: 'sonar-x',
  stream: true,
  messages: [{ role: 'user', content: 'Actu IA ?' }],
};

describe('PerplexityProviderAdapter (US-SEC-04)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('déclare le provider et ses capabilities, et est enregistré dans le registre', () => {
    const adapter = createPerplexityProviderAdapter();
    expect(adapter.provider).toBe('perplexity');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'web_search']));
    expect(llmProviderRegistry.get('perplexity')?.provider).toBe('perplexity');
    expect(new LLMProviderRegistryImpl().list()).toEqual(expect.arrayContaining(['qwen', 'perplexity']));
  });

  it('golden : mêmes lignes SSE amont → chunks UnifiedStreamChunk attendus', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_LINES));
    const adapter = createPerplexityProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden payload : endpoint perplexity.ai + Bearer ; format=json → wrap system (pas de response_format, quirk front)', async () => {
    fetchMock.mockResolvedValue(
      sseStreamResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]', '']),
    );
    const adapter = createPerplexityProviderAdapter();

    await collect(
      adapter.streamChat(
        { ...baseRequest, systemPrompt: 'Sys', outputConfig: { format: 'json' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.perplexity.ai/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FIXTURE_KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body.response_format).toBeUndefined();
    expect(body.messages[0]).toEqual({
      role: 'system',
      content:
        'Sys\n\nIMPORTANT: You MUST format your entire response as valid json. Ensure the output is a single, valid code block without any extraneous text, explanations, or code fences.',
    });
  });

  it('erreur amont 401 → UpstreamHttpError(401) ; clé vide → LlmProxyError sans réseau', async () => {
    const adapter = createPerplexityProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'unauthorized' } }), { status: 401 }));
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('Perplexity API error: 401'),
    });

    fetchMock.mockClear();
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validateKey : GET /models Bearer ; 200 → valid + capabilities, 401 → invalid', async () => {
    const adapter = createPerplexityProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.perplexity.ai/models');
    fetchMock.mockResolvedValue(new Response('nope', { status: 401 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});
