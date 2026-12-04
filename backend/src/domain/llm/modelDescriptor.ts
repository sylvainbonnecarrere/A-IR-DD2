import { z } from 'zod';

/**
 * Contrat pivot déclaratif `ModelDescriptor` (J9-LLM / US-J9-01).
 *
 * Domaine pur : schémas Zod + types dérivés + fonctions pures de compatibilité,
 * zéro dépendance Express/Mongoose, consommable des deux côtés :
 * - backend = normalisation des requêtes (US-J9-04) ;
 * - frontend = formulaires dynamiques (US-J9-08), sans aucun `if provider === …`.
 *
 * RÈGLE ZERO-SECRET : aucun champ de secret n'existe ici. Le descripteur décrit
 * les capacités et les paramètres d'un modèle, jamais une clé.
 *
 * RÈGLE RÉTROCOMPATIBILITÉ (SEC-03b) : ce module est un AJOUT au contrat figé
 * `domain/llm/` — il ne modifie aucun schéma existant.
 */

// ---------------------------------------------------------------------------
// Paramètres exposés par un modèle (drivent les formulaires dynamiques)
// ---------------------------------------------------------------------------

export const PARAMETER_CONTROL_VALUES = ['slider', 'select', 'number', 'toggle', 'json_schema'] as const;

export const ParameterControlSchema = z.enum(PARAMETER_CONTROL_VALUES);

export type ParameterControl = z.infer<typeof ParameterControlSchema>;

/**
 * Condition d'affichage `visibleWhen` : le paramètre n'est visible que si
 * `params[condition.parameter] === condition.value` (ou `!=` si `op: 'not_equals'`).
 */
export const VisibleWhenConditionSchema = z.object({
  parameter: z.string().min(1),
  op: z.enum(['equals', 'not_equals']).default('equals'),
  value: z.unknown(),
});

export type VisibleWhenCondition = z.infer<typeof VisibleWhenConditionSchema>;

/**
 * Définition déclarative d'un paramètre supporté par un modèle.
 * Le front construit le champ de formulaire à partir de `control` seul.
 */
export const ParameterDefinitionSchema = z.object({
  /** Nom canonique du paramètre (ex. `temperature`, `reasoningEffort`). */
  name: z.string().min(1),
  /** Libellé humain. */
  label: z.string().min(1),
  /** Contrôle de formulaire (détermine le widget, aucun `if provider`). */
  control: ParameterControlSchema,
  /** Description optionnelle (tooltip). */
  description: z.string().optional(),
  /** Bornes pour slider/number. */
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  /** Options pour select. */
  options: z
    .array(
      z.object({
        value: z.unknown(),
        label: z.string().min(1),
      }),
    )
    .optional(),
  /** Valeur par défaut appliquée quand le paramètre est absent. */
  defaultValue: z.unknown().optional(),
  /**
   * `disables[]` : quand ce paramètre est réglé sur une certaine valeur,
   * les paramètres listés sont désactivés (ex. `reasoningEffort` désactive `temperature`).
   */
  disables: z
    .array(
      z.object({
        when: z.unknown().optional(),
        parameters: z.array(z.string().min(1)).min(1),
      }),
    )
    .optional(),
  /** Conditions d'affichage (plusieurs = ET). */
  visibleWhen: z.array(VisibleWhenConditionSchema).optional(),
});

export type ParameterDefinition = z.infer<typeof ParameterDefinitionSchema>;

// ---------------------------------------------------------------------------
// Capacités, limites, statut, provenance
// ---------------------------------------------------------------------------

export const MODEL_STATUS_VALUES = ['active', 'preview', 'deprecated'] as const;

export const ModelStatusSchema = z.enum(MODEL_STATUS_VALUES);

export type ModelStatus = z.infer<typeof ModelStatusSchema>;

export const ModelCapabilitiesSchema = z.object({
  streaming: z.boolean().default(true),
  toolCalling: z.boolean().default(false),
  strictStructuredOutputs: z.boolean().default(false),
  vision: z.boolean().default(false),
  audio: z.boolean().default(false),
  reasoning: z.boolean().default(false),
  promptCaching: z.boolean().default(false),
  // US-J9-12 : ajout additif pur (rétrocompatible) — médias natifs, tools web
  // natifs et entrée vocale. Tout nouveau champ DOIT être `z.boolean().default(false)`.
  imageGeneration: z.boolean().default(false),
  imageModification: z.boolean().default(false),
  videoGeneration: z.boolean().default(false),
  mapsGrounding: z.boolean().default(false),
  webSearchGrounding: z.boolean().default(false),
  webFetch: z.boolean().default(false),
  webSearchTool: z.boolean().default(false),
  voiceInput: z.boolean().default(false),
});

export type ModelCapabilities = z.infer<typeof ModelCapabilitiesSchema>;

export const ModelLimitsSchema = z.object({
  contextWindow: z.number().int().positive(),
  maxOutputTokens: z.number().int().positive(),
});

export type ModelLimits = z.infer<typeof ModelLimitsSchema>;

/** Tarification indicative (par million de tokens), jamais un secret. */
export const ModelPricingSchema = z
  .object({
    inputPerMillion: z.number().nonnegative().optional(),
    outputPerMillion: z.number().nonnegative().optional(),
    currency: z.string().default('USD'),
  })
  .optional();

export type ModelPricing = z.infer<typeof ModelPricingSchema>;

export const PROVENANCE_VALUES = ['curated', 'inferred', 'verified'] as const;

export const ProvenanceSchema = z.enum(PROVENANCE_VALUES);

export type Provenance = z.infer<typeof ProvenanceSchema>;

// ---------------------------------------------------------------------------
// Descripteur pivot
// ---------------------------------------------------------------------------

export const ModelDescriptorSchema = z.object({
  /** Identifiant canonique du modèle (ex. `claude-sonnet-5-5`). */
  id: z.string().min(1),
  /** Provider logique (ex. `anthropic`, `openai`). */
  providerId: z.string().min(1),
  /** Nom d'affichage. */
  displayName: z.string().min(1),
  /** Famille (ex. `claude`, `gpt`, `gemini`). */
  family: z.string().min(1),
  status: ModelStatusSchema,
  /** Si `deprecated`, id du modèle qui le remplace. */
  replacedBy: z.string().min(1).optional(),
  limits: ModelLimitsSchema,
  capabilities: ModelCapabilitiesSchema,
  supportedParameters: z.array(ParameterDefinitionSchema).default([]),
  pricing: ModelPricingSchema,
  /**
   * `provenance` : `curated` (registre revu), `inferred` (découvert via /models,
   * profil conservateur — capacités minimales sûres), `verified` (testé explicitement).
   */
  provenance: ProvenanceSchema,
  /** Date ISO de la dernière vérification explicite (requis si provenance = 'verified'). */
  verifiedAt: z.iso.datetime().optional(),
});

export type ModelDescriptor = z.infer<typeof ModelDescriptorSchema>;

// ---------------------------------------------------------------------------
// Config d'exécution (instanciée à partir du descripteur + choix utilisateur)
// ---------------------------------------------------------------------------

export const LLMExecutionConfigSchema = z
  .object({
    modelId: z.string().min(1),
    providerId: z.string().min(1),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().positive().optional(),
    reasoningEffort: z.enum(['none', 'low', 'medium', 'high']).optional(),
    thinkingBudgetTokens: z.number().int().positive().optional(),
    responseFormat: z.enum(['text', 'json', 'json_schema']).optional(),
    jsonSchema: z.record(z.string(), z.unknown()).optional(),
    enableTools: z.boolean().default(true),
    enablePromptCaching: z.boolean().default(false),
  })
  .partial();

export type LLMExecutionConfig = z.infer<typeof LLMExecutionConfigSchema>;

// ---------------------------------------------------------------------------
// Règles de compatibilité — fonctions PURES et testables
// ---------------------------------------------------------------------------

export interface CompatibilityViolation {
  rule: string;
  message: string;
  parameters: string[];
}

/**
 * Paramètres mutuellement exclusifs avec `temperature` quand le modèle fait
 * du raisonnement natif (reasoningEffort ou thinking.budget_tokens réglé).
 */
export const TEMPERATURE_EXCLUDED_WITH_REASONING = ['reasoningEffort', 'thinkingBudgetTokens'] as const;

/**
 * Retourne la liste des violations de compatibilité pour une config donnée
 * et un descripteur de modèle. Fonction pure : aucun effet de bord.
 *
 * Règles :
 * 1. `temperature` est incompatible avec `reasoningEffort` (hors 'none') et
 *    `thinkingBudgetTokens` (exclusion mutuelle reasoning vs sampling).
 * 2. `responseFormat: 'json_schema'` exige `capabilities.strictStructuredOutputs`
 *    ET la présence de `jsonSchema`.
 * 3. `enablePromptCaching` exige `capabilities.promptCaching`.
 * 4. `enableTools` exige `capabilities.toolCalling`.
 * 5. Tout paramètre réglé doit être déclaré dans `supportedParameters`
 *    (sinon le descripteur ne sait pas comment le rendre/normaliser).
 */
export function checkCompatibility(descriptor: ModelDescriptor, config: LLMExecutionConfig): CompatibilityViolation[] {
  const violations: CompatibilityViolation[] = [];

  const hasReasoningEffort = config.reasoningEffort !== undefined && config.reasoningEffort !== 'none';
  const hasThinkingBudget = config.thinkingBudgetTokens !== undefined;

  if (config.temperature !== undefined && (hasReasoningEffort || hasThinkingBudget)) {
    violations.push({
      rule: 'temperature-vs-reasoning',
      message: 'temperature est mutuellement exclusif avec reasoningEffort (hors "none") et thinkingBudgetTokens',
      parameters: [
        'temperature',
        ...(hasReasoningEffort ? ['reasoningEffort'] : []),
        ...(hasThinkingBudget ? ['thinkingBudgetTokens'] : []),
      ],
    });
  }

  if (config.responseFormat === 'json_schema') {
    if (!descriptor.capabilities.strictStructuredOutputs) {
      violations.push({
        rule: 'json_schema-requires-strict-structured-outputs',
        message: "responseFormat 'json_schema' exige un modèle avec capabilities.strictStructuredOutputs=true",
        parameters: ['responseFormat'],
      });
    }
    if (config.jsonSchema === undefined) {
      violations.push({
        rule: 'json_schema-requires-schema',
        message: "responseFormat 'json_schema' exige la présence de jsonSchema",
        parameters: ['jsonSchema'],
      });
    }
  }

  if (config.enablePromptCaching && !descriptor.capabilities.promptCaching) {
    violations.push({
      rule: 'prompt-caching-unsupported',
      message: 'enablePromptCaching=true exige capabilities.promptCaching=true sur le modèle',
      parameters: ['enablePromptCaching'],
    });
  }

  // Non bloquant : enableTools=false est toujours autorisé, même sans toolCalling.
  if (config.enableTools && !descriptor.capabilities.toolCalling) {
    violations.push({
      rule: 'tools-unsupported',
      message: 'enableTools=true exige capabilities.toolCalling=true sur le modèle',
      parameters: ['enableTools'],
    });
  }

  // Tout paramètre réglé doit être supporté par le descripteur.
  const supportedNames = new Set(descriptor.supportedParameters.map((p) => p.name));
  const setParameters: string[] = [];
  if (config.temperature !== undefined) setParameters.push('temperature');
  if (config.maxTokens !== undefined) setParameters.push('maxTokens');
  if (config.reasoningEffort !== undefined) setParameters.push('reasoningEffort');
  if (config.thinkingBudgetTokens !== undefined) setParameters.push('thinkingBudgetTokens');
  if (config.responseFormat !== undefined) setParameters.push('responseFormat');
  if (config.jsonSchema !== undefined) setParameters.push('jsonSchema');
  if (config.enablePromptCaching) setParameters.push('enablePromptCaching');
  for (const param of setParameters) {
    if (!supportedNames.has(param)) {
      violations.push({
        rule: 'parameter-not-supported-by-model',
        message: `Le paramètre '${param}' n'est pas déclaré dans supportedParameters du modèle '${descriptor.id}'`,
        parameters: [param],
      });
    }
  }

  return violations;
}

/**
 * Applique les règles `disables[]` du descripteur : retourne l'ensemble des
 * noms de paramètres désactivés par la config courante. Fonction pure.
 *
 * Un paramètre `P` avec `disables: [{ when: <v>, parameters: [...] }]` désactive
 * les paramètres listés quand `config[P.name] === <v>` (ou simplement quand
 * `when` est omis et que le paramètre est réglé).
 */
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

/**
 * Évalue `visibleWhen` d'un paramètre : visible si toutes les conditions sont
 * satisfaites par la config courante. Fonction pure.
 */
export function isParameterVisible(param: ParameterDefinition, config: LLMExecutionConfig): boolean {
  if (!param.visibleWhen || param.visibleWhen.length === 0) return true;
  const configRecord = config as Record<string, unknown>;
  return param.visibleWhen.every((cond) => {
    const actual = configRecord[cond.parameter];
    return cond.op === 'not_equals' ? actual !== cond.value : actual === cond.value;
  });
}

/**
 * Retourne les définitions de paramètres visibles pour une config donnée,
 * dans l'ordre déclaré par le descripteur. Fonction pure — c'est CETTE fonction
 * que le front appelle pour décider quels champs afficher (0 `if provider`).
 */
export function getVisibleParameters(descriptor: ModelDescriptor, config: LLMExecutionConfig): ParameterDefinition[] {
  return descriptor.supportedParameters.filter((p) => isParameterVisible(p, config));
}

/**
 * Construit un profil conservateur pour un modèle découvert dynamiquement
 * (`provenance: 'inferred'`) : capacités minimales sûres, aucun paramètre
 * optionnel supposé. Fonction pure conforme à la revue archis 2026-12-02.
 */
export function buildInferredDescriptor(input: {
  id: string;
  providerId: string;
  displayName?: string;
  family?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
}): ModelDescriptor {
  return {
    id: input.id,
    providerId: input.providerId,
    displayName: input.displayName ?? input.id,
    family: input.family ?? input.providerId,
    status: 'active',
    limits: {
      contextWindow: input.contextWindow ?? 128_000,
      maxOutputTokens: input.maxOutputTokens ?? 4_096,
    },
    capabilities: {
      streaming: true,
      toolCalling: false,
      strictStructuredOutputs: false,
      vision: false,
      audio: false,
      reasoning: false,
      promptCaching: false,
      // US-J9-12 : profil conservateur inchangé — aucun média/tool natif déduit.
      imageGeneration: false,
      imageModification: false,
      videoGeneration: false,
      mapsGrounding: false,
      webSearchGrounding: false,
      webFetch: false,
      webSearchTool: false,
      voiceInput: false,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 1,
        step: 0.1,
        defaultValue: 0.7,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        defaultValue: 1_024,
      },
    ],
    provenance: 'inferred',
  };
}
