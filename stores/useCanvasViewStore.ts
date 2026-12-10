/**
 * @file stores/useCanvasViewStore.ts
 * @description Mode de vue du canvas — Atelier (brouillon V2 mutable) vs Supervision
 *   (release active en lecture seule) — US-J10-09, ARC-1 #16–#20.
 * @domain J10-RUNTIME — UX canvas
 *
 * Aiguillage à l'ouverture (résolveur pur `resolveCanvasViewMode`) :
 * - workflow sans trigger → `atelier` (#16) ;
 * - triggers inactifs (pas de déploiement `active`) → `atelier`, sans rien déclencher (#17) ;
 * - déploiement `active` → `supervision` sur la release active (#18).
 *
 * Règles :
 * - Passer en `atelier` ne modifie ni n'arrête la release active (#19) — le store ne
 *   touche jamais au déploiement, il ne fait que décrire la vue ;
 * - en `supervision`, aucune interaction libre sur la release active (#20) : le canvas
 *   rend read-only (pas de drag/édition/suppression/ajout d'arête).
 */

import { create } from 'zustand';

export type CanvasViewMode = 'atelier' | 'supervision';

export type DeploymentStatus = 'not_configured' | 'inactive' | 'active' | 'paused_error';

export interface CanvasViewResolutionInput {
  /** Le graphe (brouillon ou snapshot) contient au moins un nœud de type trigger. */
  hasTriggers: boolean;
  /** Statut du déploiement j10 du workflow (null si aucun déploiement). */
  deploymentStatus: DeploymentStatus | null;
}

/**
 * Résolveur pur d'aiguillage à l'ouverture du canvas (testé unitairement).
 * Un workflow déployé (`active`) ouvre en Supervision ; tout le reste en Atelier.
 */
export function resolveCanvasViewMode(input: CanvasViewResolutionInput): CanvasViewMode {
  if (input.deploymentStatus === 'active') {
    return 'supervision';
  }
  return 'atelier';
}

interface CanvasViewStoreState {
  viewMode: CanvasViewMode;
  /** Release active affichée en Supervision (null en Atelier ou si non déployé). */
  activeReleaseId: string | null;
  /** `true` quand l'utilisateur a explicitement choisi l'Atelier alors qu'une release est active (#19). */
  atelierOverride: boolean;
  setViewMode: (mode: CanvasViewMode) => void;
  openForWorkflow: (input: CanvasViewResolutionInput, activeReleaseId: string | null) => void;
  reset: () => void;
}

export const useCanvasViewStore = create<CanvasViewStoreState>((set) => ({
  viewMode: 'atelier',
  activeReleaseId: null,
  atelierOverride: false,

  setViewMode: (mode) => {
    // Passer en Atelier ne touche jamais à la release active : on garde activeReleaseId
    // pour pouvoir rebasculer en Supervision sans re-fetch (#19).
    set({ viewMode: mode, atelierOverride: mode === 'atelier' });
  },

  openForWorkflow: (input, activeReleaseId) => {
    set({
      viewMode: resolveCanvasViewMode(input),
      activeReleaseId,
      atelierOverride: false,
    });
  },

  reset: () => {
    set({ viewMode: 'atelier', activeReleaseId: null, atelierOverride: false });
  },
}));

/** Sélecteur : le canvas est read-only en Supervision (#20). */
export function isCanvasReadOnly(viewMode: CanvasViewMode): boolean {
  return viewMode === 'supervision';
}
