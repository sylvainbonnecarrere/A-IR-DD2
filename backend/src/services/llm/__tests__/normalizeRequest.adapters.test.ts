/**
 * Tests US-J9-04 : `normalizeRequest` dans chaque adapter (normalisation jamais
 * silencieuse) sur configs legacy incohérentes + 0 régression golden (modèle
 * inconnu `provenance: 'inferred'` → aucun ajustement, payload inchangé).
 *
 * Preuve d'acceptation : config legacy `temperature: 0.8 + reasoningEffort: 'high'`
 * sur gpt-5 → payload provider valide (sans temperature) ET ajustement remonté
 * en premier chunk `normalization_adjustments`.
 */
import { describe, expect, it, afterEach } from '@jest/globals';

import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import { UnifiedChatRequestSchema } from '../../../domain/llm/unifiedChat.types';
import { llmProviderRegistry, LLMProviderRegistryImpl } from '../llmProviderRegistry';
import { createAnthropicProviderAdapter } from '../adapters/anthropic.adapter';
import { createGrokProviderAdapter } from '../adapters/grok.adapter';
import { createOpenAIProviderAdapter, type OpenAISdkClientLike } from '../adapters/openai.adapter';
import { createGeminiProviderAdapter, type GeminiClientLike } from '../adapters/gemini.adapter';
import { resolveModelDescriptor } from '../../../domain/llm/modelRegistry.curated';
import { normalizeUnifiedRequest } from '../../../domain/llm/normalization.contract';

const FIXTURE_KEY = `sk-test-${'c'.repeat(24)}`;

const legacyGpt5Request = (overrides: Partial<UnifiedChatRequest> = {}): UnifiedChatRequest =>
  UnifiedChatRequestSchema.parse({
    provider: 'grok',
    model: 'gpt-5',
    stream: true,
    messages: [{ role: 'user', content: 'Salut' }],
    outputConfig: { temperature: 0.8, reasoningEffort: 'high' },
    ...overrides,
  });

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

const OPENAI_SSE = [
  'data: {"choices":[{"delta":{"content":"Ok"}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2}}\n\n',
  'data: [DONE]\n\n',
];

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

describe('US-J9-04 — normalizeRequest exposé par chaque adapter du registre', () => {
  it('les 11 providers enregistrés (US-J9-20 : + bedrock) implémentent normalizeRequest', () => {
    const providers = (llmProviderRegistry as LLMProviderRegistryImpl).list();
    expect(providers.length).toBe(11);
    for (const provider of providers) {
      const adapter = llmProviderRegistry.get(provider);
      expect(adapter).toBeDefined();
      expect(typeof adapter!.normalizeRequest).toBe('function');
    }
  });

  it('normalizeRequest délègue aux règles du descripteur (pas de règle en dur)', () => {
    const adapter = createGrokProviderAdapter();
    const descriptor = resolveModelDescriptor('grok', 'gpt-5');
    const req = legacyGpt5Request();
    const direct = normalizeUnifiedRequest(descriptor, req);
    const viaAdapter = adapter.normalizeRequest!(req, descriptor);
    expect(viaAdapter).toEqual(direct);
    expect(viaAdapter.adjustments.map((a) => a.field)).toEqual(['outputConfig.temperature']);
    expect(viaAdapter.request.outputConfig?.temperature).toBeUndefined();
  });
});

describe('US-J9-04 — passe requête avant appel HTTP (adapters fetch)', () => {
  let fetchMock: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('Anthropic + claude-sonnet-5-5 legacy (thinkingBudgetTokens + temperature) → 1er chunk ajustements, body sans temperature', async () => {
    fetchMock.mockResolvedValue(
      sseStreamResponse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":5,"output_tokens":1}}}\n\n',
        'data: {"type":"message_stop"}\n\n',
      ]),
    );
    const adapter = createAnthropicProviderAdapter();
    const req: UnifiedChatRequest = UnifiedChatRequestSchema.parse({
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      stream: true,
      messages: [{ role: 'user', content: 'Salut' }],
      outputConfig: { temperature: 0.8, thinkingBudgetTokens: 8_192 },
    });

    const chunks = await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(chunks[0].type).toBe('normalization_adjustments');
    const first = chunks[0] as Extract<UnifiedStreamChunk, { type: 'normalization_adjustments' }>;
    expect(first.model).toBe('claude-sonnet-5-5');
    expect(first.adjustments.map((a) => a.field)).toEqual(['outputConfig.temperature']);
    expect(first.adjustments[0].previousValue).toBe(0.8);

    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.temperature).toBeUndefined();
    expect(body.model).toBe('claude-sonnet-5-5');
  });

  it('Grok (OpenAI-compatible) + gpt-5 legacy (temperature 0.8 + reasoningEffort high) → body valide sans temperature + ajustement remonté', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(OPENAI_SSE));
    const adapter = createGrokProviderAdapter();

    const chunks = await collect(adapter.streamChat(legacyGpt5Request(), FIXTURE_KEY, new AbortController().signal));

    expect(chunks[0]).toMatchObject({
      type: 'normalization_adjustments',
      model: 'gpt-5',
      adjustments: [expect.objectContaining({ field: 'outputConfig.temperature', previousValue: 0.8 })],
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.temperature).toBeUndefined();
    expect(body.model).toBe('gpt-5');
    expect(chunks.some((c) => c.type === 'delta' && c.text === 'Ok')).toBe(true);
  });

  it('0 régression golden : modèle inconnu (profil inferred) → aucun ajustement, body inchangé (temperature conservée)', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(OPENAI_SSE));
    const adapter = createGrokProviderAdapter();
    const req: UnifiedChatRequest = UnifiedChatRequestSchema.parse({
      provider: 'grok',
      model: 'grok-x',
      stream: true,
      messages: [{ role: 'user', content: 'Salut' }],
      outputConfig: { temperature: 0.8 },
    });

    const chunks = await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(chunks.some((c) => c.type === 'normalization_adjustments')).toBe(false);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.temperature).toBe(0.8);
  });
});

describe('US-J9-04 — passe requête avant appel SDK (OpenAI / Gemini)', () => {
  it('OpenAI (SDK) + gpt-5 legacy → body passé au SDK sans temperature + chunk ajustements en tête', async () => {
    const createdBodies: Record<string, unknown>[] = [];
    const fakeClient: OpenAISdkClientLike = {
      chat: {
        completions: {
          create: jest.fn(async (body: Record<string, unknown>) => {
            createdBodies.push(body);
            async function* gen(): AsyncGenerator<Record<string, unknown>> {
              yield { choices: [{ delta: { content: 'Ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2 } };
            }
            return gen();
          }),
        },
      },
      models: { list: jest.fn(async () => ({})) },
    };
    const adapter = createOpenAIProviderAdapter({ createClient: () => fakeClient });
    const req = legacyGpt5Request({ provider: 'openai' });

    const chunks = await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(chunks[0].type).toBe('normalization_adjustments');
    expect(createdBodies[0].temperature).toBeUndefined();
    expect(createdBodies[0].model).toBe('gpt-5');
  });

  it('Gemini : aucun modèle curaté → profil inferred → aucun ajustement (règle conservatrice), normalizeRequest disponible', async () => {
    const fakeClient: GeminiClientLike = {
      models: {
        generateContentStream: jest.fn(async () => {
          async function* gen(): AsyncGenerator<Record<string, unknown>> {
            yield { candidates: [{ content: { parts: [{ text: 'Ok' }] }, finishReason: 'STOP' }] };
          }
          return gen();
        }),
        list: jest.fn(async () => ({})),
      },
    };
    const adapter = createGeminiProviderAdapter({ createClient: () => fakeClient });
    const req: UnifiedChatRequest = UnifiedChatRequestSchema.parse({
      provider: 'gemini',
      model: 'gemini-3-x',
      stream: true,
      messages: [{ role: 'user', content: 'Salut' }],
      outputConfig: { temperature: 0.8 },
    });

    const chunks = await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));
    expect(chunks.some((c) => c.type === 'normalization_adjustments')).toBe(false);

    // normalizeRequest fonctionne quand on lui passe explicitement un descripteur curaté.
    const curated = resolveModelDescriptor('openai', 'gpt-5');
    const legacy = legacyGpt5Request({ provider: 'gemini' });
    const { adjustments } = adapter.normalizeRequest!(legacy, curated);
    expect(adjustments.map((a) => a.field)).toEqual(['outputConfig.temperature']);
  });
});
