/**
 * US-J9-08 — Réconciliation d'une `LLMExecutionConfig` avec un `ModelDescriptor`.
 *
 * Fonctions PURES (miroir front des règles backend `backend/src/domain/llm/`, sans Zod
 * côté client) : au changement de modèle, `reconcileConfigWithDescriptor` garde les
 * paramètres compatibles, applique les défauts pour les nouveaux, nettoie les invalides
 * et exclus, et retourne les ajustements pour qu'ils soient AFFICHÉS à l'utilisateur
 * (bannière accepter/corriger — la normalisation n'est jamais silencieuse).
 *
 * Règle conservatrice : un modèle `provenance: 'inferred'` (capacités inconnues) ne
 * fait JAMAIS perdre de paramètres à l'utilisateur — on garde la config telle quelle
 * (moins les exclusions déclarées) et on n'applique aucun défaut non déclaré.
 */

import type {
  CompatibilityViolation,
  LLMExecutionConfig,
  ModelDescriptor,
  ParameterDefinition,
} from '../../types/llm/modelDescriptor.types';
import { getDisabledParameters } from '../../types/llm/modelDescriptor.types';

/** Ajustement de réconciliation/normalisation affiché à l'utilisateur (jamais un secret). */
export interface ConfigAdjustment {
  /** Champ ajusté (ex. `temperature`). */
  field: string;
  /** Règle déclenchée (ex. `temperature-vs-reasoning`). */
  rule: string;
  /** Raison lisible. */
  reason: string;
  /** Valeur avant (`undefined` = absent). */
  previousValue?: unknown;
  /** Valeur après (`undefined` = champ retiré). */
  newValue?: unknown;
}

export interface ReconcileResult {
  config: LLMExecutionConfig;
  adjustments: ConfigAdjustment[];
}

const adjustment = (field: string, rule: string, reason: string, previousValue: unknown, newValue: unknown): ConfigAdjustment => ({
  field,
  rule,
  reason,
  ...(previousValue !== undefined ? { previousValue } : {}),
  ...(newValue !== undefined ? { newValue } : {}),
});

/**
 * Config par défaut EFFECTIVE d'un modèle (miroir de `getDefaultConfig` backend) :
 * `defaultValue` de chaque paramètre supporté + défauts du schéma
 * (`enableTools: true`, `enablePromptCaching: false`).
 */
export function getDefaultExecutionConfig(descriptor: ModelDescriptor): LLMExecutionConfig {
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

/**
 * Violations de compatibilité d'une config avec un descripteur (miroir front de
 * `checkCompatibility` backend — mêmes règles, aucun `if provider`).
 */
export function checkConfigCompatibility(descriptor: ModelDescriptor, config: LLMExecutionConfig): CompatibilityViolation[] {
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

  if (config.enableTools && !descriptor.capabilities.toolCalling) {
    violations.push({
      rule: 'tools-unsupported',
      message: 'enableTools=true exige capabilities.toolCalling=true sur le modèle',
      parameters: ['enableTools'],
    });
  }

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
 * Résout les violations de compatibilité de façon déterministe (miroir de
 * `normalizeExecutionConfig` backend) et retourne config corrigée + ajustements.
 */
export function normalizeExecutionConfigForDescriptor(descriptor: ModelDescriptor, config: LLMExecutionConfig): ReconcileResult {
  const next: LLMExecutionConfig = { ...config };
  const adjustments: ConfigAdjustment[] = [];
  const record = next as Record<string, unknown>;

  for (const disabledParam of getDisabledParameters(descriptor, next)) {
    if (record[disabledParam] === undefined) continue;
    const disabler = descriptor.supportedParameters.find((p) =>
      (p.disables ?? []).some(
        (rule) => rule.parameters.includes(disabledParam) && (rule.when === undefined || rule.when === record[p.name]),
      ),
    );
    adjustments.push(
      adjustment(
        disabledParam,
        'parameter-disabled-by-descriptor',
        `Le paramètre '${disabledParam}' est désactivé par '${disabler?.name ?? disabledParam}' sur le modèle '${descriptor.id}'`,
        record[disabledParam],
        undefined,
      ),
    );
    delete record[disabledParam];
  }

  for (const violation of checkConfigCompatibility(descriptor, next)) {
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
        if (record[param] === undefined) break;
        adjustments.push(
          adjustment(
            param,
            violation.rule,
            `Le paramètre '${param}' n'est pas supporté par le modèle '${descriptor.id}' : retiré`,
            record[param],
            undefined,
          ),
        );
        delete record[param];
        break;
      }
      default:
        break;
    }
  }

  return { config: next, adjustments };
}

const PARAMETER_DRIVEN_FIELDS = new Set([
  'temperature',
  'maxTokens',
  'reasoningEffort',
  'thinkingBudgetTokens',
  'responseFormat',
  'jsonSchema',
  'enableTools',
  'enablePromptCaching',
]);

/**
 * Réconcilie une config courante avec le descripteur d'un NOUVEAU modèle
 * (changement de modèle dans le formulaire) :
 *
 * - les paramètres déclarés par le nouveau descripteur sont conservés tels quels ;
 * - les paramètres non déclarés sont retirés (avec ajustement), SAUF si le modèle est
 *   `provenance: 'inferred'` (capacités inconnues = conservateur : on ne retire rien) ;
 * - les paramètres supportés mais absents reçoivent leur `defaultValue` (sauf modèle
 *   `inferred`, où aucun défaut n'est imposé) ;
 * - les exclusions `disables[]` et violations de compatibilité sont résolues
 *   (config nettoyée + ajustements retournés pour affichage) ;
 * - `modelId`/`providerId` pointent vers le nouveau modèle.
 *
 * Fonction PURE — aucun `if provider`.
 */
export function reconcileConfigWithDescriptor(current: LLMExecutionConfig, newDescriptor: ModelDescriptor): ReconcileResult {
  const inferred = newDescriptor.provenance === 'inferred';
  const supportedNames = new Set(newDescriptor.supportedParameters.map((p: ParameterDefinition) => p.name));
  const next: LLMExecutionConfig = { ...current, modelId: newDescriptor.id, providerId: newDescriptor.providerId };
  const record = next as Record<string, unknown>;
  const adjustments: ConfigAdjustment[] = [];

  for (const field of Object.keys(record)) {
    if (field === 'modelId' || field === 'providerId') continue;
    if (!PARAMETER_DRIVEN_FIELDS.has(field)) continue;
    if (supportedNames.has(field)) continue;
    if (inferred) continue; // conservateur : capacités inconnues, on ne touche à rien
    adjustments.push(
      adjustment(
        field,
        'parameter-not-supported-by-model',
        `Le paramètre '${field}' n'est pas supporté par le modèle '${newDescriptor.id}' : retiré`,
        record[field],
        undefined,
      ),
    );
    delete record[field];
  }

  if (!inferred) {
    for (const param of newDescriptor.supportedParameters) {
      if (record[param.name] === undefined && param.defaultValue !== undefined) {
        record[param.name] = param.defaultValue;
        adjustments.push(
          adjustment(
            param.name,
            'default-applied-on-model-change',
            `Valeur par défaut '${String(param.defaultValue)}' appliquée pour '${param.name}' (modèle '${newDescriptor.id}')`,
            undefined,
            param.defaultValue,
          ),
        );
      }
    }
  }

  // Règle conservatrice (miroir backend) : modèle `inferred` = AUCUN ajustement imposé.
  if (inferred) {
    return { config: next, adjustments };
  }

  const normalized = normalizeExecutionConfigForDescriptor(newDescriptor, next);
  return { config: normalized.config, adjustments: [...adjustments, ...normalized.adjustments] };
}
