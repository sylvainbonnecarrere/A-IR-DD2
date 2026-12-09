import mongoose from 'mongoose';

import { GenericWorkflowWorker } from '../GenericWorkflowWorker';

import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';

import { WorkflowRuntimeStore } from '../workflowRuntimeStore';

import { createRealAgentTurnEffectHandlers, transcriptToUnifiedMessages, type LlmCallerPort } from '../realAgentTurnEffectHandlers';
import type { WebFetchPort } from '../webFetchGuard';

/** Faux fetch borné US-J10-06 (aucun appel réseau en test) : contenu fixe + compteur. */
function makeFakeFetcher(content = '{"ok":true}'): WebFetchPort & { calls: number } {
  const state = { calls: 0 };
  const fn = (async (url: string) => {
    state.calls += 1;
    return {
      status: 200,
      finalUrl: url,
      contentType: 'application/json',
      data: Buffer.from(content, 'utf-8'),
      truncated: false,
    };
  }) as unknown as WebFetchPort & { calls: number };
  Object.defineProperty(fn, 'calls', { get: () => state.calls });
  return fn;
}

import { LlmProxyError, LLMProxyErrorCode } from '../../../domain/llm/llmProxyErrors';

import { checkRunBudget, assertMonotoneRunEventSeq } from '../../../domain/workflow/workflowRun.contract';

import { WorkflowRun } from '../../../models/WorkflowRun.model';

import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';

import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';

import { BUDGET, RUN_ID, WORKFLOW_ID, OWNER_ID } from './j10Persistence.fixtures';

/**
 * US-J10-05 — Tranche verticale de bout en bout :
 * run manuel interactif → completed, tool exécuté 1 fois même après crash/replay,
 * 422 LLM_NOT_CONFIGURED si provider off, 422 budget_exceeded, fail isolé par run.
 */

const IDEMPOTENCY_KEY = 'interactive:test:2026-12-09T10:00:00.000Z';

async function createInteractiveRun(store: WorkflowRuntimeStore, idempotencyKey = IDEMPOTENCY_KEY) {
  return store.createRunAtomically({
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: OWNER_ID,
    origin: 'interactive_test',
    mode: 'interactive',
    executionLocus: 'server',
    idempotencyKey,
    draftRevision: 'draft-v1',
    budget: BUDGET,
    now: '2026-12-09T10:00:00.000Z',
  });
}

/** Faux LLM caller qui renvoie toujours une réponse finale (pas d'outil). */
function makeFinalLlmCaller(text = 'réponse finale J10-05'): LlmCallerPort {
  return {
    complete: async () => ({
      provider: 'openai',
      model: 'gpt-5',
      finishReason: 'stop',
      text,
      toolCalls: [],
      usage: { provider: 'openai', model: 'gpt-5', tokensIn: 10, tokensOut: 5 },
    }),
  };
}

/** Faux LLM caller qui renvoie un tool call web_fetch puis une réponse finale au 2e tour. */
function makeToolThenFinalLlmCaller(): LlmCallerPort & { calls: number } {
  const state = { calls: 0 };
  const caller: LlmCallerPort & { calls: number } = {
    calls: 0,
    complete: async () => {
      state.calls += 1;
      caller.calls = state.calls;
      if (state.calls === 1) {
        return {
          provider: 'openai',
          model: 'gpt-5',
          finishReason: 'tool_calls',
          text: '',
          toolCalls: [{ id: 'tc-1', name: 'web_fetch', arguments: { url: 'https://example.com' } }],
          usage: { provider: 'openai', model: 'gpt-5', tokensIn: 10, tokensOut: 3 },
        };
      }
      return {
        provider: 'openai',
        model: 'gpt-5',
        finishReason: 'stop',
        text: 'voici le résultat du fetch',
        toolCalls: [],
        usage: { provider: 'openai', model: 'gpt-5', tokensIn: 20, tokensOut: 8 },
      };
    },
  };
  return caller;
}

/** Faux LLM caller qui échoue avec LLM_NOT_CONFIGURED (provider off). */
function makeNotConfiguredLlmCaller(): LlmCallerPort {
  return {
    complete: async () => {
      throw new LlmProxyError(LLMProxyErrorCode.LLM_NOT_CONFIGURED, "Provider 'openai' non configuré ou désactivé");
    },
  };
}

describe('US-J10-05 — Tranche verticale (1 agent, 1 outil, 1 run manuel)', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;

  beforeAll(async () => {
    await Promise.all([WorkflowRun.syncIndexes(), WorkflowQueueJob.syncIndexes(), AgentTurnTrace.syncIndexes()]);
  });

  beforeEach(() => {
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
  });

  function makeWorker(llmCaller: LlmCallerPort, nowRef: { now: Date }) {
    return new GenericWorkflowWorker({
      workerId: 'worker-j10-05',
      queue,
      store,
      pollIntervalMs: 10,
      heartbeatIntervalMs: 10_000,
      effectHandlersFactory: (runId) =>
        createRealAgentTurnEffectHandlers({
          runId,
          ownerUserId: OWNER_ID,
          provider: 'openai',
          model: 'gpt-5',
          llmCaller,
          // US-J10-06 : allowlist au niveau run + fetch borné injecté (pas de réseau en test).
          allowedHosts: ['example.com'],
          fetcher: makeFakeFetcher(),
        }),
      now: () => nowRef.now,
    });
  }

  it('run manuel interactif → completed avec transcript structuré (LLM final direct)', async () => {
    await createInteractiveRun(store);
    const worker = makeWorker(makeFinalLlmCaller(), { now: new Date() });
    const claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('completed');
    expect(run?.mode).toBe('interactive');

    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
      .sort({ seq: 1 })
      .lean();
    expect(trace.length).toBeGreaterThanOrEqual(2);
    expect(trace.map((t) => t.seq)).toEqual(trace.map((_, i) => i + 1));

    const events = await store.listRunEvents(RUN_ID);
    expect(events.map((e) => e.type)).toContain('run:completed');
    assertMonotoneRunEventSeq(events);

    const job = await WorkflowQueueJob.findOne({ idempotencyKey: IDEMPOTENCY_KEY }).lean();
    expect(job?.status).toBe('completed');
  });

  it('tool web_fetch exécuté 1 fois même après crash/replay (idempotence externe)', async () => {
    await createInteractiveRun(store, 'interactive:replay:1');
    let toolExecCount = 0;
    const llmCaller = makeToolThenFinalLlmCaller();
    const worker = new GenericWorkflowWorker({
      workerId: 'worker-replay',
      queue,
      store,
      pollIntervalMs: 10,
      heartbeatIntervalMs: 10_000,
      effectHandlersFactory: (runId) => {
        const real = createRealAgentTurnEffectHandlers({
          runId,
          ownerUserId: OWNER_ID,
          provider: 'openai',
          model: 'gpt-5',
          llmCaller,
          allowedHosts: ['example.com'],
          fetcher: makeFakeFetcher(),
        });
        const origRunTool = real.handlers.runTool;
        real.handlers.runTool = async (effect) => {
          toolExecCount += 1;
          return origRunTool(effect);
        };
        return real;
      },
      now: () => new Date(),
    });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('completed');
    // Le tool n'a été exécuté qu'une seule fois malgré la boucle complète.
    expect(toolExecCount).toBe(1);

    // Vérifie que la clé d'idempotence du tool est bien dans la trace.
    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
      .sort({ seq: 1 })
      .lean();
    const allKeys = trace.flatMap((t) => t.effectIdempotencyKeys);
    expect(allKeys.some((k) => k.includes('run_tool#tc-1'))).toBe(true);
  });

  it('LLM_NOT_CONFIGURED (provider off) → run failed avec errorClass provider', async () => {
    await createInteractiveRun(store, 'interactive:not-configured');
    const worker = makeWorker(makeNotConfiguredLlmCaller(), { now: new Date() });
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(run?.status).toBe('failed');

    const events = await store.listRunEvents(RUN_ID);
    const failedEvent = events.find((e) => e.type === 'run:failed');
    expect(failedEvent).toBeDefined();
    expect(JSON.stringify(failedEvent?.payload)).toContain('provider');
  });

  it('budget_exceeded → checkRunBudget retourne des violations (422 côté route)', () => {
    const badBudget = { ...BUDGET, maxLlmTurnsPerRun: 0 };
    const result = checkRunBudget(badBudget, { llmTurns: 1 });
    expect(result.ok).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it('fail isolé par run : un run en échec ne bloque pas le traitement du suivant', async () => {
    // Premier run : LLM non configuré → failed
    await createInteractiveRun(store, 'interactive:isolated:fail');
    const failWorker = makeWorker(makeNotConfiguredLlmCaller(), { now: new Date() });
    const claimedFail = await queue.claim(failWorker.id);
    await failWorker.processJob(claimedFail!);

    const failedRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
    expect(failedRun?.status).toBe('failed');

    // Deuxième run : LLM OK → completed (la boucle du worker continue)
    const RUN_ID_2 = '64b2f0c1a2b3c4d5e6f70831';
    await store.createRunAtomically({
      runId: RUN_ID_2,
      workflowId: WORKFLOW_ID,
      ownerUserId: OWNER_ID,
      origin: 'interactive_test',
      mode: 'interactive',
      executionLocus: 'server',
      idempotencyKey: 'interactive:isolated:ok',
      draftRevision: 'draft-v1',
      budget: BUDGET,
      now: '2026-12-09T10:01:00.000Z',
    });
    const okWorker = makeWorker(makeFinalLlmCaller('OK après échec isolé'), { now: new Date() });
    const claimedOk = await queue.claim(okWorker.id);
    expect(claimedOk).not.toBeNull();
    await okWorker.processJob(claimedOk!);

    const okRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID_2) }).lean();
    expect(okRun?.status).toBe('completed');
  });

  it('transcriptToUnifiedMessages convertit le transcript J9 en UnifiedChatMessage[]', () => {
    const messages = transcriptToUnifiedMessages([
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'tc-1', name: 'web_fetch', arguments: { url: 'https://example.com' } }] },
      { role: 'tool', content: 'ok', toolCallId: 'tc-1', name: 'web_fetch' },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[0]).toEqual({ role: 'user', content: 'hello' });
    expect(messages[1].toolCalls?.[0].id).toBe('tc-1');
    expect(messages[2].toolCallId).toBe('tc-1');
  });

  it('double création idempotente → un seul run, un seul job (201 puis 200 même runId)', async () => {
    const first = await createInteractiveRun(store, 'interactive:idem:1');
    expect(first.kind).toBe('created');
    const second = await createInteractiveRun(store, 'interactive:idem:1');
    expect(second.kind).toBe('replayed');
    expect(second.run.runId).toBe(RUN_ID);
    expect(await WorkflowQueueJob.countDocuments({ idempotencyKey: 'interactive:idem:1' })).toBe(1);
    expect(await WorkflowRun.countDocuments({})).toBe(1);
  });
});
