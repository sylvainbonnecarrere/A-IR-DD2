/**
 * @file stores/useJ10RuntimeStatusStore.ts
 * @description Store Zustand du statut GLOBAL du runtime J10 (US-EZIM-G1-04 — Gate 1)
 * @domain J10-RUNTIME — indicateur « Simulation / Runtime prêt / Runtime bloqué »
 *
 * Contrat :
 * - source unique : `GET /api/j10/runtime/status` via `j10RuntimeService.getRuntimeStatus`
 *   (mêmes gardes que les autres appels j10 : backend-down/invité → AUCUNE requête) ;
 * - `refresh()` : succès → `status` + `freshness: 'fresh'` ; échec → dernier statut
 *   connu CONSERVÉ mais `freshness: 'stale'` (le bandeau le marque « périmé ») ; sans
 *   statut connu → `freshness: 'unknown'` (bandeau « statut inconnu ») ;
 * - invité/backend-down → `status: null`, `freshness: 'unknown'` (aucun badge en invité,
 *   cf. `WorkflowPilotageControls`) ;
 * - le polling (30 s + focus + retour backend) vit dans `hooks/useJ10RuntimeStatus.ts`
 *   pour garder ce store pur (pas de React ici).
 */

import { create } from 'zustand';

import { j10RuntimeService, type J10RuntimeStatus } from '../services/j10RuntimeService';

import { isBackendDown } from '../utils/backendReachability';

import { readStoredAuthDataForSession } from '../utils/authSessionService';

export type J10RuntimeStatusFreshness = 'unknown' | 'fresh' | 'stale';

interface J10RuntimeStatusStoreState {
  status: J10RuntimeStatus | null;
  freshness: J10RuntimeStatusFreshness;
  lastCheckedAt: number | null;
  refresh: () => Promise<void>;
  reset: () => void;
}

export const useJ10RuntimeStatusStore = create<J10RuntimeStatusStoreState>((set) => ({
  status: null,
  freshness: 'unknown',
  lastCheckedAt: null,

  refresh: async () => {
    // Mode invité ou backend down : AUCUNE requête j10 (règle du client j10).
    if (isBackendDown() || !readStoredAuthDataForSession()?.accessToken) {
      set({ status: null, freshness: 'unknown', lastCheckedAt: null });
      return;
    }
    const result = await j10RuntimeService.getRuntimeStatus();
    if (result.ok) {
      set({ status: result.data, freshness: 'fresh', lastCheckedAt: Date.now() });
      return;
    }
    // Échec (backend indisponible, 401, …) : dernier statut connu conservé mais
    // marqué « périmé » — le bandeau reflète fidèlement l'indisponibilité.
    set((state) => ({
      freshness: state.status ? 'stale' : 'unknown',
      lastCheckedAt: Date.now(),
    }));
  },

  reset: () => set({ status: null, freshness: 'unknown', lastCheckedAt: null }),
}));
