import axios from 'axios';
import { API_BASE_URL } from '../config/api.config';
import type { StoredAuthData } from '../contexts/types/auth.types';
import { authSessionStorage } from './authSessionStorage';

export const AUTH_SESSION_REFRESHED_EVENT = 'auth:session-refreshed';
export const AUTH_SESSION_DEGRADED_EVENT = 'auth:session-degraded';

export type SessionDegradedReason = 'invalid_auth_data' | 'missing_refresh_token' | 'refresh_failed';

const REFRESH_ENDPOINT = '/api/auth/refresh';

let refreshStoredSessionPromise: Promise<string> | null = null;

export const emitAuthSessionRefreshed = (accessToken: string) => {
  window.dispatchEvent(
    new CustomEvent(AUTH_SESSION_REFRESHED_EVENT, {
      detail: { accessToken },
    }),
  );
};

export const emitAuthSessionDegraded = (reason: SessionDegradedReason, message: string) => {
  window.dispatchEvent(
    new CustomEvent(AUTH_SESSION_DEGRADED_EVENT, {
      detail: { reason, message },
    }),
  );
};

export const readStoredAuthDataForSession = (): StoredAuthData | null => {
  const storedAuth = authSessionStorage.read();

  if (storedAuth.status === 'missing') {
    return null;
  }

  if (storedAuth.status === 'invalid') {
    authSessionStorage.clear();
    emitAuthSessionDegraded('invalid_auth_data', 'Session locale invalide. Veuillez vous reconnecter.');
    return null;
  }

  return storedAuth.data;
};

/**
 * Lot L2 : le refresh token est lu par le backend depuis le cookie HttpOnly
 * `refresh_token` (envoyé automatiquement avec `withCredentials`). Le paramètre
 * `refreshToken` reste accepté en fallback (body) pour les appels hors navigateur.
 */
export const requestAccessTokenRefresh = async (refreshToken?: string): Promise<string> => {
  const { data } = await axios.post<{ accessToken: string }>(
    `${API_BASE_URL}${REFRESH_ENDPOINT}`,
    refreshToken ? { refreshToken } : {},
    {
      headers: {
        'Content-Type': 'application/json',
      },
      timeout: 10000,
      withCredentials: true, // lot L2 : joint le cookie HttpOnly refresh_token
    },
  );

  if (!data?.accessToken) {
    throw new Error('Refresh response is missing accessToken');
  }

  return data.accessToken;
};

export const refreshStoredSessionAccessToken = async (): Promise<string> => {
  if (refreshStoredSessionPromise) {
    return refreshStoredSessionPromise;
  }

  const storedAuthData = readStoredAuthDataForSession();

  // Lot L2 : le refresh token peut ne plus être en mémoire (rechargement) —
  // le cookie HttpOnly `refresh_token` est alors utilisé côté serveur.
  if (!storedAuthData?.accessToken) {
    authSessionStorage.clear();
    emitAuthSessionDegraded('missing_refresh_token', 'Session expirée. Veuillez vous reconnecter.');
    throw new Error('No refresh token available');
  }

  // Lot L2 : cookie HttpOnly d'abord ; le refreshToken mémoire n'est envoyé en
  // body que s'il est connu (session login sans rechargement).
  refreshStoredSessionPromise = requestAccessTokenRefresh(storedAuthData.refreshToken || undefined)
    .then((accessToken) => {
      authSessionStorage.write({
        ...storedAuthData,
        accessToken,
      });

      emitAuthSessionRefreshed(accessToken);
      return accessToken;
    })
    .catch((error) => {
      authSessionStorage.clear();
      emitAuthSessionDegraded('refresh_failed', 'Session expirée. Veuillez vous reconnecter.');
      throw error;
    })
    .finally(() => {
      refreshStoredSessionPromise = null;
    });

  return refreshStoredSessionPromise;
};
/**
 * QA 2026-12-07 (wave 5) : décode l'expiry du JWT access courant et refresh PROACTIVEMENT
 * si le token expire dans < 30 s. Retourne le token frais, ou null si pas de session / session
 * irrécupérable (dans ce cas `auth:session-degraded` a déjà été émis par le refresh).
 * But : éviter les 401 en console en session longue (le navigateur logue toute réponse non-2xx).
 */
export const ensureFreshAccessToken = async (): Promise<string | null> => {
  const stored = readStoredAuthDataForSession();
  if (!stored?.accessToken) {
    return null;
  }
  try {
    const payload = JSON.parse(atob(stored.accessToken.split('.')[1] ?? '')) as { exp?: number };
    // Pas d'exp décodable (ex. token de test) -> on considère le token valide, pas de refresh.
    if (typeof payload.exp !== 'number') {
      return stored.accessToken;
    }
    if (payload.exp * 1000 - Date.now() > 30_000) {
      return stored.accessToken;
    }
    return await refreshStoredSessionAccessToken();
  } catch {
    // Token non décodable (ex. token de test) : on le garde tel quel — le chemin 401/refresh
    // du response interceptor gère le vrai cas d'expiration.
    return stored.accessToken;
  }
};

/** Vrai si une session stockée existe mais que son token est périmé ET non refreshable. */
export const hasUnusableStoredSession = (): boolean => {
  const stored = readStoredAuthDataForSession();
  if (!stored?.accessToken) {
    return false;
  }
  try {
    const payload = JSON.parse(atob(stored.accessToken.split('.')[1] ?? '')) as { exp?: number };
    const exp = typeof payload.exp === 'number' ? payload.exp : 0;
    return exp * 1000 - Date.now() <= 30_000 && !stored.refreshToken ? true : false;
  } catch {
    return false;
  }
};
