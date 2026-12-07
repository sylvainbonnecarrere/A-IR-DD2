/**
 * @file keyValidator.port.ts
 * @description Port DIP `KeyValidatorPort` pour POST /api/llm/credentials/test
 * (J8-SEC / US-SEC-02). Implémentation par défaut : check de FORMAT par provider
 * (aucun appel réseau) ; remplacée par l'adapter réel du provider (registry)
 * en US-SEC-03. La clé n'est jamais loggée ni stockée.
 */
import type { LLMProviderRegistry, ValidateKeyResult } from '../../domain/llm/llmProviderRegistry.types';
import { normalizeCredentialProvider } from '../../utils/providerUtils';

export interface KeyValidatorPort {
  validate(provider: string, apiKey: string): Promise<ValidateKeyResult>;
}

const KEY_FORMAT_PATTERNS: Record<string, RegExp> = {
  OpenAI: /^sk-(?:proj-)?[A-Za-z0-9_-]{20,}$/,
  Anthropic: /^sk-ant-[A-Za-z0-9_-]{20,}$/,
  Gemini: /^AIza[A-Za-z0-9_-]{30,}$/,
  Grok: /^xai-[A-Za-z0-9_-]{20,}$/,
  Mistral: /^[A-Za-z0-9]{32}$/,
  Perplexity: /^pplx-[A-Za-z0-9_-]{20,}$/,
  Qwen: /^sk-[A-Za-z0-9_-]{20,}$/,
  'Kimi K2': /^sk-[A-Za-z0-9_-]{20,}$/,
  DeepSeek: /^sk-[A-Za-z0-9_-]{20,}$/,
  // US-J9-20 : Amazon Bedrock — la credential vault est un JSON
  // { accessKeyId, secretAccessKey, sessionToken?, region? } (jamais un bearer).
  'Amazon Bedrock': /^\{[\s\S]*"accessKeyId"[\s\S]*"secretAccessKey"[\s\S]*\}$/,
};

const GENERIC_KEY_PATTERN = /^[A-Za-z0-9_-]{8,512}$/;

/**
 * Validateur par défaut (US-SEC-02) : check de format uniquement.
 * Un provider inconnu retombe sur le pattern générique (longueur + charset).
 */
export function createFormatKeyValidator(): KeyValidatorPort {
  return {
    async validate(provider: string, apiKey: string): Promise<ValidateKeyResult> {
      const normalized = normalizeCredentialProvider(provider) ?? provider;
      const pattern = KEY_FORMAT_PATTERNS[normalized] ?? GENERIC_KEY_PATTERN;
      return { valid: pattern.test(apiKey), capabilities: [] };
    },
  };
}

/**
 * Validateur branché sur les vrais adapters (US-SEC-03) : délègue à
 * `registry.get(provider).validateKey(apiKey)` (appel réseau léger côté serveur) ;
 * repli sur le check de format US-SEC-02 pour les providers sans adapter.
 * La clé n'est jamais loggée ni stockée.
 */
export function createAdapterKeyValidator(
  registry: LLMProviderRegistry,
  fallback: KeyValidatorPort = createFormatKeyValidator(),
): KeyValidatorPort {
  return {
    async validate(provider: string, apiKey: string): Promise<ValidateKeyResult> {
      const adapter = registry.get(provider);
      if (!adapter) return fallback.validate(provider, apiKey);
      try {
        return await adapter.validateKey(apiKey);
      } catch {
        return { valid: false };
      }
    },
  };
}
