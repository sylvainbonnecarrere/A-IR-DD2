import { Router, type Request, type RequestHandler, type Response } from 'express';

import mongoose from 'mongoose';

import { z } from 'zod';

import { requireAuth } from '../middleware/auth.middleware';

import { j10RunsRateLimiter, j10RunsReadRateLimiter } from '../middleware/rateLimiter';

import { IUser, User } from '../models/User.model';

import { Workflow } from '../models/Workflow.model';

import { AgentInstance } from '../models/AgentInstance.model';

import { WorkflowRelease, toReleaseContract } from '../models/WorkflowRelease.model';

import { toDeploymentContract } from '../models/WorkflowDeployment.model';

import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';

import { buildReleaseSnapshotFromGraph } from '../services/j10/releaseSnapshotBuilder';

import { withJ10Transaction } from '../services/j10/j10Transaction';
import { restoreSnapshotToAtelier } from '../services/j10/snapshotRestore.service';

import {
  ReleaseBudgetSchema,
  ReleaseNetworkPolicySchema,
  ReleaseSnapshotIsolatedNodesPolicySchema,
  ReleaseTimeoutsSchema,
  SnapshotOriginSchema,
  buildWorkflowRelease,
  type ReleaseSnapshot,
  type SnapshotOrigin,
  type WorkflowRelease as WorkflowReleaseContract,
} from '../domain/workflow/workflowRelease.contract';

import {
  buildDeployment,
  buildDeploymentActivation,
  buildDeploymentDeactivation,
  buildDeploymentReleaseSwap,
  clearKillSwitch,
  deploymentAcceptsNewTriggers,
  type WorkflowDeployment as WorkflowDeploymentContract,
  type WorkflowDeploymentStatus,
} from '../domain/workflow/workflowDeployment.contract';
import { resolveLifecycleState, type WorkflowLifecycleState } from '../domain/workflow/workflowLifecycle.contract';

import { WorkflowRun } from '../models/WorkflowRun.model';
import { WorkflowNodeV2 } from '../models/WorkflowNodeV2.model';
// H6(c) R2 : WorkflowEdge n'est plus lu ici — le scope C1 ne dépend plus des arêtes.
import type { IWorkflowDeploymentAudit } from '../models/WorkflowDeploymentAudit.model';
import { computeDraftGraphRevision } from '../services/j10/releaseSnapshotBuilder';

import { isJ10EffectHandlersWired } from '../services/j10/effectHandlersWiring';

import { logger } from '../services/logger';

import {
  scopeWebFetchGuardrailInstanceIds,
  scopeWebFetchGuardrailInstanceIdsFromSnapshot,
  validateWebFetchGuardrails,
} from '../validators/workflow-validator';

/**
 * Routes J10-RUNTIME Phase 4 (US-J10-07) — releases immuables + activation
 * transactionnelle + kill switch + budgets par release :
 *
 * - `POST /api/j10/workflows/:workflowId/releases` : fige le graphe V2 persisté
 *   (nodes+edges) en snapshot immuable + `contentHash` (sha256) → `201` ;
 *   graphe invalide → `422` ; aucune mise à jour possible (immuable) ;
 * - `GET  /api/j10/workflows/:workflowId/releases` : liste des releases (200) ;
 * - `POST /api/j10/workflows/:workflowId/deployments/activate` `{ releaseId?, expectedRevision? }` :
 *   activation atomique → `200` ; `releaseId` absent (US-EZIM-G1-02) → release créée depuis le
 *   brouillon puis activation atomique ; déjà actif → `409` (pointer vers le swap) ;
 *   release inconnue → `404` ; release invalide ou modèle local/browser → `422` ;
 * - `POST /api/j10/workflows/:workflowId/deployments/deactivate` `{ reason? }` (US-EZIM-G1-02) :
 *   arrêt normal `active→inactive` → `200 { deployment, runningRuns }` ; non actif → `409` ;
 * - `POST /api/j10/workflows/:workflowId/deployments/swap` `{ releaseId }` :
 *   swap `active→active` journalisé → `200`, ne désactive jamais ;
 * - `POST /api/j10/workflows/:workflowId/deployments/kill-switch` `{ enabled: true }` → `200` ;
 * - `POST /api/j10/workflows/:workflowId/deployments/kill-switch/clear` `{ reason }` :
 *   reset explicite tracé (raison obligatoire) → `200` ;
 * - `POST /api/j10/workflows/:workflowId/deployments/atelier` (US-J10-E11, Jalon 2) :
 *   « Activer l'atelier » `disabled → workshop` SANS réactiver les triggers → `200` ;
 * - Couche cycle de vie UX additive (US-J10-E01, audit v3) : `lifecycleState` persisté
 *   (`publishing` survit au refresh — WF-06), exposée dans toutes les réponses
 *   `deployment` ; la machine `status`/`activeReleaseId` reste authoritative.
 * - `GET  /api/j10/workflows/:workflowId/deployments` : état + `acceptsNewTriggers`
 *   (alimente les triggers Tim en US-J10-08) + journal d'audit (non borné) ;
 * - `GET  /api/j10/workflows/:workflowId/deployments/audit?limit=` (US-J10-25) :
 *   journal d'audit en LECTURE bornée (défaut 50, max 100), `{ audits: [...] }`.
 *
 * Transaction : replica set → `session.withTransaction` ; standalone (CI) →
 * validate-first (les builders de contrat lancent AVANT toute écriture).
 */

const workflowIdParamSchema = z.string().regex(/^[a-f\d]{24}$/i, 'workflowId doit être un ObjectId MongoDB valide');

// US-J10-25 : lecture bornée du journal d'audit (`GET /deployments/audit?limit=`).
const auditLimitQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

/** Sérialisation WHITELIST du journal d'audit (aucun champ interne, aucun secret).
 *  US-J10-E07 (P8b) : authorDisplayName résolu depuis User (username ou identifiant
 *  court stable) — jamais les 8 derniers caractères bruts de l'id. */
function serializeAuditEntry(entry: IWorkflowDeploymentAudit, authorDisplayName?: string | null) {
  return {
    auditId: entry.auditId.toHexString(),
    action: entry.action,
    fromReleaseId: entry.fromReleaseId ? entry.fromReleaseId.toHexString() : null,
    toReleaseId: entry.toReleaseId ? entry.toReleaseId.toHexString() : null,
    ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
    authorUserId: entry.authorUserId.toHexString(),
    // P8b : nom d'affichage lisible (username User, repli identifiant court stable).
    ...(authorDisplayName !== undefined && authorDisplayName !== null
      ? { authorDisplayName }
      : { authorDisplayName: entry.authorUserId.toHexString().slice(0, 8) }),
    occurredAt: entry.occurredAt.toISOString(),
  };
}
const releaseIdBodySchema = z.object({
  releaseId: z.string().regex(/^[a-f\d]{24}$/i, 'releaseId doit être un ObjectId MongoDB valide'),
});

// US-EZIM-G1-02 : `releaseId` devient optionnel à l'activation — si absent, le use
// case crée la release depuis le brouillon courant puis active atomiquement.
const activateBodySchema = z
  .object({
    releaseId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, 'releaseId doit être un ObjectId MongoDB valide')
      .optional(),
    expectedRevision: z.string().trim().min(64).max(64).optional(),
  })
  .strict();

// US-EZIM-G1-02 : désactivation normale (distincte du kill switch) — raison optionnelle, auditée.
const deactivateBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

const createReleaseBodySchema = z
  .object({
    budgets: ReleaseBudgetSchema.optional(),
    networkPolicy: ReleaseNetworkPolicySchema.optional(),
    timeouts: ReleaseTimeoutsSchema.optional(),
    capabilities: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
    secretRefs: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
    isolatedNodesPolicy: ReleaseSnapshotIsolatedNodesPolicySchema.optional(),
    // US-J10-E06 (additif) : origine du snapshot (« manual » = Marquer une
    // version, « published » = transition de publication) + libellé court.
    origin: z.enum(['manual', 'published']).optional(),
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

const killSwitchBodySchema = z.object({ enabled: z.literal(true) });

const killSwitchClearBodySchema = z.object({ reason: z.string().max(500) });

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

function serializeRelease(release: WorkflowReleaseContract) {
  return {
    releaseId: release.releaseId,
    workflowId: release.workflowId,
    version: release.version,
    contentHash: release.contentHash,
    compatibilitySchemaVersion: release.compatibilitySchemaVersion,
    createdAt: release.createdAt,
    authorUserId: release.authorUserId,
    validation: release.validation,
    // US-J10-E06 (additif) : métadonnées de snapshot unifié.
    ...(release.origin !== undefined ? { origin: release.origin } : {}),
    ...(release.label !== undefined ? { label: release.label } : {}),
    ...(release.hiddenFromHistory !== undefined ? { hiddenFromHistory: release.hiddenFromHistory } : {}),
    ...(release.isActivePublished !== undefined ? { isActivePublished: release.isActivePublished } : {}),
    ...(release.referencedByActiveRun !== undefined ? { referencedByActiveRun: release.referencedByActiveRun } : {}),
    snapshot: {
      ...release.snapshot,
      nodes: release.snapshot.nodes.map((node) => {
        const sanitized = { ...node };
        delete sanitized.webhookSecretRef;
        return sanitized;
      }),
    },
  };
}

function serializeDeployment(deployment: WorkflowDeploymentContract) {
  return {
    deploymentId: deployment.deploymentId,
    workflowId: deployment.workflowId,
    status: deployment.status,
    activeReleaseId: deployment.activeReleaseId,
    maxConcurrentRuns: deployment.maxConcurrentRuns,
    killSwitch: deployment.killSwitch,
    // US-J10-E01 : état effectif toujours exposé au front (dérivé si non persisté).
    lifecycleState: resolveLifecycleState(deployment.lifecycleState, deployment.status),
    updatedAt: deployment.updatedAt,
    ...(deployment.lastError !== undefined ? { lastError: deployment.lastError } : {}),
  };
}

/** 404 si le workflow n'existe pas, 403 s'il appartient à un autre utilisateur (pas d'oracle d'énumération). */
async function findOwnedWorkflow(workflowId: string, userId: string) {
  const workflow = await Workflow.findOne({
    _id: new mongoose.Types.ObjectId(workflowId),
    userId: new mongoose.Types.ObjectId(userId),
  });
  if (workflow) return { workflow, error: null as null };
  const exists = await Workflow.exists({ _id: new mongoose.Types.ObjectId(workflowId) });
  return { workflow: null, error: exists ? ('forbidden' as const) : ('not_found' as const) };
}

/**
 * US-J9-05 + QA 2026-12-18 : les garde-fous `web_fetch` restent BLOQUANTS à la
 * publication/activation J10. La sélection `POST /api/workflows/:id/select` ne
 * valide plus le graphe (isActive = sélection UI, décision EZIM) : le 422
 * `WEB_FETCH_GUARDRAILS_MISSING` vit désormais sur ce chemin (releases + activate).
 * H6(c) R2 (PR #213, amendement validé @02) : scope = **C1 seul** — seules les
 * instances référencées par ≥1 nœud agent V2 **présent** sont validées (les nœuds
 * isolés s'exécutent : `graphRunOrchestrator` `edges.length === 0` → prêt).
 * - sans `releaseSnapshot` : scope sur l'état courant, recalculé à CHAQUE appel
 *   (jamais de cache) ;
 * - avec `releaseSnapshot` (activate avec `releaseId`) : scope sur le **snapshot de
 *   la release chargée**, jamais sur le brouillon courant ; un nœud agent web_fetch
 *   du snapshot dont l'instance n'est plus résolvable = fail-closed (issue 422).
 * Retourne true si OK ; sinon envoie la réponse 422 et retourne false.
 */
async function assertWebFetchGuardrails(
  workflowId: string,
  userId: string,
  res: Response,
  releaseSnapshot?: Pick<ReleaseSnapshot, 'nodes'>,
): Promise<boolean> {
  const [instances, nodes] = await Promise.all([
    AgentInstance.find({ workflowId, userId }).select('name capabilities webSearchParams').lean(),
    WorkflowNodeV2.find({ workflowId, ownerId: userId }).select('_id nodeType instanceId').lean(),
  ]);
  let issues: ReturnType<typeof validateWebFetchGuardrails>;
  if (releaseSnapshot) {
    // Scope sur le SNAPSHOT de la release : les capabilities effectives viennent du
    // snapshot (graphe réellement activé), les webSearchParams de l'instance courante.
    const existingInstanceIds = new Set(instances.map((instance) => String(instance._id)));
    const releaseScope = scopeWebFetchGuardrailInstanceIdsFromSnapshot(releaseSnapshot.nodes, nodes, existingInstanceIds);
    const effectiveInstances = instances.map((instance) => {
      const snapshotCapabilities = releaseScope.snapshotCapabilitiesByInstanceId.get(String(instance._id));
      return snapshotCapabilities ? { ...instance, capabilities: snapshotCapabilities } : instance;
    });
    issues = validateWebFetchGuardrails(effectiveInstances, releaseScope.inScopeInstanceIds);
    // Fail-closed : nœud agent web_fetch du snapshot dont l'instance n'est plus
    // résolvable dans le brouillon courant (nœud supprimé après publication).
    for (const nodeId of releaseScope.unresolvedWebFetchNodeIds) {
      // R3 + critique @02 UX : instance supprimée après publication — « configurer
      // webSearchParams » est impossible ; message dédié actionnable « republier ».
      issues = [
        ...issues,
        {
          code: 'WEB_FETCH_INSTANCE_UNRESOLVED' as const,
          message:
            "L'agent de la release utilise web_fetch mais son instance n'existe plus : republiez une release depuis le graphe courant (le snapshot est figé).",
          details: { nodeId, reason: 'instance_deleted_or_unresolved' },
        },
      ];
    }
  } else {
    // Scope sur l'état courant (recalculé à chaque appel, jamais de cache).
    issues = validateWebFetchGuardrails(instances, scopeWebFetchGuardrailInstanceIds(instances, nodes));
  }
  if (issues.length > 0) {
    logger.warn('[J10DeploymentsRoute] garde-fous web_fetch manquants — release/activation refusée', {
      workflowId,
      issueCodes: issues.map((issue) => issue.code),
    });
    res.status(422).json({
      error: 'Garde-fous web_fetch manquants — configurer webSearchParams.allowed_domains et max_uses avant publication/activation',
      code: 'WEB_FETCH_GUARDRAILS_MISSING',
      issues,
    });
    return false;
  }
  return true;
}

/** Statuts de run non terminaux — comptés comme « runs en cours » par deactivate. */
const RUNNING_RUN_STATUSES = ['queued', 'running', 'waiting_human', 'blocked'] as const;

type CreateReleaseOutcome = { ok: true; release: WorkflowReleaseContract } | { ok: false; status: number; body: Record<string, unknown> };

/**
 * US-EZIM-G1-02 : crée une release depuis le graphe V2 persisté (brouillon courant).
 * Réutilisé par `POST /releases` et par `POST .../deployments/activate` sans `releaseId`.
 * Aucune écriture si la validation échoue (422 avant toute persistance).
 */
async function createReleaseFromDraft(
  workflowId: string,
  userId: string,
  store: WorkflowRuntimeStore,
  options: Record<string, unknown> = {},
): Promise<CreateReleaseOutcome> {
  const built = await buildReleaseSnapshotFromGraph(workflowId, options);
  // US-J10-16 : boucle détectée à la publication → 422 `GRAPH_CYCLE` (code dédié).
  const cycleIssues = built.issues.filter((issue) => issue.startsWith('GRAPH_CYCLE'));
  if (cycleIssues.length > 0) {
    return { ok: false, status: 422, body: { error: 'Graphe cyclique — release refusée', code: 'GRAPH_CYCLE', details: cycleIssues } };
  }
  if (built.issues.length > 0) {
    return {
      ok: false,
      status: 422,
      body: { error: 'Graphe invalide — release refusée', code: 'RELEASE_GRAPH_INVALID', details: built.issues },
    };
  }

  const last = await WorkflowRelease.findOne({ workflowId: new mongoose.Types.ObjectId(workflowId) }).sort({ version: -1 });
  const version = (last?.version ?? 0) + 1;

  // US-J10-E06 (additif) : origine + libellé du snapshot unifié.
  // VALIDATION RUNTIME zod (CodeQL js/sql-injection) : `options` est le body
  // utilisateur (Record<string, unknown>) — ne JAMAIS caster sans valider.
  // Seules les valeurs validées par SnapshotOriginSchema sont utilisées dans
  // les queries Mongoose.
  const originParse = SnapshotOriginSchema.safeParse(options.origin);
  const origin: SnapshotOrigin = originParse.success ? originParse.data : 'manual';
  const labelParse = z.string().trim().min(1).max(120).safeParse(options.label);
  const label = labelParse.success ? labelParse.data : undefined;
  const hiddenFromHistory = origin === 'run';

  let release: WorkflowReleaseContract;
  try {
    release = buildWorkflowRelease({
      releaseId: new mongoose.Types.ObjectId().toHexString(),
      workflowId,
      version,
      authorUserId: userId,
      validation: { status: 'valid', issues: [] },
      snapshot: built.snapshot,
      origin,
      ...(label !== undefined ? { label } : {}),
      hiddenFromHistory,
    });
  } catch (err) {
    return {
      ok: false,
      status: 422,
      body: {
        error: 'Snapshot invalide — release refusée',
        code: 'RELEASE_GRAPH_INVALID',
        details: [err instanceof Error ? err.message : String(err)],
      },
    };
  }

  try {
    await withJ10Transaction(async (session) => {
      await store.createRelease(release, session);
      // US-J10-E06 (arbitrage J) : rétention glissante 10 entrées sur
      // `pre_restore` et `run` — published/manual conservés sans limite.
      if (origin === 'pre_restore' || origin === 'run') {
        await applySlidingRetention(workflowId, origin, session);
      }
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      return {
        ok: false,
        status: 409,
        body: { error: 'Conflit de version de release (création concurrente) — réessayer', code: 'RELEASE_VERSION_CONFLICT' },
      };
    }
    throw err;
  }

  return { ok: true, release };
}

/** US-J10-E06 (arbitrage J) : rétention glissante — garde les 10 plus récentes
 *  snapshots de l'origine donnée, masque (hiddenFromHistory) les plus anciennes
 *  au-delà de 10. Les snapshots `published`/`manual` ne sont JAMAIS touchés. */
async function applySlidingRetention(workflowId: string, origin: 'pre_restore' | 'run', session: unknown): Promise<void> {
  // CodeQL js/sql-injection : la query doit ne contenir QUE des littéraux —
  // deux branches avec objets littéraux inline (jamais de variable issue du
  // body utilisateur dans l'objet de query Mongoose).
  if (origin !== 'pre_restore' && origin !== 'run') return;
  const RETENTION_LIMIT = 10;
  const workflowObjectId = new mongoose.Types.ObjectId(workflowId);
  const baseFilter = { workflowId: workflowObjectId, hiddenFromHistory: { $ne: true } };
  const snapshots =
    origin === 'run'
      ? await WorkflowRelease.find({ ...baseFilter, origin: 'run' })
          .sort({ version: -1 })
          .session(session as never)
          .lean()
      : await WorkflowRelease.find({ ...baseFilter, origin: 'pre_restore' })
          .sort({ version: -1 })
          .session(session as never)
          .lean();
  const toHide = snapshots.slice(RETENTION_LIMIT);
  if (toHide.length === 0) return;
  await WorkflowRelease.updateMany(
    { _id: { $in: toHide.map((doc) => doc._id) } },
    { $set: { hiddenFromHistory: true } },
    { session: session as never },
  );
}

/**
 * US-J10-E01 (Jalon 2, audit v3 §7) : helpers de la couche cycle de vie UX.
 *
 * Cette couche est ADDITIVE : la machine de déploiement §4.2 (`status` +
 * `activeReleaseId`) reste authoritative pour les triggers. Les transitions de
 * cycle de vie ne bloquent donc JAMAIS une activation/désactivation valide —
 * elles persistent l'état UX (`publishing` survit au refresh — WF-06).
 */

/** Persiste un état de cycle de vie sur le déploiement (créé si absent). */
async function persistLifecycleState(
  store: WorkflowRuntimeStore,
  deployment: WorkflowDeploymentContract,
  lifecycleState: WorkflowLifecycleState,
): Promise<WorkflowDeploymentContract> {
  const updated = buildDeployment({ ...deployment, lifecycleState });
  await store.saveDeployment(updated);
  return updated;
}

/**
 * Passage persisté à `publishing` AVANT la création de release (WF-06).
 * Si aucun déploiement n'existe encore, il est créé en `not_configured`
 * (`activeReleaseId: null`, conforme au contrat strict) pour porter l'état.
 */
async function beginPublishingLifecycle(store: WorkflowRuntimeStore, workflowId: string): Promise<WorkflowDeploymentContract> {
  const existing = await store.findDeployment(workflowId);
  const base = existing
    ? toDeploymentContract(existing)
    : buildDeployment({ deploymentId: new mongoose.Types.ObjectId().toHexString(), workflowId });
  return persistLifecycleState(store, base, 'publishing');
}

/**
 * État final après une publication. WF-08 : en cas d'échec sur un workflow
 * déjà publié (`active`/`paused_error`), l'état devient `publish_failed` et
 * `activeReleaseId` n'a JAMAIS été touché — l'ancienne version reste active.
 */
function lifecycleStateAfterPublish(status: WorkflowDeploymentStatus, ok: boolean): WorkflowLifecycleState {
  if (!ok) return status === 'active' || status === 'paused_error' ? 'publish_failed' : 'workshop';
  if (status === 'active') return 'published';
  if (status === 'paused_error') return 'published_partial';
  return 'workshop';
}

/** Classe les erreurs des builders de contrat en réponses HTTP déterministes. */
function deploymentErrorResponse(error: Error, res: Response): Response {
  const message = error.message;
  if (message.includes('already active')) {
    return res.status(409).json({
      error: 'Déploiement déjà actif — utiliser POST /deployments/swap pour changer de release sans interrompre les triggers',
      code: 'DEPLOYMENT_ALREADY_ACTIVE',
      hint: 'POST /api/j10/workflows/:workflowId/deployments/swap',
    });
  }
  if (message.includes('local (loopback) model')) {
    return res.status(422).json({
      error: 'Release refusee : modele local/browser interdit en deploiement autonome (ARC-1 #9, executionLocus server requis)',
      code: 'LOCAL_MODEL_NOT_ALLOWED',
    });
  }
  if (message.includes('is not valid')) {
    return res.status(422).json({ error: 'Release invalide — non déployable', code: 'RELEASE_INVALID' });
  }
  if (message.includes('requires an active deployment')) {
    return res.status(422).json({
      error: "Swap exige un deploiement actif — utiliser POST /deployments/activate d'abord",
      code: 'DEPLOYMENT_NOT_ACTIVE',
    });
  }
  if (message.includes('already the active release')) {
    return res.status(409).json({ error: 'Release déjà active sur ce déploiement', code: 'RELEASE_ALREADY_ACTIVE' });
  }
  if (message.includes('already off')) {
    return res.status(409).json({ error: 'Kill switch déjà éteint — rien à acquitter', code: 'KILL_SWITCH_ALREADY_OFF' });
  }
  if (message.includes('non-empty reason')) {
    return res.status(422).json({ error: 'Raison obligatoire (audit trail)', code: 'KILL_SWITCH_REASON_REQUIRED' });
  }
  if (message.includes('Invalid WorkflowDeployment transition') || message.includes('does not belong to workflow')) {
    return res.status(422).json({ error: message, code: 'DEPLOYMENT_INVALID' });
  }
  return res.status(422).json({ error: message, code: 'DEPLOYMENT_INVALID' });
}

export interface J10WorkflowDeploymentsRouterDeps {
  store?: WorkflowRuntimeStore;
  rateLimiter?: RequestHandler;
  /** Limiter LECTURE (défaut : j10RunsReadRateLimiter 300/min ; repli sur le limiter injecté en test). */
  readRateLimiter?: RequestHandler;
  /** US-J10-21 (C1) : garde d'activation — vrai quand le process a câblé les vrais handlers (défaut : flag global au boot). */
  isRuntimeWired?: () => boolean;
}

export function createJ10WorkflowDeploymentsRouter(deps: J10WorkflowDeploymentsRouterDeps = {}): Router {
  const router = Router();
  const store = deps.store ?? new WorkflowRuntimeStore();
  const rateLimiter = deps.rateLimiter ?? j10RunsRateLimiter;
  // US-QA point 6 : les GET (lectures pollées Supervision) utilisent le read limiter
  // séparé (300/min) ; en test, le limiter injecté reste la référence pour les DEUX.
  const readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter;
  const isRuntimeWired = deps.isRuntimeWired ?? isJ10EffectHandlersWired;

  /**
   * POST /api/j10/workflows/:workflowId/releases
   * Fige le graphe V2 persisté en release immuable (snapshot + contentHash sha256).
   * - 201 `{ release }` ; graphe invalide → 422 `RELEASE_GRAPH_INVALID` ;
   * - 403 autre propriétaire, 404 workflow inconnu, 409 conflit de version.
   */
  router.post('/workflows/:workflowId/releases', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const bodyResult = createReleaseBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({ error: 'Corps de requête invalide', code: 'INVALID_BODY', details: bodyResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      // QA 2026-12-18 (US-J9-05) : garde-fous web_fetch bloquants à la publication —
      // la sélection POST /api/workflows/:id/select ne valide plus le graphe.
      if (!(await assertWebFetchGuardrails(workflowId, String(user.id), res))) {
        return;
      }

      // US-J10-E01 (WF-06) : `publishing` persisté AVANT la création de release.
      const publishing = await beginPublishingLifecycle(store, workflowId);
      let outcome: CreateReleaseOutcome;
      try {
        outcome = await createReleaseFromDraft(workflowId, String(user.id), store, bodyResult.data);
      } catch (err) {
        // Ne jamais laisser `publishing` bloqué : retour à l'état d'avant publication.
        await persistLifecycleState(store, publishing, lifecycleStateAfterPublish(publishing.status, false));
        throw err;
      }
      await persistLifecycleState(store, publishing, lifecycleStateAfterPublish(publishing.status, outcome.ok));
      if (!outcome.ok) {
        return res.status(outcome.status).json(outcome.body);
      }
      const release = outcome.release;

      logger.info('[J10DeploymentsRoute] release publiée', { workflowId, version: release.version, contentHash: release.contentHash });
      return res.status(201).json({ release: serializeRelease(release) });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST /workflows/:workflowId/releases error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la publication de la release', code: 'RELEASE_CREATE_FAILED' });
    }
  });

  /**
   * GET /api/j10/workflows/:workflowId/releases — liste des releases (version desc).
   * US-J10-E06 : par défaut, les snapshots masqués (`hiddenFromHistory: true`,
   * ex. origin `run` au-delà de la rétention) sont EXCLUS. Query
   * `includeHidden=true` pour les inclure (contrôle d'intégrité).
   */
  router.get('/workflows/:workflowId/releases', requireAuth, readRateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;
      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }
      // CodeQL js/sql-injection : deux branches avec objets littéraux inline —
      // jamais de objet de query construit depuis req.query (includeHidden).
      const includeHidden = req.query.includeHidden === 'true';
      const workflowObjectId = new mongoose.Types.ObjectId(workflowId);
      const releases = includeHidden
        ? await WorkflowRelease.find({ workflowId: workflowObjectId }).sort({ version: -1 })
        : await WorkflowRelease.find({ workflowId: workflowObjectId, hiddenFromHistory: { $ne: true } }).sort({ version: -1 });
      return res.status(200).json({ releases: releases.map((doc) => serializeRelease(toReleaseContract(doc))) });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] GET /workflows/:workflowId/releases error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la lecture des releases', code: 'RELEASE_LIST_FAILED' });
    }
  });

  /**
   * POST /api/j10/workflows/:workflowId/releases/:releaseId/restore
   * US-J10-E06 (WF-10) : restaure une release dans l'Atelier du workflow.
   * Crée un snapshot `pre_restore` AVANT l'écrasement (réversibilité).
   * → 200 `{ preRestoreRelease, restoredReleaseId }` ;
   *   404 release inconnue, 422 si le pre_restore ne peut pas être créé.
   */
  router.post('/workflows/:workflowId/releases/:releaseId/restore', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const releaseIdResult = releaseIdBodySchema.safeParse({ releaseId: req.params.releaseId });
      if (!paramsResult.success || !releaseIdResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;
      const releaseId = releaseIdResult.data.releaseId;
      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const result = await restoreSnapshotToAtelier(workflowId, releaseId, String(user.id));
      if (!result.ok) {
        return res.status(result.error!.status).json({ error: result.error!.message, code: result.error!.code });
      }
      return res.status(200).json({
        preRestoreRelease: serializeRelease(result.preRestoreRelease!),
        restoredReleaseId: releaseId,
      });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST /releases/:releaseId/restore error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la restauration', code: 'RESTORE_FAILED' });
    }
  });

  /**
   * DELETE /api/j10/workflows/:workflowId/releases/:releaseId
   * US-J10-E06 : suppression protégée d'un snapshot.
   * - Version active `published`/`published_partial` (isActivePublished) :
   *   **interdite** → 409 `RELEASE_ACTIVE_PUBLISHED` (UI désactivée).
   * - Snapshot référencé par un run actif/quarantaine (referencedByActiveRun) :
   *   suppression UI applique uniquement `hiddenFromHistory: true`, purge
   *   physique différée après clôture du run (arbitrage L, @16).
   * → 200 `{ deleted: true }` ou 200 `{ hidden: true }` (masqué, purge différée).
   */
  router.delete('/workflows/:workflowId/releases/:releaseId', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const releaseIdResult = releaseIdBodySchema.safeParse({ releaseId: req.params.releaseId });
      if (!paramsResult.success || !releaseIdResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;
      const releaseId = releaseIdResult.data.releaseId;
      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const doc = await WorkflowRelease.findOne({
        releaseId: new mongoose.Types.ObjectId(releaseId),
        workflowId: new mongoose.Types.ObjectId(workflowId),
      });
      if (!doc) {
        return res.status(404).json({ error: 'Release introuvable', code: 'RELEASE_NOT_FOUND' });
      }
      const release = toReleaseContract(doc);

      // Protection : version active published/published_partial non supprimable.
      if (release.isActivePublished === true) {
        return res.status(409).json({
          error: 'Version active published — suppression interdite',
          code: 'RELEASE_ACTIVE_PUBLISHED',
        });
      }

      // Snapshot référencé par un run actif → masquage uniquement, purge différée (L).
      if (release.referencedByActiveRun === true) {
        doc.hiddenFromHistory = true;
        await doc.save();
        return res.status(200).json({ hidden: true, releaseId });
      }

      await doc.deleteOne();
      return res.status(200).json({ deleted: true, releaseId });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] DELETE /releases/:releaseId error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la suppression', code: 'RELEASE_DELETE_FAILED' });
    }
  });

  /**
   * POST /api/j10/workflows/:workflowId/deployments/activate — « Activer l'automatisation ».
   * Body `{ releaseId?, expectedRevision? }` → 200 `{ deployment, release?, audit }` ;
   * - `releaseId` fourni : active cette release (404 si inconnue) ;
   * - `releaseId` absent (US-EZIM-G1-02) : crée d'abord la release depuis le brouillon
   *   courant (validation + snapshot + hash), puis active atomiquement — même flux que « publier » ;
   * - `expectedRevision` fourni (création depuis le brouillon) : mismatch → 409 `REVISION_CONFLICT` ;
   * - 409 si déjà actif (hint swap) ; 422 release invalide ou modèle local (ARC-1 #9) ;
   *   422 `RUNTIME_NOT_WIRED` si le process n'a pas de vrais handlers ; kill switch préservé.
   */
  router.post('/workflows/:workflowId/deployments/activate', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const bodyResult = activateBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({ error: 'Corps de requête invalide', code: 'INVALID_BODY', details: bodyResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      let release: WorkflowReleaseContract;
      let createdRelease: WorkflowReleaseContract | null = null;
      // US-J10-E01 : déploiement portant l'état `publishing` (WF-06), le cas
      // échéant — nécessaire pour réinitialiser l'état en cas d'échec.
      let publishingDeployment: WorkflowDeploymentContract | null = null;
      if (bodyResult.data.releaseId) {
        // H6(c) R2 (PR #213, écart n°2 revue PR #212) : avec `releaseId`, la release
        // est chargée AVANT la garde web_fetch — le scope est calculé sur le SNAPSHOT
        // de la release chargée, jamais sur le brouillon courant.
        const releaseDoc = await WorkflowRelease.findOne({
          releaseId: new mongoose.Types.ObjectId(bodyResult.data.releaseId),
          workflowId: new mongoose.Types.ObjectId(workflowId),
        });
        if (!releaseDoc) {
          return res.status(404).json({ error: 'Release introuvable pour ce workflow', code: 'RELEASE_NOT_FOUND' });
        }
        release = toReleaseContract(releaseDoc);
        // QA 2026-12-18 (US-J9-05) + H6(c) R2 : garde-fous web_fetch bloquants à
        // l'activation — scope sur le snapshot de la release quand releaseId fourni.
        if (!(await assertWebFetchGuardrails(workflowId, String(user.id), res, release.snapshot))) {
          return;
        }
      } else {
        // QA 2026-12-18 (US-J9-05) : garde-fous web_fetch bloquants à l'activation,
        // AVANT la garde RUNTIME_NOT_WIRED (doit échouer même en process stub) —
        // scope sur l'état courant, recalculé à chaque appel (jamais de cache).
        if (!(await assertWebFetchGuardrails(workflowId, String(user.id), res))) {
          return;
        }

        // US-EZIM-G1-02 : releaseId absent = création depuis le brouillon courant.
        // Invariant « état inchangé » si la garde runtime échoue : la vérification du
        // câblage PRÉCÈDE la création de release (aucune écriture avant la garde).
        if (!isRuntimeWired()) {
          logger.warn('[J10DeploymentsRoute] activation refusée — runtime non câblé', { workflowId });
          return res.status(422).json({
            error:
              "Activation refusée : aucun runtime réel câblé dans ce process (J10_EFFECT_HANDLERS non 'wired') — aucun déploiement ne peut tourner sans vrais handlers d'effets",
            code: 'RUNTIME_NOT_WIRED',
          });
        }
        // Contrôle de concurrence optimiste sur le brouillon (comme PUT /draft).
        if (bodyResult.data.expectedRevision) {
          const currentRevision = await computeDraftGraphRevision(workflowId);
          if (currentRevision !== bodyResult.data.expectedRevision) {
            return res.status(409).json({
              error: 'Brouillon modifié entre-temps — recharger avant d’activer',
              code: 'REVISION_CONFLICT',
            });
          }
        }
        // US-J10-E01 (WF-06) : `publishing` persisté pendant la création depuis le brouillon.
        publishingDeployment = await beginPublishingLifecycle(store, workflowId);
        let outcome: CreateReleaseOutcome;
        try {
          outcome = await createReleaseFromDraft(workflowId, String(user.id), store);
        } catch (err) {
          await persistLifecycleState(store, publishingDeployment, lifecycleStateAfterPublish(publishingDeployment.status, false));
          throw err;
        }
        if (!outcome.ok) {
          await persistLifecycleState(store, publishingDeployment, lifecycleStateAfterPublish(publishingDeployment.status, false));
          return res.status(outcome.status).json(outcome.body);
        }
        createdRelease = outcome.release;
        release = outcome.release;
      }

      const deploymentDoc = await store.findDeployment(workflowId);
      let current: WorkflowDeploymentContract = deploymentDoc
        ? toDeploymentContract(deploymentDoc)
        : buildDeployment({ deploymentId: new mongoose.Types.ObjectId().toHexString(), workflowId });

      // State machine §4.2 : not_configured -> inactive -> active (étape intermédiaire persistée).
      let intermediate: WorkflowDeploymentContract | null = null;
      if (current.status === 'not_configured') {
        intermediate = buildDeployment({ ...current, status: 'inactive' });
        current = intermediate;
      }

      let activated: WorkflowDeploymentContract;
      try {
        activated = buildDeploymentActivation(current, release);
      } catch (err) {
        // US-J10-E01 : ne pas laisser `publishing` bloqué après un échec d'activation.
        if (publishingDeployment) {
          await persistLifecycleState(store, publishingDeployment, lifecycleStateAfterPublish(publishingDeployment.status, false));
        }
        return deploymentErrorResponse(err as Error, res);
      }
      // US-J10-E01 : une activation aboutie fait passer le cycle de vie à `published`.
      activated = buildDeployment({ ...activated, lifecycleState: 'published' });

      // US-J10-21 (C1) : garde d'activation — APRÈS validation du contrat
      // (LOCAL_MODEL_NOT_ALLOWED etc. priment), AVANT persistance : tant que le
      // process courant n'a pas de fabrique de vrais handlers injectée,
      // l'activation est REFUSÉE (422 RUNTIME_NOT_WIRED).
      if (!isRuntimeWired()) {
        logger.warn('[J10DeploymentsRoute] activation refusée — runtime non câblé', { workflowId });
        // US-J10-E01 : retour à l'état d'avant publication si une release avait été créée.
        if (publishingDeployment) {
          await persistLifecycleState(store, publishingDeployment, lifecycleStateAfterPublish(publishingDeployment.status, false));
        }
        return res.status(422).json({
          error:
            "Activation refusée : aucun runtime réel câblé dans ce process (J10_EFFECT_HANDLERS non 'wired') — aucun déploiement ne peut tourner sans vrais handlers d'effets",
          code: 'RUNTIME_NOT_WIRED',
        });
      }

      const audit = await withJ10Transaction(async (session) => {
        if (intermediate) {
          await store.saveDeployment(intermediate, session);
        }
        await store.saveDeployment(activated, session);
        return store.appendDeploymentAudit(
          {
            deploymentId: activated.deploymentId,
            workflowId,
            action: 'activate',
            fromReleaseId: current.activeReleaseId,
            toReleaseId: release.releaseId,
            authorUserId: String(user.id),
          },
          session,
        );
      });

      // US-J10-E06 : marque la release activée `isActivePublished` (et
      // `origin: 'published'` si pas déjà défini), désactive l'ancienne.
      // HORS de la transaction, en NON-BLOQUANT : une erreur de marquage de
      // métadonnée ne doit JAMAIS rollback l'activation du déploiement.
      if (release) {
        try {
          await WorkflowRelease.updateMany(
            { workflowId: new mongoose.Types.ObjectId(workflowId), isActivePublished: true },
            { $set: { isActivePublished: false } },
          );
          const releaseDoc = await WorkflowRelease.findById(release.releaseId);
          if (releaseDoc) {
            releaseDoc.isActivePublished = true;
            if (releaseDoc.origin === undefined) releaseDoc.origin = 'published';
            await releaseDoc.save();
          }
        } catch (markErr) {
          logger.warn('[J10DeploymentsRoute] marquage isActivePublished échoué (non-bloquant)', {
            workflowId,
            releaseId: release.releaseId,
            error: markErr instanceof Error ? markErr.message : String(markErr),
          });
        }
      }

      logger.info('[J10DeploymentsRoute] déploiement activé', {
        workflowId,
        deploymentId: activated.deploymentId,
        activeReleaseId: activated.activeReleaseId,
        killSwitch: activated.killSwitch,
        releaseCreatedFromDraft: Boolean(createdRelease),
      });
      return res.status(200).json({
        deployment: serializeDeployment(activated),
        // US-EZIM-G1-02 : release créée à la volée (releaseId absent) exposée au client.
        ...(createdRelease ? { release: serializeRelease(createdRelease) } : {}),
        auditId: audit.auditId.toHexString(),
      });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST .../deployments/activate error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: "Erreur lors de l'activation", code: 'DEPLOYMENT_ACTIVATE_FAILED' });
    }
  });

  /**
   * POST /api/j10/workflows/:workflowId/deployments/swap — swap `active→active` journalisé.
   * Body `{ releaseId }` → 200 `{ deployment, journal }` ; ne désactive jamais les
   * triggers, kill switch préservé. 409 si release déjà active ; 422 si déploiement
   * non actif ou release non publiable (modèle local, ARC-1 #9).
   */
  router.post('/workflows/:workflowId/deployments/swap', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const bodyResult = releaseIdBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({ error: 'Corps de requête invalide', code: 'INVALID_BODY', details: bodyResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const releaseDoc = await WorkflowRelease.findOne({
        releaseId: new mongoose.Types.ObjectId(bodyResult.data.releaseId),
        workflowId: new mongoose.Types.ObjectId(workflowId),
      });
      if (!releaseDoc) {
        return res.status(404).json({ error: 'Release introuvable pour ce workflow', code: 'RELEASE_NOT_FOUND' });
      }
      const release = toReleaseContract(releaseDoc);

      const deploymentDoc = await store.findDeployment(workflowId);
      if (!deploymentDoc) {
        return res.status(422).json({
          error: "Aucun déploiement — utiliser POST /deployments/activate d'abord",
          code: 'DEPLOYMENT_NOT_ACTIVE',
        });
      }
      const current = toDeploymentContract(deploymentDoc);

      let result: ReturnType<typeof buildDeploymentReleaseSwap>;
      try {
        result = buildDeploymentReleaseSwap(current, release, { authorUserId: String(user.id) });
      } catch (err) {
        return deploymentErrorResponse(err as Error, res);
      }

      // US-J10-21 (C1) : même garde d'activation sur le swap (après validation).
      if (!isRuntimeWired()) {
        logger.warn('[J10DeploymentsRoute] swap refusé — runtime non câblé', { workflowId });
        return res.status(422).json({
          error: "Swap refusé : aucun runtime réel câblé dans ce process (J10_EFFECT_HANDLERS non 'wired')",
          code: 'RUNTIME_NOT_WIRED',
        });
      }

      const audit = await withJ10Transaction(async (session) => {
        await store.saveDeployment(result.deployment, session);
        return store.appendDeploymentAudit(
          {
            deploymentId: result.deployment.deploymentId,
            workflowId,
            action: 'swap',
            fromReleaseId: result.journal.fromReleaseId,
            toReleaseId: result.journal.toReleaseId,
            authorUserId: String(user.id),
            occurredAt: new Date(result.journal.swappedAt),
          },
          session,
        );
      });

      logger.info('[J10DeploymentsRoute] swap de release', {
        workflowId,
        fromReleaseId: result.journal.fromReleaseId,
        toReleaseId: result.journal.toReleaseId,
        killSwitch: result.deployment.killSwitch,
      });
      return res
        .status(200)
        .json({ deployment: serializeDeployment(result.deployment), journal: result.journal, auditId: audit.auditId.toHexString() });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST .../deployments/swap error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors du swap de release', code: 'DEPLOYMENT_SWAP_FAILED' });
    }
  });

  /**
   * POST /api/j10/workflows/:workflowId/deployments/deactivate — « Arrêter l'automatisation »
   * (US-EZIM-G1-02) : désactivation NORMALE, distincte du kill switch (urgence).
   * Body `{ reason? ≤ 500 }` → 200 `{ deployment, runningRuns }` ;
   * - `active→inactive` : ferme les nouveaux triggers, les runs en cours continuent,
   *   `activeReleaseId` conservé pour l'historique ;
   * - 409 `DEPLOYMENT_NOT_ACTIVE` si le déploiement n'est pas `active` (idempotence) ;
   * - audit tracé (action `deactivate`, raison optionnelle).
   */
  router.post('/workflows/:workflowId/deployments/deactivate', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const bodyResult = deactivateBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({ error: 'Corps de requête invalide', code: 'INVALID_BODY', details: bodyResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const deploymentDoc = await store.findDeployment(workflowId);
      if (!deploymentDoc || toDeploymentContract(deploymentDoc).status !== 'active') {
        return res.status(409).json({
          error: "Déploiement non actif — rien à désactiver (le kill switch reste l'arrêt d'urgence)",
          code: 'DEPLOYMENT_NOT_ACTIVE',
        });
      }
      const current = toDeploymentContract(deploymentDoc);

      let deactivated: WorkflowDeploymentContract;
      try {
        deactivated = buildDeploymentDeactivation(current);
      } catch (err) {
        return deploymentErrorResponse(err as Error, res);
      }
      // US-J10-E01 : une désactivation normale fait passer le cycle de vie à `disabled`.
      deactivated = buildDeployment({ ...deactivated, lifecycleState: 'disabled' });

      // Runs en cours (non terminaux) : ils continuent, aucun nouveau trigger après.
      const runningRuns = await WorkflowRun.countDocuments({
        workflowId: new mongoose.Types.ObjectId(workflowId),
        status: { $in: RUNNING_RUN_STATUSES },
      });

      const audit = await withJ10Transaction(async (session) => {
        await store.saveDeployment(deactivated, session);
        return store.appendDeploymentAudit(
          {
            deploymentId: deactivated.deploymentId,
            workflowId,
            action: 'deactivate',
            fromReleaseId: current.activeReleaseId,
            toReleaseId: null,
            ...(bodyResult.data.reason !== undefined ? { reason: bodyResult.data.reason } : {}),
            authorUserId: String(user.id),
          },
          session,
        );
      });

      logger.info('[J10DeploymentsRoute] déploiement désactivé (arrêt normal)', {
        workflowId,
        deploymentId: deactivated.deploymentId,
        runningRuns,
        killSwitch: deactivated.killSwitch,
      });
      return res.status(200).json({
        deployment: serializeDeployment(deactivated),
        acceptsNewTriggers: deploymentAcceptsNewTriggers(deactivated),
        runningRuns,
        auditId: audit.auditId.toHexString(),
      });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST .../deployments/deactivate error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la désactivation', code: 'DEPLOYMENT_DEACTIVATE_FAILED' });
    }
  });

  /**
   * POST /api/j10/workflows/:workflowId/deployments/kill-switch — active le kill switch.
   * Body `{ enabled: true }` → 200 `{ deployment }` ; 409 si déjà actif.
   * Le kill switch n'est jamais réinitialisé implicitement (activation/swap le préservent).
   */
  router.post('/workflows/:workflowId/deployments/kill-switch', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const bodyResult = killSwitchBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({
          error: 'Corps invalide — seul { enabled: true } est accepté ici ; pour éteindre utiliser /kill-switch/clear avec une raison',
          code: 'INVALID_BODY',
          details: bodyResult.error.issues,
        });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const deploymentDoc = await store.findDeployment(workflowId);
      const current: WorkflowDeploymentContract = deploymentDoc
        ? toDeploymentContract(deploymentDoc)
        : buildDeployment({ deploymentId: new mongoose.Types.ObjectId().toHexString(), workflowId });
      if (current.killSwitch) {
        return res.status(409).json({ error: 'Kill switch déjà actif', code: 'KILL_SWITCH_ALREADY_ON' });
      }
      const updated = buildDeployment({ ...current, killSwitch: true });

      await withJ10Transaction(async (session) => {
        await store.saveDeployment(updated, session);
        await store.appendDeploymentAudit(
          { deploymentId: updated.deploymentId, workflowId, action: 'kill_switch_on', authorUserId: String(user.id) },
          session,
        );
      });

      return res.status(200).json({ deployment: serializeDeployment(updated) });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST .../deployments/kill-switch error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors du kill switch', code: 'KILL_SWITCH_FAILED' });
    }
  });

  /**
   * POST /api/j10/workflows/:workflowId/deployments/kill-switch/clear — reset EXPLICIT
   * du kill switch : raison obligatoire, tracée dans l'audit. → 200 `{ deployment, audit }` ;
   * 409 si déjà éteint ; 422 si raison vide.
   */
  router.post('/workflows/:workflowId/deployments/kill-switch/clear', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const bodyResult = killSwitchClearBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({ error: 'Corps de requête invalide', code: 'INVALID_BODY', details: bodyResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const deploymentDoc = await store.findDeployment(workflowId);
      if (!deploymentDoc) {
        return res.status(409).json({ error: 'Kill switch déjà éteint — rien à acquitter', code: 'KILL_SWITCH_ALREADY_OFF' });
      }
      const current = toDeploymentContract(deploymentDoc);

      let result: ReturnType<typeof clearKillSwitch>;
      try {
        result = clearKillSwitch(current, bodyResult.data.reason, { clearedBy: String(user.id) });
      } catch (err) {
        return deploymentErrorResponse(err as Error, res);
      }

      const audit = await withJ10Transaction(async (session) => {
        await store.saveDeployment(result.deployment, session);
        return store.appendDeploymentAudit(
          {
            deploymentId: result.deployment.deploymentId,
            workflowId,
            action: 'kill_switch_clear',
            reason: result.audit.reason,
            authorUserId: String(user.id),
            occurredAt: new Date(result.audit.clearedAt),
          },
          session,
        );
      });

      return res.status(200).json({
        deployment: serializeDeployment(result.deployment),
        audit: { ...result.audit, auditId: audit.auditId.toHexString() },
      });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST .../deployments/kill-switch/clear error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors du reset du kill switch', code: 'KILL_SWITCH_CLEAR_FAILED' });
    }
  });

  /**
   * POST /api/j10/workflows/:workflowId/deployments/atelier — « Activer l'atelier »
   * (US-J10-E11, Jalon 2) : repasse un workflow `disabled` en `workshop` (Atelier
   * modifiable) SANS réactiver les triggers — le statut de déploiement reste
   * `inactive`, `activeReleaseId` est conservé pour l'historique.
   * → 200 `{ deployment }` ; 409 `LIFECYCLE_NOT_DISABLED` si l'état courant
   *   n'est pas `disabled` ; 404/403 workflow (ownership).
   */
  router.post('/workflows/:workflowId/deployments/atelier', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const deploymentDoc = await store.findDeployment(workflowId);
      if (!deploymentDoc) {
        return res.status(409).json({
          error: 'Déploiement inexistant — le workflow est déjà en Atelier',
          code: 'LIFECYCLE_NOT_DISABLED',
        });
      }
      const current = toDeploymentContract(deploymentDoc);
      const currentState = resolveLifecycleState(current.lifecycleState, current.status);
      if (currentState !== 'disabled') {
        return res.status(409).json({
          error: `Activer l'atelier est réservé aux workflows désactivés (état courant : ${currentState})`,
          code: 'LIFECYCLE_NOT_DISABLED',
        });
      }

      const updated = await persistLifecycleState(store, current, 'workshop');
      logger.info('[J10DeploymentsRoute] atelier activé (disabled -> workshop)', {
        workflowId,
        deploymentId: updated.deploymentId,
      });
      return res.status(200).json({ deployment: serializeDeployment(updated) });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] POST .../deployments/atelier error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: "Erreur lors de l'activation de l'atelier", code: 'LIFECYCLE_ATELIER_FAILED' });
    }
  });

  /**
   * GET /api/j10/workflows/:workflowId/deployments — état du déploiement +
   * `acceptsNewTriggers` (consommé par les triggers Tim, US-J10-08) + journal d'audit.
   */
  router.get('/workflows/:workflowId/deployments', requireAuth, readRateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;
      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }
      const deploymentDoc = await store.findDeployment(workflowId);
      // US-J10-21 (C1) : exposé au front pour le bandeau Atelier/Supervision.
      if (!deploymentDoc) {
        return res.status(200).json({ deployment: null, acceptsNewTriggers: false, runtimeWired: isRuntimeWired(), audit: [] });
      }
      const deployment = toDeploymentContract(deploymentDoc);
      const audit = await store.listDeploymentAudit(workflowId);
      return res.status(200).json({
        deployment: serializeDeployment(deployment),
        acceptsNewTriggers: deploymentAcceptsNewTriggers(deployment),
        runtimeWired: isRuntimeWired(),
        audit: audit.map((entry) => serializeAuditEntry(entry)),
      });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] GET .../deployments error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la lecture du déploiement', code: 'DEPLOYMENT_READ_FAILED' });
    }
  });

  /**
   * GET /api/j10/workflows/:workflowId/deployments/audit?limit=50 (US-J10-25)
   * Lecture bornée du journal d'audit append-only du workflow (actions de
   * déploiement + triggers + `run_deleted`), tri `occurredAt` desc.
   * - 200 `{ audits: [...] }` — whitelist de champs sérialisés (jamais de secret) ;
   * - `limit` optionnel, défaut 50, borné 1..100 (400 sinon) ;
   * - 404 `WORKFLOW_NOT_FOUND` / 403 `WORKFLOW_FORBIDDEN` (ownership, comme les
   *   autres routes j10) ; requireAuth + rateLimiter.
   * Le `GET /deployments` historique expose le journal NON borné — inchangé.
   */
  router.get('/workflows/:workflowId/deployments/audit', requireAuth, readRateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const queryResult = auditLimitQuerySchema.safeParse(req.query);
      if (!paramsResult.success || !queryResult.success) {
        return res.status(400).json({
          error: 'Paramètres invalides',
          code: 'INVALID_PARAMS',
          details: [...(paramsResult.success ? [] : paramsResult.error.issues), ...(queryResult.success ? [] : queryResult.error.issues)],
        });
      }
      const user = req.user as IUser;
      const workflowId = paramsResult.data;
      const { workflow, error } = await findOwnedWorkflow(workflowId, String(user.id));
      if (!workflow) {
        return error === 'not_found'
          ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
          : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }
      const audit = await store.listDeploymentAudit(workflowId, queryResult.data.limit);
      // US-J10-E07 (P8b) : résolution des auteurs lisibles — jointure User en une
      // requête (username), repli identifiant court stable (8 car. de l'id).
      const authorIds = [...new Set(audit.map((entry) => entry.authorUserId.toHexString()))]
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
      const authors =
        authorIds.length > 0
          ? await User.find({ _id: { $in: authorIds } })
              .select('username')
              .lean()
          : [];
      const authorNameById = new Map(authors.map((author) => [author._id.toHexString(), author.username ?? null]));
      return res.status(200).json({
        audits: audit.map((entry) => serializeAuditEntry(entry, authorNameById.get(entry.authorUserId.toHexString()))),
      });
    } catch (error) {
      logger.error('[J10DeploymentsRoute] GET .../deployments/audit error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la lecture de l’audit', code: 'AUDIT_READ_FAILED' });
    }
  });

  return router;
}

export default createJ10WorkflowDeploymentsRouter();
