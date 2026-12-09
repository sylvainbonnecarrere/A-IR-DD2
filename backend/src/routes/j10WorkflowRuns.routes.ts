import { Router, type Request, type RequestHandler, type Response } from 'express';

import mongoose from 'mongoose';

import { randomUUID } from 'crypto';

import { z } from 'zod';

import { requireAuth } from '../middleware/auth.middleware';

import { j10RunsRateLimiter } from '../middleware/rateLimiter';

import { IUser } from '../models/User.model';

import { Workflow } from '../models/Workflow.model';

import { WorkflowRelease, toReleaseContract } from '../models/WorkflowRelease.model';

import { WorkflowRun } from '../models/WorkflowRun.model';

import { WorkflowRunEvent } from '../models/WorkflowRunEvent.model';

import { AgentTurnTrace } from '../models/AgentTurnTrace.model';

import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';

import { getDefaultRunWorkspace } from '../services/j10/runWorkspace';

import { checkRunBudget, type RunBudget } from '../domain/workflow/workflowRun.contract';

import { isIpAddress } from '../services/urlValidator';

import { logger } from '../services/logger';

/**
 * Routes J10-RUNTIME de déclenchement manuel et lecture d'un run interactif
 * (US-J10-05, Phase 3 — tranche verticale) :
 *
 * - `POST /api/j10/workflows/:workflowId/runs` : déclenche un run interactif
 *   (mode `interactive`, `draftRevision` ou `releaseId`, `idempotencyKey`) →
 *   `201` à la création, `200` + même `runId` en cas de rejeu idempotent ;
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

export interface J10WorkflowRunsRouterDeps {
  store?: WorkflowRuntimeStore;
  rateLimiter?: RequestHandler;
}

export function createJ10WorkflowRunsRouter(deps: J10WorkflowRunsRouterDeps = {}): Router {
  const router = Router();
  const store = deps.store ?? new WorkflowRuntimeStore(undefined, getDefaultRunWorkspace());
  const rateLimiter = deps.rateLimiter ?? j10RunsRateLimiter;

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

      // Un run interactif exige soit un draftRevision, soit un releaseId.
      if (!body.draftRevision && !body.releaseId) {
        return res.status(422).json({
          error: "Un run interactif exige 'draftRevision' ou 'releaseId'",
          code: 'INVALID_RUN_MODE',
        });
      }
      // Le contrat run exige un draftRevision non nul en mode interactif : sans
      // draftRevision ni au body ni sur le workflow, refuser proprement (pas de 500).
      if (!body.draftRevision && !workflow.draftRevision) {
        return res.status(422).json({
          error: 'Aucun draftRevision disponible (ni body ni workflow) pour un run interactif',
          code: 'INVALID_RUN_MODE',
        });
      }

      const idempotencyKey = body.idempotencyKey ?? `interactive:${workflowId}:${randomUUID()}`;
      const runId = new mongoose.Types.ObjectId().toHexString();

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
          draftRevision: body.draftRevision ?? workflow.draftRevision ?? null,
        },
        // US-J10-06 : config run portée par le job — allowlist web_fetch du run.
        { jobPayload: { allowedHosts: body.webFetchAllowedHosts ?? [] } },
      );

      if (resolution.kind === 'replayed') {
        return res.status(200).json({
          runId: resolution.run.runId,
          status: resolution.run.status,
          replayed: true,
        });
      }
      return res.status(201).json({
        runId: resolution.run.runId,
        status: resolution.run.status,
        replayed: false,
      });
    } catch (error) {
      logger.error('[J10WorkflowRunsRoute] POST /workflows/:workflowId/runs error', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la création du run', code: 'RUN_CREATE_FAILED' });
    }
  });

  /**
   * GET /api/j10/runs/:runId
   * Retourne le statut, les events et le transcript d'un run (sans chemins absolus).
   * - 200 `{ runId, status, events, transcript }`
   * - 403 si le run appartient à un autre utilisateur
   * - 404 si le run n'existe pas
   */
  router.get('/runs/:runId', requireAuth, rateLimiter, async (req: Request, res: Response) => {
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
      const transcript = trace
        .flatMap((entry) => {
          const snapshot = entry.machineSnapshot as { transcript?: unknown[] } | undefined;
          return snapshot?.transcript ?? [];
        })
        .filter((m) => typeof m === 'object' && m !== null);

      return res.status(200).json({
        runId,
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

  return router;
}

export default createJ10WorkflowRunsRouter();
