/**
 * US-J9-08 — `useResolvedLLMConfig` : config LLM résolue depuis le catalogue
 * (`GET /api/llm/models`) pour un (providerId, modelId) donné.
 *
 * - résout l'alias legacy si l'id est inconnu du catalogue ;
 * - retrouve le `ModelDescriptor` (scope provider puis global) ;
 * - réconcilie la config stockée avec le descripteur (`reconcileConfigWithDescriptor`) :
 *   paramètres compatibles conservés, défauts pour les nouveaux, invalides/exclus nettoyés ;
 * - expose les ajustements (à afficher : bannière accepter/corriger, jamais silencieux),
 *   les violations restantes, et les flags d'état du modèle (déprécié + `replacedBy`,
 *   `provenance: 'inferred'` = UI prudente).
 *
 * Aucun `if provider === …` : tout est piloté par le descripteur.
 */

import { useCallback, useMemo } from 'react';

import { useModelCatalog } from './useModelCatalog';
import {
  checkConfigCompatibility,
  getDefaultExecutionConfig,
  reconcileConfigWithDescriptor,
  type ConfigAdjustment,
} from '../utils/llm/reconcileConfigWithDescriptor';
import type { CompatibilityViolation, LLMExecutionConfig, ModelDescriptor } from '../types/llm/modelDescriptor.types';

export { reconcileConfigWithDescriptor } from '../utils/llm/reconcileConfigWithDescriptor';
export type { ConfigAdjustment, ReconcileResult } from '../utils/llm/reconcileConfigWithDescriptor';

export interface UseResolvedLLMConfigParams {
  providerId?: string;
  modelId?: string;
  /** Config stockée (ex. `llmExecutionConfig` de l'instance) — peut être partielle. */
  storedConfig?: LLMExecutionConfig;
}

export interface UseResolvedLLMConfigResult {
  loading: boolean;
  error: string | null;
  catalogReady: boolean;
  /** Descripteur résolu — null si le modèle est inconnu du catalogue (ex. provider local). */
  descriptor: ModelDescriptor | null;
  /** Id effectif après résolution d'alias (peut différer de `modelId`). */
  resolvedModelId: string;
  resolvedProviderId: string;
  /** Alias appliqué (ancien id -> id canonique), ou null. */
  aliasApplied: string | null;
  /** Config résolue : stockée réconciliée + défauts du descripteur. */
  config: LLMExecutionConfig;
  /** Ajustements appliqués par la réconciliation (à afficher à l'utilisateur). */
  adjustments: ConfigAdjustment[];
  /** Violations de compatibilité restantes (mode brouillon tolérant). */
  violations: CompatibilityViolation[];
  isDeprecated: boolean;
  replacedBy?: string;
  isInferred: boolean;
  /** Reconcile la config courante vers un autre modèle (changement de modèle). */
  reconcileToModel: (nextModelId: string) => { config: LLMExecutionConfig; adjustments: ConfigAdjustment[] };
}

export function useResolvedLLMConfig(params: UseResolvedLLMConfigParams): UseResolvedLLMConfigResult {
  const { providerId, modelId, storedConfig } = params;
  const { loading, error, findDescriptor, resolveAlias, models } = useModelCatalog();

  const resolvedModelId = useMemo(() => {
    if (!modelId) return '';
    if (providerId && findDescriptor(providerId, modelId)) return modelId;
    return resolveAlias(modelId, providerId) ?? modelId;
  }, [modelId, providerId, findDescriptor, resolveAlias]);

  const aliasApplied = useMemo(() => {
    if (!modelId || !providerId) return null;
    if (findDescriptor(providerId, modelId)) return null;
    const target = resolveAlias(modelId, providerId);
    return target && target !== modelId ? target : null;
  }, [modelId, providerId, findDescriptor, resolveAlias]);

  const descriptor = useMemo(() => {
    if (!providerId || !resolvedModelId) return null;
    return findDescriptor(providerId, resolvedModelId);
  }, [providerId, resolvedModelId, findDescriptor]);

  const reconciled = useMemo(() => {
    if (!descriptor) {
      return {
        config: {
          ...(storedConfig ?? {}),
          ...(modelId ? { modelId: resolvedModelId || modelId } : {}),
          ...(providerId ? { providerId } : {}),
        },
        adjustments: [] as ConfigAdjustment[],
      };
    }
    const defaults = getDefaultExecutionConfig(descriptor);
    const merged: LLMExecutionConfig = { ...defaults, ...(storedConfig ?? {}) };
    return reconcileConfigWithDescriptor(merged, descriptor);
  }, [descriptor, storedConfig, modelId, resolvedModelId, providerId]);

  const violations = useMemo(
    () => (descriptor ? checkConfigCompatibility(descriptor, reconciled.config) : []),
    [descriptor, reconciled.config],
  );

  const reconcileToModel = useCallback(
    (nextModelId: string) => {
      if (!providerId) return { config: reconciled.config, adjustments: [] };
      const nextDescriptor = findDescriptor(providerId, nextModelId) ?? models.find((m) => m.id === nextModelId) ?? null;
      if (!nextDescriptor) return { config: reconciled.config, adjustments: [] };
      return reconcileConfigWithDescriptor(reconciled.config, nextDescriptor);
    },
    [providerId, findDescriptor, models, reconciled.config],
  );

  return {
    loading,
    error,
    catalogReady: models.length > 0,
    descriptor,
    resolvedModelId,
    resolvedProviderId: providerId ?? descriptor?.providerId ?? '',
    aliasApplied,
    config: reconciled.config,
    adjustments: reconciled.adjustments,
    violations,
    isDeprecated: descriptor?.status === 'deprecated',
    replacedBy: descriptor?.replacedBy,
    isInferred: descriptor?.provenance === 'inferred',
    reconcileToModel,
  };
}

export type { ModelDescriptor };
