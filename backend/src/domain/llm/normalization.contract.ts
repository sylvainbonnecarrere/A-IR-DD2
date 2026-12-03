import { z } from 'zod';

import type { CompatibilityViolation, LLMExecutionConfig, ModelDescriptor } from './modelDescriptor';
import { checkCompatibility, getDisabledParameters } from './modelDescriptor';
import type { UnifiedChatRequest } from './unifiedChat.types';

/**
 * Contrat de normalisation des requêtes LLM (J9-LLM / US-J9-04).
 *
 * RÈGLE D'OR (revue archis) : la normalisation n'est JAMAIS silencieuse.
 * Toute passe `normalizeRequest` retourne la liste des ajustements appliqués
 * (`NormalizationAdjustment[]` : champ, ancienne→nouvelle valeur, raison) ;
 * chaque ajustement est loggé (sans secret) ET remonté dans le flux SSE
 * (chunk `normalization_adjustments`) pour être signalé à l'utilisateur
 * (accepter/corriger). En tâche background (futur Tim, J10) : loggés +
 * flaggués dans le run.
 *
 * La normalisation s'appuie EXACTEMENT sur les règles de `checkCompatibility`
 * et `getDisabledParameters` du descripteur (US-J9-01) — aucune règle en dur
 * ici : ajouter une règle = une branche dans `checkCompatibility` + test.
 *
 * RÈGLE CONSERVATRICE : un modèle `provenance: 'inferred'` (profil minimal
 * sûr, capacités inconnues) n'est JAMAIS normalisé côté requête — on ne sait
 * pas ce que le modèle supporte, donc on ne touche à rien (les golden tests
 * et les providers non curatés restent byte-identiques).
 *
 * RÈGLE ZERO-SECRET : aucun champ de secret n'existe ici ; les valeurs
 * transportées sont des valeurs de configuration (jamais une clé API).
 */

// ---------------------------------------------------------------------------
// Ajustement de normalisation (remonté à l'utilisateur, jamais silencieux)
// ---------------------------------------------------------------------------

export const NormalizationAdjustmentSchema = z.object({
  /** Champ ajusté (ex. `outputConfig.temperature`, `tools`). */
  field: z.string().min(1),
  /** Règle de compatibilité déclenchée (ex. `temperature-vs-reasoning`). */
  rule: z.string().min(1),
  /** Raison lisible par l'utilisateur. */
  reason: z.string().min(1),
  /** Valeur avant normalisation (valeur de config, jamais un secret). */
  previousValue: z.unknown().optional(),
  /** Valeur après normalisation (`undefined` = champ retiré). */
  newValue: z.unknown().optional(),
});

export type NormalizationAdjustment = z.infer<typeof NormalizationAdjustmentSchema>;

/** Résultat d'une passe de normalisation : requête corrigée + ajustements. */
export interface NormalizeRequestResult {
  request: UnifiedChatRequest;
  adjustments: NormalizationAdjustment[];
}

// ---------------------------------------------------------------------------
// Normalisation d'une `LLMExecutionConfig` (configs legacy d'anciens workflows)
// ---------------------------------------------------------------------------

export interface NormalizeExecutionConfigResult {
  config: LLMExecutionConfig;
  adjustments: NormalizationAdjustment[];
}

const adjustment = (field: string, rule: string, reason: string, previousValue: unknown, newValue: unknown): NormalizationAdjustment => ({
  field,
  rule,
  reason,
  ...(previousValue !== undefined ? { previousValue } : {}),
  ...(newValue !== undefined ? { newValue } : {}),
});

/**
 * Applique les règles de compatibilité du descripteur à une config d'exécution
 * (legacy ou non) et retourne la config corrigée + les ajustements appliqués.
 * Fonction PURE. Ordre : `disables[]` d'abord, puis les violations de
 * `checkCompatibility` (la résolution garde le raisonnement, retire la
 * `temperature` en conflit, etc.).
 */
export function normalizeExecutionConfig(descriptor: ModelDescriptor, config: LLMExecutionConfig): NormalizeExecutionConfigResult {
  const next: LLMExecutionConfig = { ...config };
  const adjustments: NormalizationAdjustment[] = [];
  const configRecord = next as Record<string, unknown>;

  // 1. Règles `disables[]` du descripteur (ex. thinkingBudgetTokens désactive temperature).
  for (const disabledParam of getDisabledParameters(descriptor, next)) {
    if (configRecord[disabledParam] === undefined) continue;
    const disabler = descriptor.supportedParameters.find((p) =>
      (p.disables ?? []).some(
        (rule) => rule.parameters.includes(disabledParam) && (rule.when === undefined || rule.when === configRecord[p.name]),
      ),
    );
    adjustments.push(
      adjustment(
        disabledParam,
        'parameter-disabled-by-descriptor',
        `Le paramètre '${disabledParam}' est désactivé par '${disabler?.name ?? disabledParam}' sur le modèle '${descriptor.id}'`,
        configRecord[disabledParam],
        undefined,
      ),
    );
    delete configRecord[disabledParam];
  }

  // 2. Violations de `checkCompatibility` — résolution déterministe.
  for (const violation of checkCompatibility(descriptor, next)) {
    switch (violation.rule) {
      case 'temperature-vs-reasoning':
        adjustments.push(
          adjustment(
            'temperature',
            violation.rule,
            `temperature retirée : mutuellement exclusif avec le raisonnement sur le modèle '${descriptor.id}'`,
            next.temperature,
            undefined,
          ),
        );
        delete next.temperature;
        break;
      case 'json_schema-requires-strict-structured-outputs':
        adjustments.push(
          adjustment(
            'responseFormat',
            violation.rule,
            `responseFormat rétrogradé de 'json_schema' à 'json' : le modèle '${descriptor.id}' ne supporte pas strictStructuredOutputs`,
            next.responseFormat,
            'json',
          ),
        );
        next.responseFormat = 'json';
        if (next.jsonSchema !== undefined) {
          adjustments.push(
            adjustment(
              'jsonSchema',
              violation.rule,
              'jsonSchema retiré : inutilisable sans strictStructuredOutputs',
              next.jsonSchema,
              undefined,
            ),
          );
          delete next.jsonSchema;
        }
        break;
      case 'json_schema-requires-schema':
        adjustments.push(
          adjustment(
            'responseFormat',
            violation.rule,
            "responseFormat rétrogradé de 'json_schema' à 'json' : aucun jsonSchema fourni",
            next.responseFormat,
            'json',
          ),
        );
        next.responseFormat = 'json';
        break;
      case 'prompt-caching-unsupported':
        adjustments.push(
          adjustment(
            'enablePromptCaching',
            violation.rule,
            `enablePromptCaching désactivé : non supporté par le modèle '${descriptor.id}'`,
            next.enablePromptCaching,
            false,
          ),
        );
        next.enablePromptCaching = false;
        break;
      case 'tools-unsupported':
        adjustments.push(
          adjustment(
            'enableTools',
            violation.rule,
            `enableTools désactivé : toolCalling non supporté par le modèle '${descriptor.id}'`,
            next.enableTools,
            false,
          ),
        );
        next.enableTools = false;
        break;
      case 'parameter-not-supported-by-model': {
        const param = violation.parameters[0];
        if (configRecord[param] === undefined) break; // déjà retiré par une règle précédente
        adjustments.push(
          adjustment(
            param,
            violation.rule,
            `Le paramètre '${param}' n'est pas supporté par le modèle '${descriptor.id}' : retiré`,
            configRecord[param],
            undefined,
          ),
        );
        delete configRecord[param];
        break;
      }
      default:
        break;
    }
  }

  return { config: next, adjustments };
}

// ---------------------------------------------------------------------------
// Normalisation d'une `UnifiedChatRequest` (passe des adapters avant l'appel HTTP)
// ---------------------------------------------------------------------------

/** Champ de la requête unifiée correspondant à un champ de `LLMExecutionConfig`. */
const REQUEST_FIELD_BY_CONFIG_FIELD: Record<string, string> = {
  temperature: 'outputConfig.temperature',
  maxTokens: 'outputConfig.maxTokens',
  reasoningEffort: 'outputConfig.reasoningEffort',
  thinkingBudgetTokens: 'outputConfig.thinkingBudgetTokens',
  responseFormat: 'outputConfig.format',
  jsonSchema: 'outputConfig.jsonSchema',
  enableTools: 'tools',
  enablePromptCaching: 'outputConfig.enablePromptCaching',
};

/**
 * Passe de normalisation d'une requête unifiée AVANT l'appel HTTP sortant,
 * pilotée par le descripteur du modèle (jamais de règle en dur provider).
 *
 * - modèle `provenance: 'inferred'` (capacités inconnues) → AUCUN ajustement,
 *   requête transmise telle quelle (règle conservatrice, goldens intacts) ;
 * - modèle curaté/vérifié → règles `checkCompatibility` + `disables[]`
 *   appliquées, ajustements retournés (champ de la requête, ancienne→nouvelle
 *   valeur, raison) pour être remontés à l'utilisateur.
 */
export function normalizeUnifiedRequest(descriptor: ModelDescriptor, req: UnifiedChatRequest): NormalizeRequestResult {
  if (descriptor.provenance === 'inferred') {
    return { request: req, adjustments: [] };
  }

  const outputConfig = req.outputConfig ?? {};
  const view: LLMExecutionConfig = {
    modelId: req.model,
    providerId: req.provider,
    ...(outputConfig.temperature !== undefined && { temperature: outputConfig.temperature }),
    ...(outputConfig.maxTokens !== undefined && { maxTokens: outputConfig.maxTokens }),
    ...(outputConfig.reasoningEffort !== undefined && { reasoningEffort: outputConfig.reasoningEffort }),
    ...(outputConfig.thinkingBudgetTokens !== undefined && { thinkingBudgetTokens: outputConfig.thinkingBudgetTokens }),
    ...(outputConfig.jsonSchema !== undefined
      ? { responseFormat: 'json_schema' as const, jsonSchema: outputConfig.jsonSchema }
      : outputConfig.format === 'json'
        ? { responseFormat: 'json' as const }
        : {}),
    ...(req.tools !== undefined && req.tools.length > 0 && { enableTools: true }),
  };

  const { config: fixed, adjustments: configAdjustments } = normalizeExecutionConfig(descriptor, view);

  const nextOutputConfig: NonNullable<UnifiedChatRequest['outputConfig']> = { ...outputConfig };
  let nextTools = req.tools;

  if (outputConfig.temperature !== undefined && fixed.temperature === undefined) delete nextOutputConfig.temperature;
  if (outputConfig.maxTokens !== undefined && fixed.maxTokens === undefined) delete nextOutputConfig.maxTokens;
  if (outputConfig.reasoningEffort !== undefined && fixed.reasoningEffort === undefined) delete nextOutputConfig.reasoningEffort;
  if (outputConfig.thinkingBudgetTokens !== undefined && fixed.thinkingBudgetTokens === undefined)
    delete nextOutputConfig.thinkingBudgetTokens;
  if (outputConfig.jsonSchema !== undefined && fixed.jsonSchema === undefined) delete nextOutputConfig.jsonSchema;
  if (outputConfig.jsonSchema !== undefined && fixed.responseFormat === 'json') nextOutputConfig.format = 'json';
  if (req.tools !== undefined && req.tools.length > 0 && fixed.enableTools === false) nextTools = undefined;

  const adjustments: NormalizationAdjustment[] = configAdjustments.map((a) => ({
    ...a,
    field: REQUEST_FIELD_BY_CONFIG_FIELD[a.field] ?? a.field,
  }));

  const request: UnifiedChatRequest = { ...req };
  if (req.outputConfig !== undefined) request.outputConfig = nextOutputConfig;
  if (nextTools !== req.tools) request.tools = nextTools;

  return { request, adjustments };
}

// ---------------------------------------------------------------------------
// Défauts effectifs (insight-09 §4) + validateur brouillon/release (prépare J10)
// ---------------------------------------------------------------------------

/**
 * Config par défaut EFFECTIVE d'un modèle, construite côté consommateur :
 * `defaultValue` de chaque `supportedParameters` + défauts du schéma
 * (`enableTools: true`, `enablePromptCaching: false`). `LLMExecutionConfigSchema`
 * restant `.partial()`, c'est CETTE fonction qui applique les défauts quand la
 * clé est absente (insight-09 §4).
 */
export function getDefaultConfig(descriptor: ModelDescriptor): LLMExecutionConfig {
  const config: LLMExecutionConfig = {
    modelId: descriptor.id,
    providerId: descriptor.providerId,
    enableTools: true,
    enablePromptCaching: false,
  };
  const record = config as Record<string, unknown>;
  for (const param of descriptor.supportedParameters) {
    if (param.defaultValue !== undefined) record[param.name] = param.defaultValue;
  }
  return config;
}

export const COMPATIBILITY_VALIDATION_MODE_VALUES = ['draft', 'release'] as const;
export type CompatibilityValidationMode = (typeof COMPATIBILITY_VALIDATION_MODE_VALUES)[number];

export interface CompatibilityValidation {
  mode: CompatibilityValidationMode;
  /** draft = tolérant (les violations sont signalées mais n'empêchent pas l'itération) ; release = strict (refusée si violation). */
  accepted: boolean;
  violations: CompatibilityViolation[];
}

/**
 * Validateur de compatibilité esquissé (prépare J10) :
 * - mode `draft` (canvas) : tolérant — un brouillon invalide ne bloque pas
 *   l'itération, les violations sont retournées pour affichage ;
 * - mode `release` (activation/publication) : strict — toute violation refuse
 *   la release (`accepted: false`).
 */
export function validateCompatibility(
  descriptor: ModelDescriptor,
  config: LLMExecutionConfig,
  mode: CompatibilityValidationMode,
): CompatibilityValidation {
  const violations = checkCompatibility(descriptor, config);
  return { mode, accepted: mode === 'draft' ? true : violations.length === 0, violations };
}
