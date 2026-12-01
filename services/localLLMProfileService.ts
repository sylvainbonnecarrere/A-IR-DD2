/**
 * 🎯 SERVICE LAYER: Local LLM Profile Persistence
 *
 * Pattern: Strategy Pattern (mirrors llmConfigService.ts)
 * Responsibility: Route persistence calls for Local LLM Profiles
 *   - If authenticated → API backend
 *   - If guest → sessionStorage (profils pouvant contenir des tokens, US-SEC-08)
 */

import { LocalLLMProfile } from '../types';
import { getBackendUrl } from '../config/api.config';
import { GUEST_STORAGE_KEYS, readGuestSecret, writeGuestSecret } from '../utils/guestDataUtils';
import { isLocalEndpointUrl, validateLocalEndpoint } from '../utils/localEndpointValidation';

export interface LocalLLMProfileServiceOptions {
  useApi?: boolean; // true = backend, false = sessionStorage guest (US-SEC-08)
  token?: string; // JWT token if useApi=true
}

/**
 * J8-SEC / US-SEC-06 : marque le profil `isLocalEndpoint` selon la validation
 * loopback STRICTE de son endpoint (recalculé à chaque lecture — le backend ne
 * persiste pas ce flag). Seuls les profils `isLocalEndpoint === true` peuvent
 * passer en direct navigateur, sans clé.
 */
function withLocalEndpointFlag(profile: LocalLLMProfile): LocalLLMProfile {
  return { ...profile, isLocalEndpoint: isLocalEndpointUrl(profile.endpoint) };
}

/**
 * US-SEC-06 : validation stricte côté client de l'endpoint à la création /
 * mise à jour. Toute URL non loopback (sous-domaine, DNS externe, schéma
 * file:, credential embarqué, port manquant) est refusée.
 */
function assertValidProfileEndpoint(endpoint: string): void {
  const result = validateLocalEndpoint(endpoint);
  if (!result.valid) {
    throw new Error(`Endpoint local invalide — ${result.reason ?? 'URL illisible'} ("${endpoint}")`);
  }
}

// ============================================================================
// PART 1: SESSIONSTORAGE STORAGE (Guest) — ⬜ J8-SEC / US-SEC-08
// Les profils locaux peuvent contenir des tokens : `sessionStorage` (scopé à
// l'onglet, wiped on `pagehide`), jamais `localStorage`. Migration one-shot
// d'une copie legacy via `readGuestSecret`.
// ============================================================================

const STORAGE_KEY = GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES;

function getLocalProfiles(): LocalLLMProfile[] {
  try {
    const data = readGuestSecret(STORAGE_KEY);
    if (!data) return [];
    return JSON.parse(data) as LocalLLMProfile[];
  } catch (error) {
    console.error('[LocalLLMProfileService] readGuestSecret failed:', error);
    return [];
  }
}

function saveLocalProfiles(profiles: LocalLLMProfile[]): void {
  try {
    writeGuestSecret(STORAGE_KEY, JSON.stringify(profiles));
  } catch (error) {
    console.error('[LocalLLMProfileService] sessionStorage.setItem failed:', error);
    throw new Error('Impossible de sauvegarder les profils LLM local');
  }
}

// ============================================================================
// PART 2: BACKEND API (Authenticated)
// ============================================================================

async function apiRequest<T = unknown>(
  endpoint: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  token: string,
  body?: unknown,
): Promise<T> {
  const options: RequestInit = {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(`${getBackendUrl()}${endpoint}`, options);

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `API Error: ${response.status} ${response.statusText}`);
  }

  if (method === 'DELETE') {
    return response.json().catch(() => ({}));
  }

  return response.json();
}

// ============================================================================
// PART 3: EXPORTED SERVICE FUNCTIONS
// ============================================================================

/**
 * Get all local LLM profiles for the user
 */
export async function getAllProfiles(options: LocalLLMProfileServiceOptions): Promise<LocalLLMProfile[]> {
  if (options.useApi && options.token) {
    const profiles = await apiRequest<LocalLLMProfile[]>('/api/local-llm-profiles', 'GET', options.token);
    return profiles.map(withLocalEndpointFlag);
  } else {
    return getLocalProfiles().map(withLocalEndpointFlag);
  }
}

/**
 * Create a new local LLM profile
 */
export async function createProfile(
  data: { name: string; endpoint: string; capabilities?: Record<string, boolean>; enabled?: boolean; detectedModel?: string | null },
  options: LocalLLMProfileServiceOptions,
): Promise<LocalLLMProfile> {
  assertValidProfileEndpoint(data.endpoint);
  if (options.useApi && options.token) {
    const created = await apiRequest<LocalLLMProfile>('/api/local-llm-profiles', 'POST', options.token, data);
    return withLocalEndpointFlag(created);
  } else {
    const profiles = getLocalProfiles();
    const newProfile: LocalLLMProfile = {
      id: `local_${crypto.randomUUID()}`,
      name: data.name,
      endpoint: data.endpoint,
      capabilities: (data.capabilities || {}) as LocalLLMProfile['capabilities'],
      enabled: data.enabled !== undefined ? data.enabled : true,
      detectedModel: data.detectedModel ?? undefined,
      isLocalEndpoint: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Check for duplicate name
    if (profiles.some((p) => p.name === data.name)) {
      throw new Error('Un profil avec ce nom existe déjà');
    }

    profiles.push(newProfile);
    saveLocalProfiles(profiles);
    return newProfile;
  }
}

/**
 * Update an existing profile
 */
export async function updateProfile(
  id: string,
  data: { name: string; endpoint: string; capabilities?: Record<string, boolean>; enabled?: boolean; detectedModel?: string | null },
  options: LocalLLMProfileServiceOptions,
): Promise<LocalLLMProfile> {
  assertValidProfileEndpoint(data.endpoint);
  if (options.useApi && options.token) {
    const updated = await apiRequest<LocalLLMProfile>(`/api/local-llm-profiles/${id}`, 'PUT', options.token, data);
    return withLocalEndpointFlag(updated);
  } else {
    const profiles = getLocalProfiles();
    const index = profiles.findIndex((p) => p.id === id);

    if (index < 0) {
      throw new Error('Profil introuvable');
    }

    const updated: LocalLLMProfile = {
      ...profiles[index],
      name: data.name,
      endpoint: data.endpoint,
      capabilities: (data.capabilities || {}) as LocalLLMProfile['capabilities'],
      enabled: data.enabled !== undefined ? data.enabled : profiles[index].enabled,
      detectedModel: data.detectedModel !== undefined ? (data.detectedModel ?? undefined) : profiles[index].detectedModel,
      isLocalEndpoint: true,
      updatedAt: new Date().toISOString(),
    };

    profiles[index] = updated;
    saveLocalProfiles(profiles);
    return updated;
  }
}

/**
 * Delete a profile
 */
export async function deleteProfile(id: string, options: LocalLLMProfileServiceOptions): Promise<void> {
  if (options.useApi && options.token) {
    await apiRequest(`/api/local-llm-profiles/${id}`, 'DELETE', options.token);
  } else {
    const profiles = getLocalProfiles();
    const filtered = profiles.filter((p) => p.id !== id);
    saveLocalProfiles(filtered);
  }
}
