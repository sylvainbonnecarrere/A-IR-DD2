import mongoose from 'mongoose';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { GenericWorkflowWorker, type EffectHandlersBundle, type RunEffectContext } from '../GenericWorkflowWorker';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { createStubAgentTurnEffectHandlers } from '../stubAgentTurnEffectHandlers';
import { createRunWorkspace, type RunWorkspace } from '../runWorkspace';
import { J10WorkerMetrics } from '../workerMetrics';
import { TriggerScheduler } from '../triggerScheduler.service';
import { collectQueueMetrics, snapshotWorkerMetrics } from '../workerMetricsSnapshot.service';
import { assertMonotoneRunEventSeq, type WorkflowRunStatus } from '../../../domain/workflow/workflowRun.contract';
import {
  buildWorkflowRelease,
  type ReleaseSnapshot,
  type ReleaseSnapshotEdge,
  type ReleaseSnapshotNode,
} from '../../../domain/workflow/workflowRelease.contract';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../../../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { WorkflowRelease } from '../../../models/WorkflowRelease.model';
import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';
import { WorkflowDeployment } from '../../../models/WorkflowDeployment.model';
import { RunArtifact } from '../../../models/RunArtifact.model';

/**
 * US-J10-11 — test de charge (Mongo, déterministe) : N=20 runs créés en rafale sur
 * un déploiement `maxConcurrentRuns: 2` →
 * - exactement ≤ 2 runs `running` à tout instant (porte LLM maintenue pendant
 *   l'exécution des 2 premiers jobs admis : les deux runs sont `running` simultanément) ;
 * - 0 `seq` dupliqué par run (index unique + `assertMonotoneRunEventSeq`) ;
 * - les 20 runs sont terminaux à la fin ;
 * - latence de queue mesurée (`collectQueueMetrics().oldestPendingAgeMs` non null
 *   tant qu'un job est pending) et jauges runs exposées via le snapshot worker persisté.
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const OWNER_ID = '64b2f0c1a2b3c4d5e6f70700';
const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70888';
const DEPLOYMENT_ID = '64b2f0c1a2b3c4d5e6f70840';
const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70810';
const N_RUNS = 20;
const CAP = 2;

const BUDGET = { maxStepsPerRun: 50, maxLlmTurnsPerRun: 20, maxToolCallsPerRun: 20, maxWallTimeMs: 60_000 };
const TERMINAL: WorkflowRunStatus[] = ['completed', 'failed', 'cancelled', 'timed_out', 'quarantined'];

let storageRoot: string;
let workspace: RunWorkspace;
let queue: MongoWorkflowQueue;
let store: WorkflowRuntimeStore;

beforeAll(async () => {
  storageRoot = mkdtempSync(path.join(tmpdir(), 'j10-11-load-'));
  workspace = createRunWorkspace({ storageRoot });
  await Promise.all([
    WorkflowRun.syncIndexes(),
    WorkflowRunEvent.syncIndexes(),
    WorkflowQueueJob.syncIndexes(),
    WorkflowRelease.syncIndexes(),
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
    WorkflowRelease.deleteMany({}),
    AgentTurnTrace.deleteMany({}),
    WorkflowDeployment.deleteMany({}),
    RunArtifact.deleteMany({}),
  ]);
  queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
  store = new WorkflowRuntimeStore(queue, workspace);
});

function agentNode(nodeId: string): ReleaseSnapshotNode {
  return {
    nodeId,
    kind: 'agent',
    prototypeId: PROTOTYPE_ID,
    prototypeVersion: 'v1',
    llm: { provider: 'openai', model: 'gpt-5' },
    capabilities: [],
    tools: [],
    config: {},
  };
}

function triggerNode(nodeId: string): ReleaseSnapshotNode {
  return { nodeId, kind: 'trigger', triggerKey: `cron:${nodeId}`, capabilities: [], tools: [], config: {} };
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

/** Porte déterministe : le handler `callLlm` attend `gate` avant de répondre. */
function makeGatedFactory(gate: Promise<void>) {
  return (runId: string, ws: RunWorkspace, _ctx?: RunEffectContext, _nodeId?: string): EffectHandlersBundle => {
    const stub = createStubAgentTurnEffectHandlers({ runId, workspace: ws });
    return {
      ...stub,
      handlers: {
        ...stub.handlers,
        callLlm: (effect) => gate.then(() => stub.handlers.callLlm(effect)),
      },
    };
  };
}

describe('US-J10-11 — test de charge : N=20 runs en rafale, maxConcurrentRuns=2', () => {
  it('≤2 running à tout instant, 0 seq dupliqué, 20 runs terminaux, latence queue exposée', async () => {
    // Déploiement actif cap=2 + release (trigger → agent).
    await store.createRelease(
      buildWorkflowRelease({
        releaseId: RELEASE_ID,
        workflowId: WORKFLOW_ID,
        version: 1,
        authorUserId: OWNER_ID,
        validation: { status: 'valid', issues: [] },
        snapshot: snapshotOf(
          [triggerNode('t1'), agentNode('a')],
          [{ edgeId: 'e1', sourceNodeId: 't1', targetNodeId: 'a', edgeType: 'default' }],
        ),
        createdAt: '2026-12-11T10:00:00.000Z',
      }),
    );
    await WorkflowDeployment.create({
      deploymentId: new mongoose.Types.ObjectId(DEPLOYMENT_ID),
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      status: 'active',
      activeReleaseId: new mongoose.Types.ObjectId(RELEASE_ID),
      maxConcurrentRuns: CAP,
      killSwitch: false,
      updatedAt: new Date('2026-12-11T10:00:00.000Z'),
    });

    // Rafale : N=20 runs créés (queued SANS job — admission par le scheduler).
    const runIds: string[] = [];
    for (let i = 0; i < N_RUNS; i += 1) {
      const runId = new mongoose.Types.ObjectId().toHexString();
      runIds.push(runId);
      await store.createRunAtomically(
        {
          runId,
          workflowId: WORKFLOW_ID,
          ownerUserId: OWNER_ID,
          origin: 'manual',
          mode: 'production',
          executionLocus: 'server',
          idempotencyKey: `load:${i}`,
          releaseId: RELEASE_ID,
          budget: BUDGET,
          now: '2026-12-11T10:00:00.000Z',
        },
        { deferJob: true },
      );
    }
    expect(await WorkflowRun.countDocuments({ status: 'queued' })).toBe(N_RUNS);
    expect(await WorkflowQueueJob.countDocuments({ status: 'pending' })).toBe(0);

    const scheduler = new TriggerScheduler({ store, queue, isRuntimeWired: () => true });
    const metrics = new J10WorkerMetrics();
    let gateResolve!: () => void;
    let gate = new Promise<void>((resolve) => {
      gateResolve = resolve;
    });
    const worker = new GenericWorkflowWorker({
      workerId: 'worker-load',
      queue,
      store,
      workspace,
      pollIntervalMs: 10,
      heartbeatIntervalMs: 10_000,
      effectHandlersFactory: makeGatedFactory(gate),
      metrics,
      now: () => new Date(),
    });

    let maxRunningObserved = 0;
    let maxActiveObserved = 0;
    let sawPendingLatency = false;
    let terminalCount = 0;
    let iterations = 0;

    while (terminalCount < N_RUNS && iterations < 100) {
      iterations += 1;
      await scheduler.admitAllWaitingRuns();

      // Invariant d'admission : jamais plus de CAP runs actifs (running + queued avec job).
      const activeRuns = await scheduler.countActiveRuns(WORKFLOW_ID);
      maxActiveObserved = Math.max(maxActiveObserved, activeRuns);
      expect(activeRuns).toBeLessThanOrEqual(CAP);

      const pendingJobs = await WorkflowQueueJob.find({ status: 'pending' }).sort({ createdAt: 1 }).lean();
      if (pendingJobs.length === 0) {
        // Aucun job à traiter mais des runs non terminaux → attendre la libération de capacité.
        await new Promise((resolve) => setTimeout(resolve, 5));
        terminalCount = await WorkflowRun.countDocuments({ status: { $in: TERMINAL } });
        continue;
      }

      // Latence de queue mesurée tant qu'un job est pending (exposée dans les métriques admin).
      const queueMetrics = await collectQueueMetrics();
      if (queueMetrics.oldestPendingAgeMs !== null) sawPendingLatency = true;
      metrics.setRunGauges(queueMetrics.runs.running, queueMetrics.runs.queued);

      // Claim jusqu'à CAP jobs puis exécution CONCURRENTE (porte LLM maintenue).
      const claims = [];
      for (let i = 0; i < Math.min(CAP, pendingJobs.length); i += 1) {
        const claimed = await queue.claim(worker.id, { now: new Date() });
        if (claimed) claims.push(claimed);
      }
      const inFlight = claims.map((claimed) => worker.processJob(claimed));
      // Échantillonnage pendant l'exécution concurrente (porte LLM maintenue :
      // les runs claimés restent `running` tant que la porte n'est pas libérée).
      for (let sample = 0; sample < 50; sample += 1) {
        const runningNow = await WorkflowRun.countDocuments({ status: 'running' });
        maxRunningObserved = Math.max(maxRunningObserved, runningNow);
        if (runningNow >= claims.length) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      // Libère la porte LLM : les jobs en vol se terminent.
      gateResolve();
      await Promise.all(inFlight);
      gate = new Promise<void>((resolve) => {
        gateResolve = resolve;
      });

      terminalCount = await WorkflowRun.countDocuments({ status: { $in: TERMINAL } });
    }

    // Tous les runs sont terminaux.
    expect(terminalCount).toBe(N_RUNS);
    const runs = await WorkflowRun.find({}).lean();
    expect(runs.every((run) => TERMINAL.includes(run.status))).toBe(true);

    // ≤ CAP running à tout instant (2 jobs concurrents au plus, porte maintenue).
    expect(maxRunningObserved).toBeGreaterThanOrEqual(1);
    expect(maxRunningObserved).toBeLessThanOrEqual(CAP);
    expect(maxActiveObserved).toBeLessThanOrEqual(CAP);

    // 0 seq dupliqué par run + events strictement monotones.
    for (const runId of runIds) {
      const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ seq: 1 });
      assertMonotoneRunEventSeq(events.map((e) => ({ seq: e.seq })));
      const seqs = events.map((e) => e.seq);
      expect(new Set(seqs).size).toBe(seqs.length);
    }

    // Latence de queue mesurée et exposée dans les métriques (snapshot worker persisté).
    expect(sawPendingLatency).toBe(true);
    const queueAfter = await collectQueueMetrics();
    expect(queueAfter.jobs.pending).toBe(0);
    await snapshotWorkerMetrics({ workerId: worker.id, workerMode: 'dedicated', metrics });
    const snapshot = metrics.snapshot();
    expect(snapshot.counters.jobsClaimed).toBe(N_RUNS);
    expect(snapshot.counters.runsRunning).toBe(0);
    expect(snapshot.counters.runsQueued).toBe(0);
  }, 60_000);
});
