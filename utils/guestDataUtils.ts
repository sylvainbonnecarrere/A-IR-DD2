/**
 * @file guestDataUtils.ts
 * @description Utilities for managing guest mode volatile data
 * @domain Design Domain - Data Lifecycle Management
 *
 * ARCHITECTURE:
 * - Centralized guest storage key management
 * - Secrets (API keys) → `sessionStorage` + wipe on `pagehide` (US-SEC-08, J8-SEC)
 * - Non-secret workflow data → `localStorage` (reprise de session guest)
 * - Wipe function for login transition (localStorage + sessionStorage + Zustand stores)
 * - Safe operations with error handling
 *
 * SOLID PRINCIPLES:
 * - S: Single responsibility (guest data cleanup only)
 * - O: Open for extension (add new keys easily)
 * - D: Dependency inversion (no external dependencies)
 *
 * NON-RÉGRESSION:
 * - Guest mode still works (keys untouched until login)
 * - Only clears guest-specific keys
 * - Auth keys preserved
 *
 * ⚠️ CRITICAL SECURITY:
 * - wipeGuestData() MUST clear both localStorage AND Zustand stores
 * - Prevents data leak from guest session to authenticated session
 */

import { useDesignStore } from '../stores/useDesignStore';
import { useWorkflowStore } from '../stores/useWorkflowStore';
import { useRuntimeStore } from '../stores/useRuntimeStore';

/**
 * Guest mode localStorage keys
 * All keys that should be cleared on login
 */
export const GUEST_STORAGE_KEYS = {
  // Workflow data
  workflow: 'guest_workflow_v1',
  workflowNodes: 'guest_workflow_nodes_v1',
  workflowEdges: 'guest_workflow_edges_v1',
  canvasState: 'guest_canvas_state_v1', // ⭐ ÉTAPE 2: Canvas zoom/pan state
  workflowEditorData: 'workflow-editor-data',

  // Agent data
  agentInstances: 'guest_agent_instances_v1',
  customAgentTemplates: 'custom_agent_templates',

  // LLM configs (API keys in plain text for guest) — ⬜ US-SEC-08: secrets → sessionStorage (voir GUEST_SECRET_KEYS)
  llmConfigs: 'llm_configs_guest',
  llmConfigsLegacy: 'llmAgentWorkflow_configs', // ← J4.4: Old key from App.tsx - must also be wiped!
  arcLLMApiKey: 'arc_llm_api_key',

  // Local LLM profiles (multiple local server configs, peuvent contenir des tokens) — US-SEC-08: sessionStorage
  localLLMProfiles: 'local_llm_profiles_v1',
  guestLocale: 'guest_app_locale',
  guestSaveMode: 'guest_save_mode',

  // User settings
  userSettings: 'user_settings_guest',

  // Legacy keys (for backward compatibility cleanup)
  legacySettings: 'settings',
  legacyWorkflow: 'workflow',

  // ⭐ Uppercase aliases for backward compatibility
  WORKFLOW: 'guest_workflow_v1',
  WORKFLOW_NODES: 'guest_workflow_nodes_v1',
  WORKFLOW_EDGES: 'guest_workflow_edges_v1',
  WORKFLOW_EDITOR_DATA: 'workflow-editor-data',
  AGENT_INSTANCES: 'guest_agent_instances_v1',
  CUSTOM_AGENT_TEMPLATES: 'custom_agent_templates',
  LLM_CONFIGS: 'llm_configs_guest',
  LLM_CONFIGS_LEGACY: 'llmAgentWorkflow_configs',
  ARC_LLM_API_KEY: 'arc_llm_api_key',
  USER_SETTINGS: 'user_settings_guest',
  LEGACY_SETTINGS: 'settings',
  LEGACY_WORKFLOW: 'workflow',
  LOCAL_LLM_PROFILES: 'local_llm_profiles_v1',
  GUEST_LOCALE: 'guest_app_locale',
  GUEST_SAVE_MODE: 'guest_save_mode',
} as const;

/**
 * Get all guest storage keys as array
 */
export const getAllGuestKeys = (): string[] => {
  return Object.values(GUEST_STORAGE_KEYS);
};

/**
 * J8-SEC / US-SEC-08 (zero-secret browser) : guest SECRET keys.
 * Ces clés peuvent contenir des clés API / tokens en clair (llm_configs_guest,
 * legacy llmAgentWorkflow_configs, arc_llm_api_key, profils locaux avec tokens).
 * Elles vivent désormais dans `sessionStorage` (scopé à l'onglet, wiped on
 * `pagehide`) et ne doivent JAMAIS persister dans `localStorage`.
 */
export const GUEST_SECRET_KEYS = {
  llmConfigs: 'llm_configs_guest',
  llmConfigsLegacy: 'llmAgentWorkflow_configs',
  arcLLMApiKey: 'arc_llm_api_key',
  localLLMProfiles: 'local_llm_profiles_v1',

  LLM_CONFIGS: 'llm_configs_guest',
  LLM_CONFIGS_LEGACY: 'llmAgentWorkflow_configs',
  ARC_LLM_API_KEY: 'arc_llm_api_key',
  LOCAL_LLM_PROFILES: 'local_llm_profiles_v1',
} as const;

/**
 * Get all guest secret keys as a de-duplicated array
 */
export const getGuestSecretKeys = (): string[] => {
  return Array.from(new Set(Object.values(GUEST_SECRET_KEYS)));
};

const isGuestSecretKey = (key: string): boolean => {
  return getGuestSecretKeys().includes(key);
};

const safeGetItem = (storage: Storage, key: string): string | null => {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};

const safeSetItem = (storage: Storage, key: string, value: string): void => {
  storage.setItem(key, value);
};

const safeRemoveItem = (storage: Storage, key: string): void => {
  storage.removeItem(key);
};

/**
 * Read a guest secret from `sessionStorage`.
 * One-shot migration : si une copie legacy existe encore dans `localStorage`,
 * elle est copiée dans `sessionStorage` puis supprimée de `localStorage`.
 *
 * @returns La valeur lue, ou null si absente des deux stockages
 */
export const readGuestSecret = (key: string): string | null => {
  const fromSession = safeGetItem(sessionStorage, key);
  const legacy = safeGetItem(localStorage, key);
  if (legacy !== null) {
    if (fromSession === null) {
      try {
        safeSetItem(sessionStorage, key, legacy);
      } catch (err) {
        console.error(`[GuestDataUtils] Failed to migrate secret ${key} to sessionStorage:`, err);
      }
    }
    safeRemoveItem(localStorage, key);
  }
  return fromSession ?? legacy;
};

/**
 * Write a guest secret to `sessionStorage` (jamais `localStorage`).
 * Toute copie résiduelle dans `localStorage` est supprimée (défense en profondeur).
 */
export const writeGuestSecret = (key: string, value: string): void => {
  safeSetItem(sessionStorage, key, value);
  safeRemoveItem(localStorage, key);
};

/**
 * Remove a guest secret from BOTH `sessionStorage` and `localStorage`
 */
export const removeGuestSecret = (key: string): void => {
  safeRemoveItem(sessionStorage, key);
  safeRemoveItem(localStorage, key);
};

/**
 * True si au moins une clé secrète guest est présente dans `sessionStorage`
 */
export const hasGuestSecrets = (): boolean => {
  return getGuestSecretKeys().some((key) => safeGetItem(sessionStorage, key) !== null);
};

/**
 * True si des données guest NON secrètes (workflow, agents, settings, locale…)
 * sont présentes dans `localStorage` (reprise de session guest)
 */
export const hasGuestNonSecretData = (): boolean => {
  return getAllGuestKeys().some((key) => !isGuestSecretKey(key) && safeGetItem(localStorage, key) !== null);
};

/**
 * Wipe all guest secrets from BOTH `sessionStorage` and `localStorage`
 * (défense en profondeur : une copie legacy peut subsister dans `localStorage`).
 * Appelée au `pagehide`/`beforeunload` (sessionStorage est de toute façon vidée
 * par le navigateur à la fermeture de l'onglet ; le handler couvre les cas où
 * le navigateur notifie la fermeture).
 *
 * @returns Object with cleanup statistics
 */
export const wipeGuestSecrets = (): {
  keysCleared: string[];
  errors: string[];
  success: boolean;
} => {
  const keysCleared: string[] = [];
  const errors: string[] = [];

  for (const key of getGuestSecretKeys()) {
    try {
      if (safeGetItem(sessionStorage, key) !== null || safeGetItem(localStorage, key) !== null) {
        sessionStorage.removeItem(key);
        localStorage.removeItem(key);
        keysCleared.push(key);
      }
    } catch (err) {
      const errorMsg = `Failed to wipe secret ${key}: ${err instanceof Error ? err.message : 'Unknown error'}`;
      errors.push(errorMsg);
      console.error(`[GuestDataUtils] ❌ ${errorMsg}`);
    }
  }

  return { keysCleared, errors, success: errors.length === 0 };
};

/**
 * Pose les handlers `pagehide` + `beforeunload` qui wipe les secrets guest.
 * À appeler au montage de l'app (App.tsx).
 *
 * @returns Fonction de désinstallation (retire les listeners)
 */
export const installGuestSecretsWipeOnPageHide = (
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
): (() => void) => {
  const handler = () => {
    wipeGuestSecrets();
  };
  target.addEventListener('pagehide', handler);
  target.addEventListener('beforeunload', handler);
  return () => {
    target.removeEventListener('pagehide', handler);
    target.removeEventListener('beforeunload', handler);
  };
};

/**
 * Wipe all guest mode volatile data from localStorage AND Zustand stores
 * Called on login to prevent data leak from guest to auth session
 *
 * ⚠️ CRITICAL SECURITY FIX:
 * - Clears localStorage (persistent data)
 * - Resets Zustand stores (in-memory state)
 * - Prevents guest agents/workflows from appearing in auth session
 *
 * @returns Object with cleanup statistics
 */
export const wipeGuestData = (): {
  keysCleared: string[];
  storesReset: string[];
  errors: string[];
  success: boolean;
} => {
  const keysCleared: string[] = [];
  const storesReset: string[] = [];
  const errors: string[] = [];

  const keysToWipe = getAllGuestKeys();

  // 1. Wipe localStorage
  for (const key of keysToWipe) {
    try {
      if (localStorage.getItem(key) !== null) {
        localStorage.removeItem(key);
        keysCleared.push(key);
      }
    } catch (err) {
      const errorMsg = `Failed to clear ${key}: ${err instanceof Error ? err.message : 'Unknown error'}`;
      errors.push(errorMsg);
      console.error(`[GuestDataUtils] ❌ ${errorMsg}`);
    }
  }

  // 1b. ⬜ J8-SEC / US-SEC-08: wipe aussi les secrets guest de sessionStorage
  // (ils y vivent désormais ; double stockage à nettoyer au login/logout)
  for (const key of getGuestSecretKeys()) {
    try {
      if (sessionStorage.getItem(key) !== null) {
        sessionStorage.removeItem(key);
        if (!keysCleared.includes(key)) {
          keysCleared.push(key);
        }
      }
    } catch (err) {
      const errorMsg = `Failed to clear sessionStorage ${key}: ${err instanceof Error ? err.message : 'Unknown error'}`;
      errors.push(errorMsg);
      console.error(`[GuestDataUtils] ❌ ${errorMsg}`);
    }
  }

  // 2. ⭐ CRITICAL: Reset Zustand stores (in-memory state)
  try {
    // Reset Design Store (agents, instances, nodes, edges)
    const designStore = useDesignStore.getState();
    if (typeof designStore.resetAll === 'function') {
      designStore.resetAll();
      storesReset.push('useDesignStore');
    }
  } catch (err) {
    const errorMsg = `Failed to reset useDesignStore: ${err instanceof Error ? err.message : 'Unknown error'}`;
    errors.push(errorMsg);
    console.error(`[GuestDataUtils] ❌ ${errorMsg}`);
  }

  try {
    // Reset Workflow Store (workflow metadata, execution state)
    const workflowStore = useWorkflowStore.getState();
    if (typeof workflowStore.resetAll === 'function') {
      workflowStore.resetAll();
      storesReset.push('useWorkflowStore');
    }
  } catch (err) {
    const errorMsg = `Failed to reset useWorkflowStore: ${err instanceof Error ? err.message : 'Unknown error'}`;
    errors.push(errorMsg);
    console.error(`[GuestDataUtils] ❌ ${errorMsg}`);
  }

  try {
    // Reset Runtime Store (chat sessions, streaming state)
    const runtimeStore = useRuntimeStore.getState();
    if (typeof runtimeStore.resetAll === 'function') {
      runtimeStore.resetAll();
      storesReset.push('useRuntimeStore');
    }
  } catch (err) {
    const errorMsg = `Failed to reset useRuntimeStore: ${err instanceof Error ? err.message : 'Unknown error'}`;
    errors.push(errorMsg);
    console.error(`[GuestDataUtils] ❌ ${errorMsg}`);
  }

  const success = errors.length === 0;

  return { keysCleared, storesReset, errors, success };
};

/**
 * Check if guest data exists
 * Useful for prompting user before login (optional migration)
 *
 * J8-SEC / US-SEC-08 : les secrets sont cherchés dans `sessionStorage`
 * (avec migration one-shot depuis `localStorage`), le reste dans `localStorage`.
 *
 * @returns Object describing what guest data exists
 */
export const checkGuestDataExists = (): {
  hasWorkflow: boolean;
  hasLLMConfigs: boolean;
  hasSettings: boolean;
  totalKeys: number;
} => {
  const hasWorkflow =
    localStorage.getItem(GUEST_STORAGE_KEYS.WORKFLOW) !== null || localStorage.getItem(GUEST_STORAGE_KEYS.WORKFLOW_NODES) !== null;

  const hasLLMConfigs =
    readGuestSecret(GUEST_STORAGE_KEYS.LLM_CONFIGS) !== null || readGuestSecret(GUEST_STORAGE_KEYS.LLM_CONFIGS_LEGACY) !== null;

  const hasSettings = localStorage.getItem(GUEST_STORAGE_KEYS.USER_SETTINGS) !== null;

  let totalKeys = 0;
  const seen = new Set<string>();
  for (const key of getAllGuestKeys()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const present = isGuestSecretKey(key) ? readGuestSecret(key) !== null : localStorage.getItem(key) !== null;
    if (present) {
      totalKeys++;
    }
  }

  return {
    hasWorkflow,
    hasLLMConfigs,
    hasSettings,
    totalKeys,
  };
};

/**
 * Get guest LLM configs (for potential migration to auth)
 * Returns null if no guest configs exist
 *
 * J8-SEC / US-SEC-08 : lecture dans `sessionStorage` (migration one-shot incluse)
 *
 * @returns Parsed guest LLM configs or null
 */
export const getGuestLLMConfigs = (): Record<string, unknown> | null => {
  try {
    const stored = readGuestSecret(GUEST_STORAGE_KEYS.LLM_CONFIGS);
    if (!stored) return null;
    return JSON.parse(stored);
  } catch (err) {
    console.error('[GuestDataUtils] Failed to parse guest LLM configs:', err);
    return null;
  }
};

export default {
  GUEST_STORAGE_KEYS,
  GUEST_SECRET_KEYS,
  getAllGuestKeys,
  getGuestSecretKeys,
  readGuestSecret,
  writeGuestSecret,
  removeGuestSecret,
  hasGuestSecrets,
  hasGuestNonSecretData,
  wipeGuestSecrets,
  installGuestSecretsWipeOnPageHide,
  wipeGuestData,
  checkGuestDataExists,
  getGuestLLMConfigs,
};
