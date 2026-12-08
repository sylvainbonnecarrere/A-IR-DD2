import { z } from 'zod';

import {
  assertReleasePublishableAutonomously,
  ReleaseObjectIdSchema,
  type WorkflowRelease,
} from './workflowRelease.contract';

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

/** Machine a etats du deploiement (RAPPORT-ARC-1 §4.2). */
export const WORKFLOW_DEPLOYMENT_ALLOWED_TRANSITIONS: Readonly<
  Record<WorkflowDeploymentStatus, readonly WorkflowDeploymentStatus[]>
> = {
  not_configured: ['inactive'],
  inactive: ['active'],
  active: ['inactive', 'paused_error'],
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
export function buildDeploymentActivation(deployment: WorkflowDeployment, release: WorkflowRelease, now?: string | Date): WorkflowDeployment {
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
    killSwitch: false,
    updatedAt: now ?? new Date().toISOString(),
    lastError: undefined,
  });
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
    updatedAt: now ?? new Date().toISOString(),
    lastError: deployment.lastError,
  });
}
