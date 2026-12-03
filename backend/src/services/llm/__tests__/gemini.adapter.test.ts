/**
 * Tests de l'adapter Gemini (J8-SEC / US-SEC-04) : lift & shift fidèle de
 * `services/geminiService.ts` via le SDK `@google/genai` (client injecté en
 * test) — golden fixtures (mêmes chunks amont → chunks `UnifiedStreamChunk`
 * attendus, même payload `generateContentStream`), erreurs amont, abort,
 * validateKey. Aucun secret réel : clés factices uniquement.
 */
import { GeminiProviderAdapter, GEMINI_PROVIDER_ID, type GeminiClientLike, type GeminiStreamChunkLike } from '../adapters/gemini.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import { UnifiedChatRequestSchema, type UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `AIza${'c'.repeat(30)}`;

const GOLDEN_STREAM_CHUNKS: GeminiStreamChunkLike[] = [
  { candidates: [{ content: { parts: [{ text: 'Bonjour', thought: false }] }, finishReason: undefined }] },
  { candidates: [{ content: { parts: [{ text: 'Je réfléchis', thought: true }] } }] },
  { candidates: [{ content: { parts: [{ text: ' le monde' }] }, finishReason: 'STOP' }] },
  { candidates: [{ finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 18, candidatesTokenCount: 7 } },
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Bonjour' },
  { type: 'thinking', text: 'Je réfléchis' },
  { type: 'delta', text: ' le monde' },
  { type: 'usage', provider: GEMINI_PROVIDER_ID, model: 'gemini-x', tokensIn: 18, tokensOut: 7 },
  { type: 'done', finishReason: 'stop' },
];

const GOLDEN_TOOL_STREAM_CHUNKS: GeminiStreamChunkLike[] = [
  { candidates: [{ content: { parts: [{ text: 'Laisse-moi chercher.' }] } }] },
  {
    functionCalls: [{ name: 'web_search', args: { q: 'ia' } }],
    usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 5 },
  },
];

interface CapturedParams {
  params?: { model: string; contents: unknown; config?: Record<string, unknown> };
}

function fakeClient(chunks: GeminiStreamChunkLike[], capture?: CapturedParams): GeminiClientLike {
  return {
    models: {
      generateContentStream: async (params) => {
        if (capture) capture.params = params as CapturedParams['params'];
        return (async function* () {
          for (const chunk of chunks) yield chunk;
        })();
      },
      list: async () => ({ models: [] }),
    },
  };
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

const baseRequest: UnifiedChatRequest = {
  provider: GEMINI_PROVIDER_ID,
  model: 'gemini-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('GeminiProviderAdapter (US-SEC-04)', () => {
  it('déclare le provider et ses capabilities, et est enregistré dans le registre', () => {
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient([]) });
    expect(adapter.provider).toBe('gemini');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'vision', 'web_search']));
    expect(llmProviderRegistry.get('gemini')?.provider).toBe('gemini');
    expect(llmProviderRegistry.get('Google')?.provider).toBe('gemini');
    expect(new LLMProviderRegistryImpl().list()).toEqual(expect.arrayContaining(['anthropic', 'openai', 'gemini']));
  });

  it('golden : mêmes chunks SDK amont → chunks UnifiedStreamChunk attendus (thought → canal thinking, jamais delta)', async () => {
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient(GOLDEN_STREAM_CHUNKS) });
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
    const deltaText = chunks
      .filter((chunk) => chunk.type === 'delta')
      .map((chunk) => chunk.text)
      .join('');
    expect(deltaText).toBe('Bonjour le monde');
  });

  it('golden tool calls : functionCalls complets → start/delta/end puis usage + done(tool_calls), flux terminé (idem front)', async () => {
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient(GOLDEN_TOOL_STREAM_CHUNKS) });
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));

    expect(chunks[0]).toEqual({ type: 'delta', text: 'Laisse-moi chercher.' });
    const toolChunks = chunks.filter((chunk) => chunk.type.startsWith('tool_call'));
    expect(toolChunks[0].type).toBe('tool_call_start');
    expect(toolChunks[1]).toMatchObject({ type: 'tool_call_delta', argumentsDelta: '{"q":"ia"}' });
    expect(toolChunks[2]).toMatchObject({ type: 'tool_call_end', arguments: { q: 'ia' } });
    expect(toolChunks[0]).toMatchObject({ name: 'web_search', id: expect.stringMatching(/^tool-call-/) });
    expect(chunks[chunks.length - 2]).toEqual({ type: 'usage', provider: 'gemini', model: 'gemini-x', tokensIn: 20, tokensOut: 5 });
    expect(chunks[chunks.length - 1]).toEqual({ type: 'done', finishReason: 'tool_calls' });
  });

  it('golden payload : model/contents/config identiques au lift & shift du front (systemInstruction, tools, json, thinkingLevel gemini-3)', async () => {
    const capture: CapturedParams = {};
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient([{ candidates: [{ finishReason: 'STOP' }] }], capture) });

    const req: UnifiedChatRequest = {
      provider: 'gemini',
      model: 'gemini-3-pro',
      stream: true,
      systemPrompt: 'Tu es un robot.',
      messages: [
        { role: 'system', content: 'Règle métier.' },
        { role: 'user', content: 'Salut' },
        { role: 'assistant', content: '' },
        { role: 'assistant', content: '', toolCalls: [{ id: 'fc_1', name: 'web_search', arguments: { q: 'x' } }] },
        { role: 'tool', content: '{"results":1}', toolCallId: 'fc_1', name: 'web_search' },
      ],
      tools: [{ name: 'web_search', description: 'recherche', inputSchema: { type: 'object' } }],
      outputConfig: { format: 'json' },
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(capture.params?.model).toBe('gemini-3-pro');
    expect(capture.params?.contents).toEqual([
      { role: 'user', parts: [{ text: 'Salut' }] },
      { role: 'model', parts: [{ functionCall: { name: 'web_search', args: { q: 'x' } } }] },
      { role: 'function', parts: [{ functionResponse: { name: 'web_search', response: { results: 1 } } }] },
    ]);
    expect(capture.params?.config).toEqual({
      systemInstruction: 'Tu es un robot.\n\nRègle métier.',
      responseMimeType: 'application/json',
      tools: [{ functionDeclarations: [{ name: 'web_search', description: 'recherche', parameters: { type: 'object' } }] }],
      thinkingLevel: 'high',
    });
  });

  it('outputConfig.format non-json → wrap Gemini (wording front) dans systemInstruction ; résultat tool invalide → repli { text }', async () => {
    const capture: CapturedParams = {};
    const adapter = new GeminiProviderAdapter({
      createClient: () => fakeClient([{ candidates: [{ finishReason: 'STOP' }] }], capture),
    });
    await collect(
      adapter.streamChat(
        {
          ...baseRequest,
          systemPrompt: 'Sys',
          outputConfig: { format: 'markdown' },
          messages: [
            { role: 'user', content: 'Salut' },
            { role: 'tool', content: 'pas du json', toolCallId: 'x', name: 't' },
          ],
        },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    const config = capture.params?.config ?? {};
    expect(config.systemInstruction).toBe(
      'Sys\n\nIMPORTANT: You MUST format your entire response as valid markdown. Do not include any text, code fences, or explanations before or after the content.',
    );
    expect(config.responseMimeType).toBeUndefined();
    const contents = capture.params?.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    expect(contents[1]).toEqual({ role: 'function', parts: [{ functionResponse: { name: 't', response: { text: 'pas du json' } } }] });
  });

  it('erreur SDK amont avec statut 401 → UpstreamHttpError(401) (mappé PROVIDER_KEY_INVALID par le proxy)', async () => {
    const failing: GeminiClientLike = {
      models: {
        generateContentStream: async () => {
          throw Object.assign(new Error('API key not valid'), { status: 401 });
        },
        list: async () => ({}),
      },
    };
    const adapter = new GeminiProviderAdapter({ createClient: () => failing });
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('Gemini API error: 401'),
    });
  });

  it('clé vide → LlmProxyError PROVIDER_KEY_INVALID sans création de client', async () => {
    let created = false;
    const adapter = new GeminiProviderAdapter({
      createClient: () => {
        created = true;
        return fakeClient([]);
      },
    });
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(created).toBe(false);
  });

  it('abort du signal mid-stream → le générateur se termine sans erreur', async () => {
    const adapter = new GeminiProviderAdapter({
      createClient: () => ({
        models: {
          generateContentStream: async () =>
            (async function* () {
              yield { candidates: [{ content: { parts: [{ text: 'a' }] } }] } as GeminiStreamChunkLike;
              // le SDK v3 ne prend pas de signal : le stream se termine au prochain chunk
              await new Promise((resolve) => setTimeout(resolve, 50));
            })(),
          list: async () => ({}),
        },
      }),
    });
    const controller = new AbortController();
    const iterator = adapter.streamChat(baseRequest, FIXTURE_KEY, controller.signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value).toEqual({ type: 'delta', text: 'a' });
    controller.abort();
    const rest = await collect({ [Symbol.asyncIterator]: () => iterator } as AsyncIterable<UnifiedStreamChunk>);
    expect(rest).toEqual([]);
  });

  it('validateKey : models.list OK → valid + capabilities ; erreur → invalid ; clé vide → invalid sans appel', async () => {
    const okAdapter = new GeminiProviderAdapter({ createClient: () => fakeClient([]) });
    await expect(okAdapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: okAdapter.capabilities });

    const koAdapter = new GeminiProviderAdapter({
      createClient: () => ({
        models: {
          generateContentStream: async () => (async function* () {})(),
          list: async () => {
            throw new Error('401 UNAUTHENTICATED');
          },
        },
      }),
    });
    await expect(koAdapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(koAdapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});

describe('GeminiProviderAdapter (US-J9-06 : gemini-3 thinking_level, context caching, multimodal)', () => {
  function fakeClientWithCaches(
    chunks: GeminiStreamChunkLike[],
    capture: CapturedParams,
    caches?: { create: (p: unknown) => Promise<{ name?: string }> },
  ): GeminiClientLike {
    return {
      models: {
        generateContentStream: async (params) => {
          if (capture) capture.params = params as CapturedParams['params'];
          return (async function* () {
            for (const chunk of chunks) yield chunk;
          })();
        },
        list: async () => ({ models: [] }),
      },
      ...(caches && { caches }),
    };
  }

  it('golden thinking_level natif : reasoningEffort low -> low, medium -> high, none -> aucun champ, absent -> high (défaut inchangé)', async () => {
    const cases: Array<{ effort?: 'none' | 'low' | 'medium' | 'high'; expected: string | undefined }> = [
      { effort: 'low', expected: 'low' },
      { effort: 'medium', expected: 'high' },
      { effort: 'high', expected: 'high' },
      { effort: 'none', expected: undefined },
      { effort: undefined, expected: 'high' },
    ];
    for (const { effort, expected } of cases) {
      const capture: CapturedParams = {};
      const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient([{ candidates: [{ finishReason: 'STOP' }] }], capture) });
      await collect(
        adapter.streamChat(
          { ...baseRequest, model: 'gemini-3-pro', ...(effort && { outputConfig: { reasoningEffort: effort } }) },
          FIXTURE_KEY,
          new AbortController().signal,
        ),
      );
      const config = capture.params?.config ?? {};
      if (expected === undefined) {
        expect('thinkingLevel' in config).toBe(false);
      } else {
        expect(config.thinkingLevel).toBe(expected);
      }
    }
  });

  it('normalisation pilotée par le descripteur curaté gemini-3-pro : temperature retirée (chunk normalization_adjustments en tête, jamais silencieux)', async () => {
    const capture: CapturedParams = {};
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient([{ candidates: [{ finishReason: 'STOP' }] }], capture) });
    const chunks = await collect(
      adapter.streamChat(
        { ...baseRequest, model: 'gemini-3-pro', outputConfig: { temperature: 0.5, reasoningEffort: 'high' } },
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
    const config = capture.params?.config ?? {};
    expect('temperature' in config).toBe(false);
    expect(config.thinkingLevel).toBe('high');
  });

  it('règle conservatrice : modèle non curaté (gemini-x, provenance inferred) = pass-through, aucun ajustement', async () => {
    const capture: CapturedParams = {};
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient([{ candidates: [{ finishReason: 'STOP' }] }], capture) });
    const chunks = await collect(
      adapter.streamChat(
        { ...baseRequest, model: 'gemini-x', outputConfig: { temperature: 0.5, reasoningEffort: 'high' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    expect(chunks[0].type).toBe('done');
    const config = capture.params?.config ?? {};
    expect(config.temperature).toBe(0.5);
  });

  it('context caching : mode NATIF (caches.create -> config.cachedContent) vs repli ÉMULÉ (aucun champ) — modes distincts', async () => {
    const req: UnifiedChatRequest = {
      ...baseRequest,
      model: 'gemini-3-pro',
      systemPrompt: 'Tu es un robot.',
      outputConfig: { enablePromptCaching: true },
    };

    // Natif : le client expose caches.create -> cachedContent renseigné.
    const nativeCapture: CapturedParams = {};
    let cacheParams: unknown;
    const nativeAdapter = new GeminiProviderAdapter({
      createClient: () =>
        fakeClientWithCaches([{ candidates: [{ finishReason: 'STOP' }] }], nativeCapture, {
          create: async (p) => {
            cacheParams = p;
            return { name: 'cachedContents/abc123' };
          },
        }),
    });
    await collect(nativeAdapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));
    expect(nativeCapture.params?.config?.cachedContent).toBe('cachedContents/abc123');
    expect(cacheParams).toMatchObject({ model: 'gemini-3-pro', config: { systemInstruction: 'Tu es un robot.' } });

    // Repli émulé : pas d'API caches côté client -> aucun cachedContent (comportement actuel).
    const emulatedCapture: CapturedParams = {};
    const emulatedAdapter = new GeminiProviderAdapter({
      createClient: () => fakeClient([{ candidates: [{ finishReason: 'STOP' }] }], emulatedCapture),
    });
    await collect(emulatedAdapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));
    expect(emulatedCapture.params?.config?.cachedContent).toBeUndefined();
  });

  it('golden multimodal via contentParts : image base64 -> inlineData, pdf url -> fileData, audio base64 -> inlineData (natif Gemini)', async () => {
    const capture: CapturedParams = {};
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient([{ candidates: [{ finishReason: 'STOP' }] }], capture) });
    await collect(
      adapter.streamChat(
        {
          ...baseRequest,
          model: 'gemini-3-flash',
          messages: [
            {
              role: 'user',
              content: 'Décris ceci',
              contentParts: [
                { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'aW1hZ2U=' } },
                { type: 'pdf', source: { type: 'url', mediaType: 'application/pdf', url: 'https://example.com/doc.pdf' } },
                { type: 'audio', source: { type: 'base64', mediaType: 'audio/wav', data: 'YXVkaW8=' } },
              ],
            },
          ],
        },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    expect(capture.params?.contents).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'Décris ceci' },
          { inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } },
          { fileData: { fileUri: 'https://example.com/doc.pdf', mimeType: 'application/pdf' } },
          { inlineData: { mimeType: 'audio/wav', data: 'YXVkaW8=' } },
        ],
      },
    ]);
  });

  it('rétrocompat contrat : un payload legacy sans contentParts/blocks reste valide et inchangé', async () => {
    const legacy = UnifiedChatRequestSchema.parse({
      provider: 'gemini',
      model: 'gemini-x',
      stream: true,
      messages: [{ role: 'user', content: 'Salut' }],
    });
    expect(legacy.messages[0].contentParts).toBeUndefined();

    const capture: CapturedParams = {};
    const adapter = new GeminiProviderAdapter({ createClient: () => fakeClient(GOLDEN_STREAM_CHUNKS, capture) });
    const chunks = await collect(adapter.streamChat(legacy, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
    expect(capture.params?.contents).toEqual([{ role: 'user', parts: [{ text: 'Salut' }] }]);
  });
});
