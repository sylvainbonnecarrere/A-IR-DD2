import { z } from 'zod';

import { assertReleasePublishableAutonomously, ReleaseObjectIdSchema, type WorkflowRelease } from './workflowRelease.contract';
import { WorkflowLifecycleStateSchema, type WorkflowLifecycleState } from './workflowLifecycle.contract';

/**
 * Contrat domaine pur (US-J10-01, Phase 1) : `WorkflowDeployment` — etat de
 * l'automatisation d'un workflow (terminologie.md §1, RAPPORT-ARC-1 §4.2).
 *
 * Regles encodees ici :
 * - le flag de deploiement est `status` + `activeReleaseId` (jamais un booleen
 *   de selection) ; seul `activeReleaseId` decide quelle release les nouveaux
 *   triggers utilisent, et uniquement quand le deploiement est `active` ;
 * - state machine §4.2 : not_configured -> inactive -> active <-> paused_error,
 *   rollback/fix -> inactive ; les runs manuels restent possibles en
 *   `not_configured`/`inactive` ;
 * - activation transactionnelle atomique (`buildDeploymentActivation`) :
 *   release valide + aucune dependance a un modele local (ARC-1 #9) ;
 * - `maxConcurrentRuns` borne la concurrence (defaut 1, §8) + kill switch.
 *
 * Package pur : uniquement `zod` + contrats domaine locaux.
 */

export const WORKFLOW_DEPLOYMENT_STATUS_VALUES = ['not_configured', 'inactive', 'active', 'paused_error'] as const;

export const WorkflowDeploymentStatusSchema = z.enum(WORKFLOW_DEPLOYMENT_STATUS_VALUES);

export const WorkflowDeploymentSchema = z
  .object({
    deploymentId: ReleaseObjectIdSchema,
    workflowId: ReleaseObjectIdSchema,
    status: WorkflowDeploymentStatusSchema,
    activeReleaseId: ReleaseObjectIdSchema.nullable(),
    maxConcurrentRuns: z.number().int().min(1).default(1),
    killSwitch: z.boolean().default(false),
    // US-J10-E01 (Jalon 2, audit v3) : couche de cycle de vie UX ADDITIVE.
    // Optionnel pour ne pas migrer les deployments persistés : à la lecture,
    // `resolveLifecycleState` dérive l'état depuis `status` si absent.
    lifecycleState: WorkflowLifecycleStateSchema.optional(),
    updatedAt: z.string().datetime(),
    lastError: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((deployment, ctx) => {
    if (deployment.status === 'active' && deployment.activeReleaseId === null) {
      ctx.addIssue({ code: 'custom', path: ['activeReleaseId'], message: "status 'active' exige un activeReleaseId" });
    }
    if (deployment.status === 'not_configured' && deployment.activeReleaseId !== null) {
      ctx.addIssue({ code: 'custom', path: ['activeReleaseId'], message: "status 'not_configured' interdit tout activeReleaseId" });
    }
  });

export type WorkflowDeploymentStatus = z.infer<typeof WorkflowDeploymentStatusSchema>;
export type WorkflowDeployment = z.infer<typeof WorkflowDeploymentSchema>;

/**
 * Machine a etats du deploiement (RAPPORT-ARC-1 §4.2). `active -> active` est autorise :
 * c'est le « swap de release » atomique (US-J10-14), réalisable uniquement via
 * `buildDeploymentReleaseSwap` (journalisé) — il ne désactive jamais les triggers.
 */
export const WORKFLOW_DEPLOYMENT_ALLOWED_TRANSITIONS: Readonly<Record<WorkflowDeploymentStatus, readonly WorkflowDeploymentStatus[]>> = {
  not_configured: ['inactive'],
  inactive: ['active'],
  active: ['inactive', 'paused_error', 'active'],
  paused_error: ['inactive'],
};

export function canTransitionDeployment(current: WorkflowDeploymentStatus, next: WorkflowDeploymentStatus): boolean {
  return WORKFLOW_DEPLOYMENT_ALLOWED_TRANSITIONS[current].includes(next);
}

export function assertDeploymentTransition(current: WorkflowDeploymentStatus, next: WorkflowDeploymentStatus, workflowId: string): void {
  if (!canTransitionDeployment(current, next)) {
    throw new Error(`Invalid WorkflowDeployment transition for workflow ${workflowId}: ${current} -> ${next}`);
  }
}

/**
 * Seul `activeReleaseId` decide quelle release les nouveaux triggers utilisent
 * — uniquement quand le deploiement est `active` et sans kill switch.
 */
export function resolveActiveReleaseId(deployment: WorkflowDeployment): string | null {
  if (deployment.status !== 'active' || deployment.killSwitch) return null;
  return deployment.activeReleaseId;
}

export function deploymentAcceptsNewTriggers(deployment: WorkflowDeployment): boolean {
  return resolveActiveReleaseId(deployment) !== null;
}

export function buildDeployment(input: {
  deploymentId: string;
  workflowId: string;
  status?: WorkflowDeploymentStatus;
  activeReleaseId?: string | null;
  maxConcurrentRuns?: number;
  killSwitch?: boolean;
  lifecycleState?: WorkflowLifecycleState;
  updatedAt?: string | Date;
  lastError?: string;
}): WorkflowDeployment {
  const deployment = {
    deploymentId: input.deploymentId,
    workflowId: input.workflowId,
    status: input.status ?? 'not_configured',
    activeReleaseId: input.activeReleaseId ?? null,
    maxConcurrentRuns: input.maxConcurrentRuns ?? 1,
    killSwitch: input.killSwitch ?? false,
    lifecycleState: input.lifecycleState,
    updatedAt: input.updatedAt instanceof Date ? input.updatedAt.toISOString() : (input.updatedAt ?? new Date().toISOString()),
    lastError: input.lastError,
  };
  const parsed = WorkflowDeploymentSchema.safeParse(deployment);
  if (!parsed.success) {
    throw new Error(`Invalid WorkflowDeployment: ${parsed.error.message}`);
  }
  return parsed.data;
}

/**
 * « Activer l'automatisation » = bascule ATOMIQUE de `activeReleaseId` vers la
 * release + `status = 'active'` (terminologie.md §5, RAPPORT-ARC-1 §5.11) :
 * la release doit etre valide et ne dependre d'aucun modele local/loopback
 * (ARC-1 #9 : les modeles locaux = navigateur uniquement, jamais autonome).
 */
export function buildDeploymentActivation(
  deployment: WorkflowDeployment,
  release: WorkflowRelease,
  now?: string | Date,
): WorkflowDeployment {
  if (deployment.status === 'active') {
    throw new Error(
      `Deployment ${deployment.deploymentId} is already active — use buildDeploymentReleaseSwap to swap the active release without interrupting triggers`,
    );
  }
  assertDeploymentTransition(deployment.status, 'active', deployment.workflowId);
  assertReleasePublishableAutonomously(release);
  if (release.workflowId !== deployment.workflowId) {
    throw new Error(`Release ${release.releaseId} does not belong to workflow ${deployment.workflowId}`);
  }
  return buildDeployment({
    deploymentId: deployment.deploymentId,
    workflowId: deployment.workflowId,
    status: 'active',
    activeReleaseId: release.releaseId,
    maxConcurrentRuns: deployment.maxConcurrentRuns,
    // US-J10-14 : l'activation ne touche JAMAIS au kill switch (plus d'effacement silencieux).
    killSwitch: deployment.killSwitch,
    // US-J10-E01 : la couche cycle de vie est préservée par les builders.
    lifecycleState: deployment.lifecycleState,
    updatedAt: now ?? new Date().toISOString(),
    lastError: undefined,
  });
}

/** Entrée d'audit produite par `clearKillSwitch` (US-J10-14) : la raison y est tracée. */
export interface KillSwitchClearance {
  deploymentId: string;
  workflowId: string;
  reason: string;
  clearedBy: string;
  clearedAt: string;
  previousKillSwitch: boolean;
}

/**
 * Reset EXPLICITE du kill switch (US-J10-14) : seul moyen de le repasser à `false`,
 * la raison est obligatoire et journalisée (audit). Jette si le kill switch est déjà
 * éteint (rien à acquitter) ou si la raison est vide.
 */
export function clearKillSwitch(
  deployment: WorkflowDeployment,
  reason: string,
  options?: { clearedBy?: string; now?: string | Date },
): { deployment: WorkflowDeployment; audit: KillSwitchClearance } {
  const trimmed = reason.trim();
  if (trimmed.length === 0 || trimmed.length > 500) {
    throw new Error('clearKillSwitch requires a non-empty reason (audit trail)');
  }
  if (!deployment.killSwitch) {
    throw new Error(`Kill switch of deployment ${deployment.deploymentId} is already off — nothing to clear`);
  }
  const now = options?.now instanceof Date ? options.now.toISOString() : (options?.now ?? new Date().toISOString());
  const cleared = buildDeployment({
    deploymentId: deployment.deploymentId,
    workflowId: deployment.workflowId,
    status: deployment.status,
    activeReleaseId: deployment.activeReleaseId,
    maxConcurrentRuns: deployment.maxConcurrentRuns,
    killSwitch: false,
    lifecycleState: deployment.lifecycleState,
    updatedAt: now,
    lastError: deployment.lastError,
  });
  return {
    deployment: cleared,
    audit: {
      deploymentId: deployment.deploymentId,
      workflowId: deployment.workflowId,
      reason: trimmed,
      clearedBy: options?.clearedBy ?? 'unknown',
      clearedAt: now,
      previousKillSwitch: true,
    },
  };
}

/** Journal d'un swap de release `active -> active` (US-J10-14). */
export interface DeploymentReleaseSwap {
  deploymentId: string;
  workflowId: string;
  fromReleaseId: string | null;
  toReleaseId: string;
  authorUserId: string;
  swappedAt: string;
}

/**
 * Transition `active -> active` « release swap » (US-J10-14) : bascule ATOMIQUE de
 * `activeReleaseId` sur un déploiement déjà actif, SANS désactiver (les triggers ne
 * sont jamais interrompus), journalisée (ancienne/nouvelle release, auteur, date).
 * Mêmes gardes qu'une activation : release publiable (pas de modèle local, ARC-1 #9),
 * même workflow, release différente de l'actuelle. Le kill switch est préservé.
 */
export function buildDeploymentReleaseSwap(
  deployment: WorkflowDeployment,
  release: WorkflowRelease,
  input: { authorUserId: string; now?: string | Date },
): { deployment: WorkflowDeployment; journal: DeploymentReleaseSwap } {
  if (deployment.status !== 'active') {
    throw new Error(`Release swap requires an active deployment, got '${deployment.status}' — use buildDeploymentActivation first`);
  }
  assertDeploymentTransition('active', 'active', deployment.workflowId);
  assertReleasePublishableAutonomously(release);
  if (release.workflowId !== deployment.workflowId) {
    throw new Error(`Release ${release.releaseId} does not belong to workflow ${deployment.workflowId}`);
  }
  if (release.releaseId === deployment.activeReleaseId) {
    throw new Error(
      `Release ${release.releaseId} is already the active release of deployment ${deployment.deploymentId} — nothing to swap`,
    );
  }
  const author = input.authorUserId.trim();
  if (author.length === 0 || author.length > 120) {
    throw new Error('buildDeploymentReleaseSwap requires a non-empty authorUserId (audit)');
  }
  const now = input.now instanceof Date ? input.now.toISOString() : (input.now ?? new Date().toISOString());
  const swapped = buildDeployment({
    deploymentId: deployment.deploymentId,
    workflowId: deployment.workflowId,
    status: 'active',
    activeReleaseId: release.releaseId,
    maxConcurrentRuns: deployment.maxConcurrentRuns,
    killSwitch: deployment.killSwitch,
    // US-J10-E01 : la couche cycle de vie est préservée par les builders.
    lifecycleState: deployment.lifecycleState,
    updatedAt: now,
    lastError: undefined,
  });
  return {
    deployment: swapped,
    journal: {
      deploymentId: deployment.deploymentId,
      workflowId: deployment.workflowId,
      fromReleaseId: deployment.activeReleaseId,
      toReleaseId: release.releaseId,
      authorUserId: author,
      swappedAt: now,
    },
  };
}

/** « Arreter l'automatisation » ( gracieux par defaut) : active -> inactive, activeReleaseId conserve pour l'historique. */
export function buildDeploymentDeactivation(deployment: WorkflowDeployment, now?: string | Date): WorkflowDeployment {
  assertDeploymentTransition(deployment.status, 'inactive', deployment.workflowId);
  return buildDeployment({
    deploymentId: deployment.deploymentId,
    workflowId: deployment.workflowId,
    status: 'inactive',
    activeReleaseId: deployment.activeReleaseId,
    maxConcurrentRuns: deployment.maxConcurrentRuns,
    killSwitch: deployment.killSwitch,
    // US-J10-E01 : la couche cycle de vie est préservée par les builders.
    lifecycleState: deployment.lifecycleState,
    updatedAt: now ?? new Date().toISOString(),
    lastError: deployment.lastError,
  });
}
