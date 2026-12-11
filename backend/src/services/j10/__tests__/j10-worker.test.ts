import mongoose from 'mongoose';
import { GenericWorkflowWorker } from '../GenericWorkflowWorker';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { createStubAgentTurnEffectHandlers, effectKeyOf, type StubEffectHandlers } from '../stubAgentTurnEffectHandlers';
import { createAgentTurnStateMachine, dispatchAgentTurn } from '../../../domain/agentTurn/agentTurnStateMachine';
import { executeAgentTurnEffects } from '../../../domain/agentTurn/agentTurnStateMachine';
import { runEffectIdempotencyKey, assertMonotoneRunEventSeq } from '../../../domain/workflow/workflowRun.contract';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';
import { BUDGET, RUN_ID, WORKFLOW_ID } from './j10Persistence.fixtures';

const IDEMPOTENCY_KEY = 'cron:schedule-1:2026-12-08T10:00:00.000Z';

async function createRun(store: WorkflowRuntimeStore, idempotencyKey = IDEMPOTENCY_KEY) {
  return store.createRunAtomically({
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: '64b2f0c1a2b3c4d5e6f70700',
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey,
    triggerKey: 'schedule-1@2026-12-08T10:00:00.000Z',
    releaseId: '64b2f0c1a2b3c4d5e6f70810',
    budget: BUDGET,
    now: '2026-12-08T10:00:00.000Z',
  });
}

describe('US-J10-03 — worker générique (claim → exécute → trace seq → ack/fail)', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;
  let stub: StubEffectHandlers;

  beforeAll(async () => {
    await Promise.all([WorkflowRun.syncIndexes(), WorkflowQueueJob.syncIndexes(), AgentTurnTrace.syncIndexes()]);
  });

  beforeEach(() => {
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    stub = createStubAgentTurnEffectHandlers();
  });

  function makeWorker(nowRef: { now: Date }) {
    return new GenericWorkflowWorker({
      workerId: 'worker-test',
      queue,
      store,
      pollIntervalMs: 10,
      heartbeatIntervalMs: 10_000,
      effectHandlersFactory: () => stub,
      now: () => nowRef.now,
    });
  }

  it('crée le run + enqueue atomique idempotent (double création -> run rejoué, un seul job)', async () => {
    const first = await createRun(store);
    expect(first.kind).toBe('created');
    expect(first.jobEnqueued).toBe(true);
    const second = await createRun(store);
    expect(second.kind).toBe('replayed');
    expect(second.run.runId).toBe(RUN_ID);
    expect(await WorkflowQueueJob.countDocuments({ idempotencyKey: IDEMPOTENCY_KEY })).toBe(1);
    expect(await WorkflowRun.countDocuments({})).toBe(1);
  });

  it('traite un run de bout en bout : completed, trace seq monotone, events seq monotone, job completed', async () => {
    await createRun(store);
    const worker = makeWorker({ now: new Date() });
    const claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('completed');
    expect(run?.startedAt).toBeInstanceOf(Date);
    expect(run?.finishedAt).toBeInstanceOf(Date);

    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
      .sort({ seq: 1 })
      .lean();
    expect(trace.length).toBeGreaterThanOrEqual(2);
    expect(trace.map((entry) => entry.seq)).toEqual(trace.map((_, index) => index + 1));
    expect(trace[0].effectIdempotencyKeys).toEqual([runEffectIdempotencyKey(RUN_ID, 1, 'call_llm#1')]);

    const events = await store.listRunEvents(RUN_ID);
    expect(events.map((event) => event.type)).toEqual(['run:queued', 'run:started', 'run:completed']);
    assertMonotoneRunEventSeq(events);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3]);

    const job = await WorkflowQueueJob.findOne({ idempotencyKey: IDEMPOTENCY_KEY }).lean();
    expect(job?.status).toBe('completed');
    expect(stub.executedEffectKeys).toContain('call_llm#1');
  });

  it("échec d'effet -> run failed + job failed avec errorClass", async () => {
    await createRun(store, 'idem-fail');
    const failing = createStubAgentTurnEffectHandlers();
    failing.handlers = {
      ...failing.handlers,
      callLlm: () => {
        throw new Error('stub LLM indisponible');
      },
    };
    const worker = new GenericWorkflowWorker({
      workerId: 'worker-fail',
      queue,
      store,
      effectHandlersFactory: () => failing,
      now: () => new Date(),
    });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('failed');
    const job = await WorkflowQueueJob.findOne({ idempotencyKey: 'idem-fail' }).lean();
    expect(job?.status).toBe('failed');
    expect(job?.errorClass).toBe('protocol');
    const events = await store.listRunEvents(RUN_ID);
    expect(events.map((event) => event.type)).toContain('run:failed');
  });

  it('reprise après crash : replay de la trace sans ré-exécuter les effets déjà persistés', async () => {
    await createRun(store, 'idem-crash');
    const runId = RUN_ID;

    // --- Simulation du worker A : claim, démarrage, 1er tour persisté, puis crash (lease abandonné).
    const crashTime = new Date('2026-12-08T10:00:00.000Z');
    const claimedA = await queue.claim('worker-A', { now: crashTime });
    expect(claimedA).not.toBeNull();
    await store.transitionRun(runId, 'queued', 'running', { startedAt: crashTime }, crashTime);
    const startedRun = await store.findRun(runId);
    await store.appendRunEvent(
      { runId, workflowId: WORKFLOW_ID, seq: startedRun?.seq ?? 1 },
      { type: 'run:started', payload: { message: 'démarré par worker-A' } },
    );
    const stubA = createStubAgentTurnEffectHandlers();
    let machine = createAgentTurnStateMachine({ maxTurns: 8, knownTools: ['stub_tool'] });
    const dispatched = dispatchAgentTurn(machine, { type: 'start' });
    machine = dispatched.machine;
    const seq = 1;
    const keys = dispatched.entry.effects.map((effect) => runEffectIdempotencyKey(runId, seq, effectKeyOf(effect)));
    // US-J10-21 (C3) : intention persistée AVANT exécution, puis résultat persisté
    // ('done' + effectResults) — worker-A meurt APRÈS la persistance du résultat
    // mais AVANT de re-dispatcher l'événement : worker-B devra le re-lire.
    await store.appendTraceEntry(runId, { ...dispatched.entry, seq, machineSnapshot: machine }, keys, undefined, 'intended', []);
    await executeAgentTurnEffects(dispatched.entry.effects, stubA.handlers);
    await store.finalizeTraceEntry(
      runId,
      seq,
      dispatched.entry.effects.map((effect, index) => ({
        effectKey: effectKeyOf(effect),
        event: stubA.events[index],
      })),
    );
    // worker-A meurt ici : pas d'ack, le lease va expirer.

    // --- Reprise par le worker B après expiration du lease.
    const resumeTime = new Date(crashTime.getTime() + 61_000);
    const workerB = makeWorker({ now: resumeTime });
    const claimedB = await queue.claim(workerB.id, { now: resumeTime });
    expect(claimedB).not.toBeNull();
    expect(claimedB?.job.attempts).toBe(2);
    await workerB.processJob(claimedB!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');

    // L'effet persisté par worker-A (call_llm#1 @ seq 1) n'a PAS été ré-exécuté par worker-B.
    const persistedKey = runEffectIdempotencyKey(runId, 1, 'call_llm#1');
    expect(stub.executedEffectKeys).not.toContain('call_llm#1');
    expect(stub.executedEffectKeys.length).toBeGreaterThan(0);

    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(runId) })
      .sort({ seq: 1 })
      .lean();
    expect(trace.map((entry) => entry.seq)).toEqual([1, 2]);
    expect(trace[0].effectIdempotencyKeys).toEqual([persistedKey]);

    const job = await WorkflowQueueJob.findOne({ idempotencyKey: 'idem-crash' }).lean();
    expect(job?.status).toBe('completed');
  });
});

describe('garde-fou fail-closed — handlers STUB interdits en production (aucun effectHandlersFactory injecté)', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;

  beforeAll(async () => {
    await Promise.all([WorkflowRun.syncIndexes(), WorkflowQueueJob.syncIndexes(), AgentTurnTrace.syncIndexes()]);
  });

  beforeEach(() => {
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
  });

  it('run production sans fabrique injectée → run failed (errorClass security) + job failed, aucun effet exécuté', async () => {
    await createRun(store, 'idem-stub-prod');
    // PAS de effectHandlersFactory : le worker retombe sur le stub par défaut.
    const worker = new GenericWorkflowWorker({ workerId: 'worker-stub-prod', queue, store, now: () => new Date() });
    const claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('failed');
    const job = await WorkflowQueueJob.findOne({ idempotencyKey: 'idem-stub-prod' }).lean();
    expect(job?.status).toBe('failed');
    expect(job?.errorClass).toBe('security');
    const events = await store.listRunEvents(RUN_ID);
    const failed = events.find((event) => event.type === 'run:failed');
    expect(failed?.payload).toMatchObject({ errorClass: 'security' });
    // aucun effet exécuté : aucune trace persistée pour ce run
    expect(await AgentTurnTrace.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(0);
  });

  it("run interactif (dev) sans fabrique injectée → le stub s'exécute normalement (pas de blocage)", async () => {
    await store.createRunAtomically({
      runId: RUN_ID,
      workflowId: WORKFLOW_ID,
      ownerUserId: '64b2f0c1a2b3c4d5e6f70700',
      origin: 'manual',
      mode: 'interactive',
      executionLocus: 'server',
      idempotencyKey: 'idem-stub-interactive',
      releaseId: null,
      draftRevision: 'draft-1',
      budget: BUDGET,
      now: '2026-12-08T10:00:00.000Z',
    });
    const worker = new GenericWorkflowWorker({ workerId: 'worker-stub-dev', queue, store, now: () => new Date() });
    const claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);
    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('completed');
  });
});
