/**
 * Miroir front des types du contrat pivot `ModelDescriptor` (J9-LLM / US-J9-01).
 *
 * Les schémas Zod vivent côté backend (`backend/src/domain/llm/modelDescriptor.ts`) ;
 * ce fichier expose les MÊMES types côté front pour les formulaires dynamiques
 * (US-J9-08), sans tirer de dépendance serveur dans le bundle.
 *
 * RÈGLE : tout changement de forme doit être fait d'abord dans le contrat backend,
 * puis répercuté ici. Aucun secret n'est jamais typé ici.
 */

export const PARAMETER_CONTROL_VALUES = ['slider', 'select', 'number', 'toggle', 'json_schema'] as const;

export type ParameterControl = (typeof PARAMETER_CONTROL_VALUES)[number];

export interface VisibleWhenCondition {
  parameter: string;
  op: 'equals' | 'not_equals';
  value: unknown;
}

export interface ParameterDefinition {
  /** Nom canonique du paramètre (ex. `temperature`, `reasoningEffort`). */
  name: string;
  /** Libellé humain. */
  label: string;
  /** Contrôle de formulaire (détermine le widget, aucun `if provider`). */
  control: ParameterControl;
  /** Description optionnelle (tooltip). */
  description?: string;
  /** Bornes pour slider/number. */
  min?: number;
  max?: number;
  step?: number;
  /** Options pour select. */
  options?: Array<{ value: unknown; label: string }>;
  /** Valeur par défaut appliquée quand le paramètre est absent. */
  defaultValue?: unknown;
  /** `disables[]` : désactive d'autres paramètres selon la valeur courante. */
  disables?: Array<{ when?: unknown; parameters: string[] }>;
  /** Conditions d'affichage (plusieurs = ET). */
  visibleWhen?: VisibleWhenCondition[];
}

export const MODEL_STATUS_VALUES = ['active', 'preview', 'deprecated'] as const;

export type ModelStatus = (typeof MODEL_STATUS_VALUES)[number];

export interface ModelCapabilities {
  streaming: boolean;
  toolCalling: boolean;
  strictStructuredOutputs: boolean;
  vision: boolean;
  audio: boolean;
  reasoning: boolean;
  promptCaching: boolean;
  // US-J9-12 : ajout additif (rétrocompatible, défaut false côté schéma backend).
  imageGeneration: boolean;
  imageModification: boolean;
  videoGeneration: boolean;
  mapsGrounding: boolean;
  webSearchGrounding: boolean;
  webFetch: boolean;
  webSearchTool: boolean;
  voiceInput: boolean;
}

export interface ModelLimits {
  contextWindow: number;
  maxOutputTokens: number;
}

export interface ModelPricing {
  inputPerMillion?: number;
  outputPerMillion?: number;
  currency: string;
}

export const PROVENANCE_VALUES = ['curated', 'inferred', 'verified'] as const;

export type Provenance = (typeof PROVENANCE_VALUES)[number];

export interface ModelDescriptor {
  id: string;
  providerId: string;
  displayName: string;
  family: string;
  status: ModelStatus;
  replacedBy?: string;
  limits: ModelLimits;
  capabilities: ModelCapabilities;
  supportedParameters: ParameterDefinition[];
  pricing?: ModelPricing;
  provenance: Provenance;
  verifiedAt?: string;
}

export interface LLMExecutionConfig {
  modelId?: string;
  providerId?: string;
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  thinkingBudgetTokens?: number;
  responseFormat?: 'text' | 'json' | 'json_schema';
  jsonSchema?: Record<string, unknown>;
  enableTools?: boolean;
  enablePromptCaching?: boolean;
}

export interface CompatibilityViolation {
  rule: string;
  message: string;
  parameters: string[];
}

// ---------------------------------------------------------------------------
// Helpers front (miroir des fonctions pures backend — pas de Zod côté client)
// ---------------------------------------------------------------------------

/** Noms de paramètres mutuellement exclusifs avec `temperature`. */
export const TEMPERATURE_EXCLUDED_WITH_REASONING = ['reasoningEffort', 'thinkingBudgetTokens'] as const;

/** Évalue `visibleWhen` d'un paramètre contre la config courante. */
export function isParameterVisible(param: ParameterDefinition, config: LLMExecutionConfig): boolean {
  if (!param.visibleWhen || param.visibleWhen.length === 0) return true;
  const configRecord = config as Record<string, unknown>;
  return param.visibleWhen.every((cond) => {
    const actual = configRecord[cond.parameter];
    return cond.op === 'not_equals' ? actual !== cond.value : actual === cond.value;
  });
}

/** Paramètres visibles pour une config donnée (pilote l'affichage des champs). */
export function getVisibleParameters(descriptor: ModelDescriptor, config: LLMExecutionConfig): ParameterDefinition[] {
  return descriptor.supportedParameters.filter((p) => isParameterVisible(p, config));
}

/** Applique les règles `disables[]` du descripteur. */
export function getDisabledParameters(descriptor: ModelDescriptor, config: LLMExecutionConfig): string[] {
  const disabled = new Set<string>();
  const configRecord = config as Record<string, unknown>;
  for (const param of descriptor.supportedParameters) {
    const currentValue = configRecord[param.name];
    if (currentValue === undefined) continue;
    for (const rule of param.disables ?? []) {
      if (rule.when === undefined || rule.when === currentValue) {
        for (const target of rule.parameters) disabled.add(target);
      }
    }
  }
  return [...disabled];
}
