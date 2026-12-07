import apiClient from '../utils/apiClient';
import * as llmConfigService from './llmConfigService';
import * as localLLMProfileService from './localLLMProfileService';
import {
  INITIAL_RUNTIME_LLM_CONFIGS,
  buildRuntimeConfigsFromApiKeys,
  buildRuntimeConfigsFromUiConfigs,
  mapServerCapabilities,
} from './runtimeConfigRepository';
import { getErrorMessage, isTransientNetworkError } from '../utils/transientNetworkError';
import { isBackendDown } from '../utils/backendReachability';
import type { LLMConfig, LocalLLMProfile } from '../types';
import type { LLMApiKey } from '../contexts/types/auth.types';

export interface RuntimeBootstrapState {
  llmApiKeys: LLMApiKey[] | null;
  runtimeLLMConfigs: LLMConfig[];
  localLLMProfiles: LocalLLMProfile[];
}

/**
 * GET /api/llm/credentials/status (J8-SEC / US-SEC-02, write-only) :
 * statut masqué des credentials — AUCUNE clé API n'est jamais reçue ici.
 */
export interface CredentialStatusItem {
  provider: string;
  hasKey: boolean;
  // QA 2026-12-03 : toggle `enabled` du provider exposé par /api/llm/credentials/status
  enabled?: boolean;
  maskedHint?: string;
  isValid?: boolean;
  capabilities?: string[];
  updatedAt?: string;
}

const authenticatedBootstrapLoads = new Map<string, Promise<RuntimeBootstrapState>>();
let guestBootstrapLoad: Promise<RuntimeBootstrapState> | null = null;

function trackAuthenticatedBootstrap(
  cacheKey: string,
  promiseFactory: () => Promise<RuntimeBootstrapState>,
): Promise<RuntimeBootstrapState> {
  const existingPromise = authenticatedBootstrapLoads.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const trackedPromise = promiseFactory().finally(() => {
    if (authenticatedBootstrapLoads.get(cacheKey) === trackedPromise) {
      authenticatedBootstrapLoads.delete(cacheKey);
    }
  });

  authenticatedBootstrapLoads.set(cacheKey, trackedPromise);
  return trackedPromise;
}

function trackGuestBootstrap(promiseFactory: () => Promise<RuntimeBootstrapState>): Promise<RuntimeBootstrapState> {
  if (guestBootstrapLoad) {
    return guestBootstrapLoad;
  }

  const trackedPromise = promiseFactory().finally(() => {
    if (guestBootstrapLoad === trackedPromise) {
      guestBootstrapLoad = null;
    }
  });

  guestBootstrapLoad = trackedPromise;
  return trackedPromise;
}

export function resetRuntimeBootstrapLoadCacheForTests(): void {
  authenticatedBootstrapLoads.clear();
  guestBootstrapLoad = null;
}

async function fetchCredentialStatuses(token: string, retryCount = 0): Promise<CredentialStatusItem[]> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const { data } = await apiClient.get<CredentialStatusItem[]>('/api/llm/credentials/status', {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
    });

    return Array.isArray(data) ? data : [];
  } catch (err: unknown) {
    const e = err as { name?: string; code?: string; response?: { status?: number } };
    if (e.name === 'AbortError' || e.code === 'ERR_CANCELED') {
      console.warn('[runtimeBootstrapService] Runtime credential status fetch timeout');
    } else if (e.response?.status === 401 && retryCount < 2) {
      // QA 2026-12-07 (wave 5) : le retry 401 passe désormais par apiClient + refresh proactif
      // (ensureFreshAccessToken) ; on garde un retry espacé pour le cas limite.
      clearTimeout(timeoutId);
      await new Promise((resolve) => setTimeout(resolve, 500));
      return fetchCredentialStatuses(token, retryCount + 1);
    } else if (isBackendDown()) {
      // backend down : aucune erreur console supplémentaire (sonde reachability en cours)
      return [];
    } else {
      // QA 2026-12-07 (wave 5) : jamais de console.error au bootstrap — warn uniquement.
      console.warn('[runtimeBootstrapService] Runtime credential status fetch failed:', getErrorMessage(err));
    }

    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

function credentialStatusToLLMApiKey(status: CredentialStatusItem): LLMApiKey {
  return {
    provider: status.provider,
    // QA 2026-12-03 : le toggle réel du provider vient du statut (enabled), pas de hasKey —
    // sinon un provider avec clé mais désactivé apparaissait ON (et inversement).
    enabled: status.enabled ?? status.hasKey,
    hasApiKey: status.hasKey,
    // J8-SEC / US-SEC-05 : capabilities déclarées par l'adapter serveur (contrat
    // `KNOWN_PROVIDER_CAPABILITIES`) mappées vers l'enum front `LLMCapability`.
    capabilities: mapServerCapabilities(status.capabilities),
    serverCapabilities: status.capabilities,
    maskedHint: status.maskedHint,
    isValid: status.isValid,
  };
}

async function loadLocalLLMProfiles(token?: string): Promise<LocalLLMProfile[]> {
  try {
    return await localLLMProfileService.getAllProfiles({
      useApi: !!token,
      token,
    });
  } catch (err) {
    // QA 2026-12-07 (wave 5) : jamais de console.error ici — une erreur réseau (backend down,
    // déjà tracée par backendReachability + loguée par le navigateur) ou un 401 post-refresh
    // (session dégradée, event auth:session-degraded émis) ne doit pas polluer la console.
    // Un warn unique suffit ; le bootstrap retombe sur [] et sera rejoué à la reconnexion.
    if (isBackendDown()) {
      return [];
    }
    console.warn('[runtimeBootstrapService] Local LLM profile load failed:', getErrorMessage(err));
    return [];
  }
}

export async function loadAuthenticatedRuntimeBootstrap(token: string): Promise<RuntimeBootstrapState> {
  return trackAuthenticatedBootstrap(token, async () => {
    const [statuses, profiles] = await Promise.all([fetchCredentialStatuses(token), loadLocalLLMProfiles(token)]);
    const llmApiKeys = statuses.map(credentialStatusToLLMApiKey);

    return {
      llmApiKeys,
      runtimeLLMConfigs: buildRuntimeConfigsFromApiKeys(llmApiKeys),
      localLLMProfiles: profiles,
    };
  });
}

export async function loadGuestRuntimeBootstrap(): Promise<RuntimeBootstrapState> {
  return trackGuestBootstrap(async () => {
    try {
      const [guestConfigs, guestProfiles] = await Promise.all([
        llmConfigService.getAllLLMConfigs({ useApi: false }),
        localLLMProfileService.getAllProfiles({ useApi: false }),
      ]);

      return {
        llmApiKeys: null,
        runtimeLLMConfigs: buildRuntimeConfigsFromUiConfigs(guestConfigs),
        localLLMProfiles: guestProfiles,
      };
    } catch (err) {
      const log = isTransientNetworkError(err) ? console.warn : console.error;
      log('[runtimeBootstrapService] Guest runtime config load failed:', getErrorMessage(err));

      return {
        llmApiKeys: null,
        runtimeLLMConfigs: INITIAL_RUNTIME_LLM_CONFIGS,
        localLLMProfiles: [],
      };
    }
  });
}
