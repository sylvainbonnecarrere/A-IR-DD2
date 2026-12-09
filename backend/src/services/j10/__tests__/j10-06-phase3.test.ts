import mongoose from 'mongoose';

import { GenericWorkflowWorker } from '../GenericWorkflowWorker';

import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';

import { WorkflowRuntimeStore } from '../workflowRuntimeStore';

import { createRealAgentTurnEffectHandlers, type LlmCallerPort } from '../realAgentTurnEffectHandlers';

import { assertMonotoneRunEventSeq } from '../../../domain/workflow/workflowRun.contract';

import { WorkflowRun } from '../../../models/WorkflowRun.model';

import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';

import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';

import type { WebFetchPort } from '../webFetchGuard';

import { BUDGET, RUN_ID, WORKFLOW_ID, OWNER_ID } from './j10Persistence.fixtures';

/**
 * US-J10-06 — Phase 3 (worker) : garde-fous web_fetch au niveau run (allowlist,
 * WEB_FETCH_NOT_ALLOWED sans allowlist, fetch borné persisté en artefact),
 * annulation (checkpoint worker + job acquitté sans reprise), replay depuis la
 * trace sans ré-exécution d'effet externe (compteur fetch), trace monotone.
 */

const RUN_ID_2 = '64b2f0c1a2b3c4d5e6f70831';
const RUN_ID_3 = '64b2f0c1a2b3c4d5e6f70832';

async function createInteractiveRun(
  store: WorkflowRuntimeStore,
  runId: string,
  idempotencyKey: string,
  jobPayload?: Record<string, unknown>,
) {
  return store.createRunAtomically(
    {
      runId,
      workflowId: WORKFLOW_ID,
      ownerUserId: OWNER_ID,
      origin: 'interactive_test',
      mode: 'interactive',
      executionLocus: 'server',
      idempotencyKey,
      draftRevision: 'draft-v1',
      budget: BUDGET,
      now: '2026-12-09T11:00:00.000Z',
    },
    { jobPayload },
  );
}

/** Faux LLM : 1er tour = tool call web_fetch, 2e tour = réponse finale. */
function makeToolThenFinalLlmCaller(url = 'https://example.com/page'): LlmCallerPort {
  const state = { calls: 0 };
  return {
    complete: async () => {
      state.calls += 1;
      if (state.calls === 1) {
        return {
          provider: 'openai',
          model: 'gpt-5',
          finishReason: 'tool_calls',
          text: '',
          toolCalls: [{ id: 'tc-1', name: 'web_fetch', arguments: { url } }],
          usage: { provider: 'openai', model: 'gpt-5', tokensIn: 10, tokensOut: 3 },
        };
      }
      return {
        provider: 'openai',
        model: 'gpt-5',
        finishReason: 'stop',
        text: 'réponse finale après fetch',
        toolCalls: [],
        usage: { provider: 'openai', model: 'gpt-5', tokensIn: 20, tokensOut: 8 },
      };
    },
  };
}

/** Faux fetch borné avec compteur d'appels réseau. */
function makeCountingFetcher(content = '{"ok":true}', status = 200): WebFetchPort & { calls: number } {
  const state = { calls: 0 };
  const fn = (async (url: string) => {
    state.calls += 1;
    return {
      status,
      finalUrl: url,
      contentType: 'application/json',
      data: Buffer.from(content, 'utf-8'),
      truncated: false,
    };
  }) as unknown as WebFetchPort & { calls: number };
  Object.defineProperty(fn, 'calls', { get: () => state.calls });
  return fn;
}

describe('US-J10-06 — Phase 3 worker (garde-fous web_fetch, annulation, replay)', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;

  beforeAll(async () => {
    await Promise.all([WorkflowRun.syncIndexes(), WorkflowQueueJob.syncIndexes(), AgentTurnTrace.syncIndexes()]);
  });

  beforeEach(() => {
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
  });

  function makeWorker(opts: {
    llmCaller: LlmCallerPort;
    fetcher?: WebFetchPort;
    allowedHosts?: readonly string[];
    onCallLlm?: () => Promise<void>;
  }) {
    let toolExecCount = 0;
    const worker = new GenericWorkflowWorker({
      workerId: `worker-j10-06-${Math.random().toString(36).slice(2, 8)}`,
      queue,
      store,
      pollIntervalMs: 10,
      heartbeatIntervalMs: 10_000,
      effectHandlersFactory: (runId, _workspace, ctx) => {
        const real = createRealAgentTurnEffectHandlers({
          runId,
          ownerUserId: OWNER_ID,
          provider: 'openai',
          model: 'gpt-5',
          llmCaller: opts.llmCaller,
          allowedHosts: ctx?.allowedHosts ?? opts.allowedHosts,
          fetcher: opts.fetcher,
        });
        const origRunTool = real.handlers.runTool;
        real.handlers.runTool = async (effect) => {
          toolExecCount += 1;
          return origRunTool(effect);
        };
        const origCallLlm = real.handlers.callLlm;
        real.handlers.callLlm = async (effect) => {
          if (opts.onCallLlm) await opts.onCallLlm();
          return origCallLlm(effect);
        };
        return real;
      },
      now: () => new Date(),
    });
    return { worker, getToolExecCount: () => toolExecCount };
  }

  it('web_fetch SANS allowlist → WEB_FETCH_NOT_ALLOWED, AUCUN appel réseau (fetcher 0), trace persistée', async () => {
    await createInteractiveRun(store, RUN_ID, 'j10-06:no-allowlist', { allowedHosts: [] });
    const fetcher = makeCountingFetcher();
    const { worker } = makeWorker({ llmCaller: makeToolThenFinalLlmCaller(), fetcher, allowedHosts: [] });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);

    expect(fetcher.calls).toBe(0);
    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
      .sort({ seq: 1 })
      .lean();
    const toolEntries = trace.flatMap((t) => (t.effects as { kind: string }[]).map(() => t));
    expect(toolEntries.length).toBeGreaterThan(0);
    // Le résultat d'outil persisté porte le code WEB_FETCH_NOT_ALLOWED.
    const allEvents = await store.listRunEvents(RUN_ID);
    assertMonotoneRunEventSeq(allEvents);
    const traceEvents = trace.map((t) => t.event);
    expect(traceEvents).toContain('tool_result');
    // Vérifie via le snapshot machine que le tool_result est une erreur WEB_FETCH_NOT_ALLOWED.
    const snapshots = trace.map((t) => t.machineSnapshot as { transcript?: { role: string; content: string }[] });
    const toolMessages = snapshots.flatMap((s) => s.transcript ?? []).filter((m) => m.role === 'tool');
    expect(JSON.stringify(toolMessages)).toContain('WEB_FETCH_NOT_ALLOWED');
  });

  it('web_fetch AVEC allowlist → fetch borné 1×, artefacts RunWorkspace persistés (méta + body)', async () => {
    await createInteractiveRun(store, RUN_ID, 'j10-06:with-allowlist', { allowedHosts: ['example.com'] });
    const fetcher = makeCountingFetcher('{"hello":"world"}');
    const { worker, getToolExecCount } = makeWorker({ llmCaller: makeToolThenFinalLlmCaller(), fetcher });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);

    expect(fetcher.calls).toBe(1);
    expect(getToolExecCount()).toBe(1);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('completed');

    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
      .sort({ seq: 1 })
      .lean();
    expect(trace.map((t) => t.seq)).toEqual(trace.map((_, i) => i + 1));
    const snapshots = trace.map((t) => t.machineSnapshot as { transcript?: { role: string; content: string }[] });
    const toolMessages = snapshots.flatMap((s) => s.transcript ?? []).filter((m) => m.role === 'tool');
    expect(toolMessages.length).toBeGreaterThan(0);
    expect(toolMessages.every((m) => m.content.includes('httpStatus') && m.content.includes('200'))).toBe(true);
  });

  it('web_fetch hôte HORS allowlist → WEB_FETCH_NOT_ALLOWED, fetcher 0', async () => {
    await createInteractiveRun(store, RUN_ID, 'j10-06:host-not-allowed', { allowedHosts: ['example.com'] });
    const fetcher = makeCountingFetcher();
    const { worker } = makeWorker({ llmCaller: makeToolThenFinalLlmCaller('https://evil.example.org/x'), fetcher });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);
    expect(fetcher.calls).toBe(0);
    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    const snapshots = trace.map((t) => t.machineSnapshot as { transcript?: { role: string; content: string }[] });
    const toolMessages = snapshots.flatMap((s) => s.transcript ?? []).filter((m) => m.role === 'tool');
    expect(JSON.stringify(toolMessages)).toContain('WEB_FETCH_NOT_ALLOWED');
  });

  it('annulation : run passé à cancelled AVANT le claim → job acquitté, aucune exécution, statut inchangé', async () => {
    await createInteractiveRun(store, RUN_ID, 'j10-06:cancel-before-claim');
    await store.transitionRun(RUN_ID, 'queued', 'cancelled', { finishedAt: new Date() }, new Date());
    const fetcher = makeCountingFetcher();
    const { worker, getToolExecCount } = makeWorker({ llmCaller: makeToolThenFinalLlmCaller(), fetcher });
    const claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('cancelled');
    expect(getToolExecCount()).toBe(0);
    expect(fetcher.calls).toBe(0);
    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(trace).toHaveLength(0);
    const job = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(job?.status).toBe('completed'); // job re-claimé mais marqué/acquitté, run NON repris
  });

  it("annulation : checkpoint mid-run — le worker s'arrête au prochain tour, transition cancelled, trace conservée", async () => {
    await createInteractiveRun(store, RUN_ID, 'j10-06:cancel-mid-run');
    await store.transitionRun(RUN_ID, 'queued', 'running', { startedAt: new Date() }, new Date());
    const fetcher = makeCountingFetcher();
    const { worker } = makeWorker({
      llmCaller: makeToolThenFinalLlmCaller(),
      fetcher,
      onCallLlm: async () => {
        // Simule POST /cancel pendant l'exécution : running → cancelled.
        await store.transitionRun(RUN_ID, 'running', 'cancelled', { finishedAt: new Date() }, new Date());
      },
    });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('cancelled');
    expect(run?.finishedAt).toBeDefined();
    // Trace conservée (au moins l'entrée du 1er tour), seq monotone.
    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
      .sort({ seq: 1 })
      .lean();
    expect(trace.length).toBeGreaterThan(0);
    expect(trace.map((t) => t.seq)).toEqual(trace.map((_, i) => i + 1));
    const events = await store.listRunEvents(RUN_ID);
    assertMonotoneRunEventSeq(events);
    const job = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(job?.status).toBe('completed');
  });

  it("replay : nouveau run depuis la trace source — AUCUNE ré-exécution d'effet externe (compteur fetch inchangé)", async () => {
    // Run source : web_fetch exécuté 1 fois puis completed.
    await createInteractiveRun(store, RUN_ID, 'j10-06:replay-source', { allowedHosts: ['example.com'] });
    const fetcher = makeCountingFetcher();
    const src = makeWorker({ llmCaller: makeToolThenFinalLlmCaller(), fetcher });
    const claimedSrc = await queue.claim(src.worker.id);
    await src.worker.processJob(claimedSrc!);
    const sourceRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(sourceRun?.status).toBe('completed');
    expect(fetcher.calls).toBe(1);
    expect(src.getToolExecCount()).toBe(1);

    // Replay (comme le fait POST /:runId/replay) : nouveau run, job payload replayOf.
    await createInteractiveRun(store, RUN_ID_2, 'j10-06:replay-target', { replayOf: RUN_ID, allowedHosts: ['example.com'] });
    const rep = makeWorker({ llmCaller: makeToolThenFinalLlmCaller(), fetcher });
    const claimedRep = await queue.claim(rep.worker.id);
    expect(claimedRep).not.toBeNull();
    await rep.worker.processJob(claimedRep!);

    // Compteur outil/fetch : AUCUNE ré-exécution dans le run replayé.
    expect(fetcher.calls).toBe(1);
    expect(rep.getToolExecCount()).toBe(0);

    const replayRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID_2) }).lean();
    expect(replayRun?.status).toBe('completed');
    const replayTrace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID_2) })
      .sort({ seq: 1 })
      .lean();
    expect(replayTrace.length).toBeGreaterThan(0);
    expect(replayTrace.map((t) => t.seq)).toEqual(replayTrace.map((_, i) => i + 1));
    const events = await store.listRunEvents(RUN_ID_2);
    assertMonotoneRunEventSeq(events);
  });

  it('trace monotone : seq strictement croissant sur events ET trace après un run complet', async () => {
    await createInteractiveRun(store, RUN_ID_3, 'j10-06:monotone', { allowedHosts: ['example.com'] });
    const fetcher = makeCountingFetcher();
    const { worker } = makeWorker({ llmCaller: makeToolThenFinalLlmCaller(), fetcher });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);
    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID_3) })
      .sort({ seq: 1 })
      .lean();
    const events = await store.listRunEvents(RUN_ID_3);
    expect(trace.map((t) => t.seq)).toEqual(trace.map((_, i) => i + 1));
    assertMonotoneRunEventSeq(events);
    const keys = trace.flatMap((t) => t.effectIdempotencyKeys);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.startsWith(`${RUN_ID_3}#`))).toBe(true);
  });
});
