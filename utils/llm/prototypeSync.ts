/**
 * US-J9-09 — Prototype vs instance : detach-on-edit.
 *
 * Logique PURE (aucun I/O) qui pilote :
 * - `prototypeVersion` : version du prototype (`updated_at`) figée sur l'instance
 *   à l'instanciation / à la synchronisation ;
 * - `customizedFields` : liste des champs personnalisés sur l'instance
 *   (ex. 'model', 'llmExecutionConfig.temperature') ;
 * - copy-on-write : l'instance embarque une config complète et autonome, elle reste
 *   100 % exécutable même si le prototype évolue ou est supprimé.
 *
 * Rétrocompat : une instance sans `prototypeId` / `customizedFields` se comporte
 * exactement comme avant (`normalizeCustomizedFields(undefined) === []`,
 * `hasPrototypeLink` false).
 */

import type { LLMExecutionConfig } from '../../types/llm/modelDescriptor.types';

export const LLM_EXECUTION_CONFIG_FIELD = 'llmExecutionConfig';

/** Champ `customizedFields` pour un paramètre de la config d'exécution LLM. */
export const llmParamField = (paramName: string): string => `${LLM_EXECUTION_CONFIG_FIELD}.${paramName}`;

/** Champs de configuration_json issus du prototype (sync/reset/diff). */
export const PROTOTYPE_MAPPED_FIELDS = [
  'role',
  'model',
  'llmProvider',
  'systemPrompt',
  'tools',
  'outputConfig',
  'webSearchParams',
  'capabilities',
  'historyConfig',
  'localLLMProfileId',
  LLM_EXECUTION_CONFIG_FIELD,
] as const;

export type InstanceConfigLike = Record<string, unknown> | null | undefined;
export type PrototypeLike = Record<string, unknown> | null | undefined;

const deepClone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

const deepEqual = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a as object);
  const bKeys = Object.keys(b as object);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
};

/**
 * Migration lecture : toute valeur non tableau (champ absent sur les anciens
 * documents) devient `[]` — comportement actuel inchangé.
 */
export function normalizeCustomizedFields(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((field): field is string => typeof field === 'string' && field.length > 0);
}

/** Vrai si l'instance est liée à un prototype (detach-on-edit applicable). */
export function hasPrototypeLink(instance: { prototypeId?: string | null } | null | undefined): boolean {
  return typeof instance?.prototypeId === 'string' && instance.prototypeId.length > 0;
}

/** Version du prototype à figer sur l'instance (son `updated_at`). */
export function prototypeVersionOf(prototype: { updated_at?: string } | null | undefined): string | undefined {
  return prototype?.updated_at || undefined;
}

/** Marque un champ comme personnalisé (dédupliqué, ordre stable). */
export function markFieldCustomized(fields: string[] | undefined, field: string): string[] {
  const normalized = normalizeCustomizedFields(fields);
  return normalized.includes(field) ? normalized : [...normalized, field];
}

export function isFieldCustomized(fields: string[] | undefined, field: string): boolean {
  return normalizeCustomizedFields(fields).includes(field);
}

/** Retire un champ de la liste des personnalisés (après reset). */
export function removeCustomizedField(fields: string[] | undefined, field: string): string[] {
  return normalizeCustomizedFields(fields).filter((entry) => entry !== field);
}

/**
 * Diff instance vs prototype : champs personnalisés effectifs.
 * - champs top-level de `PROTOTYPE_MAPPED_FIELDS` différents → champ tel quel ;
 * - `llmExecutionConfig` comparée paramètre par paramètre → `llmExecutionConfig.<param>`.
 */
export function computeCustomizedFields(instanceConfig: InstanceConfigLike, prototype: PrototypeLike): string[] {
  if (!prototype) return [];
  const fields: string[] = [];
  for (const key of PROTOTYPE_MAPPED_FIELDS) {
    if (key === LLM_EXECUTION_CONFIG_FIELD) {
      const instanceLlm = (instanceConfig?.[key] ?? undefined) as Record<string, unknown> | undefined;
      const prototypeLlm = (prototype[key] ?? undefined) as Record<string, unknown> | undefined;
      if (instanceLlm === undefined && prototypeLlm === undefined) continue;
      const paramNames = new Set([...Object.keys(instanceLlm ?? {}), ...Object.keys(prototypeLlm ?? {})]);
      for (const paramName of paramNames) {
        if (!deepEqual((instanceLlm ?? {})[paramName] ?? null, (prototypeLlm ?? {})[paramName] ?? null)) {
          fields.push(llmParamField(paramName));
        }
      }
      continue;
    }
    if (!deepEqual(instanceConfig?.[key] ?? null, prototype[key] ?? null)) {
      fields.push(key);
    }
  }
  return fields;
}

/**
 * Reset d'un champ selon le prototype.
 * - `llmExecutionConfig.<param>` : restaure ce paramètre (supprimé si absent du
 *   prototype → retombe sur le défaut du descripteur) ;
 * - `llmExecutionConfig` ou champ top-level : restauré depuis le prototype
 *   (supprimé si absent du prototype).
 */
export function resetFieldFromPrototype<T extends Record<string, unknown>>(
  instanceConfig: T | null | undefined,
  prototype: PrototypeLike,
  field: string,
): T {
  const base: Record<string, unknown> = { ...(instanceConfig ?? {}) };
  if (field.startsWith(`${LLM_EXECUTION_CONFIG_FIELD}.`)) {
    const paramName = field.slice(LLM_EXECUTION_CONFIG_FIELD.length + 1);
    const prototypeLlm = (prototype?.[LLM_EXECUTION_CONFIG_FIELD] ?? {}) as Record<string, unknown>;
    const nextLlm: Record<string, unknown> = { ...((base[LLM_EXECUTION_CONFIG_FIELD] as Record<string, unknown>) ?? {}) };
    if (prototypeLlm[paramName] === undefined) delete nextLlm[paramName];
    else nextLlm[paramName] = deepClone(prototypeLlm[paramName]);
    base[LLM_EXECUTION_CONFIG_FIELD] = nextLlm;
    return base as T;
  }
  if (prototype && prototype[field] !== undefined) {
    base[field] = deepClone(prototype[field]);
  } else {
    delete base[field];
  }
  return base as T;
}

export interface SyncWithPrototypeResult<T> {
  config: T;
  prototypeVersion?: string;
  customizedFields: string[];
}

/**
 * « Synchroniser avec le prototype » : copie tous les champs mappés du prototype
 * dans la config de l'instance (valeurs clonées — copy-on-write), conserve les
 * sections runtime (position, links, tasks, logs, errors), vide `customizedFields`
 * et fige la nouvelle `prototypeVersion`.
 */
export function syncConfigWithPrototype<T extends Record<string, unknown>>(
  instanceConfig: T | null | undefined,
  prototype: PrototypeLike,
): SyncWithPrototypeResult<T> {
  const base: Record<string, unknown> = { ...(instanceConfig ?? {}) };
  if (prototype) {
    for (const key of PROTOTYPE_MAPPED_FIELDS) {
      if (prototype[key] === undefined) delete base[key];
      else base[key] = deepClone(prototype[key]);
    }
  }
  return {
    config: base as T,
    prototypeVersion: prototypeVersionOf(prototype as { updated_at?: string } | null | undefined),
    customizedFields: [],
  };
}

/**
 * Copy-on-write à l'instanciation : snapshot complet et autonome de la config du
 * prototype (l'instance reste exécutable même si le prototype est modifié/supprimé).
 */
export function snapshotPrototypeConfig(prototype: PrototypeLike, position: { x: number; y: number }): Record<string, unknown> {
  const config: Record<string, unknown> = {
    position,
    links: [],
    tasks: [],
    logs: [],
    errors: [],
  };
  if (prototype) {
    for (const key of PROTOTYPE_MAPPED_FIELDS) {
      if (prototype[key] !== undefined) config[key] = deepClone(prototype[key]);
    }
  }
  return config;
}

export type { LLMExecutionConfig };
