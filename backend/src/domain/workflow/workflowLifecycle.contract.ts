import { z } from 'zod';

import type { WorkflowDeploymentStatus } from './workflowDeployment.contract';

/**
 * Contrat domaine pur — US-J10-E01 (audit v3 §3, §7, Jalon 2).
 *
 * `WorkflowLifecycleState` : cycle de vie UX du workflow en 6 états. C'est une
 * **couche additive** par-dessus la machine de déploiement existante
 * (`not_configured | inactive | active | paused_error`, US-J10-01) — les deux
 * machines coexistent ; la présente couche ne change jamais les triggers ni
 * l'activation (non-régression G1-02).
 *
 * - `workshop`         : Atelier modifiable & interactif (brouillon + tests) ;
 * - `publishing`       : Publication… verrouillé temporaire, **persisté côté
 *                        serveur** (survit au refresh — WF-06) ;
 * - `published`        : En ligne, lecture seule observable, triggers actifs ;
 * - `published_partial`: Publié (à vérifier), triggers valides actifs, en
 *                        erreur isolés (déploiement `paused_error`) ;
 * - `publish_failed`   : Échec — Atelier modifiable, **l'ancienne version
 *                        publiée reste active** (WF-08) ;
 * - `disabled`         : Désactivé, inactif (géré dans Gérer ses workflows).
 *
 * Le terme « Brouillon » est écarté : Atelier est un mode d'utilisation à part
 * entière (v3 §3).
 *
 * Package pur : uniquement `zod` + import de type (aucun cycle runtime).
 */

export const WORKFLOW_LIFECYCLE_STATE_VALUES = [
  'workshop',
  'publishing',
  'published',
  'published_partial',
  'publish_failed',
  'disabled',
] as const;

export const WorkflowLifecycleStateSchema = z.enum(WORKFLOW_LIFECYCLE_STATE_VALUES);

export type WorkflowLifecycleState = z.infer<typeof WorkflowLifecycleStateSchema>;

/** Transitions autorisées du cycle de vie (v3 §3). */
export const WORKFLOW_LIFECYCLE_ALLOWED_TRANSITIONS: Readonly<Record<WorkflowLifecycleState, readonly WorkflowLifecycleState[]>> = {
  workshop: ['publishing'],
  publishing: ['published', 'published_partial', 'publish_failed', 'workshop'],
  published: ['publishing', 'disabled'],
  published_partial: ['publishing', 'disabled'],
  publish_failed: ['publishing', 'workshop', 'disabled'],
  disabled: ['workshop', 'publishing'],
};

export function canTransitionLifecycle(current: WorkflowLifecycleState, next: WorkflowLifecycleState): boolean {
  return WORKFLOW_LIFECYCLE_ALLOWED_TRANSITIONS[current].includes(next);
}

/**
 * État dérivé depuis la machine de déploiement existante — utilisé pour les
 * déploiements persistés AVANT l'ajout de `lifecycleState` (pas de migration :
 * repli deterministic à la lecture).
 */
export function deriveLifecycleStateFromDeploymentStatus(status: WorkflowDeploymentStatus): WorkflowLifecycleState {
  switch (status) {
    case 'active':
      return 'published';
    case 'paused_error':
      return 'published_partial';
    case 'inactive':
      return 'disabled';
    case 'not_configured':
    default:
      return 'workshop';
  }
}

/** État effectif : champ persisté s'il existe, sinon dérivation depuis le statut. */
export function resolveLifecycleState(
  persisted: WorkflowLifecycleState | null | undefined,
  deploymentStatus: WorkflowDeploymentStatus,
): WorkflowLifecycleState {
  return persisted ?? deriveLifecycleStateFromDeploymentStatus(deploymentStatus);
}
