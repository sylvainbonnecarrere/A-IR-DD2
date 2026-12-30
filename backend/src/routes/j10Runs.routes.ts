import { Router, type Request, type RequestHandler, type Response } from 'express';
import mongoose from 'mongoose';
import path from 'path';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware';
import { j10RunsRateLimiter, j10RunsReadRateLimiter } from '../middleware/rateLimiter';
import { IUser } from '../models/User.model';
import { toRunContract, WorkflowRun } from '../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../models/WorkflowQueueJob.model';
import { WorkflowRunEvent } from '../models/WorkflowRunEvent.model';
import type { AgentTurnEffect } from '../domain/agentTurn/agentTurnStateMachine';
import {
  AgentHumanInputSchema,
  isWorkflowRunTerminalStatus,
  planReplayFromTrace,
  runEffectIdempotencyKey,
  type WorkflowRunStatus,
} from '../domain/workflow/workflowRun.contract';
import { getDefaultRunWorkspace, isRunWorkspacePathEscapeError, type RunWorkspace } from '../services/j10/runWorkspace';
import { ArtifactResolver } from '../services/artifacts/artifactResolver';
import { ARTIFACT_ERROR_STATUS, isArtifactError } from '../services/artifacts/artifactErrors';
import { toCompatibleArtifactRef } from '../domain/workflow/artifactRef.contract';
import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';
import { findRunEventsByCorrelation, findHumanInputByCorrelation } from '../services/j10/runEventCorrelation';
import { effectKeyOf } from '../services/j10/stubAgentTurnEffectHandlers';
import { buildZeroSecretPreview } from '../services/j10/zeroSecretSerializer.service';
import { resolveRunAllowedHosts } from '../services/j10/webFetchGuard';
import { logger } from '../services/logger';

/**
 * Routes J10-RUNTIME des artefacts de run (US-J10-04, Phase 2 — QA-testable) :
 * - `GET /api/j10/runs/:runId/artifacts` : liste des RÉFÉRENCES d'artefacts
 *   (chemins relatifs au run, taille, sha256, contentType) — jamais de chemin
 *   absolu serveur renvoyé au front ;
 * - `GET /api/j10/runs/:runId/artifacts/content?path=<relatif>` : lecture d'un
 *   artefact via le résolveur unique `resolveRunArtifactPath` ; toute tentative
 *   d'échappement (`../`, absolu hors préfixe, symlink, `..%2f`) répond
 *   `400 { code: 'PATH_ESCAPE' }` — jamais de 500.
 *
 * US-J10-06 (Phase 3 — QA-testable) :
 * - `GET /api/j10/runs/:runId/trace` : trace rejouable (`seq` monotone, events,
 *   transcript, clés d'idempotence des effets — lecture seule, sans ré-exécution) ;
 * - `POST /api/j10/runs/:runId/cancel` : annulation propre
 *   (`running→cancelled`, 409 si déjà terminal, 403 non-owner, 404 inconnu) ;
 * - `POST /api/j10/runs/:runId/replay` : nouveau run depuis la trace
 *   (`planReplayFromTrace`, effets déjà persistés sautés) — 422
 *   `WEB_FETCH_NOT_ALLOWED` si la trace source contient des effets `web_fetch`
 *   et que le run replayé n'a aucune allowlist.
 */

const runIdParamSchema = z.string().regex(/^[a-f\d]{24}$/i, 'runId doit être un ObjectId MongoDB valide');
const artifactQuerySchema = z.object({
  path: z.string().min(1, "Le chemin d'artefact est requis"),
  sha256: z
    .string()
    .regex(/^[a-f\d]{64}$/i)
    .optional(),
});

const artifactPublishBodySchema = z.object({
  path: z.string().min(1, "Le chemin d'artefact est requis"),
  sha256: z
    .string()
    .regex(/^[a-f\d]{64}$/i)
    .optional(),
});

export interface J10RunsRouterDeps {
  workspace: RunWorkspace;
  artifacts?: ArtifactResolver;
  /** Store runtime (défaut : nouveau store adossé à la queue par défaut) — injectable en test. */
  store?: WorkflowRuntimeStore;
  /** Rate limiter (défaut : j10RunsRateLimiter, 60 req/min/user) — injectable en test. */
  rateLimiter?: RequestHandler;
  /** Limiter LECTURE (défaut : j10RunsReadRateLimiter 300/min ; repli sur le limiter injecté en test). */
  readRateLimiter?: RequestHandler;
}

function sendArtifactError(res: Response, error: unknown, operation: string): Response {
  if (isRunWorkspacePathEscapeError(error)) {
    return res.status(400).json({ error: "Chemin d'artefact invalide", code: error.code });
  }
  if (isArtifactError(error)) {
    if (error.code === 'ARTIFACT_HASH_MISMATCH') {
      logger.error('[J10RunsRoute] artifact integrity failure', { operation, code: error.code });
    }
    return res.status(ARTIFACT_ERROR_STATUS[error.code]).json({ error: "La lecture de l'artefact a échoué", code: error.code });
  }
  logger.error('[J10RunsRoute] unexpected artifact failure', {
    operation,
    errorName: error instanceof Error ? error.name : 'UnknownError',
  });
  return res.status(500).json({ error: "Erreur lors de la lecture de l'artefact", code: 'ARTIFACT_READ_FAILED' });
}

export function createJ10RunsRouter(deps: J10RunsRouterDeps): Router {
  const router = Router();
  const { workspace } = deps;
  const artifacts = deps.artifacts ?? new ArtifactResolver(workspace);
  const store = deps.store ?? new WorkflowRuntimeStore(undefined, workspace);
  const rateLimiter = deps.rateLimiter ?? j10RunsRateLimiter;
  // US-QA point 6 : les GET (lectures pollées Supervision) utilisent le read limiter
  // séparé (300/min) ; en test, le limiter injecté reste la référence pour les DEUX.
  const readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter;

  async function loadOwnedRun(req: Request, res: Response) {
    const paramsResult = runIdParamSchema.safeParse(req.params.runId);
    if (!paramsResult.success) {
      res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      return null;
    }
    const user = req.user as IUser;
    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(paramsResult.data) });
    if (!run) {
      res.status(404).json({ error: 'Run introuvable', code: 'RUN_NOT_FOUND' });
      return null;
    }
    if (run.ownerUserId.toHexString() !== String(user.id)) {
      res.status(403).json({ error: 'Run appartenant à un autre utilisateur', code: 'RUN_FORBIDDEN' });
      return null;
    }
    return { runId: paramsResult.data, run };
  }

  router.get('/:runId/artifacts', requireAuth, readRateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const refs = await artifacts.listArtifacts({ destination: 'run', runId: loaded.runId });
      return res.status(200).json({ runId: loaded.runId, artifacts: refs.map((ref) => toCompatibleArtifactRef(ref)) });
    } catch (error) {
      return sendArtifactError(res, error, 'listRunArtifacts');
    }
  });

  router.get('/:runId/artifacts/content', requireAuth, readRateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const queryResult = artifactQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        return res
          .status(400)
          .json({ error: "Paramètres d'artefact invalides", code: 'INVALID_PARAMS', details: queryResult.error.issues });
      }
      const artifact = await artifacts.resolveArtifactRef({
        destination: 'run',
        runId: loaded.runId,
        path: queryResult.data.path,
        ...(queryResult.data.sha256 !== undefined ? { sha256: queryResult.data.sha256 } : {}),
      });
      res.setHeader('Content-Type', artifact.ref.mimeType ?? 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(artifact.ref.path)}"`);
      res.setHeader('X-Artifact-Sha256', artifact.ref.sha256);
      res.setHeader('X-Artifact-Destination', artifact.ref.destination ?? 'run');
      return res.status(200).send(artifact.data);
    } catch (error) {
      return sendArtifactError(res, error, 'downloadRunArtifact');
    }
  });

  router.post('/:runId/artifacts/publish', requireAuth, rateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const bodyResult = artifactPublishBodySchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(400).json({ error: "Paramètres d'artefact invalides", code: 'INVALID_PARAMS', details: bodyResult.error.issues });
      }
      const result = await artifacts.publishRunArtifact({
        runId: loaded.runId,
        ownerUserId: String((req.user as IUser).id),
        workflowId: loaded.run.workflowId.toHexString(),
        path: bodyResult.data.path,
        ...(bodyResult.data.sha256 !== undefined ? { sha256: bodyResult.data.sha256 } : {}),
      });
      return res.status(result.replayed ? 200 : 201).json({
        artifact: toCompatibleArtifactRef(result.artifact),
        workspace: toCompatibleArtifactRef(result.workspace),
        catalog: toCompatibleArtifactRef(result.catalog),
        replayed: result.replayed,
      });
    } catch (error) {
      return sendArtifactError(res, error, 'publishRunArtifact');
    }
  });

  /**
   * US-EZIM-G2-01 : agrégation par nœud des events de run (lecture additive).
   * Consomme les events typés (`step:*`, `llm:turn`, `tool:*`) avec `nodeId` top-level
   * et produit un résumé par nœud : statut, durée, tokens/coût, erreur.
   * Champs optionnels, jamais de payload complet — whitelist métrique uniquement.
   */
  interface RunNodeTraceSummary {
    nodeId: string;
    status: string | null;
    durationMs: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    error: { message: string; errorClass?: string } | null;
    lastSeq: number;
  }

  function aggregateNodesFromEvents(
    events: Array<{ nodeId?: string; type: string; seq: number; payload: Record<string, unknown> }>,
  ): RunNodeTraceSummary[] {
    const byNode = new Map<string, RunNodeTraceSummary>();
    for (const event of events) {
      const nodeId = event.nodeId;
      if (!nodeId) continue;
      const payload = event.payload ?? {};
      let entry = byNode.get(nodeId);
      if (!entry) {
        entry = { nodeId, status: null, durationMs: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, error: null, lastSeq: 0 };
        byNode.set(nodeId, entry);
      }
      entry.lastSeq = Math.max(entry.lastSeq, event.seq);
      if (typeof payload.durationMs === 'number' && payload.durationMs >= 0) {
        entry.durationMs += payload.durationMs;
      }
      if (typeof payload.tokensIn === 'number' && payload.tokensIn >= 0) {
        entry.tokensIn += payload.tokensIn;
      }
      if (typeof payload.tokensOut === 'number' && payload.tokensOut >= 0) {
        entry.tokensOut += payload.tokensOut;
      }
      if (typeof payload.costUsd === 'number' && payload.costUsd >= 0) {
        entry.costUsd += payload.costUsd;
      }
      if (event.type === 'step:started') {
        entry.status = 'running';
      } else if (event.type === 'step:completed') {
        entry.status = 'completed';
      } else if (event.type === 'step:failed') {
        entry.status = 'failed';
        const message = typeof payload.message === 'string' ? payload.message : null;
        const errorClass = typeof payload.errorClass === 'string' ? payload.errorClass : undefined;
        if (message || errorClass) {
          entry.error = { message: message ?? 'step failed', ...(errorClass ? { errorClass } : {}) };
        }
      }
    }
    return [...byNode.values()].sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  }

  /**
   * US-EZIM-G2-03 : étapes en attente d'une décision humaine (`run:waiting_human`
   * non encore résolues par un `run:human_input` avec le même stepId/toolCallId).
   * Whitelist sérialisée — jamais de secret, jamais de payload complet.
   */
  interface PendingHumanStep {
    stepId?: string;
    nodeId?: string;
    toolCallId?: string;
    occurredAt: string;
    message?: string;
  }

  function extractPendingHumanSteps(
    events: Array<{ type: string; seq: number; stepId?: string; nodeId?: string; occurredAt: Date; payload: Record<string, unknown> }>,
  ): PendingHumanStep[] {
    const waitingEvents = events.filter((e) => e.type === 'run:waiting_human');
    const humanInputEvents = events.filter((e) => e.type === 'run:human_input');
    const resolvedKeys = new Set<string>();
    for (const input of humanInputEvents) {
      const payload = input.payload ?? {};
      const toolCallId = typeof payload.toolCallId === 'string' ? payload.toolCallId : undefined;
      if (input.stepId) resolvedKeys.add(`step:${input.stepId}`);
      if (toolCallId) resolvedKeys.add(`tool:${toolCallId}`);
    }
    const pending: PendingHumanStep[] = [];
    for (const event of waitingEvents) {
      const payload = event.payload ?? {};
      const toolCallId = typeof payload.toolCallId === 'string' ? payload.toolCallId : undefined;
      const isResolved =
        (event.stepId && resolvedKeys.has(`step:${event.stepId}`)) || (toolCallId && resolvedKeys.has(`tool:${toolCallId}`));
      if (isResolved) continue;
      pending.push({
        ...(event.stepId ? { stepId: event.stepId } : {}),
        ...(event.nodeId ? { nodeId: event.nodeId } : {}),
        ...(toolCallId ? { toolCallId } : {}),
        occurredAt: event.occurredAt.toISOString(),
        ...(typeof payload.message === 'string' ? { message: payload.message.slice(0, 500) } : {}),
      });
    }
    return pending.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  }

  /**
   * GET /api/j10/runs/:runId/trace (US-J10-06)
   * Trace rejouable du run : `seq` monotone, events, transcript aplati et clés
   * d'idempotence des effets — LECTURE SEULE, aucune ré-exécution d'effet.
   * - 200 `{ runId, status, seq, trace[], events[], transcript[], nodes[], pendingHumanSteps[] }`
   *   (`nodes[]` = agrégation par nœud, US-EZIM-G2-01 ; `pendingHumanSteps[]` =
   *   étapes `run:waiting_human` non résolues, US-EZIM-G2-03 — tous additifs optionnels)
   * - 400 INVALID_PARAMS / 403 RUN_FORBIDDEN / 404 RUN_NOT_FOUND
   */
  router.get('/:runId/trace', requireAuth, readRateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const trace = await store.listTrace(loaded.runId);
      const events = await store.listRunEvents(loaded.runId);
      const transcriptRaw = trace
        .flatMap((entry) => {
          const snapshot = entry.machineSnapshot as { transcript?: unknown[] } | undefined;
          return snapshot?.transcript ?? [];
        })
        .filter((m) => typeof m === 'object' && m !== null);
      // ANNEXE A (solution ①, US-SEC-Annexe-A) : le transcript passe par le
      // sanitizer PARTAGÉ avant res.json — aucun transcript brut jamais
      // sérialisé (mêmes plafonds/ordre/fail-closed que l'io-preview E13).
      let transcript: unknown;
      try {
        transcript = buildZeroSecretPreview(transcriptRaw, { runId: loaded.runId }).preview;
      } catch (sanitizeError) {
        // FAIL CLOSED (§0.6) : jamais le payload brut.
        const code = (sanitizeError as { code?: string }).code ?? 'ZEROSECRET_PREVIEW_UNAVAILABLE';
        logger.error('[J10RunsRoute] GET /:runId/trace transcript sanitization failed', { runId: loaded.runId, code });
        return res.status(500).json({ error: 'Aperçu zero-secret indisponible', code });
      }
      // US-EZIM-G2-01 : agrégation par nœud (additif, whitelist métrique).
      const nodes = aggregateNodesFromEvents(events.map((e) => ({ nodeId: e.nodeId, type: e.type, seq: e.seq, payload: e.payload ?? {} })));
      // US-EZIM-G2-03 : étapes en attente d'une décision humaine (additif).
      const pendingHumanSteps = extractPendingHumanSteps(
        events.map((e) => ({
          type: e.type,
          seq: e.seq,
          stepId: e.stepId,
          nodeId: e.nodeId,
          occurredAt: e.occurredAt,
          payload: e.payload ?? {},
        })),
      );
      return res.status(200).json({
        runId: loaded.runId,
        status: loaded.run.status,
        seq: loaded.run.seq,
        pendingHumanSteps,
        trace: trace.map((t) => ({
          seq: t.seq,
          event: t.event,
          from: t.from,
          to: t.to,
          effects: t.effects,
          effectIdempotencyKeys: t.effectIdempotencyKeys,
        })),
        events: events.map((e) => ({ seq: e.seq, type: e.type, payload: e.payload })),
        transcript,
        nodes,
      });
    } catch (error) {
      logger.error('[J10RunsRoute] GET /:runId/trace error', { error: error instanceof Error ? error.message : String(error) });
      return res.status(500).json({ error: 'Erreur lors de la lecture de la trace', code: 'TRACE_READ_FAILED' });
    }
  });

  /**
   * POST /api/j10/runs/:runId/cancel (US-J10-06)
   * Annulation propre : transition `running→cancelled` (tout statut non terminal
   * autorisé par le contrat → `cancelled`, `finishedAt` renseigné), event
   * `run:cancelled`, trace conservée ; le job re-claimé est acquitté sans reprise
   * et les effets non exécutés sont stoppés au prochain checkpoint du worker.
   * - 200 `{ runId, status: 'cancelled', cancelledAt }`
   * - 400 INVALID_PARAMS / 403 RUN_FORBIDDEN / 404 RUN_NOT_FOUND / 409 RUN_ALREADY_TERMINAL
   */
  router.post('/:runId/cancel', requireAuth, rateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const { runId, run } = loaded;
      const currentStatus = run.status as WorkflowRunStatus;
      if (isWorkflowRunTerminalStatus(currentStatus)) {
        return res.status(409).json({ error: `Run déjà terminal (${currentStatus})`, code: 'RUN_ALREADY_TERMINAL' });
      }
      const now = new Date();
      // Fix course cancel/worker (QA E2E 2026-12-11 : 500 RUN_CANCEL_FAILED sur appendRunEvent
      // au même seq) : la TRANSITION atomique d'abord (findOneAndUpdate conditionnel sur le
      // statut — la transition est l'acte faisant autorité), l'event run:cancelled ensuite,
      // best-effort avec un retry sur le seq rechargé.
      let transitioned: Awaited<ReturnType<typeof store.transitionRun>>;
      try {
        transitioned = await store.transitionRun(runId, currentStatus, 'cancelled', { finishedAt: now }, now);
      } catch (error) {
        // Course avec le worker : si le run est déjà passé à cancelled, c'est un succès ;
        // si un autre statut terminal a gagné la course, 409 propre.
        const reloaded = await store.findRun(runId);
        if (reloaded && reloaded.status === 'cancelled') {
          return res.status(200).json({ runId, status: 'cancelled', cancelledAt: (reloaded.finishedAt ?? now).toISOString() });
        }
        if (reloaded && isWorkflowRunTerminalStatus(reloaded.status as WorkflowRunStatus)) {
          return res.status(409).json({ error: `Run déjà terminal (${reloaded.status})`, code: 'RUN_ALREADY_TERMINAL' });
        }
        throw error;
      }
      let eventAppended = false;
      for (let attempt = 0; attempt < 2 && !eventAppended; attempt += 1) {
        const current = attempt === 0 ? transitioned : await store.findRun(runId);
        if (!current) break;
        try {
          await store.appendRunEvent(
            { runId, workflowId: run.workflowId.toHexString(), seq: current.seq },
            { type: 'run:cancelled', payload: { message: 'annulation demandée par le propriétaire du run' } },
          );
          eventAppended = true;
        } catch {
          // Le seq a encore avancé entre-temps (event worker concurrent) → on retente avec le seq rechargé.
        }
      }
      if (!eventAppended) {
        logger.warn('[J10RunsRoute] event run:cancelled non persisté (course seq) — le run est bien cancelled', { runId });
      }
      return res.status(200).json({ runId, status: 'cancelled', cancelledAt: (transitioned.finishedAt ?? now).toISOString() });
    } catch (error) {
      logger.error('[J10RunsRoute] POST /:runId/cancel error', { error: error instanceof Error ? error.message : String(error) });
      return res.status(500).json({ error: "Erreur lors de l'annulation du run", code: 'RUN_CANCEL_FAILED' });
    }
  });

  /**
   * POST /api/j10/runs/:runId/replay (US-J10-06)
   * Nouveau run depuis la trace du run source (`planReplayFromTrace` ; les effets
   * déjà persistés dans la trace source sont sautés par le worker — jamais de
   * ré-exécution d'effet externe).
   * US-EZIM-G2-02 : run autonome (releaseId non null) → le nouveau run porte le
   * MÊME releaseId et s'exécute depuis le snapshot de cette release figée (jamais
   * le brouillon courant). Release indisponible → 409 RELEASE_NOT_FOUND.
   * Run interactif (releaseId null) → comportement US-J10-06 inchangé (trace + draftSnapshot).
   * - 201 `{ runId (nouveau), replayOf, releaseId, status: 'queued', plan: { skipped, execute } }`
   * - 200 `{ runId, replayOf, releaseId, status, replayed: true }` (idempotent)
   * - 400 INVALID_PARAMS / 403 RUN_FORBIDDEN / 404 RUN_NOT_FOUND
   * - 409 RUN_NOT_TERMINAL si le run source n'est pas terminal
   * - 409 RELEASE_NOT_FOUND si le run autonome référence une release supprimée
   * - 422 WEB_FETCH_NOT_ALLOWED si la trace source contient des effets `web_fetch`
   *   et que l'allowlist résolue pour le run replayé est vide
   */
  router.post('/:runId/replay', requireAuth, rateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const { runId, run } = loaded;
      // toObject() : budget et champs imbriqués en objets purs (le contrat Zod est strict).
      const source = toRunContract(run.toObject() as unknown as Parameters<typeof toRunContract>[0]);
      if (!isWorkflowRunTerminalStatus(source.status)) {
        return res
          .status(409)
          .json({ error: `Le replay exige un run terminal (statut actuel: ${source.status})`, code: 'RUN_NOT_TERMINAL' });
      }

      const sourceTrace = await store.listTrace(runId);
      const sourceJob = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(runId) });
      const sourcePayload = (sourceJob?.payload ?? {}) as Record<string, unknown>;
      const runConfigAllowlist = Array.isArray(sourcePayload.allowedHosts)
        ? sourcePayload.allowedHosts.filter((h): h is string => typeof h === 'string')
        : [];
      const release = source.releaseId ? await store.findRelease(source.releaseId) : null;
      // US-EZIM-G2-02 : run autonome (releaseId non null) → la release figée doit
      // être disponible. Jamais de repli silencieux sur le brouillon.
      if (source.releaseId !== null && !release) {
        return res.status(409).json({
          error: `Release ${source.releaseId} introuvable — impossible de rejouer à l'identique depuis la release figée`,
          code: 'RELEASE_NOT_FOUND',
        });
      }
      const allowedHosts = resolveRunAllowedHosts(
        release ? release.snapshot.networkPolicy.webFetchAllowlist : null,
        runConfigAllowlist,
        source.releaseId !== null,
      );

      const sourceEffects = sourceTrace.flatMap((entry) => entry.effects as AgentTurnEffect[]);
      const hasWebFetchEffects = sourceEffects.some((effect) => effect.kind === 'run_tool' && effect.toolCall.name === 'web_fetch');
      if (hasWebFetchEffects && allowedHosts.length === 0) {
        return res.status(422).json({
          error:
            "Replay refusé : la trace source contient des effets web_fetch et aucune allowlist n'est configurée pour le run (422 WEB_FETCH_NOT_ALLOWED)",
          code: 'WEB_FETCH_NOT_ALLOWED',
        });
      }

      const newRunId = new mongoose.Types.ObjectId().toHexString();
      const plan = planReplayFromTrace({
        runId: newRunId,
        trace: sourceTrace.map((entry) => ({ seq: entry.seq, type: entry.event as never })),
        persistedIdempotencyKeys: sourceTrace.flatMap((entry) =>
          (entry.effects as AgentTurnEffect[]).map((effect) => runEffectIdempotencyKey(newRunId, entry.seq, effectKeyOf(effect))),
        ),
        effectKeysForEvent: (event) => {
          const entry = sourceTrace.find((t) => t.seq === event.seq);
          return entry ? (entry.effects as AgentTurnEffect[]).map((effect) => effectKeyOf(effect)) : [event.type];
        },
      });

      const resolution = await store.createRunAtomically(
        {
          runId: newRunId,
          workflowId: source.workflowId,
          ownerUserId: source.ownerUserId,
          origin: source.origin,
          mode: source.mode,
          executionLocus: source.executionLocus,
          idempotencyKey: `replay:${runId}:${randomUUID()}`,
          budget: source.budget,
          releaseId: source.releaseId,
          draftRevision: source.draftRevision,
          triggerKey: source.triggerKey,
          // US-EZIM-G2-02 : run autonome (releaseId) → le worker résout le snapshot
          // de la release via releaseId, JAMAIS le draftSnapshot. Run interactif
          // (releaseId null) → comportement US-J10-21 (C4) inchangé.
          ...(source.releaseId === null && source.draftSnapshot !== undefined ? { draftSnapshot: source.draftSnapshot } : {}),
          ...(source.releaseId === null && source.draftSnapshotHash !== undefined ? { draftSnapshotHash: source.draftSnapshotHash } : {}),
        },
        { jobPayload: { replayOf: runId, allowedHosts } },
      );
      if (resolution.kind === 'replayed') {
        return res.status(200).json({
          runId: resolution.run.runId,
          replayOf: runId,
          releaseId: resolution.run.releaseId,
          status: resolution.run.status,
          replayed: true,
        });
      }
      return res.status(201).json({
        runId: newRunId,
        replayOf: runId,
        releaseId: source.releaseId,
        status: resolution.run.status,
        replayed: false,
        plan: { skipped: plan.skipped.length, execute: plan.execute.length },
        ...(source.releaseId === null && source.draftSnapshotHash !== undefined ? { draftSnapshotHash: source.draftSnapshotHash } : {}),
      });
    } catch (error) {
      logger.error('[J10RunsRoute] POST /:runId/replay error', { error: error instanceof Error ? error.message : String(error) });
      return res.status(500).json({ error: 'Erreur lors du replay du run', code: 'RUN_REPLAY_FAILED' });
    }
  });

  /**
   * POST /api/j10/runs/:runId/human-input (US-J10-10)
   * Décision humaine d'un run en `waiting_human`, typée par `toolCallId`
   * (contrat `AgentHumanInput` US-J10-13, validé par `AgentHumanInputSchema`).
   * US-EZIM-G2-03 : `stepId?` additif — si fourni, doit correspondre à une attente
   * `run:waiting_human` en cours (409 `STEP_NOT_WAITING_HUMAN` sinon).
   * - body strict `{ decision: 'approve'|'reject', toolCallId?, stepId?, input? }` → 422 si invalide
   * - 200 `{ runId, status: 'running', seq, replayed: false }` : event `run:human_input`
   *   persisté (payload whitelisté : decision + toolCallId + stepId, JAMAIS le texte libre),
   *   transition `waiting_human→running`, job de reprise re-dispatché au worker ;
   * - 200 `{ replayed: true, seq }` (idempotent) si une décision existe déjà pour ce `toolCallId` ;
   * - 409 `RUN_NOT_WAITING_HUMAN` si le run n'est pas en `waiting_human` ;
   * - 409 `STEP_NOT_WAITING_HUMAN` si stepId ne correspond à aucune attente en cours ;
   * - 400 INVALID_PARAMS / 401 sans token / 403 RUN_FORBIDDEN / 404 RUN_NOT_FOUND.
   */
  router.post('/:runId/human-input', requireAuth, rateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const { runId, run } = loaded;

      const bodyResult = AgentHumanInputSchema.safeParse(req.body ?? {});
      if (!bodyResult.success) {
        return res.status(422).json({
          error: 'Corps de requête invalide',
          code: 'INVALID_BODY',
          details: bodyResult.error.issues,
        });
      }
      const input = bodyResult.data;

      // Idempotence par toolCallId (US-J10-13 : un résultat par tool call) —
      // AVANT le check de statut : une décision déjà persistée pour ce toolCallId
      // est rejouée telle quelle même si le run a déjà repris (requête rejouée).
      if (input.toolCallId !== undefined) {
        // Requête sur clés sûres uniquement (runId + type) ; la valeur user
        // `toolCallId` (déjà validée 24-hex|UUID par le schéma) est comparée en
        // JS — jamais injectée dans l'objet de requête Mongo (alerte CodeQL).
        const candidates = await WorkflowRunEvent.find({
          runId: new mongoose.Types.ObjectId(runId),
          type: 'run:human_input',
        })
          .sort({ seq: -1 })
          .lean();
        const existing = candidates.find((event) => {
          const payload = (event.payload ?? {}) as Record<string, unknown>;
          return payload.toolCallId === input.toolCallId;
        });
        if (existing) {
          return res.status(200).json({ runId, status: run.status, seq: existing.seq, replayed: true });
        }
      }

      const currentStatus = run.status as WorkflowRunStatus;
      if (currentStatus !== 'waiting_human') {
        return res
          .status(409)
          .json({ error: `Le run n'est pas en attente humaine (statut actuel: ${currentStatus})`, code: 'RUN_NOT_WAITING_HUMAN' });
      }

      // US-EZIM-G2-03 : si stepId fourni, vérifier qu'il correspond à une attente
      // `run:waiting_human` en cours (409 sinon — jamais de décision orpheline).
      // Helper CodeQL-safe : requête sur clés sûres uniquement, comparaison en JS.
      if (input.stepId !== undefined) {
        const waitingEvents = await findRunEventsByCorrelation(runId, 'run:waiting_human', (event) => event.stepId === input.stepId);
        const alreadyResolved = await findHumanInputByCorrelation(runId, { stepId: input.stepId });
        if (waitingEvents.length === 0 || alreadyResolved) {
          return res.status(409).json({
            error: `stepId '${input.stepId}' ne correspond à aucune attente humaine en cours`,
            code: 'STEP_NOT_WAITING_HUMAN',
          });
        }
      }

      const now = new Date();
      // Event persisté : stepId en top-level (schéma event), payload whitelisté
      // (decision + toolCallId) — le texte libre `input` ne part QUE dans le
      // payload du job re-dispatché (serveur).
      const event = await store.appendRunEvent(
        { runId, workflowId: run.workflowId.toHexString(), seq: run.seq },
        {
          type: 'run:human_input',
          stepId: input.stepId,
          payload: {
            decision: input.decision,
            ...(input.toolCallId !== undefined ? { toolCallId: input.toolCallId } : {}),
            message: `décision humaine reçue: ${input.decision}`,
          },
        },
      );

      // Unblock : waiting_human → running (transition autorisée par le contrat),
      // puis re-dispatch au worker via un job de reprise (clés uniques distinctes).
      try {
        await store.transitionRun(runId, 'waiting_human', 'running', undefined, now);
      } catch (error) {
        // Course avec le worker : si le run n'est plus en waiting_human, 409.
        const reloaded = await store.findRun(runId);
        if (reloaded && reloaded.status !== 'waiting_human') {
          return res.status(409).json({
            error: `Le run n'est plus en attente humaine (statut actuel: ${reloaded.status})`,
            code: 'RUN_NOT_WAITING_HUMAN',
          });
        }
        throw error;
      }
      // US-J10-21 : le job de reprise conserve l'allowlist web_fetch du run
      // (lue depuis le job source) — sinon la reprise perdrait la config run.
      const sourceJob = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(runId) });
      const sourceAllowlist = Array.isArray((sourceJob?.payload as Record<string, unknown> | undefined)?.allowedHosts)
        ? ((sourceJob!.payload as Record<string, unknown>).allowedHosts as unknown[]).filter((h): h is string => typeof h === 'string')
        : [];
      await store.enqueueRunFollowUpJob(runId, run.workflowId.toHexString(), `human-input-${event.seq}`, {
        ...(sourceAllowlist.length > 0 ? { allowedHosts: sourceAllowlist } : {}),
        humanInput: {
          decision: input.decision,
          ...(input.toolCallId !== undefined ? { toolCallId: input.toolCallId } : {}),
          ...(input.stepId !== undefined ? { stepId: input.stepId } : {}),
          ...(input.input !== undefined ? { input: input.input } : {}),
        },
      });

      return res.status(200).json({ runId, status: 'running', seq: event.seq, replayed: false });
    } catch (error) {
      logger.error('[J10RunsRoute] POST /:runId/human-input error', { error: error instanceof Error ? error.message : String(error) });
      return res.status(500).json({ error: "Erreur lors de l'enregistrement de la décision humaine", code: 'HUMAN_INPUT_FAILED' });
    }
  });

  return router;
}

export default createJ10RunsRouter({ workspace: getDefaultRunWorkspace() });
