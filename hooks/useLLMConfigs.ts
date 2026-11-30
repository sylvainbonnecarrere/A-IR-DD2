/**
 * 🪝 CUSTOM HOOK: useLLMConfigs
 *
 * Pattern: Abstraction layer pour les composants React
 * Responsabilité:
 *   - Consommer AuthContext pour connaître l'état d'authentification
 *   - Appeler llmConfigService avec les options appropriées
 *   - Gérer l'état local (loading, error)
 *   - Fournir une API simple aux composants
 *
 * Principe Dependency Inversion:
 *   Les composants dépendent de cette interface abstraite (le hook)
 *   Pas de dépendance directe sur fetch, localStorage, ou llmConfigService
 *
 * Usage:
 *   const { configs, updateConfig, loading } = useLLMConfigs();
 *   await updateConfig('OpenAI', { apiKey: '...', enabled: true });
 */

import { useState, useCallback, useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import type { ILLMConfigUI } from '../types';
import * as llmConfigService from '../services/llmConfigService';
import { mapRuntimeConfigsToUiConfigs } from '../services/runtimeConfigRepository';

interface UseLLMConfigsReturn {
  // Data
  configs: ILLMConfigUI[];

  // State
  loading: boolean;
  error: string | null;

  // Actions (all async)
  loadConfigs: () => Promise<void>;
  getConfig: (provider: string) => Promise<ILLMConfigUI | null>;
  updateConfig: (
    provider: string,
    data: {
      apiKey?: string; // For cloud providers (encrypted server-side)
      localEndpoint?: string; // For local providers (plaintext URL)
      enabled: boolean;
      capabilities?: Record<string, boolean>;
    },
    syncAfterWrite?: boolean,
  ) => Promise<ILLMConfigUI>;
  deleteConfig: (provider: string, syncAfterWrite?: boolean) => Promise<void>;
  validateProvider: (provider: string) => Promise<{
    valid: boolean;
    enabled: boolean;
    hasApiKey: boolean;
    hasLocalEndpoint?: boolean; // Flag for local endpoint existence
    capabilities: Record<string, boolean>;
  }>;
  // J8-SEC / US-SEC-05 — credentials write-only (aucune clé jamais renvoyée/stockée côté front)
  saveCredential: (provider: string, apiKey: string) => Promise<void>;
  testCredential: (
    provider: string,
    apiKey?: string,
  ) => Promise<{ valid: boolean; provider: string; maskedHint?: string; capabilities?: string[] }>;
  getCredentialStatuses: () => Promise<
    Array<{ provider: string; hasKey: boolean; maskedHint?: string; isValid?: boolean; capabilities?: string[] }>
  >;
  deleteCredential: (provider: string) => Promise<void>;

  // Clear error
  clearError: () => void;
}

export function useLLMConfigs(): UseLLMConfigsReturn {
  const auth = useAuth();
  const { isAuthenticated, accessToken, runtimeLLMConfigs, refreshRuntimeConfigState } = auth;

  // State
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const configs = useMemo(() => mapRuntimeConfigsToUiConfigs(runtimeLLMConfigs), [runtimeLLMConfigs]);

  // Options para le service
  const serviceOptions = useMemo(
    () => ({
      useApi: isAuthenticated,
      token: accessToken || undefined,
    }),
    [isAuthenticated, accessToken],
  );

  // Monitor auth state changes
  /**
   * Charge toutes les configs LLM
   */
  const loadConfigs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await refreshRuntimeConfigState();
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
      setError(errorMsg);
    } finally {
      setLoading(false);
    }
  }, [refreshRuntimeConfigState]);

  /**
   * Récupère une config spécifique
   */
  const getConfig = useCallback(
    async (provider: string): Promise<ILLMConfigUI | null> => {
      try {
        return configs.find((c) => c.provider === provider) || null;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
        setError(errorMsg);
        return null;
      }
    },
    [configs],
  );

  /**
   * Crée ou met à jour une config
   */
  const updateConfig = useCallback(
    async (
      provider: string,
      data: {
        apiKey?: string; // For cloud providers (encrypted server-side)
        localEndpoint?: string; // For local providers (plaintext URL)
        enabled: boolean;
        capabilities?: Record<string, boolean>;
      },
      syncAfterWrite = true,
    ): Promise<ILLMConfigUI> => {
      setLoading(true);
      setError(null);

      try {
        const result = await llmConfigService.upsertLLMConfig(provider, data, serviceOptions);

        if (syncAfterWrite) {
          await refreshRuntimeConfigState();
        }

        return result;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
        setError(errorMsg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [refreshRuntimeConfigState, serviceOptions],
  );

  /**
   * Supprime une config
   */
  const deleteConfig = useCallback(
    async (provider: string, syncAfterWrite = true): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        await llmConfigService.deleteLLMConfig(provider, serviceOptions);
        if (syncAfterWrite) {
          await refreshRuntimeConfigState();
        }
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
        setError(errorMsg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [refreshRuntimeConfigState, serviceOptions],
  );

  /**
   * Valide un provider
   */
  const validateProvider = useCallback(
    async (provider: string) => {
      try {
        return await llmConfigService.validateProvider(provider, serviceOptions);
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
        setError(errorMsg);
        throw err;
      }
    },
    [serviceOptions],
  );

  /**
   * J8-SEC / US-SEC-05 — enregistre une clé en write-only (POST /api/llm/credentials).
   * La clé n'est jamais renvoyée ni conservée en state.
   */
  const saveCredential = useCallback(
    async (provider: string, apiKey: string) => {
      setLoading(true);
      setError(null);
      try {
        await llmConfigService.saveCredential(provider, apiKey, serviceOptions);
        await refreshRuntimeConfigState();
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
        setError(errorMsg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [refreshRuntimeConfigState, serviceOptions],
  );

  /**
   * J8-SEC / US-SEC-05 — teste une clé côté serveur (POST /api/llm/credentials/test).
   */
  const testCredential = useCallback(
    async (provider: string, apiKey?: string) => {
      setError(null);
      try {
        return await llmConfigService.testCredential(provider, apiKey, serviceOptions);
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
        setError(errorMsg);
        throw err;
      }
    },
    [serviceOptions],
  );

  /**
   * J8-SEC / US-SEC-05 — statut masqué des credentials (GET /api/llm/credentials/status).
   */
  const getCredentialStatuses = useCallback(async () => {
    try {
      return await llmConfigService.getCredentialStatuses(serviceOptions);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
      setError(errorMsg);
      throw err;
    }
  }, [serviceOptions]);

  /**
   * J8-SEC / US-SEC-05 — supprime la credential côté serveur (DELETE /api/llm/credentials/:provider).
   */
  const deleteCredential = useCallback(
    async (provider: string) => {
      setLoading(true);
      setError(null);
      try {
        await llmConfigService.deleteCredential(provider, serviceOptions);
        await refreshRuntimeConfigState();
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Erreur inconnue';
        setError(errorMsg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [refreshRuntimeConfigState, serviceOptions],
  );

  /**
   * Efface le message d'erreur
   */
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    configs,
    loading,
    error,
    loadConfigs,
    getConfig,
    updateConfig,
    deleteConfig,
    validateProvider,
    saveCredential,
    testCredential,
    getCredentialStatuses,
    deleteCredential,
    clearError,
  };
}
