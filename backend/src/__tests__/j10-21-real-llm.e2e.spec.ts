import http from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';

import { GenericWorkflowWorker } from '../services/j10/GenericWorkflowWorker';
import { MongoWorkflowQueue } from '../services/j10/MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';
import { TriggerScheduler } from '../services/j10/triggerScheduler.service';
import { createRealEffectHandlersFactory } from '../services/j10/effectHandlersWiring';
import type { LlmCallerPort } from '../services/j10/realAgentTurnEffectHandlers';
import type { BoundedWebFetchResult, WebFetchPort } from '../services/j10/webFetchGuard';
import { effectKeyOf } from '../services/j10/stubAgentTurnEffectHandlers';
import { createAgentTurnStateMachine, dispatchAgentTurn } from '../domain/agentTurn/agentTurnStateMachine';
import { buildWorkflowRelease, type ReleaseSnapshot } from '../domain/workflow/workflowRelease.contract';
import { buildDeployment, type WorkflowDeployment as WorkflowDeploymentContract } from '../domain/workflow/workflowDeployment.contract';
import { WorkflowRelease, toReleaseContract } from '../models/WorkflowRelease.model';
import { WorkflowDeployment, toDeploymentContract } from '../models/WorkflowDeployment.model';
import { WorkflowRun } from '../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../models/AgentTurnTrace.model';
import { createRunWorkspace } from '../services/j10/runWorkspace';
import { BUDGET, WORKFLOW_ID, OWNER_ID } from '../services/j10/__tests__/j10Persistence.fixtures';

/**
 * US-J10-21 (C6) — E2E avec FAUX fournisseur LLM HTTP réel :
 * un petit serveur HTTP de test implémente le contrat `complete` du proxy BFF ;
 * le worker tourne les VRAIS handlers câblés (`createRealEffectHandlersFactory`).
 *
 * Scénarios : (a) tir CRON → run → tool_call web_fetch → completed avec VRAI
 * contenu ; (b) webhook → run ; (c) approbation humaine → reprise ; (d) crash
 * mid-run (intention persistée, exécution non faite) → reprise → completed,
 * trace seq sans trou, 0 résultat inventé, 0 double exécution.
 */

const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70910';
const DEPLOYMENT_ID = '64b2f0c1a2b3c4d5e6f70920';

// ---------------------------------------------------------------------------
// Faux fournisseur LLM (serveur HTTP de test, contrat `complete` du proxy BFF)
// ---------------------------------------------------------------------------

interface FakeLlmReply {
  text?: string;
  toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
}

async function startFakeLlm(
  script: (callIndex: number, messages: { role: string; content: string }[]) => FakeLlmReply,
): Promise<{ baseUrl: string; calls: number; close: () => Promise<void> }> {
  let calls = 0;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/complete') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        calls += 1;
        const parsed = JSON.parse(body || '{}') as { messages?: { role: string; content: string }[]; provider?: string; model?: string };
        const reply = script(calls, parsed.messages ?? []);
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            provider: parsed.provider ?? 'fake',
            model: parsed.model ?? 'fake-model',
            finishReason: reply.toolCalls && reply.toolCalls.length > 0 ? 'tool_calls' : 'stop',
            text: reply.text ?? '',
            toolCalls: reply.toolCalls ?? [],
          }),
        );
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    get calls() {
      return calls;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** llmCaller réel par HTTP vers le faux serveur (contrat `complete`). */
function httpLlmCaller(baseUrl: string): LlmCallerPort {
  return {
    complete: async (_userId, req, signal) => {
      const res = await fetch(`${baseUrl}/complete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(req),
        signal,
      });
      if (!res.ok) throw new Error(`fake llm HTTP ${res.status}`);
      return (await res.json()) as never;
    },
  };
}

/** Faux fetcher web_fetch borné (compteur d'appels réseau). */
function makeCountingFetcher(): { fetcher: WebFetchPort; calls: number; bodies: string[] } {
  const state = { calls: 0, bodies: [] as string[] };
  const fetcher: WebFetchPort = async (url) => {
    state.calls += 1;
    const body = `CONTENU RÉEL de ${url} — fetched by e2e`;
    state.bodies.push(body);
    return {
      status: 200,
      finalUrl: url,
      contentType: 'text/plain',
      data: Buffer.from(body),
      truncated: false,
    } satisfies BoundedWebFetchResult;
  };
  return {
    fetcher,
    get calls() {
      return state.calls;
    },
    get bodies() {
      return state.bodies;
    },
  };
}

// ---------------------------------------------------------------------------
// Fixtures graphe : trigger CRON + agent web_fetch
// ---------------------------------------------------------------------------

function snapshotWith(triggerKey: string): ReleaseSnapshot {
  return {
    nodes: [
      { nodeId: 't1', kind: 'trigger', triggerKey, schedule: '*/5 * * * *', capabilities: [], tools: [], config: {} },
      {
        nodeId: 'a1',
        kind: 'agent',
        prototypeId: '64b2f0c1a2b3c4d5e6f70888',
        prototypeVersion: 'v1',
        llm: { provider: 'fake', model: 'fake-model' },
        capabilities: [],
        tools: [],
        config: { systemPrompt: 'Tu es un agent de test US-J10-21.' },
      },
    ],
    edges: [{ edgeId: 'e1', sourceNodeId: 't1', targetNodeId: 'a1', edgeType: 'default' }],
    capabilities: [],
    networkPolicy: { mode: 'restricted', webFetchAllowlist: ['example.com'] },
    timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
    budgets: BUDGET,
    secretRefs: [],
  } as ReleaseSnapshot;
}

describe('US-J10-21 (C6) — E2E faux fournisseur LLM HTTP (vrais handlers câblés)', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;
  const workspace = createRunWorkspace({ storageRoot: '/tmp/j10-e2e-real-llm' });
  let fakeLlm: Awaited<ReturnType<typeof startFakeLlm>>;
  let countingFetcher: ReturnType<typeof makeCountingFetcher>;

  beforeAll(async () => {
    await Promise.all([WorkflowRun.syncIndexes(), WorkflowQueueJob.syncIndexes(), AgentTurnTrace.syncIndexes()]);
  });

  beforeEach(async () => {
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue, workspace);
    await store.createRelease(
      buildWorkflowRelease({
        releaseId: RELEASE_ID,
        workflowId: WORKFLOW_ID,
        version: 1,
        authorUserId: OWNER_ID,
        validation: { status: 'valid', issues: [] },
        snapshot: snapshotWith('cron:e2e-21'),
        createdAt: '2026-12-11T10:00:00.000Z',
      }),
    );
    const deployment: WorkflowDeploymentContract = buildDeployment({
      deploymentId: DEPLOYMENT_ID,
      workflowId: WORKFLOW_ID,
      status: 'active',
      activeReleaseId: RELEASE_ID,
    });
    await WorkflowDeployment.fromContract(deployment).save();
    await WorkflowRelease.syncIndexes();
  });

  afterEach(async () => {
    if (fakeLlm) await fakeLlm.close();
  });

  async function makeWorker(requireHuman = false) {
    const baseFactory = createRealEffectHandlersFactory({
      store,
      llmCaller: httpLlmCaller(fakeLlm.baseUrl),
      fetcher: countingFetcher.fetcher,
    });
    const factory: typeof baseFactory = async (runId, ws, ctx, nodeId) => {
      const bundle = await baseFactory(runId, ws, ctx, nodeId);
      return requireHuman ? { ...bundle, requireHumanForTools: ['web_fetch'] } : bundle;
    };
    return new GenericWorkflowWorker({
      workerId: `e2e-${Math.random().toString(36).slice(2)}`,
      queue,
      store,
      workspace,
      effectHandlersFactory: factory,
      now: () => new Date(),
    });
  }

  async function createTriggerRun(kind: 'cron' | 'webhook', fireKey: string): Promise<string> {
    const scheduler = new TriggerScheduler({ store, queue, isRuntimeWired: () => true, now: () => new Date('2026-12-11T10:00:00.000Z') });
    const release = await store.findRelease(RELEASE_ID);
    const deploymentDoc = (await WorkflowDeployment.findOne({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) }))!;
    const trigger = {
      triggerId: new mongoose.Types.ObjectId().toHexString(),
      workflowId: WORKFLOW_ID,
      deploymentId: DEPLOYMENT_ID,
      nodeId: 't1',
      triggerKey: 'cron:e2e-21',
      kind,
      ...(kind === 'cron' ? { schedule: '*/5 * * * *', nextRunAt: fireKey } : {}),
      missedRuns: 'skip',
    } as never;
    const result = await scheduler.admitTriggerRun({
      deployment: toDeploymentContract(deploymentDoc),
      release: toReleaseContract(release!),
      trigger,
      kind,
      fireKey,
      jobPayload: { origin: kind, triggerKey: 'cron:e2e-21' },
      now: new Date('2026-12-11T10:00:00.000Z'),
    });
    if (result.kind !== 'created' && result.kind !== 'replayed') throw new Error(`trigger non admis: ${result.kind}`);
    return result.runId;
  }

  it('(a) tir CRON → run → tool_call web_fetch → completed avec VRAI contenu, trace sans trou', async () => {
    fakeLlm = await startFakeLlm((call, messages) => {
      const hasToolResult = messages.some((m) => m.role === 'tool');
      if (!hasToolResult) {
        return { toolCalls: [{ id: 'tc-1', name: 'web_fetch', arguments: { url: 'https://example.com/data' } }] };
      }
      const toolMsg = messages.find((m) => m.role === 'tool');
      return { text: `résumé: ${(toolMsg?.content ?? '').slice(0, 80)}` };
    });
    countingFetcher = makeCountingFetcher();

    const runId = await createTriggerRun('cron', '2026-12-11T10:00:00.000Z');

    const worker = await makeWorker();
    const claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');
    expect(countingFetcher.calls).toBe(1);
    expect(fakeLlm.calls).toBe(2);

    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(runId) })
      .sort({ seq: 1 })
      .lean();
    expect(trace.length).toBeGreaterThan(0);
    expect(trace.map((t) => t.seq)).toEqual(trace.map((_, i) => i + 1));
    const serialized = JSON.stringify(trace);
    expect(serialized).not.toContain('[j10-stub]');
    expect(serialized).not.toContain('"stub":true');
    // Le contenu RÉEL du web_fetch est renvoyé au modèle (C2).
    const snapshots = trace.map((t) => t.machineSnapshot as { transcript?: { role: string; content: string }[] });
    const toolMessages = snapshots.flatMap((s) => s.transcript ?? []).filter((m) => m.role === 'tool');
    expect(toolMessages.some((m) => m.content.includes('CONTENU RÉEL de https://example.com/data'))).toBe(true);
  });

  it('(b) webhook → run créé (admission) puis exécuté', async () => {
    fakeLlm = await startFakeLlm(() => ({ text: 'réponse finale webhook' }));
    countingFetcher = makeCountingFetcher();
    const runId = await createTriggerRun('webhook', '2026-12-11T10:05:00.000Z');

    const worker = await makeWorker();
    const claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);
    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');
    expect(run?.origin).toBe('webhook');
  });

  it('(c) approbation humaine (human_input 200) → reprise → completed', async () => {
    fakeLlm = await startFakeLlm((call, messages) => {
      const hasToolResult = messages.some((m) => m.role === 'tool');
      if (!hasToolResult)
        return {
          toolCalls: [{ id: '123e4567-e89b-42d3-a456-426614174000', name: 'web_fetch', arguments: { url: 'https://example.com/h' } }],
        };
      return { text: 'final après approbation' };
    });
    countingFetcher = makeCountingFetcher();

    // Run interactif SANS graphe (tranche verticale) : le handler réel exige
    // l'approbation humaine pour web_fetch (requireHumanForTools injecté).
    const runId = new mongoose.Types.ObjectId().toHexString();
    await store.createRunAtomically(
      {
        runId,
        workflowId: WORKFLOW_ID,
        ownerUserId: OWNER_ID,
        origin: 'interactive_test',
        mode: 'interactive',
        executionLocus: 'server',
        idempotencyKey: `e2e-human:${runId}`,
        draftRevision: 'rev-e2e',
        releaseId: null,
        budget: BUDGET,
        now: '2026-12-11T10:10:00.000Z',
      } as never,
      { jobPayload: { allowedHosts: ['example.com'] } },
    );

    const worker = await makeWorker(true); // requireHumanForTools: web_fetch
    let claimed = await queue.claim(worker.id);
    await worker.processJob(claimed!);
    let run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('waiting_human');
    expect(countingFetcher.calls).toBe(0);

    // POST .../human-input → unblock waiting_human→running + job de reprise (US-J10-10).
    await store.transitionRun(runId, 'waiting_human', 'running', undefined, new Date());
    await store.enqueueRunFollowUpJob(runId, WORKFLOW_ID, 'human-1', {
      allowedHosts: ['example.com'],
      humanInput: { decision: 'approve', toolCallId: '123e4567-e89b-42d3-a456-426614174000' },
    });
    claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);
    run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.status).toBe('completed');
    expect(countingFetcher.calls).toBe(1);
  });

  it("(d) crash mid-run (intention persistée, pas d'exécution) → reprise → completed, 0 double exécution, 0 fabrication", async () => {
    fakeLlm = await startFakeLlm((call, messages) => {
      const hasToolResult = messages.some((m) => m.role === 'tool');
      if (!hasToolResult) return { toolCalls: [{ id: 'tc-crash', name: 'web_fetch', arguments: { url: 'https://example.com/crash' } }] };
      return { text: 'repris après crash' };
    });
    countingFetcher = makeCountingFetcher();
    const runId = await createTriggerRun('cron', '2026-12-11T10:15:00.000Z');

    // Simule le crash ENTRE intention et exécution : entrée 'intended' persistée,
    // effet NON exécuté (compteur fetch = 0 à ce stade).
    await store.transitionRun(runId, 'queued', 'running', { startedAt: new Date() }, new Date());
    let machine = createAgentTurnStateMachine({ maxTurns: 8, knownTools: ['web_fetch'] });
    const dispatched = dispatchAgentTurn(machine, { type: 'start' });
    machine = dispatched.machine;
    const seq = 1;
    const keys = dispatched.entry.effects.map((effect) => `${runId}#${seq}#${effectKeyOf(effect)}`);
    await store.appendTraceEntry(runId, { ...dispatched.entry, seq, machineSnapshot: machine }, keys, 'a1', 'intended', []);
    expect(countingFetcher.calls).toBe(0);

    // Reprise par un worker neuf avec les VRAIS handlers.
    const worker = await makeWorker();
    const claimed = await queue.claim(worker.id);
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed!);

    const finalRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(finalRun?.status).toBe('completed');
    // L'effet web_fetch s'est exécuté UNE SEULE FOIS au total (0 avant crash + 1 à la reprise).
    expect(countingFetcher.calls).toBe(1);

    const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(runId) })
      .sort({ seq: 1 })
      .lean();
    expect(trace.map((t) => t.seq)).toEqual(trace.map((_, i) => i + 1));
    const serialized = JSON.stringify(trace);
    expect(serialized).not.toContain('[j10-stub]');
    expect(serialized).not.toContain('"replayed":true');
    expect(serialized).not.toContain('"stub":true');
  });
});
