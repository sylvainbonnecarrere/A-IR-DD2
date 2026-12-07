/**
 * US-J9-16 — tests de l'enforcement hard des plafonds par instance côté proxy
 * (décision Q3 = hard) : `maxTokens` (clampé à `limits.maxOutputTokens` du
 * descripteur) et `maxCostUsd` (coût = compteurs enregistrés × pricing du
 * descripteur, calculé serveur uniquement, jamais persisté).
 *
 * Chunk d'erreur dédié `{ type: 'error', code: 'budget_exceeded' }` + statut de
 * run `done/budget_exceeded`. Sans plafond (ou sans pricing) → flux inchangé ;
 * un run sans coût n'est jamais bloqué (sauf maxTokens).
 *
 * Tests SANS Mongo : les trois dépendances du plafond (`resolveInstanceBudget`,
 * `sumRecordedUsage`, `resolveDescriptor`) sont injectées. Clés factices uniquement.
 */
import { describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';

// Suite volontairement SANS Mongo : `recordUsage` reste fire-and-forget — sans
// connexion, on désactive le buffering Mongoose pour que ses écritures échouent
// vite (attrapées + warn) au lieu de bloquer le flux.
mongoose.set('bufferCommands', false);

import {
  LLMOrchestrationProxy,
  estimateCostUsd,
  effectiveOutputTokenCap,
  type AgentInstanceBudget,
  type RecordedUsageTotals,
} from '../llmOrchestrationProxy';
import { LLMProviderRegistryImpl } from '../llmProviderRegistry';
import { STREAM_ERROR_CODE_BUDGET_EXCEEDED } from '../../../domain/llm/unifiedStream.types';
import type { ILLMProviderAdapter } from '../../../domain/llm/llmProviderRegistry.types';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import type { ModelDescriptor } from '../../../domain/llm/modelDescriptor';
import type { CredentialVaultService } from '../../../domain/llm/credentials.contract';

const FIXTURE_KEY = `sk-ant-${'c'.repeat(24)}`;
const INSTANCE_ID = '665f1f1f1f1f1f1f1f1f1f1f';

const baseRequest: UnifiedChatRequest = {
  provider: 'anthropic',
  model: 'claude-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
  agentInstanceId: INSTANCE_ID,
};

function makeVault(): CredentialVaultService {
  return {
    getApiKey: jest.fn(async () => FIXTURE_KEY),
    setCredential: jest.fn(),
    deleteCredential: jest.fn(),
    testCredential: jest.fn(),
    listStatus: jest.fn(),
  };
}

function makeDescriptor(overrides: Partial<ModelDescriptor> = {}): ModelDescriptor {
  return {
    id: 'claude-x',
    providerId: 'anthropic',
    displayName: 'Claude X',
    family: 'claude',
    status: 'active',
    limits: { contextWindow: 200_000, maxOutputTokens: 4_096 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: false,
      vision: false,
      audio: false,
      reasoning: false,
      promptCaching: false,
      imageGeneration: false,
      imageModification: false,
      videoGeneration: false,
      mapsGrounding: false,
      webSearchGrounding: false,
      webFetch: false,
      webSearchTool: false,
      voiceInput: false,
    },
    supportedParameters: [],
    pricing: { inputPerMillion: 3, outputPerMillion: 15, currency: 'USD' },
    provenance: 'curated',
    ...overrides,
  };
}

function makeAdapter(chunks: UnifiedStreamChunk[] | ((signal: AbortSignal) => AsyncIterable<UnifiedStreamChunk>)): {
  adapter: ILLMProviderAdapter;
  streamChatSpy: ReturnType<typeof jest.fn>;
} {
  const streamChatSpy = jest.fn(async function* (_req: UnifiedChatRequest, _key: string, signal: AbortSignal) {
    if (typeof chunks === 'function') {
      yield* chunks(signal);
      return;
    }
    for (const chunk of chunks) yield chunk;
  });
  const adapter: ILLMProviderAdapter = {
    provider: 'anthropic',
    capabilities: ['chat', 'stream'],
    streamChat: streamChatSpy as unknown as ILLMProviderAdapter['streamChat'],
    validateKey: async () => ({ valid: true }),
  };
  return { adapter, streamChatSpy };
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

function makeProxy(deps: {
  adapter: ILLMProviderAdapter;
  budget?: AgentInstanceBudget;
  recorded?: RecordedUsageTotals;
  descriptor?: ModelDescriptor;
}): LLMOrchestrationProxy {
  return new LLMOrchestrationProxy({
    registry: new LLMProviderRegistryImpl([deps.adapter]),
    vault: makeVault(),
    resolveInstanceBudget: jest.fn(async () => deps.budget),
    sumRecordedUsage: jest.fn(async () => deps.recorded ?? { tokensIn: 0, tokensOut: 0 }),
    resolveDescriptor: jest.fn(() => deps.descriptor),
  });
}

describe('US-J9-16 — fonctions pures de plafond', () => {
  it('estimateCostUsd : pricing par million de tokens, undefined sans grille (jamais de blocage sans coût)', () => {
    expect(estimateCostUsd({ inputPerMillion: 3, outputPerMillion: 15, currency: 'USD' }, 1_000_000, 1_000_000)).toBeCloseTo(18);
    expect(estimateCostUsd(undefined, 1000, 1000)).toBeUndefined();
    expect(estimateCostUsd({ inputPerMillion: 0, outputPerMillion: 0, currency: 'USD' }, 1000, 1000)).toBeUndefined();
  });

  it('effectiveOutputTokenCap : min(maxTokens instance, limits.maxOutputTokens descripteur)', () => {
    const descriptor = makeDescriptor();
    expect(effectiveOutputTokenCap({ maxTokens: 100 }, descriptor)).toBe(100);
    expect(effectiveOutputTokenCap({ maxTokens: 10_000 }, descriptor)).toBe(4_096);
    expect(effectiveOutputTokenCap(undefined, descriptor)).toBe(4_096);
    expect(effectiveOutputTokenCap(undefined, undefined)).toBeUndefined();
  });
});

describe('US-J9-16 — enforcement hard côté proxy (stream)', () => {
  it('maxTokens=100 dépassé en sortie → run stoppé proprement : chunk error dédié + done/budget_exceeded, flux amont aborté', async () => {
    let adapterSignal: AbortSignal | undefined;
    const { adapter } = makeAdapter(async function* (signal) {
      adapterSignal = signal;
      yield { type: 'delta', text: 'réponse partielle' };
      yield { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 10, tokensOut: 150 };
      yield { type: 'done', finishReason: 'stop' };
    });
    const proxy = makeProxy({ adapter, budget: { maxTokens: 100 }, descriptor: makeDescriptor() });

    const chunks = await collect(proxy.stream('user-1', baseRequest, new AbortController().signal));

    expect(chunks.map((c) => c.type)).toEqual(['delta', 'usage', 'error', 'done']);
    const errorChunk = chunks[2];
    expect(errorChunk).toMatchObject({ type: 'error', code: STREAM_ERROR_CODE_BUDGET_EXCEEDED, retryable: false });
    expect(errorChunk.type === 'error' && errorChunk.message).toContain('100');
    expect(chunks[3]).toEqual({ type: 'done', finishReason: 'budget_exceeded' });
    expect(adapterSignal?.aborted).toBe(true);
  });

  it('maxTokens clampé à limits.maxOutputTokens du descripteur + requête clampée avant l\u2019appel adapter', async () => {
    const { adapter, streamChatSpy } = makeAdapter([
      { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 1, tokensOut: 60 },
      { type: 'done', finishReason: 'stop' },
    ]);
    const descriptor = makeDescriptor();
    descriptor.limits.maxOutputTokens = 50;
    const proxy = makeProxy({ adapter, budget: { maxTokens: 10_000 }, descriptor });

    const chunks = await collect(
      proxy.stream('user-1', { ...baseRequest, outputConfig: { maxTokens: 500 } }, new AbortController().signal),
    );

    // cap effectif = 50 (descripteur) < 10 000 (instance) ; 60 > 50 → stoppé
    expect(chunks.map((c) => c.type)).toEqual(['usage', 'error', 'done']);
    expect(chunks[1]).toMatchObject({ code: STREAM_ERROR_CODE_BUDGET_EXCEEDED });
    expect(chunks[2]).toEqual({ type: 'done', finishReason: 'budget_exceeded' });
    // la requête envoyée au provider a été clampée à 50
    const reqArg = streamChatSpy.mock.calls[0][0] as UnifiedChatRequest;
    expect(reqArg.outputConfig?.maxTokens).toBe(50);
  });

  it('maxCostUsd déjà atteint avant l\u2019appel (usages enregistrés × pricing) → arrêt immédiat sans appel provider', async () => {
    const { adapter, streamChatSpy } = makeAdapter([{ type: 'done', finishReason: 'stop' }]);
    // 1M tokens in × 3 USD + 1M out × 15 USD = 18 USD > plafond 10 USD
    const proxy = makeProxy({
      adapter,
      budget: { maxCostUsd: 10 },
      recorded: { tokensIn: 1_000_000, tokensOut: 1_000_000 },
      descriptor: makeDescriptor(),
    });

    const chunks = await collect(proxy.stream('user-1', baseRequest, new AbortController().signal));

    expect(chunks).toEqual([
      {
        type: 'error',
        code: STREAM_ERROR_CODE_BUDGET_EXCEEDED,
        message: expect.stringContaining('10 USD') as unknown as string,
        retryable: false,
      },
      { type: 'done', finishReason: 'budget_exceeded' },
    ]);
    expect(streamChatSpy).not.toHaveBeenCalled();
  });

  it('maxCostUsd dépassé à l\u2019usage courant (enregistré + run) → chunk dédié puis done/budget_exceeded', async () => {
    const { adapter } = makeAdapter([
      { type: 'delta', text: 'début' },
      { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 500_000, tokensOut: 500_000 },
      { type: 'done', finishReason: 'stop' },
    ]);
    // déjà dépensé : 1M×3 + 0×15 = 3 USD ; run : 0,5M×3 + 0,5M×15 = 9 USD → total 12 > 10
    const proxy = makeProxy({
      adapter,
      budget: { maxCostUsd: 10 },
      recorded: { tokensIn: 1_000_000, tokensOut: 0 },
      descriptor: makeDescriptor(),
    });

    const chunks = await collect(proxy.stream('user-1', baseRequest, new AbortController().signal));

    expect(chunks.map((c) => c.type)).toEqual(['delta', 'usage', 'error', 'done']);
    expect(chunks[2]).toMatchObject({ code: STREAM_ERROR_CODE_BUDGET_EXCEEDED, retryable: false });
    expect(chunks[3]).toEqual({ type: 'done', finishReason: 'budget_exceeded' });
  });

  it('sous le plafond → flux inchangé (delta, usage, done/stop), aucun chunk budget_exceeded', async () => {
    const { adapter } = makeAdapter([
      { type: 'delta', text: 'Bonjour' },
      { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 10, tokensOut: 5 },
      { type: 'done', finishReason: 'stop' },
    ]);
    const proxy = makeProxy({
      adapter,
      budget: { maxCostUsd: 100, maxTokens: 1_000 },
      recorded: { tokensIn: 0, tokensOut: 0 },
      descriptor: makeDescriptor(),
    });

    const chunks = await collect(proxy.stream('user-1', baseRequest, new AbortController().signal));

    expect(chunks.map((c) => c.type)).toEqual(['delta', 'usage', 'done']);
    expect(chunks[2]).toEqual({ type: 'done', finishReason: 'stop' });
  });

  it('sans pricing descripteur (ex. modèle local/inferred) → contrôle de coût sauté, run jamais bloqué (sauf maxTokens)', async () => {
    const descriptor = makeDescriptor();
    descriptor.pricing = undefined;
    // limite de tokens relevée pour isoler le contrôle de coût : 9M < 100M → aucun arrêt de tokens
    descriptor.limits.maxOutputTokens = 100_000_000;
    const { adapter } = makeAdapter([
      { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 9_000_000, tokensOut: 9_000_000 },
      { type: 'done', finishReason: 'stop' },
    ]);
    const proxy = makeProxy({
      adapter,
      budget: { maxCostUsd: 0.01 },
      recorded: { tokensIn: 9_000_000, tokensOut: 9_000_000 },
      descriptor,
    });

    const chunks = await collect(proxy.stream('user-1', baseRequest, new AbortController().signal));

    expect(chunks.map((c) => c.type)).toEqual(['usage', 'done']);
    expect(chunks[1]).toEqual({ type: 'done', finishReason: 'stop' });
  });

  it('sans agentInstanceId (ou id invalide) → aucun plafond lu, flux inchangé', async () => {
    const { adapter } = makeAdapter([
      { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 10, tokensOut: 5 },
      { type: 'done', finishReason: 'stop' },
    ]);
    const resolveInstanceBudget = jest.fn(async () => ({ maxTokens: 1, maxCostUsd: 0.001 }) as AgentInstanceBudget);
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(),
      resolveInstanceBudget,
      resolveDescriptor: () => makeDescriptor(),
    });

    const chunks = await collect(
      proxy.stream('user-1', { ...baseRequest, agentInstanceId: 'pas-un-objectid!!' }, new AbortController().signal),
    );
    expect(chunks.map((c) => c.type)).toEqual(['usage', 'done']);
    expect(resolveInstanceBudget).not.toHaveBeenCalled();

    const chunks2 = await collect(
      proxy.stream(
        'user-1',
        { provider: 'anthropic', model: 'claude-x', messages: [{ role: 'user', content: 'hi' }] },
        new AbortController().signal,
      ),
    );
    expect(chunks2.map((c) => c.type)).toEqual(['usage', 'done']);
    expect(resolveInstanceBudget).not.toHaveBeenCalled();
  });

  it('complete() (stream:false) propage le statut de run budget_exceeded', async () => {
    const { adapter } = makeAdapter([
      { type: 'delta', text: 'partiel' },
      { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 10, tokensOut: 150 },
      { type: 'done', finishReason: 'stop' },
    ]);
    const proxy = makeProxy({ adapter, budget: { maxTokens: 100 }, descriptor: makeDescriptor() });

    const response = await proxy.complete('user-1', { ...baseRequest, stream: false }, new AbortController().signal);

    expect(response.finishReason).toBe('budget_exceeded');
    expect(response.text).toBe('partiel');
  });
});
