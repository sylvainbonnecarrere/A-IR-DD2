import { Router, type Request, type RequestHandler, type Response } from 'express';

import mongoose from 'mongoose';

import { randomUUID } from 'crypto';

import { z } from 'zod';

import { requireAuth } from '../middleware/auth.middleware';

import { j10RunsRateLimiter, j10RunsReadRateLimiter } from '../middleware/rateLimiter';

import { IUser } from '../models/User.model';

import { Workflow } from '../models/Workflow.model';

import { WorkflowRelease, toReleaseContract } from '../models/WorkflowRelease.model';

import { WorkflowRun } from '../models/WorkflowRun.model';

import { WorkflowRunEvent } from '../models/WorkflowRunEvent.model';

import { AgentTurnTrace } from '../models/AgentTurnTrace.model';

import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';

import { buildReleaseSnapshotFromGraph, computeDraftGraphRevision } from '../services/j10/releaseSnapshotBuilder';
import { buildZeroSecretPreview } from '../services/j10/zeroSecretSerializer.service';

import { computeReleaseContentHash } from '../domain/workflow/releaseHash';

import { getDefaultRunWorkspace } from '../services/j10/runWorkspace';

import {
  checkRunBudget,
  isWorkflowRunTerminalStatus,
  WORKFLOW_RUN_STATUS_VALUES,
  type RunBudget,
  type WorkflowRunStatus,
} from '../domain/workflow/workflowRun.contract';

import type { WorkflowRelease as WorkflowReleaseContract } from '../domain/workflow/workflowRelease.contract';

import { isIpAddress } from '../services/urlValidator';

import { logger } from '../services/logger';

/**
 * Routes J10-RUNTIME de déclenchement manuel et lecture d'un run interactif
 * (US-J10-05, Phase 3 — tranche verticale) :
 *
 * - `POST /api/j10/workflows/:workflowId/runs` : déclenche un run interactif
 *   (mode `interactive`, `draftRevision` ou `releaseId`, `idempotencyKey`) →
 *   `201` à la création, `200` + même `runId` en cas de rejeu idempotent ;
 * - `GET /api/j10/workflows/:workflowId/runs?status=&limit=&cursor=` : liste
 *   paginée des runs d'un workflow (US-J10-09 — historique Supervision) ;
 * - `GET /api/j10/runs/:runId` : statut + events + transcript (sans chemins
 *   absolus serveur).
 *
 * Garde-fous : `requireAuth`, ownership 403, rate limit 60 req/min/user,
 * validation Zod des params/body, budget vérifié avant création (422
 * `budget_exceeded` si le budget fourni est incohérent).
 */

/**
 * US-J10-06 : config run `webFetchAllowedHosts` — allowlist d'hôtes web_fetch
 * AU NIVEAU RUN pour un run interactif (bornée à 32 hostnames RFC 1123 ; pour un
 * run de release, c'est le snapshot `networkPolicy.webFetchAllowlist` qui fait
 * autorité). Sans allowlist, `web_fetch` est refusé `WEB_FETCH_NOT_ALLOWED`.
 */
const WEB_FETCH_ALLOWED_HOST_ENTRY_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

const workflowIdParamSchema = z.string().regex(/^[a-f\d]{24}$/i, 'workflowId doit être un ObjectId MongoDB valide');

const runIdParamSchema = z.string().regex(/^[a-f\d]{24}$/i, 'runId doit être un ObjectId MongoDB valide');

const createRunBodySchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(300).optional(),
  draftRevision: z.string().trim().min(1).max(120).optional(),
  releaseId: z
    .string()
    .regex(/^[a-f\d]{24}$/i)
    .optional(),
  budget: z
    .object({
      maxStepsPerRun: z.number().int().min(1),
      maxLlmTurnsPerRun: z.number().int().min(1),
      maxToolCallsPerRun: z.number().int().min(1),
      maxWallTimeMs: z.number().int().min(1),
      maxTokensIn: z.number().int().min(0).optional(),
      maxTokensOut: z.number().int().min(0).optional(),
      maxCostUsdPerRun: z.number().min(0).optional(),
    })
    .optional(),
  webFetchAllowedHosts: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(253)
        .regex(WEB_FETCH_ALLOWED_HOST_ENTRY_RE, "hostname RFC 1123 requis (pas d'IP, pas de schéma)")
        .refine((entry) => !isIpAddress(entry), "IP littérale interdite dans l'allowlist"),
    )
    .max(32)
    .optional(),
});

const DEFAULT_BUDGET: RunBudget = {
  maxStepsPerRun: 10,
  maxLlmTurnsPerRun: 5,
  maxToolCallsPerRun: 5,
  maxWallTimeMs: 60_000,
  maxCostUsdPerRun: 2,
};

/**
 * US-J10-09 : liste paginée des runs d'un workflow (historique Supervision).
 * `cursor` = `runId` (ObjectId) du dernier run de la page précédente ; pagination
 * sur le tuple `(createdAt, _id)` décroissant pour rester stable.
 */
const listRunsQuerySchema = z.object({
  status: z.enum(WORKFLOW_RUN_STATUS_VALUES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z
    .string()
    .regex(/^[a-f\d]{24}$/i, 'cursor doit être un runId (ObjectId) valide')
    .optional(),
});

/** Champs de l'event exposé au front (whitelist — aucun chemin absolu, aucun secret, pas le payload brut). */
const LAST_EVENT_WHITELIST = ['seq', 'type', 'nodeId', 'stage', 'occurredAt'] as const;

/**
 * US-EZIM-G2-01 : sérialisation WHITELIST de la release figée portée par un run.
 * Identique au sanitizer de `j10WorkflowDeployments.routes.ts` — `webhookSecretRef`
 * (référence `vault://`) est retiré des nœuds, jamais de secret exposé au navigateur.
 */
function serializeRunRelease(release: WorkflowReleaseContract) {
  return {
    releaseId: release.releaseId,
    workflowId: release.workflowId,
    version: release.version,
    contentHash: release.contentHash,
    createdAt: release.createdAt,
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

function whitelistLastEvent(event: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!event) {
    return null;
  }
  const picked: Record<string, unknown> = {};
  for (const key of LAST_EVENT_WHITELIST) {
    if (event[key] !== undefined) {
      picked[key] = event[key];
    }
  }
  return picked;
}

export interface J10WorkflowRunsRouterDeps {
  store?: WorkflowRuntimeStore;
  rateLimiter?: RequestHandler;
  /** Limiter LECTURE (défaut : j10RunsReadRateLimiter 300/min ; repli sur le limiter injecté en test). */
  readRateLimiter?: RequestHandler;
}

export function createJ10WorkflowRunsRouter(deps: J10WorkflowRunsRouterDeps = {}): Router {
  const router = Router();
  const store = deps.store ?? new WorkflowRuntimeStore(undefined, getDefaultRunWorkspace());
  const rateLimiter = deps.rateLimiter ?? j10RunsRateLimiter;
  // US-QA point 6 : les GET (lectures pollées Supervision) utilisent le read limiter
  // séparé (300/min) ; en test, le limiter injecté reste la référence pour les DEUX.
  const readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter;

  /**
   * POST /api/j10/workflows/:workflowId/runs
   * Déclenche un run interactif. Body : `{ idempotencyKey?, draftRevision?, releaseId?, budget? }`.
   * - 201 `{ runId, status: 'queued' }` à la création
   * - 200 `{ runId, status, replayed: true }` si un run existe déjà avec la même idempotencyKey
   * - 403 si le workflow appartient à un autre utilisateur
   * - 404 si le workflow n'existe pas
   * - 422 `budget_exceeded` si le budget fourni est incohérent
   */
  router.post('/workflows/:workflowId/runs', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({
          error: 'Paramètres invalides',
          code: 'INVALID_PARAMS',
          details: paramsResult.error.issues,
        });
      }
      const bodyResult = createRunBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({
          error: 'Corps de requête invalide',
          code: 'INVALID_BODY',
          details: bodyResult.error.issues,
        });
      }

      const user = req.user as IUser;
      const workflowId = paramsResult.data;

      // Ownership check : le workflow doit appartenir à l'utilisateur authentifié.
      const workflow = await Workflow.findOne({
        _id: new mongoose.Types.ObjectId(workflowId),
        userId: new mongoose.Types.ObjectId(String(user.id)),
      });
      if (!workflow) {
        // 404 si inexistant, 403 si existe mais autre propriétaire (évite l'oracle d'énumération).
        const exists = await Workflow.exists({ _id: new mongoose.Types.ObjectId(workflowId) });
        if (!exists) {
          return res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' });
        }
        return res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const body = bodyResult.data;

      // US-J10-07 : budgets par release — un run adossé à une release (`releaseId`)
      // hérite des budgets figés dans le snapshot de la release, sauf budget
      // explicite fourni dans le body. Release inconnue pour ce workflow → 404.
      let releaseBudget: RunBudget | null = null;
      if (body.releaseId) {
        const releaseDoc = await WorkflowRelease.findOne({
          releaseId: new mongoose.Types.ObjectId(body.releaseId),
          workflowId: new mongoose.Types.ObjectId(workflowId),
        });
        if (!releaseDoc) {
          return res.status(404).json({ error: 'Release introuvable pour ce workflow', code: 'RELEASE_NOT_FOUND' });
        }
        releaseBudget = toReleaseContract(releaseDoc).snapshot.budgets;
      }
      const budget = body.budget ?? releaseBudget ?? DEFAULT_BUDGET;

      // Vérification du budget avant création (422 budget_exceeded si incohérent).
      const budgetCheck = checkRunBudget(budget, { steps: 0, llmTurns: 0, toolCalls: 0, wallTimeMs: 0 });
      if (!budgetCheck.ok) {
        return res.status(422).json({
          error: 'Budget invalide',
          code: 'budget_exceeded',
          details: budgetCheck.violations,
        });
      }

      // Un run interactif s'appuie sur le brouillon courant (figé en snapshot, C4) ou sur
      // une release. La révision est DÉRIVÉE côté serveur si absente du body ET du workflow :
      // les vieux workflows pré-US-J10-15 n'ont pas de `draftRevision` persisté — refuser en
      // 422 INVALID_RUN_MODE cassait le bouton « Lancer » pour eux (QA 2026-12-11,
      // j10-run-wf-errors.md). La dérivation produit le même hash sha256 stable que
      // `PUT /draft` (computeDraftGraphRevision).
      let draftRevision = body.draftRevision ?? workflow.draftRevision ?? null;
      if (!body.releaseId && !draftRevision) {
        draftRevision = await computeDraftGraphRevision(workflowId);
      }

      const idempotencyKey = body.idempotencyKey ?? `interactive:${workflowId}:${randomUUID()}`;
      const runId = new mongoose.Types.ObjectId().toHexString();

      // US-J10-21 (C4) : snapshot de brouillon FIGÉ à la création du run —
      // même constructeur (`buildReleaseSnapshotFromGraph`) et même hash sha256
      // (`computeReleaseContentHash`) que les releases. Le run s'exécute
      // UNIQUEMENT depuis ce snapshot (`run.draftSnapshot` + `draftSnapshotHash`).
      let draftSnapshot: unknown;
      let draftSnapshotHash: string | undefined;
      if (!body.releaseId) {
        const built = await buildReleaseSnapshotFromGraph(workflowId);
        // US-J10-26 (insight-27 A2) : les issues de snapshot qui exclusion un nœud
        // DU graphe sont bloquantes à la création de run — jamais de nœud
        // silencieusement exclu (faux-succès). L'issue « graphe vide »
        // (« no persisted V2 nodes ») n'est PAS bloquante : un run sur graphe vide
        // est un no-op valide (contrairement à la publication d'une release vide).
        const blockingIssues = built.issues.filter((issue) => !issue.includes('no persisted V2 nodes'));
        const cycleIssues = blockingIssues.filter((issue) => issue.startsWith('GRAPH_CYCLE'));
        if (cycleIssues.length > 0) {
          return res.status(422).json({
            error: 'Graphe invalide : boucle détectée',
            code: 'GRAPH_CYCLE',
            details: cycleIssues,
          });
        }
        if (blockingIssues.length > 0) {
          return res.status(422).json({
            error: 'Graphe invalide — run refusé',
            code: 'RUN_GRAPH_INVALID',
            details: blockingIssues,
          });
        }
        draftSnapshot = built.snapshot;
        draftSnapshotHash = computeReleaseContentHash(built.snapshot);
      }

      const resolution = await store.createRunAtomically(
        {
          runId,
          workflowId,
          ownerUserId: String(user.id),
          origin: 'interactive_test',
          mode: 'interactive',
          executionLocus: 'server',
          idempotencyKey,
          budget,
          releaseId: body.releaseId ?? null,
          draftRevision,
          ...(draftSnapshot !== undefined ? { draftSnapshot } : {}),
          ...(draftSnapshotHash !== undefined ? { draftSnapshotHash } : {}),
        },
        // US-J10-06 : config run portée par le job — allowlist web_fetch du run.
        { jobPayload: { allowedHosts: body.webFetchAllowedHosts ?? [] } },
      );

      if (resolution.kind === 'replayed') {
        return res.status(200).json({
          runId: resolution.run.runId,
          status: resolution.run.status,
          replayed: true,
          ...(resolution.run.draftSnapshotHash !== undefined ? { draftSnapshotHash: resolution.run.draftSnapshotHash } : {}),
        });
      }
      return res.status(201).json({
        runId: resolution.run.runId,
        status: resolution.run.status,
        replayed: false,
        ...(resolution.run.draftSnapshotHash !== undefined ? { draftSnapshotHash: resolution.run.draftSnapshotHash } : {}),
      });
    } catch (error) {
      logger.error('[J10WorkflowRunsRoute] POST /workflows/:workflowId/runs error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la création du run', code: 'RUN_CREATE_FAILED' });
    }
  });

  /**
   * GET /api/j10/workflows/:workflowId/runs?status=&limit=&cursor=
   * Liste paginée des runs d'un workflow (US-J10-09 — historique Supervision).
   * - 200 `{ runs: [...], nextCursor, limit }` — champs whitelistés, `lastEvent`
   *   réduit à une whitelist (seq/type/nodeId/stage/occurredAt) ;
   * - 400 `INVALID_PARAMS` si la query est invalide ;
   * - 403 si le workflow appartient à un autre utilisateur, 404 s'il n'existe pas.
   */
  router.get('/workflows/:workflowId/runs', requireAuth, readRateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!paramsResult.success) {
        return res.status(400).json({
          error: 'Paramètres invalides',
          code: 'INVALID_PARAMS',
          details: paramsResult.error.issues,
        });
      }
      const queryResult = listRunsQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        return res.status(400).json({
          error: 'Paramètres de requête invalides',
          code: 'INVALID_PARAMS',
          details: queryResult.error.issues,
        });
      }

      const user = req.user as IUser;
      const workflowId = paramsResult.data;
      const { status, limit, cursor } = queryResult.data;

      // Ownership check (même politique que POST : 404 si inexistant, 403 si autre propriétaire).
      const workflow = await Workflow.findOne({
        _id: new mongoose.Types.ObjectId(workflowId),
        userId: new mongoose.Types.ObjectId(String(user.id)),
      });
      if (!workflow) {
        const exists = await Workflow.exists({ _id: new mongoose.Types.ObjectId(workflowId) });
        if (!exists) {
          return res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' });
        }
        return res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const filter: Record<string, unknown> = { workflowId: new mongoose.Types.ObjectId(workflowId) };
      if (status) {
        filter.status = status;
      }
      if (cursor) {
        const cursorDoc = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(cursor) })
          .select('createdAt')
          .lean();
        if (cursorDoc) {
          // Pagination stable sur le tuple (createdAt, runId) décroissant — le cursor EST un runId.
          filter.$or = [
            { createdAt: { $lt: cursorDoc.createdAt } },
            { createdAt: cursorDoc.createdAt, runId: { $lt: new mongoose.Types.ObjectId(cursor) } },
          ];
        } else {
          filter.runId = { $lt: new mongoose.Types.ObjectId(cursor) };
        }
      }

      const runs = await WorkflowRun.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean();

      const hasMore = runs.length > limit;
      const page = hasMore ? runs.slice(0, limit) : runs;

      // Dernier event par run (seq max) — payload réduit à la whitelist.
      const runIds = page.map((run) => run.runId);
      const lastEvents = new Map<string, Record<string, unknown>>();
      if (runIds.length > 0) {
        const events = await WorkflowRunEvent.find({ runId: { $in: runIds } })
          .sort({ seq: -1 })
          .lean();
        for (const event of events) {
          const key = event.runId.toHexString();
          if (!lastEvents.has(key)) {
            // Contrat persisté : `nodeId` est top-level, `stage` est dans le payload typé.
            const payload = (event.payload ?? {}) as Record<string, unknown>;
            lastEvents.set(key, {
              seq: event.seq,
              type: event.type,
              ...(typeof event.nodeId === 'string' ? { nodeId: event.nodeId } : {}),
              ...(typeof payload.stage === 'string' ? { stage: payload.stage } : {}),
              occurredAt: event.occurredAt,
            });
          }
        }
      }

      const serialized = page.map((run) => ({
        runId: run.runId.toHexString(),
        workflowId: run.workflowId.toHexString(),
        releaseId: run.releaseId ? run.releaseId.toHexString() : null,
        draftRevision: run.draftRevision ?? null,
        ...(run.draftSnapshotHash !== undefined ? { draftSnapshotHash: run.draftSnapshotHash } : {}),
        origin: run.origin,
        triggerKey: run.triggerKey ?? null,
        mode: run.mode,
        status: run.status,
        seq: run.seq,
        queuedAt: run.queuedAt,
        startedAt: run.startedAt ?? null,
        finishedAt: run.finishedAt ?? null,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt,
        lastEvent: whitelistLastEvent(lastEvents.get(run.runId.toHexString()) ?? null),
      }));

      const lastRun = page[page.length - 1];
      return res.status(200).json({
        runs: serialized,
        limit,
        nextCursor: hasMore && lastRun ? lastRun.runId.toHexString() : null,
      });
    } catch (error) {
      logger.error('[J10WorkflowRunsRoute] GET /workflows/:workflowId/runs error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la lecture des runs du workflow', code: 'RUNS_LIST_FAILED' });
    }
  });

  /**
   * DELETE /api/j10/workflows/:workflowId/runs/:runId (US-J10-23)
   * Suppression d'un run TERMINAL depuis l'historique (mode Historique).
   * - 200 `{ runId, deleted: true }` — cascade : job de queue, events, trace,
   *   document run, répertoire RunWorkspace + métadonnées d'artefacts
   *   (`store.deleteRunCascade`, politique de rétention existante) ;
   * - audit append-only `run_deleted` (auteur, runId, statut) — lié au
   *   déploiement actif s'il existe, `deploymentId: null` sinon ;
   * - 409 `RUN_NOT_TERMINAL` si le run est `queued|running|waiting_human|blocked`
   *   (jamais de suppression d'un run actif — le cancel existe déjà) ;
   * - 404 `RUN_NOT_FOUND` si le run n'existe pas (aussi au 2e appel — idempotence
   *   de la suppression), 403 `RUN_FORBIDDEN` / `WORKFLOW_FORBIDDEN`,
   *   404 `WORKFLOW_NOT_FOUND`.
   */
  router.delete('/workflows/:workflowId/runs/:runId', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const runParamsResult = runIdParamSchema.safeParse(req.params.runId);
      if (!paramsResult.success || !runParamsResult.success) {
        return res.status(400).json({
          error: 'Paramètres invalides',
          code: 'INVALID_PARAMS',
          details: [
            ...(paramsResult.success ? [] : paramsResult.error.issues),
            ...(runParamsResult.success ? [] : runParamsResult.error.issues),
          ],
        });
      }

      const user = req.user as IUser;
      const workflowId = paramsResult.data;
      const runId = runParamsResult.data;

      // Ownership check workflow (même politique que POST/GET liste).
      const workflow = await Workflow.findOne({
        _id: new mongoose.Types.ObjectId(workflowId),
        userId: new mongoose.Types.ObjectId(String(user.id)),
      });
      if (!workflow) {
        const exists = await Workflow.exists({ _id: new mongoose.Types.ObjectId(workflowId) });
        if (!exists) {
          return res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' });
        }
        return res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
      }

      const run = await WorkflowRun.findOne({
        runId: new mongoose.Types.ObjectId(runId),
        workflowId: new mongoose.Types.ObjectId(workflowId),
      });
      if (!run) {
        return res.status(404).json({ error: 'Run introuvable', code: 'RUN_NOT_FOUND' });
      }
      if (run.ownerUserId.toHexString() !== String(user.id)) {
        return res.status(403).json({ error: 'Run appartenant à un autre utilisateur', code: 'RUN_FORBIDDEN' });
      }

      const status = run.status as WorkflowRunStatus;
      if (!isWorkflowRunTerminalStatus(status)) {
        return res.status(409).json({ error: `Run non terminal (${status}) — annulez-le d'abord`, code: 'RUN_NOT_TERMINAL' });
      }

      // Audit append-only AVANT la cascade (le runId/statut ne doivent pas
      // dépendre du document run supprimé). Lié au déploiement actif s'il existe.
      const deploymentDoc = await store.findDeployment(workflowId);
      await store.appendDeploymentAudit({
        deploymentId: deploymentDoc ? deploymentDoc.deploymentId.toHexString() : null,
        workflowId,
        action: 'run_deleted',
        reason: `run ${runId} (${status}) supprimé de l'historique`,
        authorUserId: String(user.id),
      });

      // La cascade reçoit l'ObjectId DU DOCUMENT run (ownership-vérifié), jamais
      // le paramètre de requête brut : le flux de taint CodeQL
      // req.params → store.deleteRunCascade → RunWorkspace.deleteRun
      // (fs.lstat/fs.rm, js/path-injection) est coupé à la source, et la couche
      // filesystem ne manipule qu'une valeur persistée et validée.
      await store.deleteRunCascade(run.runId.toHexString());
      logger.info('[J10WorkflowRunsRoute] run supprimé', { workflowId, runId, status });
      return res.status(200).json({ runId, deleted: true });
    } catch (error) {
      logger.error('[J10WorkflowRunsRoute] DELETE /workflows/:workflowId/runs/:runId error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la suppression du run', code: 'RUN_DELETE_FAILED' });
    }
  });

  /**
   * GET /api/j10/runs/:runId
   * Retourne le statut, les events et le transcript d'un run (sans chemins absolus).
   * - 200 `{ runId, status, events, transcript }`
   * - 403 si le run appartient à un autre utilisateur
   * - 404 si le run n'existe pas
   */
  router.get('/runs/:runId', requireAuth, readRateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = runIdParamSchema.safeParse(req.params.runId);
      if (!paramsResult.success) {
        return res.status(400).json({
          error: 'Paramètres invalides',
          code: 'INVALID_PARAMS',
          details: paramsResult.error.issues,
        });
      }
      const user = req.user as IUser;
      const runId = paramsResult.data;

      const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) });
      if (!run) {
        return res.status(404).json({ error: 'Run introuvable', code: 'RUN_NOT_FOUND' });
      }
      if (run.ownerUserId.toHexString() !== String(user.id)) {
        return res.status(403).json({ error: 'Run appartenant à un autre utilisateur', code: 'RUN_FORBIDDEN' });
      }

      const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(runId) })
        .sort({ seq: 1 })
        .lean();
      const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(runId) })
        .sort({ seq: 1 })
        .lean();

      // Transcript aplati depuis la trace (événements llm_result/tool_result/complete).
      const transcriptRaw = trace
        .flatMap((entry) => {
          const snapshot = entry.machineSnapshot as { transcript?: unknown[] } | undefined;
          return snapshot?.transcript ?? [];
        })
        .filter((m) => typeof m === 'object' && m !== null);

      // ANNEXE A (solution ①, US-SEC-Annexe-A) : le transcript passe par le
      // sanitizer PARTAGÉ avant res.json — aucun transcript brut jamais
      // sérialisé (mêmes plafonds, ordre caviarder → tronquer → sérialiser,
      // fail-closed que l'io-preview E13). Réponse sans secret inchangée.
      let transcript: unknown;
      try {
        transcript = buildZeroSecretPreview(transcriptRaw, { runId }).preview;
      } catch (sanitizeError) {
        // FAIL CLOSED (§0.6) : jamais le payload brut.
        const code = (sanitizeError as { code?: string }).code ?? 'ZEROSECRET_PREVIEW_UNAVAILABLE';
        logger.error('[J10WorkflowRunsRoute] GET /runs/:runId transcript sanitization failed', { runId, code });
        return res.status(500).json({ error: 'Aperçu zero-secret indisponible', code });
      }

      // US-EZIM-G2-01 : release FIGÉE du run (snapshot immuable + hash), sanitizée.
      // `null` explicite pour un run interactif sans release (champ toujours présent).
      let frozenRelease: ReturnType<typeof serializeRunRelease> | null = null;
      if (run.releaseId) {
        const releaseDoc = await WorkflowRelease.findOne({ releaseId: run.releaseId });
        if (releaseDoc) {
          frozenRelease = serializeRunRelease(toReleaseContract(releaseDoc));
        }
      }

      return res.status(200).json({
        runId,
        workflowId: run.workflowId.toHexString(),
        // US-J10-09 (#26) : la release portée par le run fait autorité pour l'historique.
        releaseId: run.releaseId ? run.releaseId.toHexString() : null,
        // US-EZIM-G2-01 : release figée complète (hash + snapshot whitelisté, sans secret).
        release: frozenRelease,
        ...(run.draftSnapshotHash !== undefined ? { draftSnapshotHash: run.draftSnapshotHash } : {}),
        status: run.status,
        mode: run.mode,
        origin: run.origin,
        seq: run.seq,
        events: events.map((e) => ({ seq: e.seq, type: e.type, payload: e.payload })),
        transcript,
        trace: trace.map((t) => ({
          seq: t.seq,
          event: t.event,
          from: t.from,
          to: t.to,
        })),
      });
    } catch (error) {
      logger.error('[J10WorkflowRunsRoute] GET /runs/:runId error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la lecture du run', code: 'RUN_READ_FAILED' });
    }
  });

  /**
   * GET /api/j10/runs/:runId/nodes/:nodeId/io-preview
   * US-J10-E13 (Jalon 4, arbitrage N) — aperçu JSON I/O d'un node, CONFORME au
   * contrat zero-secret figé (`CONTRAT-ZERO-SECRET-APERCU-IO.md`) :
   * - sanitisation PARTAGÉE (`ZeroSecretSerializer`) : denylist de clés +
   *   scan de secrets en valeur, ordre caviarder → tronquer → sérialiser,
   *   plafonds actés (16 Ko absolu / 4 Ko I/O / 512 car. / prof 5 / 50 clés /
   *   20 él.) — amendement A1-A4 ;
   * - FAIL CLOSED : 500 `ZEROSECRET_PREVIEW_UNAVAILABLE` si la sanitisation
   *   échoue — JAMAIS le payload brut ;
   * - ownership 403 `RUN_FORBIDDEN` / 404 `RUN_NOT_FOUND` (anti-oracle) ;
   * - ANNEXE A : n'utilise JAMAIS `machineSnapshot.transcript` brut — les
   *   events sont passés par le sanitizer partagé. La route GET /runs/:runId
   *   (transcript) est elle-même corrigée par la solution ① (US-SEC-Annexe-A,
   *   PR séparée) : son transcript passe aussi par le sanitizer partagé.
   * - Réponse : { runId, nodeId, preview, truncated, originalSize,
   *   previewSize, redactions (noms de clés, jamais valeurs), codes }.
   */
  router.get('/runs/:runId/nodes/:nodeId/io-preview', requireAuth, readRateLimiter, async (req: Request, res: Response) => {
    try {
      const runParamsResult = runIdParamSchema.safeParse(req.params.runId);
      const nodeId = typeof req.params.nodeId === 'string' ? req.params.nodeId.trim() : '';
      if (!runParamsResult.success || nodeId.length === 0 || nodeId.length > 160) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const user = req.user as IUser;
      const runId = runParamsResult.data;

      const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) });
      if (!run) {
        return res.status(404).json({ error: 'Run introuvable', code: 'RUN_NOT_FOUND' });
      }
      if (run.ownerUserId.toHexString() !== String(user.id)) {
        return res.status(403).json({ error: 'Run appartenant à un autre utilisateur', code: 'RUN_FORBIDDEN' });
      }

      // Events du run filterés sur le node — JAMAIS le transcript brut
      // (annexe A). Les payloads passent par le sanitizer partagé.
      const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(runId) })
        .sort({ seq: 1 })
        .lean();
      const nodeEvents = events.filter((event) => {
        const payload = event.payload as { nodeId?: string } | undefined;
        return payload?.nodeId === nodeId;
      });

      // Aperçu I/O : inputs/outputs des events du node, sanitizés.
      const ioPayload = nodeEvents.map((event) => ({
        seq: event.seq,
        type: event.type,
        payload: event.payload,
      }));

      let previewResult;
      try {
        previewResult = buildZeroSecretPreview(ioPayload, { runId, nodeId });
      } catch (sanitizeError) {
        // FAIL CLOSED : 500 typée, jamais le payload brut.
        const code = (sanitizeError as { code?: string }).code ?? 'ZEROSECRET_PREVIEW_UNAVAILABLE';
        logger.warn('[J10WorkflowRunsRoute] io-preview sanitisation échouée', { runId, nodeId, code });
        return res.status(500).json({ error: 'Aperçu zero-secret indisponible', code });
      }

      return res.status(200).json({
        runId,
        nodeId,
        preview: previewResult.preview,
        truncated: previewResult.truncated,
        originalSize: previewResult.originalSize,
        previewSize: previewResult.previewSize,
        redactions: previewResult.redactions,
        codes: previewResult.codes,
      });
    } catch (error) {
      logger.error('[J10WorkflowRunsRoute] GET /runs/:runId/nodes/:nodeId/io-preview error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la lecture de l’aperçu I/O', code: 'IO_PREVIEW_READ_FAILED' });
    }
  });

  return router;
}

export default createJ10WorkflowRunsRouter();
