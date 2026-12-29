/**
 * @file types/workflow/lifecycle.contract.ts
 * @description Contrat front du cycle de vie UX 6 états (US-J10-E01 backend,
 * audit v3 §3, §7 — Jalon 2). Miroir du contrat domaine backend
 * `backend/src/domain/workflow/workflowLifecycle.contract.ts`.
 *
 * Couche ADDITIVE par-dessus la machine de déploiement (`status`) : la machine
 * `status`/`activeReleaseId` reste authoritative pour les triggers ; le
 * `lifecycleState` est toujours exposé résolu par le serveur dans toutes les
 * réponses `deployment`.
 */

export const WORKFLOW_LIFECYCLE_STATE_VALUES = [
  'workshop',
  'publishing',
  'published',
  'published_partial',
  'publish_failed',
  'disabled',
] as const;

export type WorkflowLifecycleState = (typeof WORKFLOW_LIFECYCLE_STATE_VALUES)[number];

/** Surface d'édition du canvas dérivée de l'état (audit v3 §3). */
export type LifecycleEditionSurface = 'modifiable' | 'verrouille_temporaire' | 'lecture_seule' | 'inactif';

/** Table §3 : surface d'édition par état. */
export const LIFECYCLE_EDITION_SURFACE: Record<WorkflowLifecycleState, LifecycleEditionSurface> = {
  workshop: 'modifiable',
  publish_failed: 'modifiable',
  publishing: 'verrouille_temporaire',
  published: 'lecture_seule',
  published_partial: 'lecture_seule',
  disabled: 'inactif',
};

/** Vrai si l'état permet l'édition (workshop / publish_failed). */
export function isLifecycleEditable(state: WorkflowLifecycleState | null | undefined): boolean {
  return state === 'workshop' || state === 'publish_failed';
}

/** Vrai si l'état est une lecture seule observable (published / published_partial). */
export function isLifecycleReadOnly(state: WorkflowLifecycleState | null | undefined): boolean {
  return state === 'published' || state === 'published_partial';
}

/** Vrai si l'état est verrouillé temporaire (publishing). */
export function isLifecycleLocked(state: WorkflowLifecycleState | null | undefined): boolean {
  return state === 'publishing';
}

/** Vrai si l'état est inactif (disabled). */
export function isLifecycleInactive(state: WorkflowLifecycleState | null | undefined): boolean {
  return state === 'disabled';
}

/** Diode + libellé UI par état (modèle utilisateur confirmé 2026-12-29).
 *  Principe : repartir du modèle utilisateur, pas de la machine backend.
 *  La diode Publication reflète l'état de PUBLICATION (jamais « Atelier ») :
 *  workshop → grise (À publier) ; publishing → orange ; published → verte ;
 *  published_partial → orange ; publish_failed → rouge ; disabled → grise. */
export const LIFECYCLE_UI: Record<
  WorkflowLifecycleState,
  { diode: 'green' | 'orange' | 'red' | 'gray'; labelKey: string; labelFallback: string }
> = {
  workshop: { diode: 'gray', labelKey: 'j10_status_to_publish', labelFallback: 'À publier' },
  publishing: { diode: 'orange', labelKey: 'j10_status_publishing', labelFallback: 'Publication en cours' },
  published: { diode: 'green', labelKey: 'j10_status_published', labelFallback: 'Publié' },
  published_partial: { diode: 'orange', labelKey: 'j10_status_published_partial', labelFallback: 'Publié (à vérifier)' },
  publish_failed: { diode: 'red', labelKey: 'j10_status_publish_failed', labelFallback: 'En erreur' },
  disabled: { diode: 'gray', labelKey: 'j10_status_inactive', labelFallback: 'Inactif' },
};

/** Infobulles exactes du segment `Atelier` par état (US-J10-E02 §5). */
export const LIFECYCLE_ATELIER_TOOLTIP: Record<WorkflowLifecycleState, string> = {
  workshop: '',
  publish_failed: '',
  publishing: 'Publication en cours — réessayez dans un instant',
  published: 'Désactiver la publication pour activer l’atelier',
  published_partial: 'Désactiver pour modifier',
  disabled: 'Activer l’atelier',
};
