/**
 * @file useSaveMode.ts
 * @description Hook pour gérer le mode de sauvegarde (auto/manuel)
 * @domain Design Domain - Persistence Preferences
 *
 * ⭐ ÉTAPE 2 PLAN_DE_PERSISTENCE: Save Mode Configuration
 *
 * ARCHITECTURE:
 * - Utilise useSaveModeStore (Zustand) pour état GLOBAL
 * - Mode Guest: stocké en localStorage
 * - Mode Auth: stocké via API dans user preferences
 * - Default: 'manual' (sauvegarde manuelle)
 *
 * USAGE:
 *   const { saveMode, setSaveMode, isManualSave } = useSaveMode();
 */

import { useEffect, useCallback } from 'react';
import { useAuth } from './useAuth';
import { API_BASE_URL } from '../config/api.config';
import { isBackendDown } from '../utils/backendReachability';
import { useSaveModeStore, SaveMode, loadGuestSaveMode, saveGuestSaveMode } from '../stores/useSaveModeStore';
import { useWorkflowSaveStore } from '../stores/useWorkflowSaveStore';

const DEFAULT_SAVE_MODE: SaveMode = 'manual';

/**
 * US-QA point 4 (2026-12-30) : UNE SEULE source de vérité pour le mode de
 * sauvegarde — la préférence (`useSaveModeStore`, chargée depuis l'API pour un
 * utilisateur authentifié, depuis `localStorage['guest_save_mode']` pour un
 * guest) est propagée à `useWorkflowSaveStore`, lu par le bouton S ET
 * l'auto-save (`useWorkflowSave`). `useWorkflowSaveStore.setSaveMode` n'avait
 * aucun caller : le bouton ne suivait pas la préférence persistée sans
 * rechargement. La synchro est inconditionnelle : pour un guest, la pref EST
 * le localStorage (fallback guest uniquement) ; pour un authentifié, la pref
 * API l'emporte sur le localStorage.
 */
function syncWorkflowSaveMode(mode: SaveMode): void {
  useWorkflowSaveStore.getState().setSaveMode(mode);
}

interface UseSaveModeReturn {
  saveMode: SaveMode;
  setSaveMode: (mode: SaveMode) => Promise<void>;
  isManualSave: boolean;
  isAutoSave: boolean;
  isLoading: boolean;
}

export function useSaveMode(): UseSaveModeReturn {
  const { isAuthenticated, accessToken } = useAuth();

  // Zustand store (état GLOBAL partagé)
  const { saveMode, isLoading, isInitialized: _isInitialized, setSaveMode: setStoreSaveMode, setLoading, initialize } = useSaveModeStore();

  // Load save mode on mount and auth change
  useEffect(() => {
    // Ne pas recharger si déjà initialisé avec le même état auth
    const loadSaveMode = async () => {
      if (isAuthenticated && accessToken) {
        // QA 2026-12-07 : backend down -> aucune requête (évite l'erreur console XHR) ;
        // on garde le mode par défaut, rechargé au retour du backend via la sonde.
        if (isBackendDown()) {
          initialize(DEFAULT_SAVE_MODE);
          syncWorkflowSaveMode(DEFAULT_SAVE_MODE);
          setLoading(false);
          return;
        }
        // Mode authentifié: charger depuis API
        setLoading(true);
        try {
          const response = await fetch(`${API_BASE_URL}/api/user-settings`, {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
          });

          if (response.ok) {
            const data = await response.json();
            const mode = data.preferences?.saveMode || DEFAULT_SAVE_MODE;
            initialize(mode);
            syncWorkflowSaveMode(mode);
          } else {
            initialize(DEFAULT_SAVE_MODE);
            syncWorkflowSaveMode(DEFAULT_SAVE_MODE);
          }
        } catch (err) {
          // QA 2026-12-07 : TypeError "Failed to fetch" = erreur réseau (backend down, déjà
          // tracé par backendReachability + logué par le navigateur) -> pas de console.error
          // ici pour éviter la cascade en session longue.
          if (!(err instanceof TypeError)) {
            console.warn('[useSaveMode] Failed to load from API:', err);
          }
          initialize(DEFAULT_SAVE_MODE);
          syncWorkflowSaveMode(DEFAULT_SAVE_MODE);
        } finally {
          setLoading(false);
        }
      } else {
        // Mode invité: charger depuis localStorage
        const mode = loadGuestSaveMode();
        initialize(mode);
        syncWorkflowSaveMode(mode);
      }
    };

    loadSaveMode();
  }, [isAuthenticated, accessToken, initialize, setLoading]);

  // Set save mode (with API/localStorage persistence)
  const setSaveMode = useCallback(
    async (mode: SaveMode) => {
      if (isAuthenticated && accessToken) {
        // Mode authentifié: sauvegarder via API
        setLoading(true);
        try {
          const response = await fetch(`${API_BASE_URL}/api/user-settings`, {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              preferences: { saveMode: mode },
            }),
          });

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }

          // ⭐ IMPORTANT: Met à jour le store GLOBAL
          setStoreSaveMode(mode);
          syncWorkflowSaveMode(mode);
        } catch (err) {
          console.error('[useSaveMode] Failed to save to API:', err);
          throw err;
        } finally {
          setLoading(false);
        }
      } else {
        // Mode invité: sauvegarder dans localStorage
        saveGuestSaveMode(mode);
        setStoreSaveMode(mode);
        syncWorkflowSaveMode(mode);
      }
    },
    [isAuthenticated, accessToken, setStoreSaveMode, setLoading],
  );

  return {
    saveMode,
    setSaveMode,
    isManualSave: saveMode === 'manual',
    isAutoSave: saveMode === 'auto',
    isLoading,
  };
}

export type { SaveMode };
export default useSaveMode;
