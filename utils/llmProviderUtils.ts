/**
 * Frontend LLM Provider Utilities
 * SOLID Single Responsibility: Credential & Config Validation
 */

import type { LLMConfig } from '../types';

// Provider classification
const LOCAL_PROVIDERS = ['LLM local (on premise)'];

/**
 * Detect if a provider is local (self-hosted)
 */
export const isLocalProvider = (provider: string): boolean => {
  if (!provider) return false;
  const normalized = (provider || '').trim();
  return LOCAL_PROVIDERS.some((p) => p.trim().toLowerCase() === normalized.toLowerCase());
};

/**
 * Detect if a provider is LMStudio specifically
 */
export const isLMStudio = (provider: string): boolean => (provider || '').trim().toLowerCase() === 'llm local (on premise)';

/**
 * Get label for input field based on provider type
 */
export const getInputLabel = (provider: string): string => {
  return isLocalProvider(provider) ? 'Endpoint' : 'API Key';
};

/**
 * Get placeholder for input field based on provider type
 */
export const getInputPlaceholder = (provider: string): string => {
  if (isLMStudio(provider)) return 'http://localhost:PORT';
  return isLocalProvider(provider) ? 'http://localhost:PORT' : 'YOUR_API_KEY';
};

/**
 * Get input type based on provider type
 */
export const getInputType = (provider: string): 'text' | 'password' => {
  return isLocalProvider(provider) ? 'text' : 'password';
};

/**
 * Get helper text for specific providers
 */
export const getProviderHelperText = (provider: string): string => {
  if (isLMStudio(provider)) {
    return "URL de l'endpoint LLM local (ex: http://localhost:1234)";
  }

  return '';
};

/**
 * Validates if an LLM config is properly configured
 * - Config must be enabled
 * - Local providers: must have non-empty, non-masked localEndpoint
 * - Cloud providers (J8-SEC / US-SEC-05, zero-secret browser): la clé n'existe plus
 *   côté client — on se fie au flag `hasApiKey` (statut `/api/llm/credentials/status`,
 *   jamais de valeur de clé en state). Compat guest: apiKey non vide et non masquée.
 */
export const isLLMConfigured = (config: LLMConfig | null | undefined, provider: string): boolean => {
  if (!config || !config.enabled) return false;

  if (isLocalProvider(provider)) {
    const endpoint = config.localEndpoint || '';
    return endpoint.length > 0 && !endpoint.includes('•');
  } else {
    if (config.hasApiKey === true) return true;
    const apiKey = config.apiKey || '';
    return apiKey.length > 0 && !apiKey.includes('•');
  }
};

/**
 * Gets the effective credential for a provider
 * - Local: returns localEndpoint (URL loopback, pas un secret)
 * - Cloud: retourne '' — J8-SEC zero-secret : aucune clé API côté client, le proxy
 *   la déchiffre côté serveur par requête.
 */
export const getEffectiveCredential = (config: LLMConfig | null | undefined, provider: string): string => {
  if (!config) return '';
  return isLocalProvider(provider) ? config.localEndpoint || '' : '';
};

/**
 * J8-SEC : un provider cloud est "utilisable" s'il a une clé enregistrée côté serveur
 * (`hasApiKey` depuis `/credentials/status`) — jamais via une valeur de clé locale.
 */
export const isCloudProviderUsable = (config: LLMConfig | null | undefined, provider: string): boolean => {
  if (isLocalProvider(provider)) return isLLMConfigured(config, provider);
  return isLLMConfigured(config, provider);
};

/**
 * J8-SEC : capability effective d'un provider = capabilities du `/credentials/status`
 * (runtimeLLMConfigs) quand disponibles, sinon defaults du provider.
 */
export const providerSupportsCapability = (config: LLMConfig | null | undefined, capability: string): boolean => {
  if (!config) return false;
  return config.capabilities?.[capability as keyof typeof config.capabilities] === true;
};
