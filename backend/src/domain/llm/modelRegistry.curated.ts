import type { ModelDescriptor } from './modelDescriptor';
import { buildInferredDescriptor } from './modelDescriptor';

/**
 * Registre curaté versionné (J9-LLM / US-J9-02, insight-09 §1) : quelques
 * modèles par provider prioritaire, revus à la main contre la doc provider.
 *
 * C'est la COUCHE 1 du catalogue hybride (`ModelCatalogService`) et le REPLI
 * quand un provider est down : le catalogue ne casse jamais.
 *
 * RÈGLES :
 * - `provenance: 'curated'` + `verifiedAt` = date de vérification de la doc
 *   provider (revue humaine, diff reviewable dans les PRs) ;
 * - migration vers une collection Mongo UNIQUEMENT si le catalogue grossit ;
 * - aucun secret ici (zero-secret) : ids, capacités, limites, pricing publics.
 */

/** Date de vérification de la doc provider pour les entrées ci-dessous. */
export const CURATED_REGISTRY_VERIFIED_AT = '2026-12-03T09:00:00.000Z';

/**
 * US-J9-04 : paramètres de sortie structurée déclarés pour les modèles
 * `strictStructuredOutputs: true` — sinon la règle `parameter-not-supported-by-model`
 * de `checkCompatibility` retirerait un `responseFormat` pourtant valide.
 */
const STRUCTURED_OUTPUT_PARAMETERS = [
  {
    name: 'responseFormat',
    label: 'Format de sortie',
    control: 'select' as const,
    options: [
      { value: 'text', label: 'text' },
      { value: 'json', label: 'json' },
      { value: 'json_schema', label: 'json_schema (strict)' },
    ],
    defaultValue: 'text',
  },
  {
    name: 'jsonSchema',
    label: 'Schéma JSON (strict)',
    control: 'json_schema' as const,
    visibleWhen: [{ parameter: 'responseFormat', op: 'equals' as const, value: 'json_schema' }],
  },
];

export const CURATED_MODEL_REGISTRY: ModelDescriptor[] = [
  {
    id: 'claude-sonnet-5-5',
    providerId: 'anthropic',
    displayName: 'Claude Sonnet 5.5',
    family: 'claude',
    status: 'active',
    limits: { contextWindow: 200_000, maxOutputTokens: 64_000 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: true,
      promptCaching: true,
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
        max: 64_000,
        defaultValue: 4_096,
      },
      {
        name: 'thinkingBudgetTokens',
        label: 'Budget de thinking (tokens)',
        control: 'number',
        min: 1_024,
        defaultValue: 8_192,
        disables: [{ when: undefined, parameters: ['temperature'] }],
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 3, outputPerMillion: 15, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'claude-opus-5-5',
    providerId: 'anthropic',
    displayName: 'Claude Opus 5.5',
    family: 'claude',
    status: 'active',
    limits: { contextWindow: 200_000, maxOutputTokens: 64_000 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: true,
      promptCaching: true,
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
        max: 64_000,
        defaultValue: 4_096,
      },
      {
        name: 'thinkingBudgetTokens',
        label: 'Budget de thinking (tokens)',
        control: 'number',
        min: 1_024,
        defaultValue: 8_192,
        disables: [{ when: undefined, parameters: ['temperature'] }],
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 15, outputPerMillion: 75, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'claude-haiku-5-5',
    providerId: 'anthropic',
    displayName: 'Claude Haiku 5.5',
    family: 'claude',
    status: 'active',
    limits: { contextWindow: 200_000, maxOutputTokens: 64_000 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: true,
      promptCaching: true,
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
        max: 64_000,
        defaultValue: 4_096,
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 1, outputPerMillion: 5, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'claude-opus-5-1',
    providerId: 'anthropic',
    displayName: 'Claude Opus 5.1',
    family: 'claude',
    status: 'active',
    limits: { contextWindow: 200_000, maxOutputTokens: 32_000 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: true,
      promptCaching: true,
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
        max: 32_000,
        defaultValue: 4_096,
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 15, outputPerMillion: 75, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'gpt-5',
    providerId: 'openai',
    displayName: 'GPT-5',
    family: 'gpt',
    status: 'active',
    limits: { contextWindow: 400_000, maxOutputTokens: 128_000 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: true,
      promptCaching: true,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 2,
        step: 0.1,
        defaultValue: 1,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 128_000,
        defaultValue: 4_096,
      },
      {
        name: 'reasoningEffort',
        label: 'Reasoning effort',
        control: 'select',
        options: [
          { value: 'none', label: 'none' },
          { value: 'low', label: 'low' },
          { value: 'medium', label: 'medium' },
          { value: 'high', label: 'high' },
        ],
        defaultValue: 'medium',
        // US-J9-05 (insight-13 §1) : `when` explicite excluant 'none', aligné sur
        // `checkCompatibility` (reasoningEffort 'none' = pas de raisonnement).
        disables: [
          { when: 'low', parameters: ['temperature'] },
          { when: 'medium', parameters: ['temperature'] },
          { when: 'high', parameters: ['temperature'] },
        ],
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 1.25, outputPerMillion: 10, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'gpt-5-mini',
    providerId: 'openai',
    displayName: 'GPT-5 mini',
    family: 'gpt',
    status: 'active',
    limits: { contextWindow: 400_000, maxOutputTokens: 128_000 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: true,
      promptCaching: true,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 2,
        step: 0.1,
        defaultValue: 1,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 128_000,
        defaultValue: 4_096,
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 0.25, outputPerMillion: 2, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'gpt-4o',
    providerId: 'openai',
    displayName: 'GPT-4o (déprécié)',
    family: 'gpt',
    status: 'deprecated',
    replacedBy: 'gpt-5',
    limits: { contextWindow: 128_000, maxOutputTokens: 16_384 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: false,
      promptCaching: false,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 2,
        step: 0.1,
        defaultValue: 1,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 16_384,
        defaultValue: 4_096,
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'glm-4.6',
    providerId: 'glm',
    displayName: 'GLM-4.6 (Zhipu)',
    family: 'glm',
    status: 'active',
    limits: { contextWindow: 200_000, maxOutputTokens: 128_000 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: false,
      audio: false,
      reasoning: true,
      promptCaching: false,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 1,
        step: 0.1,
        defaultValue: 0.6,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 128_000,
        defaultValue: 4_096,
      },
      {
        // US-J9-07 : natif Zhipu = `thinking: { type: 'enabled'|'disabled' }` ;
        // `reasoningEffort` est mappé dessus par l'adapter glm ('none' -> disabled).
        name: 'reasoningEffort',
        label: 'Reasoning (thinking)',
        control: 'select',
        options: [
          { value: 'none', label: 'none (désactivé)' },
          { value: 'low', label: 'activé' },
          { value: 'medium', label: 'activé' },
          { value: 'high', label: 'activé' },
        ],
        defaultValue: 'medium',
        disables: [
          { when: 'low', parameters: ['temperature'] },
          { when: 'medium', parameters: ['temperature'] },
          { when: 'high', parameters: ['temperature'] },
        ],
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 0.6, outputPerMillion: 2.4, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'glm-4-plus',
    providerId: 'glm',
    displayName: 'GLM-4 Plus (Zhipu)',
    family: 'glm',
    status: 'active',
    limits: { contextWindow: 128_000, maxOutputTokens: 8_192 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: false,
      audio: false,
      reasoning: false,
      promptCaching: false,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 1,
        step: 0.1,
        defaultValue: 0.6,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 8_192,
        defaultValue: 4_096,
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 0.14, outputPerMillion: 0.55, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'mistral-large-latest',
    providerId: 'mistral',
    displayName: 'Mistral Large (latest)',
    family: 'mistral',
    status: 'active',
    limits: { contextWindow: 128_000, maxOutputTokens: 16_384 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: true,
      audio: false,
      reasoning: false,
      promptCaching: false,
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
        max: 16_384,
        defaultValue: 4_096,
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 2, outputPerMillion: 6, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'deepseek-chat',
    providerId: 'deepseek',
    displayName: 'DeepSeek Chat (V3.x)',
    family: 'deepseek',
    status: 'active',
    limits: { contextWindow: 64_000, maxOutputTokens: 8_192 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: false,
      audio: false,
      reasoning: false,
      promptCaching: true,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 2,
        step: 0.1,
        defaultValue: 0.1,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 8_192,
        defaultValue: 4_000,
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 0.27, outputPerMillion: 1.1, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'deepseek-reasoner',
    providerId: 'deepseek',
    displayName: 'DeepSeek Reasoner (R1)',
    family: 'deepseek',
    status: 'active',
    limits: { contextWindow: 64_000, maxOutputTokens: 32_000 },
    capabilities: {
      streaming: true,
      // L'adapter DeepSeek n'envoie PAS les tools aux modèles reasoning (doc provider).
      toolCalling: false,
      strictStructuredOutputs: false,
      vision: false,
      audio: false,
      reasoning: true,
      promptCaching: true,
    },
    supportedParameters: [
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 32_000,
        defaultValue: 32_000,
      },
    ],
    pricing: { inputPerMillion: 0.55, outputPerMillion: 2.19, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'qwen-plus',
    providerId: 'qwen',
    displayName: 'Qwen Plus (DashScope)',
    family: 'qwen',
    status: 'active',
    limits: { contextWindow: 128_000, maxOutputTokens: 8_192 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: false,
      vision: true,
      audio: false,
      reasoning: false,
      promptCaching: true,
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
        max: 8_192,
        defaultValue: 4_096,
      },
    ],
    pricing: { inputPerMillion: 0.4, outputPerMillion: 1.2, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'qwen-max',
    providerId: 'qwen',
    displayName: 'Qwen Max (DashScope)',
    family: 'qwen',
    status: 'active',
    limits: { contextWindow: 32_000, maxOutputTokens: 8_192 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: false,
      vision: false,
      audio: false,
      reasoning: false,
      promptCaching: true,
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
        max: 8_192,
        defaultValue: 4_096,
      },
    ],
    pricing: { inputPerMillion: 1.6, outputPerMillion: 6.4, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'kimi-k2',
    providerId: 'kimi',
    displayName: 'Kimi K2 (Moonshot)',
    family: 'kimi',
    status: 'active',
    limits: { contextWindow: 256_000, maxOutputTokens: 8_192 },
    capabilities: {
      streaming: true,
      toolCalling: true,
      strictStructuredOutputs: true,
      vision: false,
      audio: false,
      reasoning: true,
      promptCaching: false,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 1,
        step: 0.1,
        defaultValue: 0.6,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 8_192,
        defaultValue: 4_096,
      },
      {
        name: 'reasoningEffort',
        label: 'Reasoning effort',
        control: 'select',
        options: [
          { value: 'none', label: 'none' },
          { value: 'low', label: 'low' },
          { value: 'medium', label: 'medium' },
          { value: 'high', label: 'high' },
        ],
        defaultValue: 'medium',
        disables: [
          { when: 'low', parameters: ['temperature'] },
          { when: 'medium', parameters: ['temperature'] },
          { when: 'high', parameters: ['temperature'] },
        ],
      },
      ...STRUCTURED_OUTPUT_PARAMETERS,
    ],
    pricing: { inputPerMillion: 0.6, outputPerMillion: 2.4, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
  {
    id: 'sonar',
    providerId: 'perplexity',
    displayName: 'Sonar (Perplexity)',
    family: 'perplexity',
    status: 'active',
    limits: { contextWindow: 128_000, maxOutputTokens: 8_192 },
    capabilities: {
      streaming: true,
      toolCalling: false,
      strictStructuredOutputs: false,
      vision: false,
      audio: false,
      reasoning: false,
      promptCaching: false,
    },
    supportedParameters: [
      {
        name: 'temperature',
        label: 'Temperature',
        control: 'slider',
        min: 0,
        max: 1,
        step: 0.1,
        defaultValue: 0.2,
      },
      {
        name: 'maxTokens',
        label: 'Max tokens',
        control: 'number',
        min: 1,
        max: 8_192,
        defaultValue: 4_096,
      },
    ],
    pricing: { inputPerMillion: 1, outputPerMillion: 1, currency: 'USD' },
    provenance: 'curated',
    verifiedAt: CURATED_REGISTRY_VERIFIED_AT,
  },
];

/** Recherche un modèle curaté par id canonique (insensible à la casse). */
export function findCuratedModel(id: string): ModelDescriptor | undefined {
  const normalized = id.trim().toLowerCase();
  return CURATED_MODEL_REGISTRY.find((model) => model.id.toLowerCase() === normalized);
}

/** Tous les modèles curatés d'un provider (id logique du registre, ex. `openai`). */
export function curatedModelsForProvider(providerId: string): ModelDescriptor[] {
  return CURATED_MODEL_REGISTRY.filter((model) => model.providerId === providerId);
}

/**
 * US-J9-04 : résout le descripteur effectif d'une requête `(providerId, modelId)`
 * SANS I/O (pas de vault, pas de Mongo) : modèle curaté du provider d'abord, puis
 * curaté d'un autre provider (id identique), sinon profil conservateur
 * `buildInferredDescriptor` (`provenance: 'inferred'` — la normalisation côté
 * requête ne touche alors à rien, règle conservatrice US-J9-04).
 */
export function resolveModelDescriptor(providerId: string, modelId: string): ModelDescriptor {
  const normalizedId = modelId.trim().toLowerCase();
  const providerScoped = CURATED_MODEL_REGISTRY.find((model) => model.providerId === providerId && model.id.toLowerCase() === normalizedId);
  const curated = providerScoped ?? findCuratedModel(modelId);
  if (curated) return curated;
  return buildInferredDescriptor({ id: modelId, providerId, family: providerId });
}
