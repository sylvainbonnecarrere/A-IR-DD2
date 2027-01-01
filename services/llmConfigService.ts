/**
 * 🎯 SERVICE LAYER: LLM Config Persistence
 *
 * Pattern: Strategy Pattern + Dependency Inversion
 * Responsabilité: Router les appels de persistance LLM Config
 *   - Si utilisateur authentifié → API backend
 *   - Si utilisateur invité → sessionStorage (secrets, US-SEC-08) via guestDataUtils
 *
 * Usage: Jamais appelé directement par les composants
 * Les composants utilisent le hook useLLMConfigs à la place
 */

import { ILLMConfigUI } from '../types';
import { getBackendUrl } from '../config/api.config';
import { GUEST_STORAGE_KEYS, readGuestSecret, removeGuestSecret, writeGuestSecret } from '../utils/guestDataUtils';
import { isMaskedSecretValue } from '../utils/llmProviderUtils';
import {
  deleteCredential as proxyDeleteCredential,
  getCredentialStatuses as proxyGetCredentialStatuses,
  saveCredential as proxySaveCredential,
  testCredential as proxyTestCredential,
  type CredentialStatus,
  type TestCredentialResult,
} from './llmProxyClient';

export interface LLMConfigServiceOptions {
  useApi?: boolean; // true = backend, false = sessionStorage guest (US-SEC-08)
  token?: string; // JWT token si useApi=true (le client proxy lit la session courante)
}

// ============================================================================
// PARTIE 1: STOCKAGE SESSIONSTORAGE (Guest) — ⬜ J8-SEC / US-SEC-08
// Les configs guest contiennent des clés API en clair : elles vivent dans
// `sessionStorage` (scopé à l'onglet, wiped on `pagehide`), JAMAIS en localStorage.
// `readGuestSecret` assure la migration one-shot d'une éventuelle copie legacy.
// ============================================================================

// ⭐ J4.4: Use centralized key from guestDataUtils to ensure consistency
const STORAGE_KEY = GUEST_STORAGE_KEYS.LLM_CONFIGS;

function getLocalConfigs(): ILLMConfigUI[] {
  try {
    const data = readGuestSecret(STORAGE_KEY);
    if (!data) return [];

    const configs = JSON.parse(data) as ILLMConfigUI[];

    // ⭐ J4.4.3: Ensure apiKey is populated from apiKeyPlaintext for backward compatibility
    return configs.map((config) => ({
      ...config,
      apiKey: config.apiKey || config.apiKeyPlaintext || '',
    }));
  } catch (error) {
    console.error('[LLMConfigService] readGuestSecret failed:', error);
    return [];
  }
}

function saveLocalConfigs(configs: ILLMConfigUI[]): void {
  try {
    writeGuestSecret(STORAGE_KEY, JSON.stringify(configs));
  } catch (error) {
    console.error('[LLMConfigService] sessionStorage.setItem failed:', error);
    throw new Error('Impossible de sauvegarder les configs LLM localement');
  }
}

// ============================================================================
// PARTIE 2: API BACKEND (Authenticated)
// ============================================================================

async function apiRequest<T = unknown>(endpoint: string, method: 'GET' | 'POST' | 'DELETE', token: string, body?: unknown): Promise<T> {
  const call = (bearer: string): Promise<Response> => {
    const options: RequestInit = {
      method,
      credentials: 'include', // cookies HttpOnly (lot L2) aussi envoyés
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
    };
    if (body) {
      options.body = JSON.stringify(body);
    }
    return fetch(`${getBackendUrl()}${endpoint}`, options);
  };

  let response = await call(token);
  if (response.status === 401) {
    // Lot R1 (alerte revue sécurité #214) : token expiré -> refresh une fois via le
    // refresh token HttpOnly, puis retry avec le nouveau JWT (même pattern que
    // l'intercepteur apiClient).
    const { refreshStoredSessionAccessToken } = await import('../utils/authSessionService');
    const freshToken = await refreshStoredSessionAccessToken();
    if (freshToken) {
      response = await call(freshToken);
    }
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `API Error: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

// ============================================================================
// PARTIE 3: EXPORTED SERVICE FUNCTIONS
// ============================================================================

/**
 * Récupère toutes les configs LLM de l'utilisateur
 */
export async function getAllLLMConfigs(options: LLMConfigServiceOptions): Promise<ILLMConfigUI[]> {
  if (options.useApi && options.token) {
    // Backend API
    try {
      const response = await apiRequest<ILLMConfigUI[]>('/api/llm-configs', 'GET', options.token);
      return response;
    } catch (error) {
      throw error;
    }
  } else {
    // sessionStorage guest (US-SEC-08)
    const local = getLocalConfigs();
    return local;
  }
}

/**
 * Récupère une config LLM spécifique par provider
 */
export async function getLLMConfig(provider: string, options: LLMConfigServiceOptions): Promise<ILLMConfigUI | null> {
  if (options.useApi && options.token) {
    // Backend API
    try {
      const response = await apiRequest<ILLMConfigUI>(`/api/llm-configs/${provider}`, 'GET', options.token);
      return response;
    } catch (error) {
      if ((error as Error).message.includes('404')) {
        return null;
      }
      throw error;
    }
  } else {
    // sessionStorage guest (US-SEC-08)
    const configs = getLocalConfigs();
    return configs.find((c) => c.provider === provider) || null;
  }
}

/**
 * Crée ou met à jour une config LLM
 * Supports both cloud providers (apiKey) and local providers (localEndpoint)
 *
 * J8-SEC / US-SEC-05 (zero-secret browser, mode authentifié) : une clé API fournie
 * est envoyée en WRITE-ONLY à `POST /api/llm/credentials` (chiffrée AES-256-GCM
 * côté serveur, jamais renvoyée) et N'EST PAS transmise à `/api/llm-configs`.
 * En mode guest, les secrets sont stockés en `sessionStorage` (US-SEC-08 :
 * scopé à l'onglet, wiped on `pagehide`, jamais en `localStorage`).
 */
export async function upsertLLMConfig(
  provider: string,
  data: {
    apiKey?: string; // For cloud providers (write-only en mode API)
    localEndpoint?: string; // For local providers
    enabled: boolean;
    // US-J9-11 : `capabilities` retiré du payload — les capabilities dépendent du
    // modèle (prototype/agent), plus du provider. Le backend accepte encore le champ
    // (rétrocompat) mais l'ignore.
  },
  options: LLMConfigServiceOptions,
): Promise<ILLMConfigUI> {
  if (options.useApi && options.token) {
    // Backend API
    try {
      let credentialResult: { hasKey: boolean; maskedHint?: string } | null = null;
      const apiKey = data.apiKey?.trim();
      // QA 2026-12-03 : ne jamais poster une valeur masquée ('…'/'•') comme clé réelle, et
      // pré-valider la longueur (contrat : min 8) avec un message explicite côté client.
      if (apiKey && isMaskedSecretValue(apiKey)) {
        throw new Error('Valeur masquée non valide : saisissez la clé réelle (le serveur ne renvoie jamais la clé enregistrée)');
      }
      if (apiKey && apiKey.length < 8) {
        throw new Error(`Clé API trop courte (${apiKey.length} car.) : minimum 8 caractères requis par le contrat`);
      }
      if (apiKey) {
        // Write-only : la clé part uniquement vers /api/llm/credentials (jamais renvoyée)
        const saved = await proxySaveCredential(provider, apiKey);
        credentialResult = { hasKey: saved.hasKey, maskedHint: saved.maskedHint };
      }

      const response = await apiRequest<ILLMConfigUI>('/api/llm-configs', 'POST', options.token, {
        provider,
        enabled: data.enabled,
        ...(data.localEndpoint !== undefined ? { localEndpoint: data.localEndpoint } : {}),
        // J8-SEC : aucun apiKey dans ce payload (write-only via /credentials)
        // US-J9-11 : aucun `capabilities` non plus (champ provider-level ignoré)
      });

      return {
        ...response,
        apiKey: '',
        hasApiKey: credentialResult?.hasKey ?? response.hasApiKey ?? false,
        ...(credentialResult?.maskedHint ? { maskedHint: credentialResult.maskedHint } : {}),
      };
    } catch (error) {
      console.error('[LLMConfigService] upsertLLMConfig API failed:', error);
      throw error;
    }
  } else {
    // sessionStorage guest (US-SEC-08)
    const configs = getLocalConfigs();
    const index = configs.findIndex((c) => c.provider === provider);

    const newConfig: ILLMConfigUI = {
      id: index >= 0 ? configs[index].id : `local_${Date.now()}`,
      provider,
      enabled: data.enabled,
      // US-J9-11 : `capabilities` n'est plus persisté en guest non plus
      hasApiKey: !!data.apiKey, // Flag: has API key
      createdAt: index >= 0 ? configs[index].createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      // ⚠️ IMPORTANT: sessionStorage ne chiffre PAS les clés/endpoints, mais est
      // scopé à l'onglet et wiped à la fermeture (US-SEC-08) — jamais de persistance
      // en localStorage. Mode "guest" non-sécurisé ; les vrais utilisateurs utilisent l'API.
      apiKeyPlaintext: data.apiKey,
      apiKey: data.apiKey,
      // NEW: Support local endpoint (plaintext URL storage)
      localEndpoint: data.localEndpoint,
      hasLocalEndpoint: !!data.localEndpoint,
    };

    if (index >= 0) {
      configs[index] = newConfig;
    } else {
      configs.push(newConfig);
    }

    saveLocalConfigs(configs);
    return newConfig;
  }
}

/**
 * Supprime une config LLM
 */
export async function deleteLLMConfig(provider: string, options: LLMConfigServiceOptions): Promise<void> {
  if (options.useApi && options.token) {
    // Backend API
    try {
      await apiRequest(`/api/llm-configs/${provider}`, 'DELETE', options.token);
    } catch (error) {
      console.error('[LLMConfigService] deleteLLMConfig API failed:', error);
      throw error;
    }
  } else {
    // sessionStorage guest (US-SEC-08)
    const configs = getLocalConfigs();
    const filtered = configs.filter((c) => c.provider !== provider);
    saveLocalConfigs(filtered);
  }
}

/**
 * Valide qu'un provider est configuré et actif
 */
export async function validateProvider(
  provider: string,
  options: LLMConfigServiceOptions,
): Promise<{
  valid: boolean;
  enabled: boolean;
  hasApiKey: boolean;
  capabilities: Record<string, boolean>;
}> {
  if (options.useApi && options.token) {
    // Backend API
    try {
      return await apiRequest('/api/llm/validate-provider', 'POST', options.token, { provider });
    } catch (error) {
      console.error('[LLMConfigService] validateProvider API failed:', error);
      throw error;
    }
  } else {
    // sessionStorage guest (US-SEC-08)
    const config = getLocalConfigs().find((c) => c.provider === provider);
    return {
      valid: !!config && config.enabled && config.hasApiKey,
      enabled: config?.enabled || false,
      hasApiKey: config?.hasApiKey || false,
      capabilities: config?.capabilities || {},
    };
  }
}

// ── J8-SEC / US-SEC-05 : credentials write-only (aucune clé jamais renvoyée) ──
// Les anciens endpoints `POST /api/llm/get-api-key*` répondent 410
// CREDENTIALS_ENDPOINT_REMOVED depuis US-SEC-02 : plus aucun appel ici.

/**
 * Enregistre une clé API en write-only (`POST /api/llm/credentials`) — mode API uniquement.
 * La clé n'est jamais stockée côté front ni renvoyée.
 */
export async function saveCredential(provider: string, apiKey: string, options: LLMConfigServiceOptions): Promise<CredentialStatus> {
  if (options.useApi && options.token) {
    const result = await proxySaveCredential(provider, apiKey);
    return { provider: result.provider, hasKey: result.hasKey, maskedHint: result.maskedHint, updatedAt: result.updatedAt };
  }
  throw new Error('saveCredential requiert le mode API authentifié (write-only)');
}

/**
 * Teste une clé côté serveur (`POST /api/llm/credentials/test`) — mode API.
 * Si `apiKey` absent, teste la clé déjà stockée. En guest : pas de test serveur.
 */
export async function testCredential(
  provider: string,
  apiKey: string | undefined,
  options: LLMConfigServiceOptions,
): Promise<TestCredentialResult> {
  if (options.useApi && options.token) {
    return proxyTestCredential(provider, apiKey);
  }
  const config = getLocalConfigs().find((c) => c.provider === provider);
  return { valid: !!config?.hasApiKey, provider };
}

/** Statut masqué de tous les providers (`GET /api/llm/credentials/status`) — mode API. */
export async function getCredentialStatuses(options: LLMConfigServiceOptions): Promise<CredentialStatus[]> {
  if (options.useApi && options.token) {
    return proxyGetCredentialStatuses();
  }
  return getLocalConfigs().map((c) => ({
    provider: c.provider,
    hasKey: !!c.hasApiKey,
    capabilities: c.capabilities ? Object.keys(c.capabilities).filter((k) => c.capabilities[k]) : undefined,
  }));
}

/** Supprime la credential côté serveur (`DELETE /api/llm/credentials/:provider`) — mode API. */
export async function deleteCredential(provider: string, options: LLMConfigServiceOptions): Promise<void> {
  if (options.useApi && options.token) {
    await proxyDeleteCredential(provider);
    return;
  }
  // guest : la suppression de config retirera aussi la clé locale
}

/**
 * Effacer toutes les configs locales (au logout) — des deux stockages
 * (US-SEC-08 : sessionStorage + copie legacy éventuelle dans localStorage)
 */
export function clearLocalConfigs(): void {
  try {
    removeGuestSecret(STORAGE_KEY);
  } catch (error) {
    console.error('[LLMConfigService] clearLocalConfigs failed:', error);
  }
}
