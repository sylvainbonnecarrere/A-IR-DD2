/**
 * Miroir front de `normalizeProviderId` backend (`llmProviderRegistry.ts`) :
 * l'enum front `LLMProvider` ('OpenAI', 'Kimi K2', …) → l'id catalogue ('openai', 'kimi', …).
 * Aucun `if provider` métier ici : simple table d'alias + normalisation.
 */

const PROVIDER_ID_ALIASES: Record<string, string> = {
  anthropic: 'anthropic',
  claude: 'anthropic',
  openai: 'openai',
  gemini: 'gemini',
  google: 'gemini',
  mistral: 'mistral',
  grok: 'grok',
  xai: 'grok',
  perplexity: 'perplexity',
  qwen: 'qwen',
  deepseek: 'deepseek',
  kimi: 'kimi',
  'kimi k2': 'kimi',
  glm: 'glm',
  zhipu: 'glm',
  // US-J9-20 : Amazon Bedrock — 'Amazon Bedrock' -> 'bedrock' (11e provider).
  bedrock: 'bedrock',
  amazon: 'bedrock',
  aws: 'bedrock',
  'amazon bedrock': 'bedrock',
  'amazon-bedrock': 'bedrock',
};

export function normalizeProviderId(provider: string): string {
  const normalized = provider.trim().toLowerCase();
  return PROVIDER_ID_ALIASES[normalized] ?? normalized;
}
