/**
 * US-J9-08 — `useModelCatalog` : accès React au catalogue `GET /api/llm/models`
 * (US-J9-02). Cache module TTL 6 h (miroir du TTL serveur), rechargement explicite
 * via `refresh()`. Fournit la résolution descripteur/alias utilisée par
 * `useResolvedLLMConfig` et `<LLMConfigForm />`.
 *
 * Zéro-secret : seul le JWT de session circule (voir `modelCatalogClient`).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchModelCatalog, ModelCatalogClientError } from '../services/llm/modelCatalogClient';
import type { LegacyModelAlias, ModelCatalogResponse } from '../types/llm/modelCatalog.types';
import { CATALOG_CACHE_TTL_MS, normalizeLegacyAlias } from '../types/llm/modelCatalog.types';
import type { ModelDescriptor } from '../types/llm/modelDescriptor.types';

interface CatalogCacheEntry {
  data: ModelCatalogResponse;
  fetchedAt: number;
}

let catalogCache: CatalogCacheEntry | null = null;
let inFlight: Promise<ModelCatalogResponse> | null = null;

async function loadCatalog(force = false): Promise<ModelCatalogResponse> {
  if (!force && catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return catalogCache.data;
  }
  if (inFlight) return inFlight;
  inFlight = fetchModelCatalog()
    .then((data) => {
      catalogCache = { data, fetchedAt: Date.now() };
      return data;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export interface UseModelCatalogResult {
  models: ModelDescriptor[];
  aliases: LegacyModelAlias[];
  generatedAt: string | null;
  loading: boolean;
  error: string | null;
  /** Recharge le catalogue depuis l'API (ignore le cache TTL). */
  refresh: () => Promise<void>;
  /** Descripteur d'un modèle (scope provider d'abord, puis global) — null si inconnu. */
  findDescriptor: (providerId: string, modelId: string) => ModelDescriptor | null;
  /** Résout un ancien id via la table des alias legacy — retourne l'id canonique ou null. */
  resolveAlias: (modelId: string, providerId?: string) => string | null;
  /** Liste des modèles d'un provider (triés : actifs d'abord, dépréciés ensuite). */
  modelsForProvider: (providerId: string) => ModelDescriptor[];
}

export function useModelCatalog(): UseModelCatalogResult {
  const [data, setData] = useState<ModelCatalogResponse | null>(() => catalogCache?.data ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await loadCatalog(true);
      setData(next);
    } catch (err) {
      setError(err instanceof ModelCatalogClientError ? err.message : 'Catalogue indisponible');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
      setData(catalogCache.data);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    loadCatalog()
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ModelCatalogClientError ? err.message : 'Catalogue indisponible');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const findDescriptor = useCallback(
    (providerId: string, modelId: string): ModelDescriptor | null => {
      if (!data || !modelId) return null;
      const scoped = data.models.find((m) => m.providerId === providerId && m.id === modelId);
      if (scoped) return scoped;
      return data.models.find((m) => m.id === modelId) ?? null;
    },
    [data],
  );

  const resolveAlias = useCallback(
    (modelId: string, providerId?: string): string | null => {
      if (!data || !modelId) return null;
      const alias = data.aliases.find(
        (a) =>
          normalizeLegacyAlias(a.alias) === normalizeLegacyAlias(modelId) && (!providerId || !a.providerId || a.providerId === providerId),
      );
      return alias ? alias.targetModelId : null;
    },
    [data],
  );

  const modelsForProvider = useCallback(
    (providerId: string): ModelDescriptor[] => {
      if (!data) return [];
      return data.models
        .filter((m) => m.providerId === providerId)
        .sort((a, b) => {
          const rank = (m: ModelDescriptor) => (m.status === 'deprecated' ? 1 : 0);
          return rank(a) - rank(b) || a.id.localeCompare(b.id);
        });
    },
    [data],
  );

  return useMemo(
    () => ({
      models: data?.models ?? [],
      aliases: data?.aliases ?? [],
      generatedAt: data?.generatedAt ?? null,
      loading,
      error,
      refresh,
      findDescriptor,
      resolveAlias,
      modelsForProvider,
    }),
    [data, loading, error, refresh, findDescriptor, resolveAlias, modelsForProvider],
  );
}
