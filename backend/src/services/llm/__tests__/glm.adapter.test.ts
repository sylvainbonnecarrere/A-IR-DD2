/**
 * Tests de l'adapter GLM / Zhipu (US-J9-07) : endpoint natif Zhipu
 * `https://api.zhipu.ai/api/paas/v4` via `OpenAICompatibleAdapter` paramétré,
 * `thinking: { type }` natif pour les modèles glm-4* — golden fixtures (mêmes
 * lignes SSE amont → chunks `UnifiedStreamChunk` attendus, même payload envoyé),
 * enregistrement 10e provider, rétrocompat contrat. Aucun secret réel : clés factices.
 */
import { createGlmProviderAdapter, glmBuildBody, GLM_BASE_URL, GLM_PROVIDER_ID } from '../adapters/glm.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import { PROVIDER_MODELS_ENDPOINTS } from '../modelCatalog.providerEndpoints';
import { UnifiedChatRequestSchema, type UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `sk-glm-${'e'.repeat(24)}`;

const GOLDEN_SSE_LINES = [
  'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{"role":"assistant","content":"Bonjour"},"finish_reason":null}]}',
  'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{"content":" !"},"finish_reason":null}]}',
  'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
  'data: {"id":"chatcmpl-1","choices":[],"usage":{"prompt_tokens":8,"completion_tokens":2}}',
  'data: [DONE]',
  '',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Bonjour' },
  { type: 'delta', text: ' !' },
  { type: 'usage', provider: GLM_PROVIDER_ID, model: 'glm-4.6', tokensIn: 8, tokensOut: 2 },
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
  provider: GLM_PROVIDER_ID,
  model: 'glm-4.6',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('GlmProviderAdapter (US-J9-07 : endpoint natif Zhipu)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => sseStreamResponse(GOLDEN_SSE_LINES));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  const lastBody = (): Record<string, unknown> => JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);

  it('11 providers enregistrés au total (10 + Bedrock US-J9-20), alias zhipu, endpoint /models Zhipu', () => {
    const adapter = createGlmProviderAdapter();
    expect(adapter.provider).toBe('glm');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'reasoning']));
    const registry = new LLMProviderRegistryImpl();
    expect(registry.list()).toHaveLength(11);
    expect(registry.list()).toEqual(
      expect.arrayContaining([
        'anthropic',
        'openai',
        'gemini',
        'mistral',
        'grok',
        'qwen',
        'perplexity',
        'kimi',
        'deepseek',
        'glm',
        'bedrock',
      ]),
    );
    expect(llmProviderRegistry.get('glm')?.provider).toBe('glm');
    expect(llmProviderRegistry.get('Zhipu')?.provider).toBe('glm');
    expect(PROVIDER_MODELS_ENDPOINTS[GLM_PROVIDER_ID]).toBeDefined();
    const req = PROVIDER_MODELS_ENDPOINTS[GLM_PROVIDER_ID].buildRequest(FIXTURE_KEY);
    expect(req.url).toBe(`${GLM_BASE_URL}/models`);
  });

  it('golden : mêmes lignes SSE amont → chunks UnifiedStreamChunk attendus, POST sur l’endpoint natif Zhipu', async () => {
    const adapter = createGlmProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${GLM_BASE_URL}/chat/completions`);
    expect(lastBody()).toMatchObject({ model: 'glm-4.6', stream: true });
  });

  it('thinking natif Zhipu : glm-4.6 + reasoningEffort high -> thinking {type: enabled} ; none -> disabled ; glm-4-plus -> aucun champ', async () => {
    const adapter = createGlmProviderAdapter();

    await collect(
      adapter.streamChat(
        { ...baseRequest, model: 'glm-4.6', outputConfig: { reasoningEffort: 'high' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    expect(lastBody().thinking).toEqual({ type: 'enabled' });

    fetchMock.mockClear();
    await collect(
      adapter.streamChat(
        { ...baseRequest, model: 'glm-4.6', outputConfig: { reasoningEffort: 'none' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    expect(lastBody().thinking).toEqual({ type: 'disabled' });

    fetchMock.mockClear();
    await collect(
      adapter.streamChat(
        { ...baseRequest, model: 'glm-4-plus', outputConfig: { reasoningEffort: 'high' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    expect('thinking' in lastBody()).toBe(false);
  });

  it('normalisation pilotée par le descripteur curaté glm-4.6 : temperature + reasoningEffort medium -> temperature retirée (chunk en tête), thinking enabled', async () => {
    const adapter = createGlmProviderAdapter();
    const chunks = await collect(
      adapter.streamChat(
        { ...baseRequest, model: 'glm-4.6', outputConfig: { temperature: 0.5, reasoningEffort: 'medium' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    expect(chunks[0].type).toBe('normalization_adjustments');
    if (chunks[0].type === 'normalization_adjustments') {
      expect(chunks[0].adjustments).toEqual([
        expect.objectContaining({ field: 'outputConfig.temperature', rule: 'parameter-disabled-by-descriptor' }),
      ]);
    }
    const body = lastBody();
    expect(body.thinking).toEqual({ type: 'enabled' });
    expect('temperature' in body).toBe(false);
  });

  it('règle conservatrice + rétrocompat contrat : modèle non curaté (pass-through) et payload legacy sans contentParts toujours valide', async () => {
    const legacy = UnifiedChatRequestSchema.parse({
      provider: 'glm',
      model: 'glm-x',
      stream: true,
      messages: [{ role: 'user', content: 'Salut' }],
    });
    expect(legacy.messages[0].contentParts).toBeUndefined();

    const adapter = createGlmProviderAdapter();
    const chunks = await collect(
      adapter.streamChat(
        { ...legacy, outputConfig: { temperature: 0.5, reasoningEffort: 'high' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    // provenance inferred = aucun ajustement, premier chunk = delta du flux golden
    expect(chunks[0].type).toBe('delta');
    expect(lastBody().temperature).toBe(0.5);
    expect('thinking' in lastBody()).toBe(false);
  });

  it('clé vide -> LlmProxyError sans appel réseau ; validateKey GET {baseURL}/models', async () => {
    const adapter = createGlmProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${GLM_BASE_URL}/models`);
    fetchMock.mockImplementation(async () => new Response('nope', { status: 401 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });

  it('glmBuildBody unitaire : thinking émis uniquement pour glm-4* avec reasoningEffort explicite', () => {
    expect(glmBuildBody({ ...baseRequest, model: 'glm-4.6', outputConfig: { reasoningEffort: 'low' } }, []).thinking).toEqual({
      type: 'enabled',
    });
    expect(glmBuildBody({ ...baseRequest, model: 'glm-4.6', outputConfig: { reasoningEffort: 'none' } }, []).thinking).toEqual({
      type: 'disabled',
    });
    expect('thinking' in glmBuildBody({ ...baseRequest, model: 'glm-4.6' }, [])).toBe(false);
    expect('thinking' in glmBuildBody({ ...baseRequest, model: 'glm-4-plus', outputConfig: { reasoningEffort: 'high' } }, [])).toBe(false);
  });
});
