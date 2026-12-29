/**
 * @file stores/useWorkflowSaveStore.ts
 * @description Store Zustand de sauvegarde unifié (US-J10-E05 — Jalon 2).
 *
 * Centralise l'état de sauvegarde du workflow courant pour :
 * - le bouton flottant `S` (manuel / auto / verrouillé) ;
 * - `flushBeforePublish` : annulation du debounce + sauvegarde immédiate si
 *   dirty + blocage de publication en cas d'échec ;
 * - les toasts dédupliqués (clé fixe `workflow-save`).
 *
 * Contrats (audit v3 §7) :
 * - `SaveMode = 'manual' | 'auto'` (store UI local par défaut — arbitrage G) ;
 * - `AutoSaveIndicator = 'saved' | 'saving' | 'error' | 'locked'`.
 */

import { create } from 'zustand';

export type SaveMode = 'manual' | 'auto';
export type AutoSaveIndicator = 'saved' | 'saving' | 'error' | 'locked';

interface WorkflowSaveState {
  /** Mode de sauvegarde courant (store UI local par défaut — arbitrage G). */
  saveMode: SaveMode;
  /** Indicateur auto-save. */
  indicator: AutoSaveIndicator;
  /** Vrai si des modifications non enregistrées existent. */
  isDirty: boolean;
  /** Dernière sauvegarde réussie. */
  lastSavedAt: Date | null;
  /** Message d'erreur de sauvegarde (si indicator === 'error'). */
  error: string | null;
  /** Vrai si une sauvegarde est en cours. */
  isSaving: boolean;
  /** flushSave enregistré par useWorkflowSave (annule debounce + save immédiat). */
  flushSave: (() => Promise<boolean>) | null;
  /** saveManual enregistré par useWorkflowSave (clic sur S). */
  saveManual: (() => Promise<boolean>) | null;

  setSaveMode: (mode: SaveMode) => void;
  setIndicator: (indicator: AutoSaveIndicator) => void;
  setDirty: (dirty: boolean) => void;
  setSaving: (saving: boolean) => void;
  setLastSavedAt: (date: Date | null) => void;
  setError: (error: string | null) => void;
  /** Enregistre les callbacks de sauvegarde (appelé par useWorkflowSave). */
  registerSaveHandlers: (handlers: { flushSave: () => Promise<boolean>; saveManual: () => Promise<boolean> }) => void;
  /** Marque la sauvegarde comme réussie. */
  markSaved: () => void;
  /** Marque la sauvegarde comme en échec (isDirty maintenu — WF-04). */
  markError: (error: string) => void;
  reset: () => void;
}

const GUEST_SAVE_MODE_KEY = 'guest_save_mode';

function loadGuestSaveMode(): SaveMode {
  try {
    const raw = localStorage.getItem(GUEST_SAVE_MODE_KEY);
    return raw === 'auto' ? 'auto' : 'manual';
  } catch {
    return 'manual';
  }
}

export const useWorkflowSaveStore = create<WorkflowSaveState>((set, get) => ({
  saveMode: typeof window !== 'undefined' ? loadGuestSaveMode() : 'manual',
  indicator: 'saved',
  isDirty: false,
  lastSavedAt: null,
  error: null,
  isSaving: false,
  flushSave: null,
  saveManual: null,

  setSaveMode: (mode) => {
    set({ saveMode: mode });
    try {
      localStorage.setItem(GUEST_SAVE_MODE_KEY, mode);
    } catch {
      // ignore
    }
  },
  setIndicator: (indicator) => set({ indicator }),
  setDirty: (isDirty) => set({ isDirty }),
  setSaving: (isSaving) => set({ isSaving, indicator: isSaving ? 'saving' : get().indicator }),
  setLastSavedAt: (lastSavedAt) => set({ lastSavedAt }),
  setError: (error) => set({ error }),
  registerSaveHandlers: (handlers) => set({ flushSave: handlers.flushSave, saveManual: handlers.saveManual }),
  markSaved: () =>
    set({
      isDirty: false,
      indicator: 'saved',
      lastSavedAt: new Date(),
      error: null,
      isSaving: false,
    }),
  markError: (error) =>
    set({
      isDirty: true, // WF-04 : isDirty maintenu en erreur
      indicator: 'error',
      error,
      isSaving: false,
    }),
  reset: () =>
    set({
      indicator: 'saved',
      isDirty: false,
      lastSavedAt: null,
      error: null,
      isSaving: false,
    }),
}));

export default useWorkflowSaveStore;
