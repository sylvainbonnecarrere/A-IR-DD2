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
import { UnifiedFinishReasonSchema, STREAM_ERROR_CODE_BUDGET_EXCEEDED } from '../../domain/llm/unifiedStream.types';
import type { UnifiedStreamChunk } from '../../domain/llm/unifiedStream.types';
import { NormalizationAdjustmentSchema, type NormalizationAdjustment } from '../../domain/llm/normalization.contract';
import { LLMProxyErrorCode, LlmProxyError } from '../../domain/llm/llmProxyErrors';
import { resolveModelDescriptor } from '../../domain/llm/modelRegistry.curated';
import type { ModelDescriptor, ModelPricing } from '../../domain/llm/modelDescriptor';
import { AgentInstance } from '../../models/AgentInstance.model';
import { LLMConfig } from '../../models/LLMConfig.model';
import { LegacyModelAlias } from '../../models/LegacyModelAlias.model';
import { isCloudProvider, normalizeCredentialProvider } from '../../utils/providerUtils';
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
  /**
   * US-J9-16 : plafond de l'instance d'agent (`agentInstanceId`) lu en base,
   * scopé userId. Injectable en test ; défaut = lecture Mongo `AgentInstance`
   * (`maxCostUsd` + `llmExecutionConfig.maxTokens`). Toute erreur de lecture
   * dégrade en « aucun plafond » (fail-open + warn, comme `recordUsage`).
   */
  resolveInstanceBudget?: (userId: string, agentInstanceId: string) => Promise<AgentInstanceBudget | undefined>;
  /**
   * US-J9-16 : somme des usages DÉJÀ enregistrés pour l'instance (compteurs
   * `LlmUsageMetric` uniquement — jamais de coût persisté, RGPD US-SEC-09).
   * Injectable en test ; défaut = agrégation Mongo scopée userId.
   */
  sumRecordedUsage?: (userId: string, agentInstanceId: string) => Promise<RecordedUsageTotals>;
  /**
   * US-J9-16 : descripteur du modèle (limites + pricing) pour l'enforcement.
   * Injectable en test ; défaut = registre curaté (profil `inferred` sans
   * pricing si inconnu → aucun contrôle de coût, jamais de blocage sans coût).
   */
  resolveDescriptor?: (providerId: string, modelId: string) => ModelDescriptor | undefined;
  /**
   * US-J9-21 : provider LLM de l'instance d'agent (`agentInstanceId`) lu en base,
   * scopé userId. Injectable en test ; défaut = lecture Mongo `AgentInstance.llmProvider`.
   * Toute erreur de lecture dégrade en « aucun verrouillage » (fail-open + warn,
   * cohérent avec `loadBudget`).
   */
  resolveInstanceLlmProvider?: (userId: string, agentInstanceId: string) => Promise<string | undefined>;
}

/** Plafond d'une instance d'agent (US-J9-16) — champs optionnels, rétrocompatibles. */
export interface AgentInstanceBudget {
  maxCostUsd?: number;
  maxTokens?: number;
}

/** Somme des compteurs d'usage enregistrés pour une instance (tokens uniquement). */
export interface RecordedUsageTotals {
  tokensIn: number;
  tokensOut: number;
}

/**
 * US-J9-16 : coût estimé (USD) à partir de la grille tarifaire publique du
 * descripteur (`pricing`, par million de tokens) — fonction PURE, calculée
 * côté serveur uniquement, jamais persistée. Retourne `undefined` quand aucune
 * grille n'est connue (ex. modèle local/inferred) : aucun blocage sans coût.
 */
export function estimateCostUsd(pricing: ModelPricing | undefined, tokensIn: number, tokensOut: number): number | undefined {
  if (!pricing) return undefined;
  const inputPerMillion = pricing.inputPerMillion ?? 0;
  const outputPerMillion = pricing.outputPerMillion ?? 0;
  if (inputPerMillion <= 0 && outputPerMillion <= 0) return undefined;
  return (tokensIn * inputPerMillion + tokensOut * outputPerMillion) / 1_000_000;
}

/**
 * US-J9-16 : plafond effectif de tokens de sortie d'un run = min entre le
 * `maxTokens` configuré sur l'instance et la limite hard du descripteur
 * (`limits.maxOutputTokens`). Fonction pure ; `undefined` = aucun plafond.
 */
export function effectiveOutputTokenCap(
  budget: AgentInstanceBudget | undefined,
  descriptor: ModelDescriptor | undefined,
): number | undefined {
  const candidates = [budget?.maxTokens, descriptor?.limits.maxOutputTokens].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0,
  );
  if (candidates.length === 0) return undefined;
  return Math.min(...candidates);
}

/** Lecture par défaut du plafond de l'instance (Mongo, scopé userId). */
async function defaultResolveInstanceBudget(userId: string, agentInstanceId: string): Promise<AgentInstanceBudget | undefined> {
  const doc = await AgentInstance.findOne({ _id: new mongoose.Types.ObjectId(agentInstanceId), userId }).lean();
  if (!doc) return undefined;
  const llmConfig = (doc.llmExecutionConfig ?? {}) as Record<string, unknown>;
  const maxTokens =
    typeof llmConfig.maxTokens === 'number' && Number.isFinite(llmConfig.maxTokens) && llmConfig.maxTokens > 0
      ? llmConfig.maxTokens
      : undefined;
  const maxCostUsd =
    typeof doc.maxCostUsd === 'number' && Number.isFinite(doc.maxCostUsd) && doc.maxCostUsd > 0 ? doc.maxCostUsd : undefined;
  return { ...(maxCostUsd !== undefined ? { maxCostUsd } : {}), ...(maxTokens !== undefined ? { maxTokens } : {}) };
}

/** Agrégation par défaut des usages enregistrés de l'instance (compteurs uniquement). */
async function defaultSumRecordedUsage(userId: string, agentInstanceId: string): Promise<RecordedUsageTotals> {
  const rows = await LlmUsageMetric.aggregate<RecordedUsageTotals>([
    {
      $match: {
        userId: new mongoose.Types.ObjectId(userId),
        agentInstanceId: new mongoose.Types.ObjectId(agentInstanceId),
      },
    },
    { $group: { _id: null, tokensIn: { $sum: '$tokensIn' }, tokensOut: { $sum: '$tokensOut' } } },
  ]);
  const row = rows[0];
  return { tokensIn: row?.tokensIn ?? 0, tokensOut: row?.tokensOut ?? 0 };
}

/** US-J9-21 : lecture par défaut du provider de l'instance (Mongo, scopé userId). */
async function defaultResolveInstanceLlmProvider(userId: string, agentInstanceId: string): Promise<string | undefined> {
  const doc = await AgentInstance.findOne({ _id: new mongoose.Types.ObjectId(agentInstanceId), userId }).lean();
  return typeof doc?.llmProvider === 'string' && doc.llmProvider ? doc.llmProvider : undefined;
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

    // US-J9-21 : run lancé sur une instance d'agent dont le provider est désactivé
    // (`llm_configs.enabled=false`) ou sans clé vault → erreur métier dédiée
    // `LLM_NOT_CONFIGURED` (HTTP 422, message FR), jamais 500. Hors instance, le
    // comportement historique reste `PROVIDER_NOT_CONFIGURED` (403) via le vault.
    if (req.agentInstanceId && mongoose.isValidObjectId(req.agentInstanceId)) {
      await this.assertInstanceProviderConfigured(userId, req.agentInstanceId);
    }

    const apiKey = await this.deps.vault.getApiKey(userId, req.provider);
    if (!apiKey) {
      throw new LlmProxyError(
        LLMProxyErrorCode.PROVIDER_NOT_CONFIGURED,
        `Aucune clé configurée pour le provider '${req.provider}' (voir POST /api/llm/credentials)`,
      );
    }

    // US-J9-16 (décision Q3 = hard) : plafonds par instance d'agent, enforcement
    // côté proxy. Le contrôle de coût ne s'applique que quand le descripteur
    // publique une grille tarifaire — jamais de blocage d'un run sans coût
    // (ex. local/inferred), sauf le plafond de tokens.
    const budget = await this.loadBudget(userId, req);
    const descriptor = (this.deps.resolveDescriptor ?? resolveModelDescriptor)(req.provider, req.model);
    const outputTokenCap = effectiveOutputTokenCap(budget, descriptor);
    if (outputTokenCap !== undefined && req.outputConfig?.maxTokens !== undefined && req.outputConfig.maxTokens > outputTokenCap) {
      // clamp de la requête : le provider ne recevra jamais un maxTokens au-delà du plafond
      req = { ...req, outputConfig: { ...req.outputConfig, maxTokens: outputTokenCap } };
    }

    // Coût déjà consommé par l'instance (compteurs LlmUsageMetric × pricing du
    // descripteur — le coût n'est jamais persisté, calculé ici uniquement).
    let spentBeforeUsd: number | undefined;
    if (budget?.maxCostUsd !== undefined && req.agentInstanceId && mongoose.isValidObjectId(req.agentInstanceId)) {
      try {
        const recorded = await (this.deps.sumRecordedUsage ?? defaultSumRecordedUsage)(userId, req.agentInstanceId);
        spentBeforeUsd = estimateCostUsd(descriptor?.pricing, recorded.tokensIn, recorded.tokensOut);
        if (spentBeforeUsd !== undefined && spentBeforeUsd >= budget.maxCostUsd) {
          logger.info('[LLMProxy] plafond de coût déjà atteint avant l’appel — run stoppé (budget_exceeded)', {
            userId,
            agentInstanceId: req.agentInstanceId,
            maxCostUsd: budget.maxCostUsd,
            spentUsd: spentBeforeUsd,
          });
          yield {
            type: 'error',
            code: STREAM_ERROR_CODE_BUDGET_EXCEEDED,
            message: `Run stoppé : le plafond de coût de cette instance est déjà atteint (${spentBeforeUsd.toFixed(4)} USD consommés sur ${budget.maxCostUsd} USD autorisés).`,
            retryable: false,
          };
          yield { type: 'done', finishReason: 'budget_exceeded' };
          return;
        }
      } catch (error) {
        logger.warn('[LLMProxy] lecture des usages enregistrés échouée (aucun contrôle de coût appliqué)', {
          userId,
          agentInstanceId: req.agentInstanceId,
          reason: errorMessageOf(error),
        });
      }
    }

    // AbortController amont : permet au proxy d'interrompre le flux provider
    // proprement quand un plafond est dépassé (en plus de l'abort client).
    const upstream = new AbortController();
    const forwardAbort = () => upstream.abort();
    if (signal.aborted) upstream.abort();
    else signal.addEventListener('abort', forwardAbort, { once: true });

    let runTokensIn = 0;
    let runTokensOut = 0;
    try {
      for await (const chunk of adapter.streamChat(req, apiKey, upstream.signal)) {
        if (chunk.type === 'usage') {
          await this.recordUsage(userId, req, chunk);
          runTokensIn += chunk.tokensIn;
          runTokensOut += chunk.tokensOut;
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
        // US-J9-16 : contrôle à chaque chunk d'usage — arrêt hard du run au
        // dépassement (chunk d'erreur dédié + statut `budget_exceeded`).
        if (chunk.type === 'usage') {
          if (outputTokenCap !== undefined && runTokensOut > outputTokenCap) {
            upstream.abort();
            logger.info('[LLMProxy] plafond de tokens dépassé — run stoppé (budget_exceeded)', {
              userId,
              agentInstanceId: req.agentInstanceId,
              runTokensOut,
              outputTokenCap,
            });
            yield {
              type: 'error',
              code: STREAM_ERROR_CODE_BUDGET_EXCEEDED,
              message: `Run stoppé : plafond de tokens de sortie dépassé (${runTokensOut} > ${outputTokenCap} autorisés pour cette instance).`,
              retryable: false,
            };
            yield { type: 'done', finishReason: 'budget_exceeded' };
            return;
          }
          if (budget?.maxCostUsd !== undefined && descriptor?.pricing) {
            const totalCostUsd = (spentBeforeUsd ?? 0) + (estimateCostUsd(descriptor.pricing, runTokensIn, runTokensOut) ?? 0);
            if (totalCostUsd > budget.maxCostUsd) {
              upstream.abort();
              logger.info('[LLMProxy] plafond de coût dépassé — run stoppé (budget_exceeded)', {
                userId,
                agentInstanceId: req.agentInstanceId,
                maxCostUsd: budget.maxCostUsd,
                totalCostUsd,
              });
              yield {
                type: 'error',
                code: STREAM_ERROR_CODE_BUDGET_EXCEEDED,
                message: `Run stoppé : plafond de coût de cette instance dépassé (${totalCostUsd.toFixed(4)} USD > ${budget.maxCostUsd} USD autorisés).`,
                retryable: false,
              };
              yield { type: 'done', finishReason: 'budget_exceeded' };
              return;
            }
          }
        }
      }
    } catch (error) {
      if (signal.aborted || upstream.signal.aborted) return;
      throw mapUpstreamError(error);
    } finally {
      signal.removeEventListener('abort', forwardAbort);
    }
    // La clé `apiKey` ne sort jamais de la portée de streamChat ci-dessus.
  }

  /**
   * US-J9-21 : verrouillage métier d'un run sur instance d'agent — le provider de
   * l'instance doit être activé (`llm_configs.enabled`) et, pour un provider cloud,
   * avoir une clé enregistrée côté vault. Sinon `LlmProxyError(LLM_NOT_CONFIGURED)`
   * (422). Fail-open + warn si la lecture de l'instance échoue (cohérent avec
   * `loadBudget`). Réactivation du provider = tout redevient actif (aucun flag persistant).
   */
  private async assertInstanceProviderConfigured(userId: string, agentInstanceId: string): Promise<void> {
    let instanceProvider: string | undefined;
    try {
      instanceProvider = await (this.deps.resolveInstanceLlmProvider ?? defaultResolveInstanceLlmProvider)(userId, agentInstanceId);
    } catch (error) {
      logger.warn('[LLMProxy] lecture du provider de l’instance échouée (aucun verrouillage appliqué)', {
        userId,
        agentInstanceId,
        reason: errorMessageOf(error),
      });
      return;
    }
    if (!instanceProvider) return;
    const normalized = normalizeCredentialProvider(instanceProvider);
    if (!normalized) return;
    const config = await LLMConfig.findOne({ userId, provider: normalized }).lean();
    const hasKey = isCloudProvider(normalized) ? !!config?.apiKeyEncrypted : true;
    if (!config || !config.enabled || !hasKey) {
      logger.info('[LLMProxy] run refusé : provider de l’instance désactivé ou sans clé (LLM_NOT_CONFIGURED)', {
        userId,
        agentInstanceId,
        provider: normalized,
        enabled: config?.enabled ?? false,
      });
      throw new LlmProxyError(
        LLMProxyErrorCode.LLM_NOT_CONFIGURED,
        `La clé API d'utilisation de ce LLM n'est plus renseignée : le provider '${normalized}' est désactivé ou sans clé enregistrée. Réactivez-le dans les paramètres LLM.`,
        { provider: normalized },
      );
    }
  }

  /**
   * US-J9-16 : charge le plafond de l'instance (`agentInstanceId` valide +
   * scopé userId). Fail-open + warn si la lecture échoue (cohérent avec
   * `recordUsage`) ; `undefined` = aucun plafond (ex. run hors instance).
   */
  private async loadBudget(userId: string, req: UnifiedChatRequest): Promise<AgentInstanceBudget | undefined> {
    if (!req.agentInstanceId || !mongoose.isValidObjectId(req.agentInstanceId)) return undefined;
    try {
      return await (this.deps.resolveInstanceBudget ?? defaultResolveInstanceBudget)(userId, req.agentInstanceId);
    } catch (error) {
      logger.warn('[LLMProxy] lecture du plafond de l’instance échouée (aucun plafond appliqué)', {
        userId,
        agentInstanceId: req.agentInstanceId,
        reason: errorMessageOf(error),
      });
      return undefined;
    }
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
