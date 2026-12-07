/**
 * Tests du LLMOrchestrationProxy (J8-SEC / US-SEC-03) : résolution via le registre,
 * injection de la clé via le vault (jamais stockée), mapping des erreurs amont vers
 * les codes stables, enregistrement de l'usage (audit + métriques), mode `stream:false`.
 * Adapters/vault factices ; clés factices uniquement.
 */
import mongoose from 'mongoose';

import { LLMOrchestrationProxy, mapUpstreamError, type UsageAuditPort } from '../llmOrchestrationProxy';
import { LLMProviderRegistryImpl } from '../llmProviderRegistry';
import { UpstreamHttpError } from '../adapters/upstreamHttpError';
import { LLMProxyErrorCode, LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import type { ILLMProviderAdapter } from '../../../domain/llm/llmProviderRegistry.types';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import type { CredentialVaultService } from '../../../domain/llm/credentials.contract';
import { AgentInstance } from '../../../models/AgentInstance.model';
import { LLMConfig } from '../../../models/LLMConfig.model';
import { LlmUsageMetric } from '../../../models/LlmUsageMetric.model';

const FIXTURE_KEY = `sk-ant-${'b'.repeat(24)}`;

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

function makeAdapter(overrides: Partial<ILLMProviderAdapter> = {}): ILLMProviderAdapter {
  return {
    provider: 'anthropic',
    capabilities: ['chat', 'stream'],
    streamChat: async function* (): AsyncIterable<UnifiedStreamChunk> {
      yield { type: 'delta', text: 'Bonjour' };
      yield { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 10, tokensOut: 5 };
      yield { type: 'done', finishReason: 'stop' };
    },
    validateKey: async () => ({ valid: true }),
    ...overrides,
  };
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

/** US-J9-21 : fixture LLMConfig activée avec clé (le verrouillage run exige enabled + clé vault). */
async function createEnabledLlmConfig(userId: string, provider = 'Anthropic') {
  const config = new LLMConfig({ userId, provider, enabled: true, capabilities: {} });
  config.setApiKey(FIXTURE_KEY);
  await config.save();
  return config;
}

describe('LLMOrchestrationProxy (US-SEC-03)', () => {
  it('résout l adapter via le registre (alias claude/Anthropic) et injecte la clé du vault par requête', async () => {
    const adapter = makeAdapter();
    const streamChatSpy = jest.spyOn(adapter, 'streamChat');
    const vault = makeVault(FIXTURE_KEY);
    const proxy = new LLMOrchestrationProxy({ registry: new LLMProviderRegistryImpl([adapter]), vault });

    const chunks = await collect(proxy.stream('user-1', { ...baseRequest, provider: 'Anthropic' }, new AbortController().signal));

    expect(chunks.map((c) => c.type)).toEqual(['delta', 'usage', 'done']);
    expect(streamChatSpy).toHaveBeenCalledTimes(1);
    const [, apiKeyArg] = streamChatSpy.mock.calls[0] as [UnifiedChatRequest, string, AbortSignal];
    expect(apiKeyArg).toBe(FIXTURE_KEY);
    expect(vault.getApiKey).toHaveBeenCalledWith('user-1', 'Anthropic');
  });

  it('provider inconnu → FORBIDDEN 403 ; aucune clé → PROVIDER_NOT_CONFIGURED 403', async () => {
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([makeAdapter()]),
      vault: makeVault(FIXTURE_KEY),
    });
    await expect(collect(proxy.stream('user-1', { ...baseRequest, provider: 'nope' }, new AbortController().signal))).rejects.toMatchObject(
      {
        code: LLMProxyErrorCode.FORBIDDEN,
        httpStatus: 403,
      },
    );

    const proxyNoKey = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([makeAdapter()]),
      vault: makeVault(null),
    });
    await expect(collect(proxyNoKey.stream('user-1', baseRequest, new AbortController().signal))).rejects.toMatchObject({
      code: LLMProxyErrorCode.PROVIDER_NOT_CONFIGURED,
      httpStatus: 403,
    });
  });

  it('mapUpstreamError : 401 → PROVIDER_KEY_INVALID, 429 → RATE_LIMITED, 5xx/divers → PROVIDER_UPSTREAM_ERROR', () => {
    expect(mapUpstreamError(new UpstreamHttpError(401, 'unauthorized')).code).toBe(LLMProxyErrorCode.PROVIDER_KEY_INVALID);
    expect(mapUpstreamError(new UpstreamHttpError(429, 'slow down')).code).toBe(LLMProxyErrorCode.RATE_LIMITED);
    expect(mapUpstreamError(new UpstreamHttpError(500, 'boom')).code).toBe(LLMProxyErrorCode.PROVIDER_UPSTREAM_ERROR);
    expect(mapUpstreamError(new UpstreamHttpError(503, 'down')).httpStatus).toBe(502);
    expect(mapUpstreamError(new TypeError('fetch failed')).code).toBe(LLMProxyErrorCode.PROVIDER_UPSTREAM_ERROR);
    const proxyError = new LlmProxyError(LLMProxyErrorCode.RATE_LIMITED, 'deja mappé');
    expect(mapUpstreamError(proxyError)).toBe(proxyError);
  });

  it('propage les erreurs amont mappées depuis le stream de l adapter', async () => {
    const adapter = makeAdapter({
      streamChat: async function* (): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'delta', text: 'partiel' };
        throw new UpstreamHttpError(401, 'Anthropic API error: 401 - invalid x-api-key');
      },
    });
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(FIXTURE_KEY),
    });

    await expect(collect(proxy.stream('user-1', baseRequest, new AbortController().signal))).rejects.toMatchObject({
      code: LLMProxyErrorCode.PROVIDER_KEY_INVALID,
      httpStatus: 403,
    });
  });

  it('abort client (signal.aborted) → fin silencieuse, aucune erreur levée', async () => {
    const adapter = makeAdapter({
      streamChat: async function* (_req, _apiKey, signal): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'delta', text: 'debut' };
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 5000);
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              resolve(undefined);
            },
            { once: true },
          );
        });
        throw new DOMException('Aborted', 'AbortError');
      },
    });
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(FIXTURE_KEY),
    });
    const controller = new AbortController();
    const chunks: UnifiedStreamChunk[] = [];
    const consuming = (async () => {
      for await (const chunk of proxy.stream('user-1', baseRequest, controller.signal)) chunks.push(chunk);
    })();
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort();
    await consuming;
    expect(chunks).toEqual([{ type: 'delta', text: 'debut' }]);
  });

  it('enregistre l usage : audit (tokens) + métriques AgentInstance scopées userId', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const otherUserId = new mongoose.Types.ObjectId().toString();
    const instance = await AgentInstance.create({
      workflowId: new mongoose.Types.ObjectId(),
      userId,
      executionId: `exec-${Date.now()}`,
      name: 'agent',
      role: 'assistant',
      systemPrompt: 'sys',
      llmProvider: 'Anthropic',
      llmModel: 'claude-x',
      robotId: 'AR_001',
      position: { x: 0, y: 0 },
    });
    const otherInstance = await AgentInstance.create({
      workflowId: new mongoose.Types.ObjectId(),
      userId: otherUserId,
      executionId: `exec-other-${Date.now()}`,
      name: 'agent2',
      role: 'assistant',
      systemPrompt: 'sys',
      llmProvider: 'Anthropic',
      llmModel: 'claude-x',
      robotId: 'AR_001',
      position: { x: 0, y: 0 },
    });

    await createEnabledLlmConfig(userId);
    const usageAudit: UsageAuditPort = { recordAccess: jest.fn(async () => undefined) };
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([makeAdapter()]),
      vault: makeVault(FIXTURE_KEY),
      usageAudit,
    });

    await collect(proxy.stream(userId, { ...baseRequest, agentInstanceId: instance.id, runId: 'run-1' }, new AbortController().signal));

    expect(usageAudit.recordAccess).toHaveBeenCalledWith(userId, 'anthropic', { tokens: 15 });
    const updated = await AgentInstance.findById(instance.id).lean();
    expect(updated?.metrics.totalTokens).toBe(15);
    expect(updated?.metrics.callCount).toBe(1);

    // scoping userId : une instance d'un autre user n'est jamais incrémentée
    await collect(proxy.stream(userId, { ...baseRequest, agentInstanceId: otherInstance.id }, new AbortController().signal));
    const untouched = await AgentInstance.findById(otherInstance.id).lean();
    expect(untouched?.metrics.totalTokens).toBe(0);
    expect(untouched?.metrics.callCount).toBe(0);
  });

  it('US-SEC-09 : persiste la métrique LlmUsageMetric (compteurs uniquement, scopé userId, runId/agentInstanceId)', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const instance = await AgentInstance.create({
      workflowId: new mongoose.Types.ObjectId(),
      userId,
      executionId: `exec-usage-${Date.now()}`,
      name: 'agent',
      role: 'assistant',
      systemPrompt: 'sys',
      llmProvider: 'Anthropic',
      llmModel: 'claude-x',
      robotId: 'AR_001',
      position: { x: 0, y: 0 },
    });
    await createEnabledLlmConfig(userId);
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([makeAdapter()]),
      vault: makeVault(FIXTURE_KEY),
    });

    await collect(proxy.stream(userId, { ...baseRequest, agentInstanceId: instance.id, runId: 'run-42' }, new AbortController().signal));

    const metrics = await LlmUsageMetric.find({ userId }).lean();
    expect(metrics).toHaveLength(1);
    expect(metrics[0]).toMatchObject({
      provider: 'anthropic',
      model: 'claude-x',
      tokensIn: 10,
      tokensOut: 5,
      totalTokens: 15,
      runId: 'run-42',
    });
    expect(String(metrics[0].agentInstanceId)).toBe(instance.id);
    // anti-leak : aucun contenu ni clé dans la métrique persistée
    expect(JSON.stringify(metrics)).not.toContain(FIXTURE_KEY);
    const paths = Object.keys(LlmUsageMetric.schema.paths);
    for (const forbidden of ['prompt', 'content', 'completion', 'cost', 'apiKey']) {
      expect(paths).not.toContain(forbidden);
    }
  });

  it('US-SEC-09 : une erreur de persistance métrique ne casse jamais le flux (fire-and-forget)', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const createSpy = jest.spyOn(LlmUsageMetric, 'create').mockRejectedValueOnce(new Error('mongo down'));
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([makeAdapter()]),
      vault: makeVault(FIXTURE_KEY),
    });

    const chunks = await collect(proxy.stream(userId, baseRequest, new AbortController().signal));

    expect(chunks.map((c) => c.type)).toEqual(['delta', 'usage', 'done']);
    expect(createSpy).toHaveBeenCalledTimes(1);
    createSpy.mockRestore();
  });

  it('ignore un agentInstanceId non-ObjectId (garde-fou CodeQL : aucune requête avec valeur body non validée)', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const updateOneSpy = jest.spyOn(AgentInstance, 'updateOne');
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([makeAdapter()]),
      vault: makeVault(FIXTURE_KEY),
    });

    await collect(proxy.stream(userId, { ...baseRequest, agentInstanceId: 'pas-un-objectid!!' }, new AbortController().signal));

    expect(updateOneSpy).not.toHaveBeenCalled();
    updateOneSpy.mockRestore();
  });

  it('complete() (stream:false) agrège les chunks en réponse complète', async () => {
    const adapter = makeAdapter({
      streamChat: async function* (): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'delta', text: 'Bon' };
        yield { type: 'delta', text: 'jour' };
        yield { type: 'tool_call_start', id: 't1', name: 'web_search' };
        yield { type: 'tool_call_delta', id: 't1', argumentsDelta: '{"q":"x"}' };
        yield { type: 'tool_call_end', id: 't1', arguments: { q: 'x' } };
        yield { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 3, tokensOut: 7 };
        yield { type: 'done', finishReason: 'tool_calls' };
      },
    });
    const proxy = new LLMOrchestrationProxy({
      registry: new LLMProviderRegistryImpl([adapter]),
      vault: makeVault(FIXTURE_KEY),
    });

    const response = await proxy.complete('user-1', { ...baseRequest, stream: false }, new AbortController().signal);

    expect(response).toEqual({
      provider: 'anthropic',
      model: 'claude-x',
      finishReason: 'tool_calls',
      text: 'Bonjour',
      toolCalls: [{ id: 't1', name: 'web_search', arguments: { q: 'x' } }],
      usage: { provider: 'anthropic', model: 'claude-x', tokensIn: 3, tokensOut: 7 },
    });
  });
});
