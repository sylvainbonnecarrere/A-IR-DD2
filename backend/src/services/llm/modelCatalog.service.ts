/**
 * @file modelCatalog.service.ts
 * @description ModelCatalogService hybride (J9-LLM / US-J9-02) :
 * - couche 1 = registre curaté versionné (`modelRegistry.curated.ts`) ;
 * - couche 2 = découverte dynamique : `GET /models` des providers appelés
 *   CÔTÉ SERVEUR avec la clé déchiffrée par le vault (zero-secret J8-SEC,
 *   aucun appel provider depuis le front) ;
 * - un modèle inconnu reçoit `buildInferredDescriptor` (profil conservateur,
 *   `provenance: 'inferred'`) — jamais de capacités déduites du nom/famille ;
 * - provider down -> repli sur le registre curaté (le catalogue ne casse jamais) ;
 * - cache isolé par (userId, credential), TTL ~6 h, jamais de cache global
 *   cross-user (clé = `userId:_id LLMConfig`) ;
 * - `legacyAliases` = collection Mongo (seule source persistante) ;
 * - les logs ne contiennent QUE des ids de modèles, jamais de réponse brute ni de clé.
 */
import { LLMConfig } from '../../models/LLMConfig.model';
import { LegacyModelAlias } from '../../models/LegacyModelAlias.model';
import {
  CATALOG_CACHE_TTL_MS,
  CATALOG_FETCH_TIMEOUT_MS,
  CATALOG_MAX_PAGES,
  catalogCacheKey,
  normalizeLegacyAlias,
  type LegacyModelAlias as LegacyAliasEntry,
  type ModelCatalogResponse,
} from '../../domain/llm/modelCatalog.contract';
import { buildInferredDescriptor, type ModelDescriptor } from '../../domain/llm/modelDescriptor';
import { CURATED_MODEL_REGISTRY, curatedModelsForProvider } from '../../domain/llm/modelRegistry.curated';
import type { CredentialVaultService } from '../../domain/llm/credentials.contract';
import { isCloudProvider } from '../../utils/providerUtils';
import { errorMessageOf } from '../../utils/errorGuards';
import { logger } from '../logger';
import { credentialVaultService } from './credentialVault.service';
import { llmProviderRegistry } from './llmProviderRegistry';
import { PROVIDER_MODELS_ENDPOINTS } from './modelCatalog.providerEndpoints';

interface CatalogCacheEntry {
  providerId: string;
  descriptors: ModelDescriptor[];
  expiresAt: number;
}

export interface ModelCatalogServiceDeps {
  vault?: CredentialVaultService;
  fetchImpl?: typeof fetch;
  now?: () => number;
  curatedRegistry?: ModelDescriptor[];
  /** Résout l'id logique du registre (ex. `openai`) depuis le nom canonique vault (ex. `OpenAI`). */
  providerIdOf?: (canonicalProvider: string) => string | null;
}

function defaultProviderIdOf(canonicalProvider: string): string | null {
  return llmProviderRegistry.get(canonicalProvider)?.provider ?? null;
}

function descriptorKey(providerId: string, modelId: string): string {
  return `${providerId}/${modelId.trim().toLowerCase()}`;
}

export class ModelCatalogService {
  private readonly cache = new Map<string, CatalogCacheEntry>();

  constructor(private readonly deps: ModelCatalogServiceDeps = {}) {}

  private get vault(): CredentialVaultService {
    return this.deps.vault ?? credentialVaultService;
  }

  private get fetchImpl(): typeof fetch {
    return this.deps.fetchImpl ?? fetch;
  }

  private get now(): () => number {
    return this.deps.now ?? (() => Date.now());
  }

  private get curatedRegistry(): ModelDescriptor[] {
    return this.deps.curatedRegistry ?? CURATED_MODEL_REGISTRY;
  }

  private get providerIdOf(): (canonicalProvider: string) => string | null {
    return this.deps.providerIdOf ?? defaultProviderIdOf;
  }

  /**
   * Catalogue de l'utilisateur : registre curaté (baseline + repli) fusionné
   * avec la découverte dynamique des providers pour lesquels il a une clé
   * en vault. Réponse : { models, aliases, generatedAt } — jamais de secret.
   */
  async getCatalog(userId: string): Promise<ModelCatalogResponse> {
    const now = this.now();
    const configs = await LLMConfig.find({ userId, enabled: true }).select('provider').lean();

    const discovered = new Map<string, ModelDescriptor[]>();
    for (const config of configs) {
      if (!isCloudProvider(config.provider)) continue;
      const providerId = this.providerIdOf(config.provider);
      if (!providerId) continue;
      const cacheKey = catalogCacheKey(userId, String(config._id));
      const hit = this.cache.get(cacheKey);
      if (hit && hit.expiresAt > now) {
        discovered.set(providerId, hit.descriptors);
        continue;
      }
      const descriptors = await this.discoverProviderModels(userId, config.provider, providerId);
      this.cache.set(cacheKey, { providerId, descriptors, expiresAt: now + CATALOG_CACHE_TTL_MS });
      discovered.set(providerId, descriptors);
    }

    // Fusion : baseline curaté (toujours présent, le catalogue ne casse jamais)
    // + découvertes des providers credentialed ; le curaté gagne sur un même id.
    const merged = new Map<string, ModelDescriptor>();
    for (const model of this.curatedRegistry) {
      merged.set(descriptorKey(model.providerId, model.id), model);
    }
    for (const [providerId, descriptors] of discovered) {
      for (const descriptor of descriptors) {
        const key = descriptorKey(providerId, descriptor.id);
        if (!merged.has(key) || merged.get(key)!.provenance === 'curated') {
          merged.set(key, descriptor);
        }
      }
    }

    const aliasDocs = await LegacyModelAlias.find({}).lean();
    const aliases: LegacyAliasEntry[] = aliasDocs.map((doc) => ({
      alias: doc.alias,
      targetModelId: doc.targetModelId,
      ...(doc.providerId ? { providerId: doc.providerId } : {}),
      source: doc.source,
      ...(doc.reason ? { reason: doc.reason } : {}),
    }));

    return {
      models: [...merged.values()],
      aliases,
      generatedAt: new Date(now).toISOString(),
    };
  }

  /**
   * Découverte dynamique d'un provider : `GET /models` côté serveur via le
   * vault. Toute erreur (réseau, HTTP != 2xx, timeout) -> repli sur le registre
   * curaté de ce provider, sans jamais lever d'exception.
   */
  private async discoverProviderModels(userId: string, canonicalProvider: string, providerId: string): Promise<ModelDescriptor[]> {
    const curated = curatedModelsForProvider(providerId).filter((model) => this.curatedRegistry.some((entry) => entry.id === model.id));
    const endpoint = PROVIDER_MODELS_ENDPOINTS[providerId];
    if (!endpoint) return curated;

    const apiKey = await this.vault.getApiKey(userId, canonicalProvider);
    if (!apiKey) return curated;

    try {
      const ids: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < CATALOG_MAX_PAGES; page++) {
        const request = endpoint.buildRequest(apiKey, cursor ?? undefined);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), CATALOG_FETCH_TIMEOUT_MS);
        try {
          const response = await this.fetchImpl(request.url, {
            method: 'GET',
            headers: request.headers,
            signal: controller.signal,
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const body: unknown = await response.json();
          ids.push(...endpoint.extractModelIds(body));
          cursor = endpoint.nextCursor ? endpoint.nextCursor(body) : null;
        } finally {
          clearTimeout(timer);
        }
        if (!cursor) break;
      }

      const uniqueIds = [...new Set(ids)];
      // RÈGLE : ne logger QUE les ids de modèles (jamais la réponse brute ni la clé).
      logger.info('[ModelCatalog] modèles découverts côté serveur', { provider: providerId, modelIds: uniqueIds });

      const curatedById = new Map(curated.map((model) => [model.id.toLowerCase(), model]));
      return uniqueIds.map((id) => curatedById.get(id.toLowerCase()) ?? buildInferredDescriptor({ id, providerId, displayName: id }));
    } catch (error) {
      logger.warn('[ModelCatalog] provider indisponible, repli sur le registre curaté', {
        provider: providerId,
        modelIds: curated.map((model) => model.id),
        reason: errorMessageOf(error),
      });
      return curated;
    }
  }

  /**
   * Passage `inferred` -> `verified` + `verifiedAt` UNIQUEMENT après un test de
   * capability explicite (appelé par un futur endpoint de probe, US-J9-03+).
   * Met à jour les entrées de cache de l'utilisateur pour ce provider.
   * Retourne le nombre de descripteurs passés à `verified`.
   */
  markModelVerified(userId: string, providerId: string, modelId: string, verifiedAt?: string): number {
    const at = verifiedAt ?? new Date(this.now()).toISOString();
    const normalizedId = modelId.trim().toLowerCase();
    let updated = 0;
    for (const [key, entry] of this.cache) {
      if (!key.startsWith(`${userId}:`) || entry.providerId !== providerId) continue;
      for (const descriptor of entry.descriptors) {
        if (descriptor.id.toLowerCase() === normalizedId && descriptor.provenance === 'inferred') {
          descriptor.provenance = 'verified';
          descriptor.verifiedAt = at;
          updated += 1;
        }
      }
    }
    return updated;
  }

  /** Résout un alias legacy (collection Mongo) vers le descripteur courant du catalogue. */
  async resolveAlias(userId: string, alias: string): Promise<ModelDescriptor | null> {
    const doc = await LegacyModelAlias.findOne({ alias: normalizeLegacyAlias(alias) }).lean();
    if (!doc) return null;
    const catalog = await this.getCatalog(userId);
    const targetId = doc.targetModelId.trim().toLowerCase();
    return (
      catalog.models.find((model) => model.id.toLowerCase() === targetId && (!doc.providerId || model.providerId === doc.providerId)) ??
      null
    );
  }

  /** Purge toutes les entrées de cache d'un utilisateur (ex. suppression de clé). */
  invalidateUser(userId: string): void {
    for (const key of [...this.cache.keys()]) {
      if (key.startsWith(`${userId}:`)) this.cache.delete(key);
    }
  }

  /** Taille du cache (tests uniquement). */
  getCacheSize(): number {
    return this.cache.size;
  }
}

export function createModelCatalogService(deps?: ModelCatalogServiceDeps): ModelCatalogService {
  return new ModelCatalogService(deps);
}

export const modelCatalogService = new ModelCatalogService();
