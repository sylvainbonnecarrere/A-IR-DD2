import type { StoredAuthData } from '../contexts/types/auth.types';

/**
 * Lot L2 (chantier sécurité 3c) : la session authentifiée n'est PLUS persistée
 * dans `localStorage`. Les tokens JWT vivent uniquement :
 * - côté serveur, dans des cookies HttpOnly (`access_token`, `refresh_token`) ;
 * - côté navigateur, en MÉMOIRE (module ci-dessous) pour alimenter le header
 *   Authorization Bearer — jamais dans localStorage/sessionStorage.
 *
 * `AUTH_STORAGE_KEY` (`auth_data_v1`) n'est plus lu que pour la migration
 * one-shot : toute copie legacy trouvée en `localStorage` est supprimée
 * immédiatement (zero-secret absolu), ce qui dégrade la session en re-login.
 */
export const AUTH_STORAGE_KEY = 'auth_data_v1';

export type StoredAuthReadResult = { status: 'ok'; data: StoredAuthData } | { status: 'missing' } | { status: 'invalid' };

/** Holder mémoire (module) — réinitialisé à chaque rechargement de page. */
let memoryAuthData: StoredAuthData | null = null;

/** Purge la copie legacy `auth_data_v1` si un ancien build l'a laissée. */
function wipeLegacyLocalStorageCopy(): void {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(AUTH_STORAGE_KEY) !== null) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  } catch {
    // localStorage indisponible (mode privé, etc.) — rien à purger.
  }
}

export const authSessionStorage = {
  read(): StoredAuthReadResult {
    // Migration one-shot : aucun secret ne doit rester en localStorage.
    wipeLegacyLocalStorageCopy();
    if (!memoryAuthData) {
      return { status: 'missing' };
    }
    return { status: 'ok', data: memoryAuthData };
  },

  write(authData: StoredAuthData): void {
    // Aucun écrit navigateur : la persistance est assurée par les cookies
    // HttpOnly posés par le backend (Set-Cookie sur login/register/refresh).
    memoryAuthData = authData;
  },

  clear(): void {
    memoryAuthData = null;
    wipeLegacyLocalStorageCopy();
  },
};
