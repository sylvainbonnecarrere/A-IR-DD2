/**
 * @file llmOrchestrationProxy.ts
 * @description `LLMOrchestrationProxy` (J8-SEC / US-SEC-03) — DIP : la route ne
 * connaît que ce proxy ; le proxy ne connaît que le registre + le vault.
 *
 * - résout l'adapter via `LLMProviderRegistry` ;
 * - récupère la clé par requête via `CredentialVaultService.getApiKey(userId, provider)` ;
 *   la clé n'existe que dans la portée de `adapter.streamChat(req, apiKey, signal)` —
 *   jamais stockée dans le proxy/adapter, jamais loggée ;
 * - mappe les erreurs amont vers les codes stables `llmProxyErrors` (401 →
 *   PROVIDER_KEY_INVALID 403, 429 → RATE_LIMITED, 5xx/divers → PROVIDER_UPSTREAM_ERROR 502) ;
 * - enregistre l'`usage` (audit `credential_access_audit` avec tokens + métriques
 *   `AgentInstance.metrics` si `agentInstanceId` est fourni, scopé userId) + persistance
 *   des compteurs `LlmUsageMetric` (US-SEC-09 : compteurs uniquement, jamais de contenu
 *   de prompt ni de coût).
 */
import mongoose from 'mongoose';
import { z } from 'zod';

import type { CredentialVaultService } from '../../domain/llm/credentials.contract';
import type { LLMProviderRegistry } from '../../domain/llm/llmProviderRegistry.types';
import { UnifiedChatRequestSchema, UnifiedToolCallSchema } from '../../domain/llm/unifiedChat.types';
import type { UnifiedChatRequest } from '../../domain/llm/unifiedChat.types';
import { UnifiedFinishReasonSchema } from '../../domain/llm/unifiedStream.types';
import type { UnifiedStreamChunk } from '../../domain/llm/unifiedStream.types';
import { NormalizationAdjustmentSchema, type NormalizationAdjustment } from '../../domain/llm/normalization.contract';
import { LLMProxyErrorCode, LlmProxyError } from '../../domain/llm/llmProxyErrors';
import { AgentInstance } from '../../models/AgentInstance.model';
import { LegacyModelAlias } from '../../models/LegacyModelAlias.model';
import { LlmUsageMetric } from '../../models/LlmUsageMetric.model';
import { UpstreamHttpError } from './adapters/upstreamHttpError';
import { llmProviderRegistry } from './llmProviderRegistry';
import { credentialVaultService } from './credentialVault.service';
import { logger } from '../logger';
import { errorMessageOf } from '../../utils/errorGuards';

/** Port d'audit d'usage (implémenté par le vault US-SEC-02, sans jamais la valeur de la clé). */
export interface UsageAuditPort {
  recordAccess(userId: string, provider: string, meta?: { tokens?: number }): Promise<void>;
}

export interface LLMOrchestrationProxyDeps {
  registry: LLMProviderRegistry;
  vault: CredentialVaultService;
  usageAudit?: UsageAuditPort;
  /**
   * US-J9-05 (insight-13 §2) : résolution des `legacyAliases` Mongo AVANT
   * l'appel adapter (scoping proxy, où le userId est connu) — un vieux workflow
   * `gpt-4o`/`claude-3-5-sonnet` est normalisé via le descripteur curaté de la
   * cible. Injectable en test ; défaut = lecture Mongo (index unique sur alias).
   */
  resolveModelAlias?: (providerId: string, modelId: string) => Promise<string | undefined>;
}

/** Résolution par défaut : alias en minuscules, scopé provider si l'alias le déclare. */
async function defaultResolveModelAlias(providerId: string, modelId: string): Promise<string | undefined> {
  const row = await LegacyModelAlias.findOne({ alias: modelId.trim().toLowerCase() }).lean();
  if (!row) return undefined;
  if (row.providerId && row.providerId !== providerId) return undefined;
  return row.targetModelId;
}

type UsageChunk = Extract<UnifiedStreamChunk, { type: 'usage' }>;

/** Mapping des erreurs amont vers les codes stables du contrat (jamais de secret dans le message). */
export function mapUpstreamError(error: unknown): LlmProxyError {
  if (error instanceof LlmProxyError) return error;
  if (error instanceof UpstreamHttpError) {
    if (error.status === 401) {
      return new LlmProxyError(LLMProxyErrorCode.PROVIDER_KEY_INVALID, error.message, { upstreamStatus: error.status });
    }
    if (error.status === 429) {
      return new LlmProxyError(LLMProxyErrorCode.RATE_LIMITED, error.message, { upstreamStatus: error.status });
    }
    return new LlmProxyError(LLMProxyErrorCode.PROVIDER_UPSTREAM_ERROR, error.message, { upstreamStatus: error.status });
  }
  return new LlmProxyError(LLMProxyErrorCode.PROVIDER_UPSTREAM_ERROR, `Erreur du fournisseur LLM: ${errorMessageOf(error)}`);
}

/** Réponse agrégée quand la requête demande `stream: false`. */
export const UnifiedChatResponseSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  finishReason: UnifiedFinishReasonSchema,
  text: z.string(),
  toolCalls: z.array(UnifiedToolCallSchema),
  usage: z
    .object({
      provider: z.string(),
      model: z.string(),
      tokensIn: z.number().int().nonnegative(),
      tokensOut: z.number().int().nonnegative(),
    })
    .optional(),
  // US-J9-04 (ajout rétrocompatible) : ajustements de normalisation appliqués
  // par l'adapter — remontés ici en mode non-stream (tâches background futur Tim).
  normalizationAdjustments: z.array(NormalizationAdjustmentSchema).optional(),
});
export type UnifiedChatResponse = z.infer<typeof UnifiedChatResponseSchema>;

export class LLMOrchestrationProxy {
  constructor(private readonly deps: LLMOrchestrationProxyDeps) {}

  /**
   * Stream unifié : lève `LlmProxyError` (codes stables) avant le premier chunk ;
   * en cas d'abort client (`signal.aborted`), termine silencieusement (la route
   * envoie le chunk `done/aborted`).
   */
  async *stream(userId: string, rawReq: unknown, signal: AbortSignal): AsyncIterable<UnifiedStreamChunk> {
    let req = UnifiedChatRequestSchema.parse(rawReq);

    // US-J9-05 (insight-13 §2) : résolution d'alias legacy avant l'appel adapter,
    // jamais silencieuse — l'ajustement est émis en chunk `normalization_adjustments`
    // (champ `model`, règle `legacy-alias-resolved`) et loggé sans secret.
    const resolveAlias = this.deps.resolveModelAlias ?? defaultResolveModelAlias;
    let canonicalModel: string | undefined;
    try {
      canonicalModel = await resolveAlias(req.provider, req.model);
    } catch (error) {
      logger.warn('[LLMProxy] résolution alias legacy échouée (repli sur le modèle demandé)', {
        provider: req.provider,
        model: req.model,
        reason: errorMessageOf(error),
      });
    }
    if (canonicalModel && canonicalModel !== req.model) {
      logger.info('[LLMProxy] alias legacy résolu vers le modèle canonique', {
        provider: req.provider,
        from: req.model,
        to: canonicalModel,
      });
      yield {
        type: 'normalization_adjustments',
        model: canonicalModel,
        adjustments: [
          {
            field: 'model',
            rule: 'legacy-alias-resolved',
            reason: `Alias '${req.model}' résolu vers le modèle canonique '${canonicalModel}' (table legacyAliases)`,
            previousValue: req.model,
            newValue: canonicalModel,
          },
        ],
      };
      req = { ...req, model: canonicalModel };
    }

    const adapter = this.deps.registry.get(req.provider);
    if (!adapter) {
      throw new LlmProxyError(LLMProxyErrorCode.FORBIDDEN, `Provider non supporté par le proxy: ${req.provider}`);
    }

    const apiKey = await this.deps.vault.getApiKey(userId, req.provider);
    if (!apiKey) {
      throw new LlmProxyError(
        LLMProxyErrorCode.PROVIDER_NOT_CONFIGURED,
        `Aucune clé configurée pour le provider '${req.provider}' (voir POST /api/llm/credentials)`,
      );
    }

    try {
      for await (const chunk of adapter.streamChat(req, apiKey, signal)) {
        if (chunk.type === 'usage') {
          await this.recordUsage(userId, req, chunk);
        }
        if (chunk.type === 'normalization_adjustments') {
          // US-J9-04 : jamais silencieux — log sans secret (champs + règles
          // uniquement) + remontée dans le flux SSE ; flaggué avec le runId
          // quand la requête en porte un (tâches background futur Tim).
          logger.info('[LLMProxy] ajustements de normalisation remontés', {
            provider: req.provider,
            model: chunk.model,
            ...(req.runId ? { runId: req.runId } : {}),
            count: chunk.adjustments.length,
            fields: chunk.adjustments.map((a) => a.field),
            rules: chunk.adjustments.map((a) => a.rule),
          });
        }
        yield chunk;
      }
    } catch (error) {
      if (signal.aborted) return;
      throw mapUpstreamError(error);
    }
    // La clé `apiKey` ne sort jamais de la portée de streamChat ci-dessus.
  }

  /** Réponse complète (mode `stream: false`) : agrège les chunks du stream. */
  async complete(userId: string, rawReq: unknown, signal: AbortSignal): Promise<UnifiedChatResponse> {
    const req = UnifiedChatRequestSchema.parse(rawReq);
    let text = '';
    let finishReason: UnifiedChatResponse['finishReason'] = 'stop';
    let usage: UsageChunk | undefined;
    let normalizationAdjustments: NormalizationAdjustment[] | undefined;
    const toolNames = new Map<string, string>();
    const toolArgs = new Map<string, Record<string, unknown>>();

    for await (const chunk of this.stream(userId, req, signal)) {
      if (chunk.type === 'delta') text += chunk.text;
      else if (chunk.type === 'tool_call_start') toolNames.set(chunk.id, chunk.name);
      else if (chunk.type === 'tool_call_end') {
        toolNames.set(chunk.id, toolNames.get(chunk.id) ?? '');
        toolArgs.set(chunk.id, chunk.arguments);
      } else if (chunk.type === 'usage') usage = chunk;
      else if (chunk.type === 'normalization_adjustments') normalizationAdjustments = chunk.adjustments;
      else if (chunk.type === 'done') finishReason = chunk.finishReason;
    }

    const toolCalls = [...toolNames.entries()].map(([id, name]) => ({
      id,
      name,
      arguments: toolArgs.get(id) ?? {},
    }));

    return {
      provider: req.provider,
      model: req.model,
      finishReason,
      text,
      toolCalls,
      ...(usage && { usage: { provider: usage.provider, model: usage.model, tokensIn: usage.tokensIn, tokensOut: usage.tokensOut } }),
      ...(normalizationAdjustments && normalizationAdjustments.length > 0 && { normalizationAdjustments }),
    };
  }

  private async recordUsage(userId: string, req: UnifiedChatRequest, usage: UsageChunk): Promise<void> {
    const tokens = usage.tokensIn + usage.tokensOut;
    if (this.deps.usageAudit) {
      try {
        await this.deps.usageAudit.recordAccess(userId, req.provider, { tokens });
      } catch (error) {
        logger.warn('[LLMProxy] audit usage failed', { userId, provider: req.provider, reason: errorMessageOf(error) });
      }
    }
    // US-SEC-09 : métriques usage persistées (compteurs UNIQUEMENT — jamais de
    // contenu de prompt, jamais de `cost`), en plus de l'audit. Fire-and-forget :
    // une erreur de persistance ne casse jamais le flux LLM.
    try {
      await LlmUsageMetric.create({
        userId,
        provider: usage.provider,
        model: usage.model,
        tokensIn: usage.tokensIn,
        tokensOut: usage.tokensOut,
        totalTokens: tokens,
        ...(req.agentInstanceId && mongoose.isValidObjectId(req.agentInstanceId)
          ? { agentInstanceId: new mongoose.Types.ObjectId(req.agentInstanceId) }
          : {}),
        ...(req.runId ? { runId: req.runId } : {}),
      });
    } catch (error) {
      logger.warn('[LLMProxy] métrique usage persist failed', {
        userId,
        provider: usage.provider,
        reason: errorMessageOf(error),
      });
    }
    // Garde-fou (CodeQL js/mongoose-query-from-user-input) : req.agentInstanceId vient du body —
    // validation ObjectId explicite avant toute requête ; le filtre conserve userId (ownership).
    if (req.agentInstanceId && mongoose.isValidObjectId(req.agentInstanceId)) {
      try {
        await AgentInstance.updateOne(
          { _id: new mongoose.Types.ObjectId(req.agentInstanceId), userId },
          { $inc: { 'metrics.totalTokens': tokens, 'metrics.callCount': 1 } },
        );
      } catch (error) {
        logger.warn('[LLMProxy] métriques agent instance failed', {
          userId,
          provider: req.provider,
          agentInstanceId: req.agentInstanceId,
          reason: errorMessageOf(error),
        });
      }
    }
  }
}

export function createLLMOrchestrationProxy(deps: LLMOrchestrationProxyDeps): LLMOrchestrationProxy {
  return new LLMOrchestrationProxy(deps);
}

export const llmOrchestrationProxy = new LLMOrchestrationProxy({
  registry: llmProviderRegistry,
  vault: credentialVaultService,
  usageAudit: credentialVaultService,
});
