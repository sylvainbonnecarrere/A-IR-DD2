/**
 * @file AuthContext.tsx
 * @description Authentication context provider — lot L2 : persistance par
 * cookie HttpOnly (jamais de token en localStorage)
 * @domain Design Domain - Authentication
 *
 * ARCHITECTURE:
 * - Custom React Context for authentication state
 * - Persistance : cookies HttpOnly `access_token` / `refresh_token` posés par le
 *   backend (Set-Cookie) ; la session de la page vit en mémoire uniquement
 * - Hydratation au boot : GET /api/auth/me (cookie) — re-login doux sinon
 * - Guest mode fallback (isAuthenticated = false)
 *
 * NON-RÉGRESSION: Guest mode unchanged if user is null
 */

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';
import { User, AuthContextType, StoredAuthData, AuthResponse, LLMApiKey, AuthSessionStatus } from './types/auth.types';
import { LLMConfig, LocalLLMProfile } from '../types';
import { wipeGuestData, checkGuestDataExists } from '../utils/guestDataUtils';
import { useDesignStore } from '../stores/useDesignStore';
import { useWorkflowStore } from '../stores/useWorkflowStore';
import { useRuntimeStore } from '../stores/useRuntimeStore';
import { useLocalizationStore } from '../stores/useLocalizationStore';
import { useFunctionStore } from '../stores/useFunctionStore';
import { INITIAL_RUNTIME_LLM_CONFIGS } from '../services/runtimeConfigRepository';
import { authSessionStorage } from '../utils/authSessionStorage';

import { decodeJwtSub } from '../utils/jwtDecode';
import { AUTH_SESSION_DEGRADED_EVENT, AUTH_SESSION_REFRESHED_EVENT, requestAccessTokenRefresh } from '../utils/authSessionService';
import {
  loadAuthenticatedRuntimeBootstrap,
  loadGuestRuntimeBootstrap,
  type RuntimeBootstrapState,
} from '../services/runtimeBootstrapService';
import { clearQueryClient } from '../providers/QueryProvider';

import { API_BASE_URL } from '../config/api.config';

/**
 * AuthContext - Singleton context for authentication state
 */
export const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * AuthProvider component
 * Wraps application with authentication context
 *
 * Lifecycle:
 * 1. Mount: isLoading=true
 * 2. useEffect: Hydrate from localStorage
 * 3. Render: isLoading=false (or false from start if no stored auth)
 */
export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  // Estado
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true); // Start true to avoid FOUC
  const [sessionStatus, setSessionStatus] = useState<AuthSessionStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [llmApiKeys, setLlmApiKeys] = useState<LLMApiKey[] | null>(null); // J4.2: Session-only storage
  const [runtimeLLMConfigs, setRuntimeLLMConfigs] = useState<LLMConfig[]>(INITIAL_RUNTIME_LLM_CONFIGS);
  const [localLLMProfiles, setLocalLLMProfiles] = useState<LocalLLMProfile[]>([]);
  const [isMounted, setIsMounted] = useState(false); // ⭐ J4.4: Prevent async cleanup errors
  const runtimeBootstrapRequestIdRef = useRef(0);

  /**
   * ⭐ J4.4: Track mount state to prevent async state updates after unmount
   * This prevents the "message channel closed before response" error
   */
  useEffect(() => {
    setIsMounted(true);
    return () => {
      setIsMounted(false);
    };
  }, []);

  const resetStores = useCallback(() => {
    try {
      useDesignStore.getState().resetAll();
      useWorkflowStore.getState().resetAll();
      useRuntimeStore.getState().resetAll();
      useLocalizationStore.getState().resetAll();
      useFunctionStore.getState().resetStore();
    } catch {
      // Silent fail - stores may not be initialized
    }
  }, []);

  const clearAuthState = useCallback(
    (options?: { sessionStatus?: AuthSessionStatus; error?: string | null; resetStores?: boolean; clearStorage?: boolean }) => {
      const {
        sessionStatus: nextSessionStatus = 'ready',
        error: nextError = null,
        resetStores: shouldResetStores = true,
        clearStorage = true,
      } = options ?? {};

      runtimeBootstrapRequestIdRef.current += 1;

      setUser(null);
      setAccessToken(null);
      setRefreshToken(null);
      setLlmApiKeys(null);
      setRuntimeLLMConfigs(INITIAL_RUNTIME_LLM_CONFIGS);
      setLocalLLMProfiles([]);
      setError(nextError);
      setSessionStatus(nextSessionStatus);

      clearQueryClient();

      if (clearStorage) {
        authSessionStorage.clear();
      }

      if (shouldResetStores) {
        resetStores();
      }
    },
    [resetStores],
  );

  /**
   * Hydrate auth on mount — lot L2 : la session est restaurée depuis le cookie
   * HttpOnly `access_token` via GET /api/auth/me (aucun token lu en localStorage ;
   * `authSessionStorage.read()` purge au passage toute copie legacy `auth_data_v1`).
   * Sans cookie valide → mode guest (re-login doux).
   * SAFE: Try-catch prevents app crash if the backend is unreachable.
   */
  useEffect(() => {
    let cancelled = false;

    const hydrateFromSession = async () => {
      let nextSessionStatus: AuthSessionStatus = 'ready';
      const nextError: string | null = null;

      try {
        // Purge one-shot de la copie legacy localStorage (migration L2).
        authSessionStorage.read();

        const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
          method: 'GET',
          credentials: 'include', // joint le cookie HttpOnly access_token
        });

        if (response.ok) {
          const { user: restoredUser, accessToken: restoredToken } = (await response.json()) as {
            user: User;
            accessToken: string;
          };
          // Lot R1 (point 5-bis) : rejeter un couple mixte — user et accessToken
          // doivent provenir de la MÊME credential (user.id === sub(accessToken)).
          // Le backend répond déjà 401 AUTH_CREDENTIAL_MISMATCH dans ce cas ;
          // ce garde-fou client couvre toute réponse incohérente (ne stocke rien).
          const tokenSub = restoredToken ? decodeJwtSub(restoredToken) : null;
          if (
            restoredUser &&
            restoredUser.id &&
            restoredUser.email &&
            restoredToken &&
            tokenSub !== null &&
            tokenSub === restoredUser.id
          ) {
            nextSessionStatus = 'restoring-session';
            // Holder mémoire uniquement — jamais de stockage navigateur.
            authSessionStorage.write({ user: restoredUser, accessToken: restoredToken });
            if (!cancelled && isMounted) {
              setUser(restoredUser);
              setAccessToken(restoredToken);
              // refreshToken inconnu après rechargement : le cookie HttpOnly le porte.
            }
          }
        }
        // 401/réseau : pas de session restaurable → mode guest (ready), pas d'erreur bloquante.
      } catch {
        // Backend injoignable au boot : mode guest silencieux.
      } finally {
        if (!cancelled && isMounted) {
          setSessionStatus(nextSessionStatus);
          setError(nextError);
          setIsLoading(false);
        }
      }
    };

    void hydrateFromSession();
    return () => {
      cancelled = true;
    };
  }, [isMounted]);

  /**
   * Listen for logout event from API interceptor (e.g., 401 response)
   */
  useEffect(() => {
    const handleLogoutEvent = (event: Event) => {
      const customEvent = event as CustomEvent;
      const isExpiredSession = customEvent.detail?.reason !== 'manual_logout';
      clearAuthState({
        sessionStatus: isExpiredSession ? 'degraded' : 'ready',
        error: isExpiredSession ? customEvent.detail?.message || 'Session expirée. Veuillez vous reconnecter.' : null,
      });
    };

    const handleSessionRefreshedEvent = (event: Event) => {
      const customEvent = event as CustomEvent<{ accessToken?: string }>;
      const refreshedToken = customEvent.detail?.accessToken;
      if (!refreshedToken) {
        return;
      }

      setAccessToken(refreshedToken);
      setSessionStatus('ready');
      setError(null);
    };

    const handleSessionDegradedEvent = (event: Event) => {
      const customEvent = event as CustomEvent<{ message?: string }>;
      clearAuthState({
        sessionStatus: 'degraded',
        error: customEvent.detail?.message || 'Session expirée. Veuillez vous reconnecter.',
      });
    };

    window.addEventListener('auth:logout', handleLogoutEvent);
    window.addEventListener(AUTH_SESSION_REFRESHED_EVENT, handleSessionRefreshedEvent);
    window.addEventListener(AUTH_SESSION_DEGRADED_EVENT, handleSessionDegradedEvent);

    return () => {
      window.removeEventListener('auth:logout', handleLogoutEvent);
      window.removeEventListener(AUTH_SESSION_REFRESHED_EVENT, handleSessionRefreshedEvent);
      window.removeEventListener(AUTH_SESSION_DEGRADED_EVENT, handleSessionDegradedEvent);
    };
  }, [clearAuthState]);

  /**
   * Save auth data — lot L2 : holder MÉMOIRE uniquement (plus de localStorage ;
   * les cookies HttpOnly ont été posés par le backend via Set-Cookie)
   */
  const saveAuthData = useCallback((userData: User, accessToken: string, refreshToken: string) => {
    const authData: StoredAuthData = { user: userData, accessToken, refreshToken };
    authSessionStorage.write(authData);
    setUser(userData);
    setAccessToken(accessToken);
    setRefreshToken(refreshToken);
    setSessionStatus('ready');
    setError(null);
  }, []);

  const refreshRuntimeConfigState = useCallback(
    async (tokenOverride?: string): Promise<RuntimeBootstrapState | null> => {
      if (!isMounted) return null;

      const effectiveToken = tokenOverride ?? accessToken ?? undefined;
      const shouldUseApi = !!effectiveToken;
      const requestId = runtimeBootstrapRequestIdRef.current + 1;
      runtimeBootstrapRequestIdRef.current = requestId;

      if (shouldUseApi) {
        const runtimeState = await loadAuthenticatedRuntimeBootstrap(effectiveToken);

        if (!isMounted || requestId !== runtimeBootstrapRequestIdRef.current) return runtimeState;

        setLlmApiKeys(runtimeState.llmApiKeys);
        setRuntimeLLMConfigs(runtimeState.runtimeLLMConfigs);
        setLocalLLMProfiles(runtimeState.localLLMProfiles);
        setSessionStatus('ready');
        return runtimeState;
      }

      const runtimeState = await loadGuestRuntimeBootstrap();

      if (!isMounted || requestId !== runtimeBootstrapRequestIdRef.current) return runtimeState;

      setLlmApiKeys(runtimeState.llmApiKeys);
      setRuntimeLLMConfigs(runtimeState.runtimeLLMConfigs);
      setLocalLLMProfiles(runtimeState.localLLMProfiles);

      if (sessionStatus !== 'degraded') {
        setSessionStatus('ready');
      }
      return runtimeState;
    },
    [accessToken, isMounted, sessionStatus],
  );

  /**     * ⭐ J4.5 FIX: Fetch LLM API keys when accessToken becomes available
   * This handles both:
   * - Fresh login (fetchLLMApiKeys already called in login(), but this is a safety net)
   * - Session restore from localStorage (hydrateFromStorage doesn't call fetchLLMApiKeys)
   */
  useEffect(() => {
    if (!isMounted || isLoading || !accessToken) return;
    if (sessionStatus !== 'restoring-session') return;
    void refreshRuntimeConfigState(accessToken);
  }, [accessToken, isMounted, isLoading, refreshRuntimeConfigState, sessionStatus]);

  /**     * Login with email & password
   * POST /api/auth/login
   *
   * CRITICAL: Wipes guest data before setting auth state
   * This prevents data leak from guest session to authenticated session
   */
  const login = useCallback(
    async (email: string, password: string) => {
      setError(null);
      setIsLoading(true);
      setSessionStatus('loading');

      try {
        const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
          credentials: 'include', // lot L2 : le backend pose les cookies HttpOnly access_token/refresh_token
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || 'Login failed');
        }

        const { user: userData, accessToken, refreshToken }: AuthResponse = await response.json();

        // ⭐ CRITICAL: Wipe guest data BEFORE setting auth state
        // This prevents guest session data from bleeding into auth session
        const guestCheck = checkGuestDataExists();
        if (guestCheck.totalKeys > 0) {
          const _wipeResult = wipeGuestData();
        }

        // ⭐ NEW: Reset localization store on login to prevent data leak
        const localizationStore = useLocalizationStore.getState();
        localizationStore.resetAll();

        saveAuthData(userData, accessToken, refreshToken);

        // J4.2: Fetch LLM API keys after successful login
        await refreshRuntimeConfigState(accessToken);
      } catch (err: unknown) {
        const errorMsg = (err instanceof Error ? err.message : '') || 'Connection error';
        setError(errorMsg);
        throw err; // Re-throw for modal/UI handling
      } finally {
        setIsLoading(false);
      }
    },
    [refreshRuntimeConfigState, saveAuthData],
  );

  /**
   * Register with email & password
   * POST /api/auth/register
   *
   * CRITICAL: Wipes guest data before setting auth state
   */
  const register = useCallback(
    async (email: string, password: string) => {
      setError(null);
      setIsLoading(true);
      setSessionStatus('loading');

      try {
        const response = await fetch(`${API_BASE_URL}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
          credentials: 'include', // lot L2 : cookies HttpOnly posés par le backend
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || 'Registration failed');
        }

        const { user: userData, accessToken, refreshToken }: AuthResponse = await response.json();

        // ⭐ CRITICAL: Wipe guest data BEFORE setting auth state
        const guestCheck = checkGuestDataExists();
        if (guestCheck.totalKeys > 0) {
          const _wipeResult = wipeGuestData();
        }

        saveAuthData(userData, accessToken, refreshToken);

        // J4.2: Fetch LLM API keys after successful registration
        await refreshRuntimeConfigState(accessToken);
      } catch (err: unknown) {
        const errorMsg = (err instanceof Error ? err.message : '') || 'Connection error';
        setError(errorMsg);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [refreshRuntimeConfigState, saveAuthData],
  );

  /**
   * Logout - ENFORCED FULL WIPE (Security strict rule)
   * RULE: When a user logs out, absolutely no element belonging to that user
   * must remain accessible to subsequent visitors (guests or other users).
   * This implementation performs a deterministic, irrevocable cleanup:
   * - Clears all `localStorage` and `sessionStorage`
   * - Attempts to delete all IndexedDB databases (when available)
   * - Calls `wipeGuestData()` to defensively remove known guest keys and reset stores
   * - Resets all zustand stores and clears the auth session storage
   *
   * This is intentionally aggressive and must remain so to respect the
   * security invariant: logout => zero retention of user-specific data.
   */
  const logout = useCallback(() => {
    // 0) Lot L2 : demander au backend de supprimer les cookies HttpOnly
    //    access_token / refresh_token (best-effort, ne bloque pas le logout local).
    try {
      void fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      }).catch(() => {
        // Backend injoignable : le wipe local ci-dessous suffit.
      });
    } catch {
      // ignore
    }

    // 1) Defensive: wipe known guest keys and reset in-memory stores
    try {
      wipeGuestData();
    } catch (err) {
      console.warn('[AuthContext] wipeGuestData failed during logout', err);
    }

    // 2) Aggressive: clear all storages (localStorage + sessionStorage)
    try {
      try {
        localStorage.clear();
      } catch (e) {
        console.warn('[AuthContext] localStorage.clear failed during logout', e);
      }

      try {
        sessionStorage.clear();
      } catch (e) {
        console.warn('[AuthContext] sessionStorage.clear failed during logout', e);
      }
    } catch (err) {
      console.warn('[AuthContext] Storage clear encountered an error', err);
    }

    // 3) Best-effort: delete all IndexedDB databases (if supported)
    try {
      if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
        // browsers that support indexedDB.databases()
        (async () => {
          try {
            const dbs = await (indexedDB as IDBFactory & { databases(): Promise<IDBDatabaseInfo[]> }).databases();
            for (const dbInfo of dbs) {
              if (dbInfo && dbInfo.name) {
                indexedDB.deleteDatabase(dbInfo.name);
              }
            }
          } catch (e) {
            // Not critical — best-effort cleanup
            console.warn('[AuthContext] indexedDB cleanup failed', e);
          }
        })();
      }
    } catch (err) {
      console.warn('[AuthContext] IndexedDB cleanup not available', err);
    }

    // 4) Reset auth-related state and zustand stores. clearStorage=false because
    // we've already cleared localStorage above (avoid redundant ops).
    clearAuthState({ sessionStatus: 'ready', error: null, clearStorage: false, resetStores: true });

    // 5) Emit logout event for other parts of the app to react (if needed)
    try {
      window.dispatchEvent(new CustomEvent('auth:logout', { detail: { reason: 'manual_logout' } }));
    } catch {
      // ignore
    }
  }, [clearAuthState]);

  /**
   * Refresh access token using refresh token
   * POST /api/auth/refresh
   * (Backend endpoint will be added in Phase 2)
   */
  const refreshAccessToken = useCallback(async () => {
    setSessionStatus('restoring-session');

    try {
      // Lot L2 : le cookie HttpOnly `refresh_token` est utilisé côté serveur ;
      // le refreshToken mémoire n'est passé en body que s'il est connu.
      const newAccessToken = await requestAccessTokenRefresh(refreshToken ?? undefined);
      const authData: StoredAuthData = {
        user: user as User,
        accessToken: newAccessToken,
        refreshToken,
      };
      authSessionStorage.write(authData);
      setAccessToken(newAccessToken);
      setSessionStatus('ready');
      setError(null);
    } catch (err: unknown) {
      clearAuthState({
        sessionStatus: 'degraded',
        error: 'Session expirée. Veuillez vous reconnecter.',
      });
      throw err;
    }
  }, [clearAuthState, refreshToken, user]);

  /**
   * Clear error message
   */
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  /**
   * ⭐ J4.6 FIX: Wrapper function to refresh LLM API keys
   * Uses the current accessToken from context (not passed as parameter)
   * This ensures we always use the most up-to-date token
   *
   * NOTE: Do NOT include llmApiKeys in dependencies!
   * Including it creates a circular dependency and causes cascade updates
   */
  const refreshLLMApiKeysWrapper = useCallback(async () => {
    if (!accessToken) {
      console.warn('[AuthContext] Cannot refresh LLM API keys: no access token');
      return;
    }
    console.debug('[AuthContext] 🔄 Refreshing LLM API keys...');
    await refreshRuntimeConfigState(accessToken);
  }, [accessToken, refreshRuntimeConfigState]);

  // Context value
  const value: AuthContextType = {
    user,
    accessToken,
    refreshToken,
    isAuthenticated: !!user && !!accessToken,
    isLoading,
    sessionStatus,
    error,
    llmApiKeys, // J4.2: Expose LLM API keys to components
    runtimeLLMConfigs,
    localLLMProfiles,
    login,
    register,
    logout,
    refreshAccessToken,
    clearError,
    refreshLLMApiKeys: refreshLLMApiKeysWrapper, // ⭐ J4.6: Use wrapper that captures current accessToken
    refreshRuntimeConfigState,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

/**
 * Hook: useAuth
 * Access authentication context
 *
 * USAGE:
 * ```tsx
 * const { user, isAuthenticated, login } = useAuth();
 * ```
 *
 * ERROR:
 * Will throw if used outside AuthProvider
 */
export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};

// Re-export types for consumers
export type { AuthContextType } from './types/auth.types';

export default AuthContext;
