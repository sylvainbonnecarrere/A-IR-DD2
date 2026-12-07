/**
 * @file llmProviderRegistry.ts
 * @description Implémentation du contrat `LLMProviderRegistry` (J8-SEC / US-SEC-00,
 * impl US-SEC-03). OCP : ajouter un provider = enregistrer un nouvel adapter,
 * zéro modification du proxy. Pilote 1 : Anthropic (`adapters/anthropic.adapter.ts`).
 * Les ids logiques (`anthropic`, `claude`, `Anthropic`) sont normalisés en minuscules
 * avec alias ; aucun secret n'entre ici.
 */
import type { ILLMProviderAdapter, LLMProviderRegistry } from '../../domain/llm/llmProviderRegistry.types';
import { createAnthropicProviderAdapter } from './adapters/anthropic.adapter';
import { createOpenAIProviderAdapter } from './adapters/openai.adapter';
import { createGeminiProviderAdapter } from './adapters/gemini.adapter';
import { createMistralProviderAdapter } from './adapters/mistral.adapter';
import { createGrokProviderAdapter } from './adapters/grok.adapter';
import { createQwenProviderAdapter } from './adapters/qwen.adapter';
import { createPerplexityProviderAdapter } from './adapters/perplexity.adapter';
import { createKimiProviderAdapter } from './adapters/kimi.adapter';
import { createDeepSeekProviderAdapter } from './adapters/deepseek.adapter';
import { createGlmProviderAdapter } from './adapters/glm.adapter';
import { createBedrockProviderAdapter } from './adapters/bedrock.adapter';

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
  // US-J9-20 : Amazon Bedrock (11e provider) — alias nom d'affichage + ids courts.
  bedrock: 'bedrock',
  amazon: 'bedrock',
  aws: 'bedrock',
  'amazon bedrock': 'bedrock',
  'amazon-bedrock': 'bedrock',
};

export function normalizeProviderId(provider: string): string {
  return provider.trim().toLowerCase();
}

export class LLMProviderRegistryImpl implements LLMProviderRegistry {
  private readonly adapters = new Map<string, ILLMProviderAdapter>();

  constructor(
    adapters: ILLMProviderAdapter[] = [
      createAnthropicProviderAdapter(),
      createOpenAIProviderAdapter(),
      createGeminiProviderAdapter(),
      createMistralProviderAdapter(),
      createGrokProviderAdapter(),
      createQwenProviderAdapter(),
      createPerplexityProviderAdapter(),
      createKimiProviderAdapter(),
      createDeepSeekProviderAdapter(),
      createGlmProviderAdapter(),
      createBedrockProviderAdapter(),
    ],
  ) {
    for (const adapter of adapters) {
      this.register(adapter);
    }
  }

  register(adapter: ILLMProviderAdapter): void {
    this.adapters.set(normalizeProviderId(adapter.provider), adapter);
  }

  get(provider: string): ILLMProviderAdapter | undefined {
    const normalized = normalizeProviderId(provider);
    return this.adapters.get(PROVIDER_ID_ALIASES[normalized] ?? normalized);
  }

  list(): string[] {
    return [...this.adapters.keys()];
  }
}

export function createLLMProviderRegistry(adapters?: ILLMProviderAdapter[]): LLMProviderRegistryImpl {
  return new LLMProviderRegistryImpl(adapters);
}

export const llmProviderRegistry: LLMProviderRegistry = createLLMProviderRegistry();
