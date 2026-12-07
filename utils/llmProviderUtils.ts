/**
 * Frontend LLM Provider Utilities
 * SOLID Single Responsibility: Credential & Config Validation
 */

import type { LLMConfig } from '../types';

// Provider classification
const LOCAL_PROVIDERS = ['LLM local (on premise)'];

/**
 * QA 2026-12-03 — une valeur masquée renvoyée par le serveur ('…' maskedHint ou '•' repli
 * legacy) ne doit JAMAIS être réémise comme une vraie clé (le front ne stocke jamais de clé,
 * mais un hint peut transiter par le state : settings, modales). Les deux marqueurs sont
 * vérifiés (le backend /api/llm-configs accepte les deux ; /api/llm/credentials les refuse).
 */
export const isMaskedSecretValue = (value: string | undefined | null): boolean =>
  !!value && (value.includes('\u2026') || value.includes('\u2022'));

/**
 * QA 2026-12-03 vague 3 — validation formulaire AVANT sauvegarde des paramètres LLM :
 * un provider cloud activé exige une clé réelle (min 8 car.) si aucune clé n'est déjà
 * enregistrée côté serveur (vault). Retourne une map provider -> message d'erreur inline.
 * Pure : testable unitairement.
 */
export const validateLLMConfigsForSave = (
  configs: Array<{ provider: string; enabled?: boolean; apiKey?: string }>,
  originalByProvider: Map<string, { hasApiKey?: boolean }>,
): Record<string, string> => {
  const errors: Record<string, string> = {};
  for (const config of configs) {
    if (isLocalProvider(config.provider) || !config.enabled) continue;
    const original = originalByProvider.get(config.provider);
    const typed = (config.apiKey || '').trim();
    if (original?.hasApiKey && !typed) continue; // clé conservée côté serveur (write-only)
    if (!typed) {
      errors[config.provider] = `Clé API requise pour activer ${config.provider} (ou désactivez le provider).`;
    } else if (isMaskedSecretValue(typed)) {
      errors[config.provider] = 'Valeur masquée non valide : saisissez la clé réelle.';
    } else if (typed.length < 8) {
      errors[config.provider] = `Clé API trop courte (${typed.length} car.) : minimum 8 caractères.`;
    }
  }
  return errors;
};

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
 * Get input type based on provider type.
 *
 * QA 2026-12-04 (Corrections.md §3a) : toujours `text`, y compris pour les clés cloud.
 * La clé est write-only (J8-SEC) : jamais réaffichée après sauvegarde, jamais en
 * localStorage. Un champ `password` déclenchait la popup « sauvegarder ce mot de passe ? »
 * du navigateur, inutile et contre-productif ici. `autoComplete="off"` côté champ.
 */
export const getInputType = (_provider: string): 'text' | 'password' => {
  return 'text';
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
 * J8-SEC / US-SEC-05 : un provider est "utilisable" pour un agent si enabled, sans
 * besoin de reconfiguration, et configuré — cloud : `hasApiKey` (statut
 * `/credentials/status`, jamais de clé côté client) ; local : les profils locaux
 * portent l'endpoint.
 */
export const isProviderUsable = (config: LLMConfig | null | undefined): boolean => {
  if (!config || !config.enabled || config.needsReconfig) return false;
  if (isLocalProvider(config.provider)) return true;
  return isLLMConfigured(config, config.provider);
};

/** J8-SEC : capability brute déclarée par l'adapter serveur (`/credentials/status`). */
export const serverDeclaresCapability = (config: LLMConfig | null | undefined, serverCapability: string): boolean => {
  return !!config?.serverCapabilities?.includes(serverCapability);
};

/**
 * J8-SEC / US-SEC-05 : vrai quand le provider cloud est servi via le proxy
 * (serverCapabilities présents depuis `/credentials/status`). Dans ce cas les
 * actions média natives (image/vidéo/maps) ne passent pas par le contrat text-only
 * du proxy → non disponibles (J9-LLM) ; les recherches web natives passent par les
 * tools nommés web_search/web_fetch du contrat.
 */
export const isCloudProxiedProvider = (config: LLMConfig | null | undefined): boolean => {
  return !!config && !isLocalProvider(config.provider) && !!config.serverCapabilities;
};

/**
 * J8-SEC : capability effective d'un provider = capabilities du `/credentials/status`
 * (runtimeLLMConfigs) quand disponibles, sinon defaults du provider.
 */
export const providerSupportsCapability = (config: LLMConfig | null | undefined, capability: string): boolean => {
  if (!config) return false;
  return config.capabilities?.[capability as keyof typeof config.capabilities] === true;
};

/**
 * QA 2026-12-07 : ordre d'affichage des LLMs dans la modale Paramètres — LLMs cloud d'abord,
 * triés par ordre alphabétique (fr), puis LLMs locaux en bas de liste.
 */
export const sortLLMConfigsForDisplay = <T extends { provider: string }>(configs: readonly T[]): T[] =>
  [...configs].sort((a, b) => {
    const aLocal = isLocalProvider(a.provider) ? 1 : 0;
    const bLocal = isLocalProvider(b.provider) ? 1 : 0;
    if (aLocal !== bLocal) return aLocal - bLocal;
    return a.provider.localeCompare(b.provider, 'fr', { sensitivity: 'base' });
  });
