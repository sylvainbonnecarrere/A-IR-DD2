import mongoose from 'mongoose';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { GenericWorkflowWorker, type EffectHandlersBundle, type RunEffectContext } from '../GenericWorkflowWorker';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { createStubAgentTurnEffectHandlers, type StubEffectHandlers } from '../stubAgentTurnEffectHandlers';
import { createRunWorkspace, type RunWorkspace } from '../runWorkspace';
import { RunEventTailer, mapRunEventToRuntimeEvent } from '../runEventTailer.service';
import { J10WorkerMetrics } from '../workerMetrics';
import { TriggerScheduler } from '../triggerScheduler.service';
import { assertMonotoneRunEventSeq } from '../../../domain/workflow/workflowRun.contract';
import {
  buildWorkflowRelease,
  type ReleaseSnapshot,
  type ReleaseSnapshotEdge,
  type ReleaseSnapshotNode,
} from '../../../domain/workflow/workflowRelease.contract';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../../../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';
import { WorkflowDeployment } from '../../../models/WorkflowDeployment.model';
import { RunArtifact } from '../../../models/RunArtifact.model';
import type { RuntimeEventEnvelope } from '../../../domain/execution/runtimeEvent.contract';
import type { AgentTurnEffectHandlers } from '../../../domain/agentTurn/agentTurnStateMachine';

/**
 * US-J10-17 — Résilience / concurrence du worker J10, tests Mongo :
 * - tailer `WorkflowRunEvent` → relais socket `runtime:event` (ordre, dédup,
 *   mapping, aucune émission sans émetteur, arrêt propre) ;
 * - isolation d'erreur par run prouvée en fan-out (nœud qui throw en parallèle) ;
 * - concurrence bornée (`maxConcurrentRuns` : admission + aucun seq dupliqué) ;
 * - single-epoch : deux workers sur la même queue, un seul claim les jobs ;
 * - métriques minimales en mémoire.
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const OWNER_ID = '64b2f0c1a2b3c4d5e6f70700';
const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70888';
const DEPLOYMENT_ID = '64b2f0c1a2b3c4d5e6f70840';

const BUDGET = { maxStepsPerRun: 50, maxLlmTurnsPerRun: 20, maxToolCallsPerRun: 20, maxWallTimeMs: 60_000 };

let storageRoot: string;
let workspace: RunWorkspace;
let queue: MongoWorkflowQueue;
let store: WorkflowRuntimeStore;

beforeAll(async () => {
  storageRoot = mkdtempSync(path.join(tmpdir(), 'j10-17-workspace-'));
  workspace = createRunWorkspace({ storageRoot });
  await Promise.all([
    WorkflowRun.syncIndexes(),
    WorkflowRunEvent.syncIndexes(),
    WorkflowQueueJob.syncIndexes(),
    AgentTurnTrace.syncIndexes(),
    WorkflowDeployment.syncIndexes(),
    RunArtifact.syncIndexes(),
  ]);
});

afterAll(async () => {
  rmSync(storageRoot, { recursive: true, force: true });
});

beforeEach(async () => {
  await Promise.all([
    WorkflowRun.deleteMany({}),
    WorkflowRunEvent.deleteMany({}),
    WorkflowQueueJob.deleteMany({}),
    AgentTurnTrace.deleteMany({}),
    WorkflowDeployment.deleteMany({}),
    RunArtifact.deleteMany({}),
  ]);
  queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
  store = new WorkflowRuntimeStore(queue, workspace);
});

function newRunId(): string {
  return new mongoose.Types.ObjectId().toHexString();
}

async function createRun(runId: string, idempotencyKey: string, options: { deferJob?: boolean; releaseId?: string } = {}) {
  return store.createRunAtomically(
    {
      runId,
      workflowId: WORKFLOW_ID,
      ownerUserId: OWNER_ID,
      origin: 'manual',
      mode: 'production',
      executionLocus: 'server',
      idempotencyKey,
      releaseId: options.releaseId ?? '64b2f0c1a2b3c4d5e6f70810',
      budget: BUDGET,
      now: '2026-12-10T10:00:00.000Z',
    },
    { deferJob: options.deferJob ?? false },
  );
}

async function appendEvent(runId: string, type: string, payload: Record<string, unknown> = {}, nodeId?: string): Promise<void> {
  const run = await store.findRun(runId);
  await store.appendRunEvent(
    { runId, workflowId: WORKFLOW_ID, seq: run?.seq ?? 0 },
    { type: type as never, ...(nodeId !== undefined ? { nodeId } : {}), payload },
  );
}

interface ReceivedEvent {
  workspaceId: string;
  event: RuntimeEventEnvelope;
}

function makeEmitter(sink: ReceivedEvent[], result = true) {
  return {
    emitRuntimeEvent: (workspaceId: string, event: unknown): boolean => {
      sink.push({ workspaceId, event: event as RuntimeEventEnvelope });
      return result;
    },
  };
}

// ---------------------------------------------------------------------------
// Tailer : relais socket des events J10
// ---------------------------------------------------------------------------

describe('US-J10-17 — tailer WorkflowRunEvent → relais socket runtime:event', () => {
  it('pollOnce relaye les nouveaux events par ordre croissant avec le mapping contrat (workspaceId=workflowId, seq, nodeId, stage)', async () => {
    const runId = newRunId();
    await createRun(runId, 'manual:tailer-1', { deferJob: true });
    await appendEvent(runId, 'run:started', { message: 'run démarré' });
    await appendEvent(runId, 'step:started', { message: "nœud 'a' démarré" }, 'node-a');
    await appendEvent(runId, 'step:failed', { message: 'échec', errorClass: 'protocol' }, 'node-a');

    const received: ReceivedEvent[] = [];
    const metrics = new J10WorkerMetrics();
    const tailer = new RunEventTailer({ emitter: makeEmitter(received), metrics, pollIntervalMs: 10 });

    const relayed = await tailer.pollOnce();
    // run:queued (création) + 3 events ajoutés = 4
    expect(relayed).toBe(4);
    expect(received).toHaveLength(4);

    const started = received.find((r) => r.event.payload.stage === 'run:started');
    expect(started).toBeDefined();
    expect(started!.workspaceId).toBe(WORKFLOW_ID);
    expect(started!.event.type).toBe('run:started');
    expect(started!.event.aggregateType).toBe('run');
    expect(started!.event.aggregateId).toBe(runId);
    expect(started!.event.correlationId).toBe(`j10:${runId}:${started!.event.payload.seq}`);

    const step = received.find((r) => r.event.payload.stage === 'step:started');
    expect(step).toBeDefined();
    expect(step!.event.type).toBe('run:progressed');
    expect(step!.event.payload.nodeId).toBe('node-a');
    expect(typeof step!.event.payload.seq).toBe('number');

    const failed = received.find((r) => r.event.payload.stage === 'step:failed');
    expect(failed!.event.payload.errorCode).toBe('protocol');

    // seq monotone croissant dans l'ordre de relais
    const seqs = received.map((r) => r.event.payload.seq as number);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);

    // Aucune fuite de chemin absolu dans l'enveloppe relayée
    const serialized = JSON.stringify(received);
    for (const marker of [storageRoot, '/home/', '/Users/', '/tmp/', 'C:\\']) {
      expect(serialized).not.toContain(marker);
    }

    expect(metrics.snapshot().counters.eventsRelayed).toBe(4);
  });

  it('relais idempotent : un second poll ne réémet rien (dédup runId+seq), relay() manuel doublé → false', async () => {
    const runId = newRunId();
    await createRun(runId, 'manual:tailer-2', { deferJob: true });
    await appendEvent(runId, 'run:started', { message: 'démarré' });

    const received: ReceivedEvent[] = [];
    const tailer = new RunEventTailer({ emitter: makeEmitter(received), metrics: new J10WorkerMetrics() });
    expect(await tailer.pollOnce()).toBe(2);
    expect(await tailer.pollOnce()).toBe(0);
    expect(received).toHaveLength(2);

    const event = await WorkflowRunEvent.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(tailer.relay(event!)).toBe(false); // déjà relayé
  });

  it("n'émet RIEN si aucun émetteur n'est câblé (wsManager absent) — poll compte skipped, jamais d'erreur", async () => {
    const runId = newRunId();
    await createRun(runId, 'manual:tailer-3', { deferJob: true });
    await appendEvent(runId, 'run:started', { message: 'démarré' });

    const metrics = new J10WorkerMetrics();
    const tailer = new RunEventTailer({ emitter: null, metrics });
    expect(await tailer.pollOnce()).toBe(0);
    const snapshot = metrics.snapshot();
    expect(snapshot.counters.eventsRelayed).toBe(0);
    expect(snapshot.counters.eventsRelaySkipped).toBe(2);
  });

  it('mapping : run:cancelled → run:stopped, run:timed_out → run:failed (contrat runtime)', () => {
    const base = {
      runId: new mongoose.Types.ObjectId(),
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      seq: 7,
      occurredAt: new Date('2026-12-10T10:00:00.000Z'),
      payload: {},
    };
    expect(mapRunEventToRuntimeEvent({ ...base, type: 'run:cancelled' }).type).toBe('run:stopped');
    expect(mapRunEventToRuntimeEvent({ ...base, type: 'run:timed_out' }).type).toBe('run:failed');
    expect(mapRunEventToRuntimeEvent({ ...base, type: 'run:completed' }).type).toBe('run:completed');
    expect(mapRunEventToRuntimeEvent({ ...base, type: 'tool:called' }).type).toBe('run:progressed');
    expect(mapRunEventToRuntimeEvent({ ...base, type: 'tool:called' }).payload.stage).toBe('tool:called');
  });

  it('start()/stop() propres : la boucle relaye les events arrivés après le démarrage, stop arrête la boucle', async () => {
    const runId = newRunId();
    await createRun(runId, 'manual:tailer-4', { deferJob: true });

    const received: ReceivedEvent[] = [];
    const tailer = new RunEventTailer({ emitter: makeEmitter(received), metrics: new J10WorkerMetrics(), pollIntervalMs: 10 });
    tailer.start();
    expect(tailer.isRunning).toBe(true);
    // L'initialisation du curseur saute l'historique (run:queued de la création).
    await appendEvent(runId, 'run:started', { message: 'après start' });
    await new Promise((resolve) => setTimeout(resolve, 80));
    await tailer.stop();
    expect(tailer.isRunning).toBe(false);
    expect(received.some((r) => r.event.payload.stage === 'run:started')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Isolation d'erreur par run prouvée en fan-out
// ---------------------------------------------------------------------------

function agentNode(nodeId: string, extra: Partial<ReleaseSnapshotNode> = {}): ReleaseSnapshotNode {
  return {
    nodeId,
    kind: 'agent',
    prototypeId: PROTOTYPE_ID,
    prototypeVersion: 'v1',
    llm: { provider: 'openai', model: 'gpt-5' },
    capabilities: [],
    tools: [],
    config: {},
    ...extra,
  };
}

function triggerNode(nodeId: string): ReleaseSnapshotNode {
  return { nodeId, kind: 'trigger', triggerKey: `cron:${nodeId}`, capabilities: [], tools: [], config: {} };
}

function edge(edgeId: string, sourceNodeId: string, targetNodeId: string): ReleaseSnapshotEdge {
  return { edgeId, sourceNodeId, targetNodeId, edgeType: 'default' };
}

function snapshotOf(nodes: ReleaseSnapshotNode[], edges: ReleaseSnapshotEdge[]): ReleaseSnapshot {
  return {
    nodes,
    edges,
    capabilities: [],
    networkPolicy: { mode: 'none', webFetchAllowlist: [] },
    timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
    budgets: BUDGET,
    secretRefs: [],
  };
}

async function persistRelease(snapshot: ReleaseSnapshot, releaseId: string): Promise<void> {
  await store.createRelease(
    buildWorkflowRelease({
      releaseId,
      workflowId: WORKFLOW_ID,
      version: 1,
      authorUserId: OWNER_ID,
      validation: { status: 'valid', issues: [] },
      snapshot,
      createdAt: '2026-12-10T10:00:00.000Z',
    }),
  );
}

async function persistDeployment(releaseId: string, maxConcurrentRuns: number): Promise<void> {
  await WorkflowDeployment.create({
    deploymentId: new mongoose.Types.ObjectId(DEPLOYMENT_ID),
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    status: 'active',
    activeReleaseId: new mongoose.Types.ObjectId(releaseId),
    maxConcurrentRuns,
    killSwitch: false,
    updatedAt: new Date('2026-12-10T10:00:00.000Z'),
  });
}

function makeWorker(factory: (runId: string, ws: RunWorkspace, ctx?: RunEffectContext, nodeId?: string) => EffectHandlersBundle) {
  return new GenericWorkflowWorker({
    workerId: 'worker-j10-17',
    queue,
    store,
    workspace,
    pollIntervalMs: 10,
    heartbeatIntervalMs: 10_000,
    effectHandlersFactory: factory,
    metrics: new J10WorkerMetrics(),
    now: () => new Date(),
  });
}

async function runWorkerOnce(worker: GenericWorkflowWorker, runId?: string): Promise<void> {
  const claimed = await queue.claim(worker.id, { now: new Date() });
  expect(claimed).not.toBeNull();
  if (runId) expect(claimed!.job.runId.toHexString()).toBe(runId);
  await worker.processJob(claimed!);
}

async function stepEvents(runId: string) {
  const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ seq: 1 });
  assertMonotoneRunEventSeq(events.map((e) => ({ seq: e.seq })));
  const seqs = events.map((e) => e.seq);
  expect(new Set(seqs).size).toBe(seqs.length); // aucun seq dupliqué
  return {
    started: events.filter((e) => e.type === 'step:started').map((e) => e.nodeId),
    completed: events.filter((e) => e.type === 'step:completed').map((e) => e.nodeId),
    failed: events.filter((e) => e.type === 'step:failed').map((e) => e.nodeId),
  };
}

describe('US-J10-17 — isolation d’erreur par run en fan-out (2 nœuds parallèles, un throw)', () => {
  it('nœud qui throw en parallèle (fail-fast) : l’autre termine, run failed, seq sans doublon, worker vivant (traite un run suivant)', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70820';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b'), agentNode('c')],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b'), edge('e3', 'a', 'c')],
      ),
      releaseId,
    );
    await persistDeployment(releaseId, 2);

    const runId = newRunId();
    await createRun(runId, 'manual:iso-1', { releaseId });
    // La fabrique THROW à la création du bundle du nœud b (pire cas : throw hors state machine).
    const factory = (runId: string, ws: RunWorkspace, _ctx?: RunEffectContext, nodeId?: string): EffectHandlersBundle => {
      if (nodeId === 'b') throw new Error('boom fabrique nœud b');
      const stub: StubEffectHandlers = createStubAgentTurnEffectHandlers({ runId, workspace: ws, finalText: `[stub ${nodeId}]` });
      return stub;
    };
    const worker = makeWorker(factory);
    await runWorkerOnce(worker, runId);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('failed');
    const steps = await stepEvents(runId);
    expect(steps.failed).toEqual(['b']);
    expect(steps.completed).toEqual(['a', 'c']);
    const job = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(job?.status).toBe('failed');

    // La boucle worker est indemne : elle traite un run suivant.
    const runId2 = newRunId();
    await createRun(runId2, 'manual:iso-2', { releaseId });
    const worker2 = makeWorker((rid, ws) => createStubAgentTurnEffectHandlers({ runId: rid, workspace: ws }));
    await runWorkerOnce(worker2, runId2);
    const run2 = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId2) }).lean();
    expect(run2?.status).toBe('completed');
  });

  it('stratégie continue en fan-out : nœud en échec isolé, l’autre nœud termine, run completed', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70821';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b', { onFailure: 'continue' }), agentNode('c')],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b'), edge('e3', 'a', 'c')],
      ),
      releaseId,
    );
    await persistDeployment(releaseId, 2);

    const runId = newRunId();
    await createRun(runId, 'manual:iso-3', { releaseId });
    const factory = (runId: string, ws: RunWorkspace, _ctx?: RunEffectContext, nodeId?: string): EffectHandlersBundle => {
      const stub: StubEffectHandlers = createStubAgentTurnEffectHandlers({ runId, workspace: ws });
      if (nodeId === 'b') {
        const handlers: AgentTurnEffectHandlers = {
          ...stub.handlers,
          callLlm: () => {
            throw new Error('échec forcé b');
          },
        };
        return { ...stub, handlers };
      }
      return stub;
    };
    await runWorkerOnce(makeWorker(factory), runId);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');
    const steps = await stepEvents(runId);
    expect(steps.failed).toEqual(['b']);
    expect(steps.completed).toEqual(['a', 'c']);
  });
});

// ---------------------------------------------------------------------------
// Concurrence bornée : admission maxConcurrentRuns
// ---------------------------------------------------------------------------

describe('US-J10-17 — concurrence bornée (admission des runs queued sans job)', () => {
  it('maxConcurrentRuns=2 : 2 runs running → aucun run en attente admis ; 1 terminé → 1 admis (job unique)', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70822';
    await persistRelease(snapshotOf([triggerNode('t1'), agentNode('a')], [edge('e1', 't1', 'a')]), releaseId);
    await persistDeployment(releaseId, 2);

    const runIds = [newRunId(), newRunId(), newRunId()];
    for (let i = 0; i < 3; i += 1) {
      await createRun(runIds[i], `manual:conc-${i}`, { deferJob: true });
    }
    // 2 runs passent running (ils consomment la capacité).
    for (const id of runIds.slice(0, 2)) {
      await store.transitionRun(id, 'queued', 'running', { startedAt: new Date() }, new Date());
    }

    const scheduler = new TriggerScheduler({ store, queue, isRuntimeWired: () => true });
    await scheduler.admitAllWaitingRuns();
    expect(await WorkflowQueueJob.countDocuments({ status: 'pending' })).toBe(0);

    // Un run running termine → une capacité se libère → 1 run en attente admis.
    await store.transitionRun(runIds[0], 'running', 'completed', { finishedAt: new Date() }, new Date());
    await scheduler.admitAllWaitingRuns();
    const pendingJobs = await WorkflowQueueJob.find({ status: 'pending' }).lean();
    expect(pendingJobs).toHaveLength(1);
    expect(pendingJobs[0].runId.toHexString()).toBe(runIds[2]);

    // Aucun seq dupliqué dans les events des 3 runs.
    const events = await WorkflowRunEvent.find({}).sort({ seq: 1 });
    for (const runId of runIds) {
      const runEvents = events.filter((e) => e.runId.toHexString() === runId);
      const seqs = runEvents.map((e) => e.seq);
      expect(new Set(seqs).size).toBe(seqs.length);
    }
  });
});

// ---------------------------------------------------------------------------
// Single-epoch : deux workers sur la même queue, un seul claim les jobs
// ---------------------------------------------------------------------------

describe('US-J10-17 — single-epoch (lease atomique : deux workers, un seul claim)', () => {
  it('deux workers claiment en parallèle le même job : exactement un gagnant ; settle par non-détenteur refusé ; lease expiré → reprise par l’autre', async () => {
    const runId = newRunId();
    await createRun(runId, 'manual:epoch-1', { deferJob: true });
    await store.enqueueRunJob(runId, WORKFLOW_ID, 'manual:epoch-1', {});

    const queueA = new MongoWorkflowQueue({ leaseDurationMs: 30_000 });
    const queueB = new MongoWorkflowQueue({ leaseDurationMs: 30_000 });
    const now = new Date('2026-12-10T10:00:00.000Z');

    // Course de claim : un seul des deux workers obtient le job.
    const [claimA, claimB] = await Promise.all([queueA.claim('worker-A', { now }), queueB.claim('worker-B', { now })]);
    const winners = [claimA, claimB].filter((c) => c !== null);
    expect(winners).toHaveLength(1);
    const winner = winners[0]!;
    const loser = claimA === null ? 'worker-A' : 'worker-B';
    expect(winner.job.lockedBy).not.toBe(loser);

    // Le perdant ne peut ni acquitter ni heartbeater le job de l'autre.
    expect(await queueB.complete(winner.job.jobId, loser, { now })).toBe(false);
    expect(await queueB.heartbeat(winner.job.jobId, loser, { now })).toBe(false);
    // Le détenteur peut heartbeater.
    expect(await queueA.heartbeat(winner.job.jobId, winner.job.lockedBy!, { now })).toBe(true);

    // Lease non expiré : l'autre worker ne peut pas re-claim.
    const early = new Date(now.getTime() + 10_000);
    const otherQueue = winner.job.lockedBy === 'worker-A' ? queueB : queueA;
    const otherId = winner.job.lockedBy === 'worker-A' ? 'worker-B' : 'worker-A';
    expect(await otherQueue.claim(otherId, { now: early })).toBeNull();

    // Lease expiré : l'autre worker reprend le job (reprise après crash).
    const afterExpiry = new Date(now.getTime() + 31_000);
    const reclaimed = await otherQueue.claim(otherId, { now: afterExpiry });
    expect(reclaimed).not.toBeNull();
    expect(reclaimed!.job.jobId).toBe(winner.job.jobId);
    expect(reclaimed!.job.lockedBy).toBe(otherId);
  });
});

// ---------------------------------------------------------------------------
// Métriques minimales
// ---------------------------------------------------------------------------

describe('US-J10-17 — métriques minimales en mémoire', () => {
  it('processJob d’un run completed incrémente claims/completed ; snapshot exposé', async () => {
    const metrics = new J10WorkerMetrics();
    const runId = newRunId();
    await createRun(runId, 'manual:metrics-1');
    const worker = new GenericWorkflowWorker({
      workerId: 'worker-metrics',
      queue,
      store,
      workspace,
      pollIntervalMs: 10,
      effectHandlersFactory: (rid, ws) => createStubAgentTurnEffectHandlers({ runId: rid, workspace: ws }),
      metrics,
      now: () => new Date(),
    });
    await runWorkerOnce(worker, runId);
    const snapshot = metrics.snapshot();
    expect(snapshot.counters.jobsClaimed).toBe(1);
    expect(snapshot.counters.jobsCompleted).toBe(1);
    expect(snapshot.counters.jobsFailed).toBe(0);
    expect(snapshot.perMinute.jobsCompleted).toBe(1);
  });
});
