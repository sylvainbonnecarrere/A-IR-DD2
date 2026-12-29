import mongoose, { type ClientSession } from 'mongoose';
import { WorkflowRun, toRunContract, type IWorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowRunEvent, type IWorkflowRunEvent } from '../../models/WorkflowRunEvent.model';
import { WorkflowRelease, type IWorkflowRelease } from '../../models/WorkflowRelease.model';
import { WorkflowDeployment, type IWorkflowDeployment } from '../../models/WorkflowDeployment.model';
import {
  WorkflowDeploymentAudit,
  type IWorkflowDeploymentAudit,
  type WorkflowDeploymentAuditAction,
} from '../../models/WorkflowDeploymentAudit.model';
import { AgentTurnTrace, type IAgentTurnTrace } from '../../models/AgentTurnTrace.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { WorkflowEdge } from '../../models/WorkflowEdge.model';
import { MongoWorkflowQueue } from './MongoWorkflowQueue.service';
import type { RunWorkspace } from './runWorkspace';
import { DURABLE_RUN_WRITE_CONCERN } from '../runtime/durableRunWriteConcern';
import {
  assertWorkflowRunTransition,
  buildWorkflowRunEvent,
  resolveRunCreation,
  RUN_EVENT_ERROR_CLASS_VALUES,
  RUN_EVENT_SENSITIVE_VALUE_PATTERNS,
  sanitizeRuntimeSystemMessage,
  type BuildWorkflowRunInput,
  type RunCreationResolution,
  type RunEventErrorClass,
  type WorkflowRun as WorkflowRunContract,
  type WorkflowRunEvent as WorkflowRunEventContract,
  type WorkflowRunStatus,
} from '../../domain/workflow/workflowRun.contract';
import { logger } from '../logger';
import type {
  ReleaseEdgeCondition,
  ReleaseSnapshotEdge,
  ReleaseSnapshotNode,
  WorkflowRelease as WorkflowReleaseContract,
} from '../../domain/workflow/workflowRelease.contract';
import type { WorkflowDeployment as WorkflowDeploymentContract } from '../../domain/workflow/workflowDeployment.contract';
import type { AgentTurnTraceEntry, AgentTurnMachine } from '../../domain/agentTurn/agentTurnStateMachine';

/**
 * Store de persistance J10-RUNTIME (US-J10-03, Phase 2) : toutes les écritures
 * passent par les modèles Mongoose qui re-valident les contrats Zod du domaine
 * (hash de release re-vérifié, scan des valeurs sensibles des events, etc.).
 *
 * - `createRunAtomically` : création idempotente du run (`resolveRunCreation`
 *   + index unique `(workflowId, idempotencyKey)` + rattrapage de la course par
 *   erreur de doublon 11000) puis enqueue atomique du job de queue ;
 * - `appendRunEvent` : append-only des events avec `seq` strictement monotone
 *   (lecture du run + insert + avance conditionnelle du `seq` en
 *   `findOneAndUpdate({ seq: attendu })`) ;
 * - `transitionRun` : transition de statut du run gardée par la state machine du
 *   contrat (`assertWorkflowRunTransition`).
 */

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

type RunEventInput = Parameters<typeof buildWorkflowRunEvent>[1];

/**
 * US-J10-29 (insight-39) : construit l'input de fallback d'un event interne invalide,
 * ou `null` si le rejet doit être PROPAGÉ (vrai secret détecté par pattern, ou rien à
 * corriger). Ne maquille JAMAIS un vrai secret : seules l'enum errorClass et les faux
 * positifs d'entropie/troncature des messages système sont corrigés.
 */
function fallbackInternalRunEventInput(input: RunEventInput): RunEventInput | null {
  const payload: Record<string, unknown> = { ...(input.payload ?? {}) };
  let changed = false;

  if (typeof payload.errorClass === 'string' && !RUN_EVENT_ERROR_CLASS_VALUES.includes(payload.errorClass as RunEventErrorClass)) {
    payload.errorClass = 'unknown';
    changed = true;
  }

  for (const key of ['message', 'reason'] as const) {
    const value = payload[key];
    if (typeof value !== 'string') continue;
    // Vrai secret (pattern) -> rejet préservé, pas de fallback.
    if (RUN_EVENT_SENSITIVE_VALUE_PATTERNS.some((pattern) => pattern.test(value))) return null;
    const { message } = sanitizeRuntimeSystemMessage(value);
    if (message !== value) {
      payload[key] = message;
      changed = true;
    }
  }

  return changed ? { ...input, payload } : null;
}

export class WorkflowRuntimeStore {
  constructor(
    private readonly queue: MongoWorkflowQueue = new MongoWorkflowQueue(),
    private readonly workspace?: RunWorkspace,
  ) {}

  async createRelease(release: WorkflowReleaseContract, session?: ClientSession | null): Promise<IWorkflowRelease> {
    return WorkflowRelease.fromContract(release).save(session ? { session } : undefined);
  }

  async findRelease(releaseId: string): Promise<IWorkflowRelease | null> {
    return WorkflowRelease.findOne({ releaseId: new mongoose.Types.ObjectId(releaseId) });
  }

  async createDeployment(deployment: WorkflowDeploymentContract): Promise<IWorkflowDeployment> {
    return WorkflowDeployment.fromContract(deployment).save();
  }

  async findDeployment(workflowId: string): Promise<IWorkflowDeployment | null> {
    return WorkflowDeployment.findOne({ workflowId: new mongoose.Types.ObjectId(workflowId) });
  }

  async saveDeployment(deployment: WorkflowDeploymentContract, session?: ClientSession | null): Promise<IWorkflowDeployment> {
    const existing = session
      ? await WorkflowDeployment.findOne({ workflowId: new mongoose.Types.ObjectId(deployment.workflowId) }).session(session)
      : await this.findDeployment(deployment.workflowId);
    const doc = existing ?? WorkflowDeployment.fromContract(deployment);
    if (existing) {
      existing.status = deployment.status;
      existing.activeReleaseId = deployment.activeReleaseId ? new mongoose.Types.ObjectId(deployment.activeReleaseId) : null;
      existing.maxConcurrentRuns = deployment.maxConcurrentRuns;
      existing.killSwitch = deployment.killSwitch;
      // US-J10-E01 : la couche cycle de vie est persistée (additive — un
      // `undefined` ne l'efface jamais, les anciens documents restent lisibles).
      if (deployment.lifecycleState !== undefined) existing.lifecycleState = deployment.lifecycleState;
      existing.updatedAt = new Date(deployment.updatedAt);
      if (deployment.lastError !== undefined) existing.lastError = deployment.lastError;
    }
    return doc.save(session ? { session } : undefined);
  }

  /**
   * US-J10-07 : append-only du journal d'audit d'un déploiement (activation,
   * swap `active→active`, kill switch on, clear tracé avec raison).
   */
  async appendDeploymentAudit(
    entry: {
      /** Null pour `run_deleted` hors déploiement actif (US-J10-23). */
      deploymentId?: string | null;
      workflowId: string;
      action: WorkflowDeploymentAuditAction;
      fromReleaseId?: string | null;
      toReleaseId?: string | null;
      reason?: string;
      authorUserId: string;
      occurredAt?: Date;
    },
    session?: ClientSession | null,
  ): Promise<IWorkflowDeploymentAudit> {
    const doc = await WorkflowDeploymentAudit.create(
      [
        {
          auditId: new mongoose.Types.ObjectId(),
          deploymentId: entry.deploymentId ? new mongoose.Types.ObjectId(entry.deploymentId) : null,
          workflowId: new mongoose.Types.ObjectId(entry.workflowId),
          action: entry.action,
          fromReleaseId: entry.fromReleaseId ? new mongoose.Types.ObjectId(entry.fromReleaseId) : null,
          toReleaseId: entry.toReleaseId ? new mongoose.Types.ObjectId(entry.toReleaseId) : null,
          ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
          authorUserId: new mongoose.Types.ObjectId(entry.authorUserId),
          occurredAt: entry.occurredAt ?? new Date(),
        },
      ],
      session ? { session } : undefined,
    );
    return doc[0];
  }

  async listDeploymentAudit(workflowId: string, limit?: number): Promise<IWorkflowDeploymentAudit[]> {
    const query = WorkflowDeploymentAudit.find({ workflowId: new mongoose.Types.ObjectId(workflowId) }).sort({ occurredAt: -1 });
    // US-J10-25 : `limit` borné côté route de lecture dédiée (`/deployments/audit`) ;
    // les appels sans limit (GET /deployments) conservent le comportement historique.
    return limit && limit > 0 ? query.limit(limit) : query;
  }

  async findRun(runId: string): Promise<IWorkflowRun | null> {
    return WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) });
  }

  async findRunByIdempotencyKey(workflowId: string, idempotencyKey: string): Promise<IWorkflowRun | null> {
    return WorkflowRun.findOne({
      workflowId: new mongoose.Types.ObjectId(workflowId),
      idempotencyKey,
    });
  }

  /**
   * Création atomique idempotente d'un run + enqueue du job : si un run existe
   * déjà pour `(workflowId, idempotencyKey)`, il est rejoué tel quel (jamais de
   * second run, jamais de second job).
   * US-J10-06 : `options.jobPayload` (ex. `{ allowedHosts, replayOf }`) est porté
   * par le job de queue — c'est la config run lue par le worker (allowlist
   * web_fetch, run source d'un replay).
   */
  async createRunAtomically(
    request: BuildWorkflowRunInput,
    options?: { jobPayload?: Record<string, unknown>; deferJob?: boolean },
  ): Promise<RunCreationResolution & { jobEnqueued: boolean }> {
    const existing = await this.findRunByIdempotencyKey(request.workflowId, request.idempotencyKey);
    const resolution = resolveRunCreation(existing ? toRunContract(existing) : null, request);
    if (resolution.kind === 'replayed') {
      const job = await this.queue.findByIdempotencyKey(request.idempotencyKey);
      return { ...resolution, jobEnqueued: job !== null };
    }
    let run: IWorkflowRun;
    try {
      run = await WorkflowRun.fromContract(resolution.run).save();
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const concurrent = await this.findRunByIdempotencyKey(request.workflowId, request.idempotencyKey);
      if (!concurrent) throw error;
      const concurrentResolution = resolveRunCreation(toRunContract(concurrent), request);
      const job = await this.queue.findByIdempotencyKey(request.idempotencyKey);
      return { ...concurrentResolution, jobEnqueued: job !== null };
    }
    // US-J10-04 : le RunWorkspace isole est cree a la creation du run (API ou worker).
    await this.workspace?.ensureRunDir(run.runId.toHexString());
    await this.appendRunEvent(resolution.run, {
      type: 'run:queued',
      payload: { message: `run en file (origine ${resolution.run.origin})` },
    });
    // US-J10-08 : `deferJob` (concurrence bornée) — le run reste `queued` SANS
    // job de queue tant qu'aucune capacité n'est libérée ; l'admission se fait
    // par `enqueueRunJob` (idempotent, index unique `idempotencyKey`).
    if (options?.deferJob === true) {
      return { kind: 'created', run: { ...resolution.run, seq: 1 }, jobEnqueued: false };
    }
    await this.enqueueRunJob(run.runId.toHexString(), run.workflowId.toHexString(), run.idempotencyKey, options?.jobPayload ?? {});
    return { kind: 'created', run: { ...resolution.run, seq: 1 }, jobEnqueued: true };
  }

  /**
   * US-J10-08 : enqueue (idempotent) du job d'un run encore en attente —
   * utilisé par l'admission de concurrence bornée quand une capacité se libère.
   * Un double appel retourne le job existant (jamais de second job).
   */
  async enqueueRunJob(
    runId: string,
    workflowId: string,
    idempotencyKey: string,
    jobPayload: Record<string, unknown> = {},
  ): Promise<boolean> {
    try {
      const result = await this.queue.enqueue({
        jobId: `job-${runId}`,
        runId,
        workflowId,
        idempotencyKey,
        payload: jobPayload,
      });
      return result.kind === 'enqueued';
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      return false;
    }
  }

  /**
   * US-J10-10 : enqueue d'un job de REPRISE pour un run dont le job initial est
   * déjà acquitté (ex. unblock d'un run `waiting_human` après décision humaine) —
   * `jobId` et `idempotencyKey` sont distincts du job initial (index unique :
   * jamais de second job avec la même clé). Le payload porte la décision humaine
   * complète (texte libre inclus) : serveur uniquement, jamais exposé au front.
   */
  async enqueueRunFollowUpJob(
    runId: string,
    workflowId: string,
    followUpKey: string,
    jobPayload: Record<string, unknown> = {},
  ): Promise<boolean> {
    try {
      const result = await this.queue.enqueue({
        jobId: `job-${runId}-${followUpKey}`,
        runId,
        workflowId,
        idempotencyKey: `followup:${runId}:${followUpKey}`,
        payload: jobPayload,
      });
      return result.kind === 'enqueued';
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      return false;
    }
  }

  /**
   * Append d'un event de run avec `seq` strictement monotone : l'event est
   * construit par le contrat (`buildWorkflowRunEvent`), persisté (index unique
   * `(runId, seq)`), puis le `seq` du run est avancé CONDITIONNELLEMENT
   * (`findOneAndUpdate({ runId, seq: ancien })`) — deux appends concurrents ne
   * peuvent pas produire le même `seq`.
   */
  async appendRunEvent(
    run: Pick<WorkflowRunContract, 'runId' | 'workflowId' | 'seq'>,
    input: Parameters<typeof buildWorkflowRunEvent>[1],
  ): Promise<IWorkflowRunEvent> {
    let event: WorkflowRunEventContract;
    try {
      event = buildWorkflowRunEvent(run, input);
    } catch (error) {
      // US-J10-29 (insight-39) : GARDE-FOU — un event INTERNE ne doit JAMAIS bloquer
      // la transition du run. Fallback VALIDÉ avant persistance : errorClass hors enum
      // -> 'unknown', message système à entropie (faux positif) -> masqué/tronqué.
      // Un VRAI secret (pattern) n'est JAMAIS maquillé ici : le rejet est préservé
      // (non-régression US-J10-14). Log structuré, jamais de run bloqué en `running`.
      const fallback = fallbackInternalRunEventInput(input);
      if (fallback === null) {
        throw error;
      }
      logger.warn('[J10 store] appendRunEvent — event interne invalide, fallback validé', {
        runId: run.runId,
        type: input.type,
        error: error instanceof Error ? error.message : String(error),
      });
      event = buildWorkflowRunEvent(run, fallback);
    }
    const doc = await WorkflowRunEvent.fromContract(event).save();
    const advanced = await WorkflowRun.findOneAndUpdate(
      { runId: new mongoose.Types.ObjectId(run.runId), seq: run.seq },
      { $set: { seq: event.seq, updatedAt: new Date() } },
      { returnDocument: 'after', writeConcern: DURABLE_RUN_WRITE_CONCERN },
    );
    if (!advanced) {
      throw new Error(`Concurrent run event append for run ${run.runId}: seq ${run.seq} already advanced`);
    }
    return doc;
  }

  /** Transition de statut du run, gardée par la state machine du contrat. */
  async transitionRun(
    runId: string,
    from: WorkflowRunStatus,
    to: WorkflowRunStatus,
    extra?: { startedAt?: Date; finishedAt?: Date },
    now: Date = new Date(),
  ): Promise<IWorkflowRun> {
    assertWorkflowRunTransition(from, to, runId);
    const updated = await WorkflowRun.findOneAndUpdate(
      { runId: new mongoose.Types.ObjectId(runId), status: from },
      {
        $set: {
          status: to,
          updatedAt: now,
          ...(extra?.startedAt !== undefined ? { startedAt: extra.startedAt } : {}),
          ...(extra?.finishedAt !== undefined ? { finishedAt: extra.finishedAt } : {}),
        },
      },
      { returnDocument: 'after', writeConcern: DURABLE_RUN_WRITE_CONCERN },
    );
    if (!updated) {
      throw new Error(`Run ${runId} is not in status '${from}' — transition to '${to}' refused`);
    }
    return updated;
  }

  /**
   * Suppression d'un run AVEC ses artefacts (US-J10-04, rétention décision
   * 2026-12-08) : job de queue, events, trace, document run, répertoire
   * `RunWorkspace` et métadonnées d'artefacts. Le répertoire est supprimé
   * uniquement sous `runs/<runId>/` (jamais hors préfixe).
   */
  async deleteRunCascade(runId: string): Promise<void> {
    const runObjectId = new mongoose.Types.ObjectId(runId);
    await WorkflowQueueJob.deleteMany({ runId: runObjectId });
    await WorkflowRunEvent.deleteMany({ runId: runObjectId });
    await AgentTurnTrace.deleteMany({ runId: runObjectId });
    await WorkflowRun.deleteOne({ runId: runObjectId });
    await this.workspace?.deleteRun(runId);
  }

  async listRunEvents(runId: string): Promise<IWorkflowRunEvent[]> {
    return WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ seq: 1 });
  }

  async listTrace(runId: string): Promise<IAgentTurnTrace[]> {
    return AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ seq: 1 });
  }

  /**
   * Persiste une entrée de trace `AgentTurnTraceEntry` (avec ses clés
   * d'idempotence d'effets et le checkpoint machine) — append-only, index
   * unique `(runId, seq)`. US-J10-16 : `nodeId` taggue l'entrée quand le run
   * est multi-nœuds (reprise par nœud après crash).
   */
  async appendTraceEntry(
    runId: string,
    entry: AgentTurnTraceEntry & { machineSnapshot: AgentTurnMachine },
    effectIdempotencyKeys: string[],
    nodeId?: string,
    effectStatus?: 'intended' | 'done',
    effectResults?: { effectKey: string; event: unknown }[],
  ): Promise<IAgentTurnTrace> {
    return AgentTurnTrace.create({
      traceId: `trace-${runId}-${entry.seq}`,
      runId: new mongoose.Types.ObjectId(runId),
      seq: entry.seq,
      event: entry.event,
      from: entry.from,
      to: entry.to,
      effects: entry.effects,
      effectIdempotencyKeys,
      machineSnapshot: entry.machineSnapshot,
      ...(nodeId !== undefined ? { nodeId } : {}),
      ...(effectStatus !== undefined ? { effectStatus } : {}),
      ...(effectResults !== undefined ? { effectResults } : {}),
      occurredAt: new Date(),
    });
  }

  /**
   * US-J10-21 (C3) : finalise une entrée de trace après exécution des effets —
   * passe `effectStatus` à 'done' et persiste les résultats (`effectResults`),
   * conditionnellement au statut 'intended' (une entrée déjà 'done' n'est jamais
   * réécrite : 0 double exécution d'effet à bord).
   */
  async finalizeTraceEntry(
    runId: string,
    seq: number,
    effectResults: { effectKey: string; event: unknown }[],
    nodeId?: string,
  ): Promise<IAgentTurnTrace | null> {
    return AgentTurnTrace.findOneAndUpdate(
      {
        runId: new mongoose.Types.ObjectId(runId),
        seq,
        ...(nodeId !== undefined ? { nodeId } : { nodeId: { $exists: false } }),
        effectStatus: 'intended',
      },
      { $set: { effectStatus: 'done', effectResults } },
      { returnDocument: 'after' },
    );
  }

  /**
   * US-J10-16 : graphe V2 brouillon d'un workflow (run interactif) sous forme de
   * contrat de snapshot (nœuds `kind` + arêtes + `condition`), consommé par
   * l'orchestrateur multi-nœuds. Retourne `null` si le workflow n'a aucun nœud V2.
   */
  async findDraftGraph(workflowId: string): Promise<{
    nodes: ReleaseSnapshotNode[];
    edges: ReleaseSnapshotEdge[];
  } | null> {
    const objectId = new mongoose.Types.ObjectId(workflowId);
    const [nodes, edges] = await Promise.all([
      WorkflowNodeV2.find({ workflowId: objectId }).sort({ createdAt: 1 }),
      WorkflowEdge.find({
        workflowId: objectId,
        sourceNodeId: { $type: 'objectId' },
        targetNodeId: { $type: 'objectId' },
      }).sort({ createdAt: 1 }),
    ]);
    if (nodes.length === 0) return null;
    const graphNodes: ReleaseSnapshotNode[] = nodes.map((node) => {
      const data = (node.nodeData ?? {}) as Record<string, unknown>;
      const config =
        data.config !== null && typeof data.config === 'object' && !Array.isArray(data.config)
          ? (data.config as Record<string, unknown>)
          : {};
      const kind =
        node.nodeType === 'agent' ? 'agent' : node.nodeType === 'trigger' ? 'trigger' : node.nodeType === 'event' ? 'event' : 'action';
      const snapshotNode: ReleaseSnapshotNode = {
        nodeId: node._id.toHexString(),
        kind,
        capabilities: [],
        tools: [],
        config,
      };
      if (data.onFailure !== undefined) (snapshotNode as Record<string, unknown>).onFailure = data.onFailure;
      if (data.maxRetries !== undefined) (snapshotNode as Record<string, unknown>).maxRetries = data.maxRetries;
      return snapshotNode;
    });
    const graphEdges: ReleaseSnapshotEdge[] = edges.map((edge) => ({
      edgeId: edge._id.toHexString(),
      sourceNodeId: edge.sourceNodeId!.toHexString(),
      targetNodeId: edge.targetNodeId!.toHexString(),
      edgeType: edge.edgeType ?? 'default',
      ...(edge.label !== undefined ? { label: edge.label } : {}),
      ...(edge.condition !== undefined && edge.condition !== null ? { condition: edge.condition as ReleaseEdgeCondition } : {}),
    }));
    return { nodes: graphNodes, edges: graphEdges };
  }
}

export type { WorkflowRunContract, WorkflowRunEventContract, AgentTurnMachine };
