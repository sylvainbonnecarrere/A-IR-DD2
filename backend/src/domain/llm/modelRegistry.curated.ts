import type { ModelDescriptor } from './modelDescriptor';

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
export const CURATED_REGISTRY_VERIFIED_AT = '2026-12-02T09:00:00.000Z';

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
    ],
    pricing: { inputPerMillion: 3, outputPerMillion: 15, currency: 'USD' },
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
        disables: [{ parameters: ['temperature'] }],
      },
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
    ],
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
