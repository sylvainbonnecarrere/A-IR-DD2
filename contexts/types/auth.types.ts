/**
 * @file auth.types.ts
 * @description Type definitions for Authentication Context
 * @domain Design Domain - Authentication
 */

import { LLMConfig, LocalLLMProfile } from '../../types';
import type { RuntimeBootstrapState } from '../../services/runtimeBootstrapService';

/**
 * User data stored in auth context and localStorage
 */
export interface User {
  id: string;
  email: string;
  role?: 'user' | 'admin';
  isActive?: boolean;
}

/**
 * LLM API Key data structure (J4.2 - NOW WITH LOCAL PROVIDER SUPPORT)
 * DUAL MODEL:
 * - Cloud providers (OpenAI, Anthropic): `apiKey` is NEVER present anymore
 *   (J8-SEC / US-SEC-02, zero-secret browser) — only `hasApiKey`/`maskedHint`/`isValid`
 *   from GET /api/llm/credentials/status. The key stays encrypted server-side.
 * - Local providers (LMStudio, Jan, Ollama): Use localEndpoint (plaintext URL)
 */
export interface LLMApiKey {
  provider: string;
  apiKey?: string; // DEPRECATED (zero-secret): never filled from the API anymore
  localEndpoint?: string; // Plaintext endpoint URL (local providers)
  enabled: boolean;
  capabilities?: Record<string, boolean>;
  hasApiKey?: boolean; // Flag: has API key configured (server-side, encrypted)
  hasLocalEndpoint?: boolean; // Flag: has local endpoint configured
  isLocalProvider?: boolean; // Flag: provider is local (not cloud)
  needsReconfig?: boolean; // True when decryption failed (encryption key mismatch)
  maskedHint?: string; // J8-SEC: masked hint from /credentials/status (ex. "sk-…4f2a"), never the key
  isValid?: boolean; // J8-SEC: last server-side validation result from /credentials/status
  serverCapabilities?: string[]; // J8-SEC / US-SEC-05: raw capabilities declared by the server adapter (KNOWN_PROVIDER_CAPABILITIES)
}

/**
 * Response from GET /api/llm/credentials/status (J8-SEC, write-only credentials)
 */
export interface LLMApiKeysResponse {
  keys: LLMApiKey[];
}

/**
 * Auth response from login/register endpoints
 */
export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

/**
 * Auth data — lot L2 : plus persisté en localStorage. Le holder mémoire
 * (`utils/authSessionStorage.ts`) garde la session de la page ; la persistance
 * est assurée par les cookies HttpOnly posés par le backend. `refreshToken`
 * devient optionnel : après un rechargement, seul le cookie HttpOnly le porte.
 */
export interface StoredAuthData {
  user: User;
  accessToken: string;
  refreshToken?: string;
}

export type AuthSessionStatus = 'loading' | 'restoring-session' | 'degraded' | 'ready';

/**
 * Auth loading state
 */
export interface AuthLoadingState {
  isLoading: boolean;
  sessionStatus: AuthSessionStatus;
}

/**
 * Main Authentication Context Type
 */
export interface AuthContextType {
  // State
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionStatus: AuthSessionStatus;
  error: string | null;
  llmApiKeys: LLMApiKey[] | null; // J4.2: Session-only API keys
  runtimeLLMConfigs: LLMConfig[];
  localLLMProfiles: LocalLLMProfile[];

  // Methods
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshAccessToken: () => Promise<void>;
  clearError: () => void;
  refreshLLMApiKeys: () => Promise<void>; // ⭐ J4.6: Refetch keys after config changes
  refreshRuntimeConfigState: (tokenOverride?: string) => Promise<RuntimeBootstrapState | null>;
}
