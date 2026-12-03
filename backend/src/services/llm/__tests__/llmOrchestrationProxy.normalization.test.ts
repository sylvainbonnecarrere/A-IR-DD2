/**
 * Tests US-J9-04 du proxy : remontée des ajustements de normalisation dans le
 * flux SSE (chunk `normalization_adjustments`, jamais de secret) + métadonnée
 * `normalizationAdjustments` en mode `stream:false` + log sans secret.
 * Clés factices uniquement.
 */
import { describe, expect, it, afterEach } from '@jest/globals';

import { createLLMOrchestrationProxy } from '../llmOrchestrationProxy';
import { llmProviderRegistry, LLMProviderRegistryImpl } from '../llmProviderRegistry';
import { logger } from '../../logger';
import type { ILLMProviderAdapter } from '../../../domain/llm/llmProviderRegistry.types';
import { UnifiedChatRequestSchema, type UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import type { CredentialVaultService } from '../../../domain/llm/credentials.contract';
import { LegacyModelAlias } from '../../../models/LegacyModelAlias.model';

const FIXTURE_KEY = `sk-test-${'d'.repeat(24)}`;

const baseRequest: UnifiedChatRequest = {
  provider: 'anthropic',
  model: 'claude-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

function makeVault(apiKey: string | null): CredentialVaultService {
  return {
    getApiKey: jest.fn(async () => apiKey),
    setCredential: jest.fn(),
    deleteCredential: jest.fn(),
    testCredential: jest.fn(),
    listStatus: jest.fn(),
  };
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

const ADJUSTMENTS = [
  { field: 'outputConfig.temperature', rule: 'temperature-vs-reasoning', reason: 'temperature retirée (raison)', previousValue: 0.8 },
];

describe('LLMOrchestrationProxy — remontée des ajustements US-J9-04', () => {
  let loggerSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    loggerSpy = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    loggerSpy.mockRestore();
  });

  it('stream() : le chunk `normalization_adjustments` de l’adapter est remonté tel quel dans le flux SSE', async () => {
    const adapter: ILLMProviderAdapter = {
      provider: 'anthropic',
      capabilities: ['chat', 'stream'],
      streamChat: async function* (): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'normalization_adjustments', model: 'claude-x', adjustments: ADJUSTMENTS };
        yield { type: 'delta', text: 'Bonjour' };
        yield { type: 'done', finishReason: 'stop' };
      },
      validateKey: async () => ({ valid: true }),
    };
    const proxy = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(FIXTURE_KEY),
    });

    const chunks = await collect(proxy.stream('user-1', baseRequest, new AbortController().signal));

    expect(chunks.map((c) => c.type)).toEqual(['normalization_adjustments', 'delta', 'done']);
    expect(chunks[0]).toEqual({ type: 'normalization_adjustments', model: 'claude-x', adjustments: ADJUSTMENTS });
  });

  it('stream() : log sans secret (champs + règles uniquement, jamais les valeurs ni la clé)', async () => {
    const adapter: ILLMProviderAdapter = {
      provider: 'anthropic',
      capabilities: ['chat', 'stream'],
      streamChat: async function* (): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'normalization_adjustments', model: 'claude-x', adjustments: ADJUSTMENTS };
        yield { type: 'done', finishReason: 'stop' };
      },
      validateKey: async () => ({ valid: true }),
    };
    const proxy = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(FIXTURE_KEY),
    });
    const reqWithRun = UnifiedChatRequestSchema.parse({ ...baseRequest, runId: 'run-42' });

    await collect(proxy.stream('user-1', reqWithRun, new AbortController().signal));

    const logCall = loggerSpy.mock.calls.find((call: unknown[]) => String(call[0]).includes('normalisation'));
    expect(logCall).toBeDefined();
    const payload = JSON.stringify(logCall![1]);
    expect(payload).toContain('outputConfig.temperature');
    expect(payload).toContain('run-42');
    expect(payload).not.toContain('0.8');
    expect(payload).not.toContain(FIXTURE_KEY);
  });

  it('complete() (stream:false) : les ajustements sont remontés dans la métadonnée `normalizationAdjustments`', async () => {
    const adapter: ILLMProviderAdapter = {
      provider: 'anthropic',
      capabilities: ['chat', 'stream'],
      streamChat: async function* (): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'normalization_adjustments', model: 'claude-x', adjustments: ADJUSTMENTS };
        yield { type: 'delta', text: 'Bonjour' };
        yield { type: 'done', finishReason: 'stop' };
      },
      validateKey: async () => ({ valid: true }),
    };
    const proxy = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(FIXTURE_KEY),
    });

    const response = await proxy.complete('user-1', { ...baseRequest, stream: false }, new AbortController().signal);

    expect(response.text).toBe('Bonjour');
    expect(response.normalizationAdjustments).toEqual(ADJUSTMENTS);
  });

  it('complete() sans ajustement : `normalizationAdjustments` absent (rétrocompatible)', async () => {
    const adapter: ILLMProviderAdapter = {
      provider: 'anthropic',
      capabilities: ['chat', 'stream'],
      streamChat: async function* (): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'delta', text: 'Bonjour' };
        yield { type: 'done', finishReason: 'stop' };
      },
      validateKey: async () => ({ valid: true }),
    };
    const proxy = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(FIXTURE_KEY),
    });

    const response = await proxy.complete('user-1', { ...baseRequest, stream: false }, new AbortController().signal);

    expect('normalizationAdjustments' in response).toBe(false);
  });

  it('bout en bout via le registre réel (grok + gpt-5 legacy) : 1er chunk SSE = ajustements, body provider sans temperature', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder();
            controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Ok"},"finish_reason":"stop"}]}\n\n'));
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
    );
    try {
      const proxy = createLLMOrchestrationProxy({ registry: llmProviderRegistry, vault: makeVault(FIXTURE_KEY) });
      const legacy = UnifiedChatRequestSchema.parse({
        provider: 'grok',
        model: 'gpt-5',
        stream: true,
        messages: [{ role: 'user', content: 'Salut' }],
        outputConfig: { temperature: 0.8, reasoningEffort: 'high' },
      });

      const chunks = await collect(proxy.stream('user-1', legacy, new AbortController().signal));

      expect(chunks[0].type).toBe('normalization_adjustments');
      const first = chunks[0] as Extract<UnifiedStreamChunk, { type: 'normalization_adjustments' }>;
      expect(first.adjustments).toEqual([expect.objectContaining({ field: 'outputConfig.temperature', previousValue: 0.8 })]);
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      expect(body.temperature).toBeUndefined();
    } finally {
      fetchMock.mockRestore();
    }
  });
});

describe('LLMOrchestrationProxy — US-J9-05 : résolution legacyAliases avant l\u2019appel adapter (insight-13 §2)', () => {
  // LegacyModelAlias importé en ESM en tête de fichier (ratchet R2 : 0 warning no-require-imports)

  function aliasAdapter(capture: { model?: string }): ILLMProviderAdapter {
    return {
      provider: 'openai',
      capabilities: ['chat', 'stream'],
      streamChat: async function* (req: UnifiedChatRequest): AsyncIterable<UnifiedStreamChunk> {
        capture.model = req.model;
        yield { type: 'delta', text: 'ok' };
        yield { type: 'done', finishReason: 'stop' };
      },
      validateKey: async () => ({ valid: true }),
    };
  }

  it('alias résolu (injecté) : req.model réécrit + 1er chunk normalization_adjustments (règle legacy-alias-resolved), jamais silencieux', async () => {
    const capture: { model?: string } = {};
    const proxy = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([aliasAdapter(capture)]),
      vault: makeVault(FIXTURE_KEY),
      resolveModelAlias: async (_provider, model) => (model === 'gpt-4o' ? 'gpt-5' : undefined),
    });

    const chunks = await collect(
      proxy.stream('user-1', { ...baseRequest, provider: 'openai', model: 'gpt-4o' }, new AbortController().signal),
    );

    expect(chunks[0]).toEqual({
      type: 'normalization_adjustments',
      model: 'gpt-5',
      adjustments: [
        expect.objectContaining({ field: 'model', rule: 'legacy-alias-resolved', previousValue: 'gpt-4o', newValue: 'gpt-5' }),
      ],
    });
    expect(capture.model).toBe('gpt-5');
    expect(chunks.map((c) => c.type)).toEqual(['normalization_adjustments', 'delta', 'done']);
  });

  it('alias inconnu : aucun ajustement, modèle transmis tel quel', async () => {
    const capture: { model?: string } = {};
    const proxy = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([aliasAdapter(capture)]),
      vault: makeVault(FIXTURE_KEY),
      resolveModelAlias: async () => undefined,
    });

    const chunks = await collect(proxy.stream('user-1', { ...baseRequest, provider: 'openai', model: 'gpt-5' }, new AbortController().signal));
    expect(chunks.map((c) => c.type)).toEqual(['delta', 'done']);
    expect(capture.model).toBe('gpt-5');
  });

  it('résolveur par défaut (Mongo legacyAliases) : gpt-4o → gpt-5 scopé provider openai ; alias d\u2019un autre provider ignoré', async () => {
    await LegacyModelAlias.deleteMany({ alias: { $in: ['gpt-4o', 'claude-3-5-sonnet', 'other-provider-alias'] } });
    await LegacyModelAlias.create([
      { alias: 'gpt-4o', targetModelId: 'gpt-5', providerId: 'openai', source: 'seed' },
      { alias: 'claude-3-5-sonnet', targetModelId: 'claude-sonnet-5-5', providerId: 'anthropic', source: 'seed' },
      { alias: 'other-provider-alias', targetModelId: 'gpt-5', providerId: 'anthropic', source: 'manual' },
    ]);

    const capture: { model?: string } = {};
    const proxy = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([aliasAdapter(capture)]),
      vault: makeVault(FIXTURE_KEY),
    });

    const chunks = await collect(
      proxy.stream('user-1', { ...baseRequest, provider: 'openai', model: 'gpt-4o' }, new AbortController().signal),
    );
    expect(chunks[0]).toEqual(
      expect.objectContaining({
        type: 'normalization_adjustments',
        adjustments: [expect.objectContaining({ rule: 'legacy-alias-resolved', newValue: 'gpt-5' })],
      }),
    );
    expect(capture.model).toBe('gpt-5');

    // Alias déclaré pour un autre provider : non résolu pour openai.
    const capture2: { model?: string } = {};
    const proxy2 = createLLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([aliasAdapter(capture2)]),
      vault: makeVault(FIXTURE_KEY),
    });
    const chunks2 = await collect(
      proxy2.stream('user-1', { ...baseRequest, provider: 'openai', model: 'other-provider-alias' }, new AbortController().signal),
    );
    expect(chunks2.map((c) => c.type)).toEqual(['delta', 'done']);
    expect(capture2.model).toBe('other-provider-alias');

    await LegacyModelAlias.deleteMany({ alias: { $in: ['gpt-4o', 'claude-3-5-sonnet', 'other-provider-alias'] } });
  });
});
