/**
 * US-J9-15 — Options spécifiques par modèle persistées dans
 * `AgentInstance.configuration_json.capabilityConfig: Partial<Record<LLMCapability, Record<string, unknown>>>`
 * (champ optionnel, rétrocompatible).
 *
 * Helpers PURS (aucun I/O) : lecture + défauts de formulaire pilotés par le DESCRIPTEUR
 * (famille/flags du modèle) — jamais par un `if (provider === ...)` : ex. formulaire image
 * Gemini (aspectRatio) vs OpenAI (size/quality).
 */

import { LLMCapability } from '../../types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';

export type CapabilityConfigEntry = Record<string, unknown>;
export type CapabilityConfigMap = Partial<Record<LLMCapability, CapabilityConfigEntry>>;

/** Instance minimale lue par les helpers (rétrocompatible : tout optionnel). */
export interface CapabilityConfigInstanceLike {
  configuration_json?: { capabilityConfig?: unknown } | null;
}

export interface CapabilityFormField {
  name: string;
  label: string;
  options: string[];
  defaultValue: string;
}

const asEntry = (value: unknown): CapabilityConfigEntry | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as CapabilityConfigEntry;
};

/** Entrée `capabilityConfig[capability]` d'une instance — `{}` si absente (rétrocompatible). */
export function readCapabilityConfig(
  instance: CapabilityConfigInstanceLike | null | undefined,
  capability: LLMCapability,
): CapabilityConfigEntry {
  const raw = instance?.configuration_json?.capabilityConfig as CapabilityConfigMap | undefined;
  return asEntry(raw?.[capability]) ?? {};
}

/** Map complète `capabilityConfig` d'une instance (valeurs non objet ignorées). */
export function readCapabilityConfigMap(instance: CapabilityConfigInstanceLike | null | undefined): CapabilityConfigMap {
  const raw = instance?.configuration_json?.capabilityConfig;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const map: CapabilityConfigMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const entry = asEntry(value);
    if (entry && Object.values(LLMCapability).includes(key as LLMCapability)) {
      map[key as LLMCapability] = entry;
    }
  }
  return map;
}

const familyOf = (descriptor: ModelDescriptor | null | undefined): string =>
  (descriptor?.family ?? descriptor?.id ?? '').toLowerCase();

/**
 * Champs de formulaire exposés par une capability, avec options et défaut,
 * pilotés par le descripteur (famille du modèle) — ex. image Gemini vs OpenAI.
 */
export function capabilityFormFields(
  descriptor: ModelDescriptor | null | undefined,
  capability: LLMCapability,
): CapabilityFormField[] {
  const family = familyOf(descriptor);

  if (capability === LLMCapability.ImageGeneration || capability === LLMCapability.ImageModification) {
    if (family.includes('gemini') || family.includes('imagen')) {
      return [
        {
          name: 'aspectRatio',
          label: 'Aspect ratio',
          options: ['1:1', '3:4', '4:3', '9:16', '16:9'],
          defaultValue: '1:1',
        },
        { name: 'imageSize', label: 'Taille', options: ['1K', '2K', '4K'], defaultValue: '1K' },
      ];
    }
    if (family.includes('gpt') || family.includes('dall') || family.includes('openai')) {
      return [
        {
          name: 'size',
          label: 'Taille',
          options: ['1024x1024', '1792x1024', '1024x1792'],
          defaultValue: '1024x1024',
        },
        { name: 'quality', label: 'Qualité', options: ['standard', 'hd'], defaultValue: 'standard' },
      ];
    }
    return [{ name: 'aspectRatio', label: 'Aspect ratio', options: ['1:1', '16:9', '9:16'], defaultValue: '1:1' }];
  }

  if (capability === LLMCapability.VideoGeneration) {
    return [
      { name: 'resolution', label: 'Résolution', options: ['720p', '1080p'], defaultValue: '1080p' },
      { name: 'aspectRatio', label: 'Aspect ratio', options: ['16:9', '9:16'], defaultValue: '16:9' },
    ];
  }

  if (capability === LLMCapability.MapsGrounding) {
    return [
      { name: 'units', label: 'Unités', options: ['metric', 'imperial'], defaultValue: 'metric' },
      { name: 'defaultLatitude', label: 'Latitude par défaut', options: ['48.8566'], defaultValue: '48.8566' },
      { name: 'defaultLongitude', label: 'Longitude par défaut', options: ['2.3522'], defaultValue: '2.3522' },
    ];
  }

  if (
    capability === LLMCapability.WebSearchGrounding ||
    capability === LLMCapability.WebFetchTool ||
    capability === LLMCapability.WebSearchToolAnthropic
  ) {
    return [
      { name: 'maxResults', label: 'Résultats max', options: ['3', '5', '10'], defaultValue: '5' },
      { name: 'language', label: 'Langue', options: ['auto', 'fr', 'en'], defaultValue: 'auto' },
    ];
  }

  return [];
}

/** Valeurs par défaut d'une capability, dérivées du descripteur (jamais du provider). */
export function capabilityFormDefaults(
  descriptor: ModelDescriptor | null | undefined,
  capability: LLMCapability,
): CapabilityConfigEntry {
  const defaults: CapabilityConfigEntry = {};
  for (const field of capabilityFormFields(descriptor, capability)) {
    defaults[field.name] = field.defaultValue;
  }
  return defaults;
}

/** Options effectives d'une capability = défauts descripteur surchargés par `capabilityConfig[cap]`. */
export function resolveCapabilityOptions(
  descriptor: ModelDescriptor | null | undefined,
  stored: CapabilityConfigEntry | null | undefined,
  capability: LLMCapability,
): CapabilityConfigEntry {
  const defaults = capabilityFormDefaults(descriptor, capability);
  const entry = asEntry(stored) ?? {};
  const allowed = new Set(capabilityFormFields(descriptor, capability).map((field) => field.name));
  const merged: CapabilityConfigEntry = { ...defaults };
  for (const [key, value] of Object.entries(entry)) {
    if (allowed.size === 0 || allowed.has(key)) {
      merged[key] = value;
    }
  }
  return merged;
}

/** Ne garde que les clés autorisées d'une entrée `capabilityConfig` (ex. clés d'un `WebSearchParams`). */
export function pickKnownKeys(
  entry: CapabilityConfigEntry | null | undefined,
  keys: readonly string[],
): CapabilityConfigEntry {
  const source = asEntry(entry) ?? {};
  const allowed = new Set(keys);
  const picked: CapabilityConfigEntry = {};
  for (const [key, value] of Object.entries(source)) {
    if (allowed.has(key)) picked[key] = value;
  }
  return picked;
}

/**
 * Construit le patch `configuration_json` à persister pour une capability
 * (shape `capabilityConfig[capability] = options`) — fonction pure, l'appelant
 * passe le résultat à `updateInstanceConfig`.
 */
export function buildCapabilityConfigPatch(
  instance: CapabilityConfigInstanceLike | null | undefined,
  capability: LLMCapability,
  options: CapabilityConfigEntry,
): { capabilityConfig: CapabilityConfigMap } {
  const current = readCapabilityConfigMap(instance);
  return { capabilityConfig: { ...current, [capability]: { ...options } } };
}
