import mongoose from 'mongoose';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { GenericWorkflowWorker, type EffectHandlersBundle, type RunEffectContext } from '../GenericWorkflowWorker';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { createStubAgentTurnEffectHandlers, type StubEffectHandlers } from '../stubAgentTurnEffectHandlers';
import { createRunWorkspace, type RunWorkspace } from '../runWorkspace';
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
import type { AgentTurnEffectHandlers } from '../../../domain/agentTurn/agentTurnStateMachine';

/**
 * US-J10-16 — Sémantique d'exécution du graphe, tests Mongo (worker J10) :
 * - graphe linéaire 3 nœuds : ordre topologique + chaînage d'artefacts (hash vérifié) ;
 * - branche conditionnelle vraie / fausse ;
 * - fan-out / join (parallèle borné par maxConcurrentRuns du déploiement) ;
 * - échec isolé par nœud + run (fail-fast / continue / retry borné) ;
 * - cycle → 422 GRAPH_CYCLE à la publication (test route + builder).
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const OWNER_ID = '64b2f0c1a2b3c4d5e6f70700';
const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70888';

const BUDGET = { maxStepsPerRun: 50, maxLlmTurnsPerRun: 20, maxToolCallsPerRun: 20, maxWallTimeMs: 60_000 };

let storageRoot: string;
let workspace: RunWorkspace;
let queue: MongoWorkflowQueue;
let store: WorkflowRuntimeStore;

beforeAll(async () => {
  storageRoot = mkdtempSync(path.join(tmpdir(), 'j10-16-workspace-'));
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

function edge(edgeId: string, sourceNodeId: string, targetNodeId: string, extra: Partial<ReleaseSnapshotEdge> = {}): ReleaseSnapshotEdge {
  return { edgeId, sourceNodeId, targetNodeId, edgeType: 'default', ...extra };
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
  const release = buildWorkflowRelease({
    releaseId,
    workflowId: WORKFLOW_ID,
    version: 1,
    authorUserId: OWNER_ID,
    validation: { status: 'valid', issues: [] },
    snapshot,
    createdAt: '2026-12-10T10:00:00.000Z',
  });
  await store.createRelease(release);
}

async function createProductionRun(runId: string, releaseId: string, idempotencyKey: string) {
  return store.createRunAtomically({
    runId,
    workflowId: WORKFLOW_ID,
    ownerUserId: OWNER_ID,
    origin: 'manual',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey,
    releaseId,
    budget: BUDGET,
    now: '2026-12-10T10:00:00.000Z',
  });
}

/** Fabrique de stubs par nœud : finalText personnalisé + nœuds en échec forcée. */
function makeFactory(options: { texts?: Record<string, string>; failingNodes?: Set<string>; failTimes?: Map<string, number> }) {
  const attempts = new Map<string, number>();
  const factory = (runId: string, ws: RunWorkspace, _ctx?: RunEffectContext, nodeId?: string): EffectHandlersBundle => {
    const stub: StubEffectHandlers = createStubAgentTurnEffectHandlers({
      runId,
      workspace: ws,
      finalText: (nodeId && options.texts?.[nodeId]) ?? '[j10-stub] ok',
    });
    if (nodeId && (options.failingNodes?.has(nodeId) ?? false)) {
      const handlers: AgentTurnEffectHandlers = {
        ...stub.handlers,
        // US-J10-21 (C3) : comme les vrais handlers, le handler dépose
        // l'événement résultat dans `stub.events` (plus de fabrication côté worker).
        callLlm: () => {
          const count = (attempts.get(nodeId) ?? 0) + 1;
          attempts.set(nodeId, count);
          const allowed = options.failTimes?.get(nodeId) ?? Number.POSITIVE_INFINITY;
          if (count <= allowed) throw new Error(`échec forcé du nœud ${nodeId} (tentative ${count})`);
          const result = { kind: 'final' as const, text: `recouvré après ${count} tentatives` };
          stub.events.push({ type: 'llm_result', result });
          return result;
        },
      };
      return { ...stub, handlers, knownTools: stub.knownTools };
    }
    return stub;
  };
  return { factory, attempts };
}

async function runWorkerOnce(worker: GenericWorkflowWorker): Promise<void> {
  const claimed = await queue.claim(worker.id, { now: new Date() });
  expect(claimed).not.toBeNull();
  await worker.processJob(claimed!);
}

function makeWorker(factory: (runId: string, ws: RunWorkspace, ctx?: RunEffectContext, nodeId?: string) => EffectHandlersBundle) {
  return new GenericWorkflowWorker({
    workerId: 'worker-j10-16',
    queue,
    store,
    workspace,
    pollIntervalMs: 10,
    heartbeatIntervalMs: 10_000,
    effectHandlersFactory: factory,
    now: () => new Date(),
  });
}

async function stepEventNodeIds(runId: string): Promise<{ started: string[]; completed: string[]; failed: string[] }> {
  const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ seq: 1 });
  assertMonotoneRunEventSeq(events.map((e) => ({ seq: e.seq })));
  return {
    started: events.filter((e) => e.type === 'step:started').map((e) => e.nodeId as string),
    completed: events.filter((e) => e.type === 'step:completed').map((e) => e.nodeId as string),
    failed: events.filter((e) => e.type === 'step:failed').map((e) => e.nodeId as string),
  };
}

describe('US-J10-16 — Exécution multi-nœuds du graphe (worker J10, Mongo)', () => {
  it('graphe linéaire 3 nœuds : ordre topologique déterministe + chaînage d’artefacts (hash vérifié)', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70810';
    const runId = '64b2f0c1a2b3c4d5e6f70830';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b'), agentNode('c')],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b'), edge('e3', 'b', 'c')],
      ),
      releaseId,
    );
    await createProductionRun(runId, releaseId, 'manual:linear-1');
    const { factory } = makeFactory({ texts: { a: 'résultat A', b: 'résultat B', c: 'résultat C' } });
    await runWorkerOnce(makeWorker(factory));

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');

    const steps = await stepEventNodeIds(runId);
    expect(steps.started).toEqual(['a', 'b', 'c']);
    expect(steps.completed).toEqual(['a', 'b', 'c']);
    expect(steps.failed).toEqual([]);

    // Chaînage : chaque nœud a produit son artefact de sortie hashé.
    const artifacts = await workspace.listArtifacts(runId);
    const paths = artifacts.map((a) => a.relativePath).sort();
    expect(paths).toEqual(['output/nodes/a/result.json', 'output/nodes/b/result.json', 'output/nodes/c/result.json']);

    // Le output de b référence l’artefact de a (hash vérifié à la lecture).
    const bOutput = await workspace.readArtifact(runId, 'output/nodes/b/result.json');
    const bParsed = JSON.parse(bOutput.data.toString('utf-8')) as { data?: { inputs?: { relativePath: string; sha256: string }[] } };
    const inputPaths = (bParsed.data?.inputs ?? []).map((i) => i.relativePath);
    expect(inputPaths).toContain('output/nodes/a/result.json');
    // Hash vérifié : readArtifact lève si le sha256 ne correspond pas — ici il passe,
    // et le sha256 persisté correspond bien au contenu lu.
    expect(bOutput.metadata.sha256).toMatch(/^[a-f\d]{64}$/);
    const aArtifact = artifacts.find((a) => a.relativePath === 'output/nodes/a/result.json');
    expect(aArtifact?.sha256).toBe(bParsed.data?.inputs?.find((i) => i.relativePath === 'output/nodes/a/result.json')?.sha256);
  });

  it('branche conditionnelle : vraie → nœud exécuté, fausse → nœud sauté', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70811';
    const runId = '64b2f0c1a2b3c4d5e6f70831';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b'), agentNode('c')],
        [
          edge('e1', 't1', 'a'),
          edge('e2', 'a', 'b', { condition: { field: 'data.answer', op: 'contains', value: 'GO' } }),
          edge('e3', 'a', 'c', { condition: { field: 'data.answer', op: 'contains', value: 'STOP' } }),
        ],
      ),
      releaseId,
    );
    await createProductionRun(runId, releaseId, 'manual:cond-1');
    const { factory } = makeFactory({ texts: { a: 'GO ahead', b: 'branche vraie', c: 'branche fausse' } });
    await runWorkerOnce(makeWorker(factory));

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');
    const steps = await stepEventNodeIds(runId);
    expect(steps.started).toEqual(['a', 'b']);
    expect(steps.started).not.toContain('c');

    const artifacts = await workspace.listArtifacts(runId);
    const paths = artifacts.map((a) => a.relativePath);
    expect(paths).toContain('output/nodes/b/result.json');
    expect(paths).not.toContain('output/nodes/c/result.json');
  });

  it('fan-out / join : b et c en parallèle (maxConcurrentRuns=2), d attend les deux', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70812';
    const runId = '64b2f0c1a2b3c4d5e6f70832';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b'), agentNode('c'), agentNode('d')],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b'), edge('e3', 'a', 'c'), edge('e4', 'b', 'd'), edge('e5', 'c', 'd')],
      ),
      releaseId,
    );
    await WorkflowDeployment.create({
      deploymentId: new mongoose.Types.ObjectId('64b2f0c1a2b3c4d5e6f70840'),
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      status: 'active',
      activeReleaseId: new mongoose.Types.ObjectId(releaseId),
      maxConcurrentRuns: 2,
      killSwitch: false,
      updatedAt: new Date('2026-12-10T10:00:00.000Z'),
    });
    await createProductionRun(runId, releaseId, 'manual:fanout-1');
    const { factory } = makeFactory({});
    await runWorkerOnce(makeWorker(factory));

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');

    const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ seq: 1 });
    const seqOf = (type: string, nodeId: string) => events.find((e) => e.type === type && e.nodeId === nodeId)?.seq ?? -1;
    // Join : d démarre APRÈS la fin de b et de c.
    expect(seqOf('step:started', 'd')).toBeGreaterThan(seqOf('step:completed', 'b'));
    expect(seqOf('step:started', 'd')).toBeGreaterThan(seqOf('step:completed', 'c'));
    // Fan-out : b et c sont tous deux exécutés.
    expect(seqOf('step:completed', 'b')).toBeGreaterThan(0);
    expect(seqOf('step:completed', 'c')).toBeGreaterThan(0);
  });

  it('échec isolé par nœud + run : fail-fast (défaut) → run failed, errorClass précis, boucle worker indemne', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70813';
    const runId = '64b2f0c1a2b3c4d5e6f70833';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b'), agentNode('c')],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b'), edge('e3', 'b', 'c')],
      ),
      releaseId,
    );
    await createProductionRun(runId, releaseId, 'manual:failfast-1');
    const { factory } = makeFactory({ failingNodes: new Set(['b']) });
    const worker = makeWorker(factory);
    await runWorkerOnce(worker);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('failed');
    const steps = await stepEventNodeIds(runId);
    expect(steps.failed).toEqual(['b']);
    expect(steps.started).not.toContain('c');
    const failedEvent = await WorkflowRunEvent.findOne({ runId: new mongoose.Types.ObjectId(runId), type: 'run:failed' }).lean();
    expect(failedEvent?.payload?.errorClass).toBe('protocol');
    // Le job est fail (pas completed) — la boucle worker a continué (processJob n'a pas throwé).
    const job = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(job?.status).toBe('failed');
    expect(job?.errorClass).toBe('protocol');
  });

  it('stratégie continue : nœud en échec isolé, run terminé, aval sauté', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70814';
    const runId = '64b2f0c1a2b3c4d5e6f70834';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b', { onFailure: 'continue' }), agentNode('c')],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b'), edge('e3', 'b', 'c')],
      ),
      releaseId,
    );
    await createProductionRun(runId, releaseId, 'manual:continue-1');
    const { factory } = makeFactory({ failingNodes: new Set(['b']) });
    await runWorkerOnce(makeWorker(factory));

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');
    const steps = await stepEventNodeIds(runId);
    expect(steps.failed).toEqual(['b']);
    expect(steps.started).not.toContain('c');
  });

  it('stratégie retry bornée : 2 échecs puis succès → run completed (3 tentatives)', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70815';
    const runId = '64b2f0c1a2b3c4d5e6f70835';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b', { onFailure: 'retry', maxRetries: 2 }), agentNode('c')],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b'), edge('e3', 'b', 'c')],
      ),
      releaseId,
    );
    await createProductionRun(runId, releaseId, 'manual:retry-1');
    const { factory, attempts } = makeFactory({ failingNodes: new Set(['b']), failTimes: new Map([['b', 2]]) });
    await runWorkerOnce(makeWorker(factory));

    expect(attempts.get('b')).toBe(3);
    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');
    const steps = await stepEventNodeIds(runId);
    expect(steps.completed).toEqual(['a', 'b', 'c']);
  });

  it('retry borné épuisé → fail-fast : run failed après maxRetries tentatives', async () => {
    const releaseId = '64b2f0c1a2b3c4d5e6f70816';
    const runId = '64b2f0c1a2b3c4d5e6f70836';
    await persistRelease(
      snapshotOf(
        [triggerNode('t1'), agentNode('a'), agentNode('b', { onFailure: 'retry', maxRetries: 1 })],
        [edge('e1', 't1', 'a'), edge('e2', 'a', 'b')],
      ),
      releaseId,
    );
    await createProductionRun(runId, releaseId, 'manual:retry-ko-1');
    const { factory, attempts } = makeFactory({ failingNodes: new Set(['b']) });
    await runWorkerOnce(makeWorker(factory));

    expect(attempts.get('b')).toBe(2); // 1 tentative initiale + 1 retry
    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('failed');
  });
});
