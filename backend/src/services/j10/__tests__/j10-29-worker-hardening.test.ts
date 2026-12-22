import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import mongoose from 'mongoose';

import { GenericWorkflowWorker } from '../GenericWorkflowWorker';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { createRealEffectHandlersFactory, setJ10EffectHandlersWired } from '../effectHandlersWiring';
import { createRunWorkspace, type RunWorkspace } from '../runWorkspace';
import {
  RUN_EVENT_ERROR_CLASS_VALUES,
  assertMonotoneRunEventSeq,
  containsSensitiveRunEventValue,
  looksLikeHighEntropySecret,
  sanitizeRuntimeSystemMessage,
} from '../../../domain/workflow/workflowRun.contract';
import {
  buildWorkflowRelease,
  type ReleaseSnapshot,
  type ReleaseSnapshotEdge,
  type ReleaseSnapshotNode,
} from '../../../domain/workflow/workflowRelease.contract';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { BUDGET, OWNER_ID, RELEASE_ID, RUN_ID, WORKFLOW_ID } from './j10Persistence.fixtures';

/**
 * US-J10-29 (insight-39 anomalies) — durcissement du worker J10 :
 * - errorClass TOUJOURS dans l'enum contrat (mapping provider/tool -> unknown, plus de cast) ;
 * - messages système runtime assainis (jamais de faux positif « sensitive data » bloquant
 *   la transition en `failed`) ;
 * - garde-fou store `appendRunEvent` : fallback validé, un VRAI secret reste rejeté ;
 * - bout en bout : faux provider LLM HTTP 500 via le hook `J10_E2E_FAKE_LLM_BASE_URL`
 *   « protocole » -> run `failed` avec events lisibles, transition OK.
 */

const FAKE_LLM_ENV_KEY = 'J10_E2E_FAKE_LLM_BASE_URL';

// Message à haute entropie CONNU pour déclencher le scan US-J10-14 (test contrat #1).
const ENTROPIC_MESSAGE = 'clef kX9vQ2mZpL8wN4rT6yU1iO3pA5sD7fG0hJ détectée';

function agentNode(nodeId: string): ReleaseSnapshotNode {
  return {
    nodeId,
    kind: 'agent',
    prototypeId: '64b2f0c1a2b3c4d5e6f70888',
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

function executionSnapshot(): ReleaseSnapshot {
  const edge: ReleaseSnapshotEdge = { edgeId: 'e1', sourceNodeId: 't1', targetNodeId: 'a', edgeType: 'default' };
  return {
    nodes: [triggerNode('t1'), agentNode('a')],
    edges: [edge],
    capabilities: [],
    networkPolicy: { mode: 'none', webFetchAllowlist: [] },
    timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
    budgets: BUDGET,
    secretRefs: [],
  };
}

async function createProductionRun(store: WorkflowRuntimeStore, idempotencyKey: string) {
  return store.createRunAtomically({
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: OWNER_ID,
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey,
    triggerKey: 'schedule-1@2026-12-08T10:00:00.000Z',
    releaseId: RELEASE_ID,
    budget: BUDGET,
    now: '2026-12-08T10:00:00.000Z',
  });
}

describe('US-J10-29 — durcissement worker J10 (insight-39)', () => {
  describe('sanitizeRuntimeSystemMessage (contrat pur)', () => {
    it('laisse un message système court et ordinaire inchangé', () => {
      expect(sanitizeRuntimeSystemMessage('fake llm HTTP 500')).toEqual({ message: 'fake llm HTTP 500', masked: false });
    });

    it('masque un message à haute entropie (faux positif) et le rend inoffensif au scan', () => {
      expect(looksLikeHighEntropySecret(ENTROPIC_MESSAGE)).toBe(true); // précondition du test
      const result = sanitizeRuntimeSystemMessage(ENTROPIC_MESSAGE);
      expect(result.masked).toBe(true);
      expect(result.message).toContain('sha256:');
      expect(containsSensitiveRunEventValue({ message: result.message })).toBe(false);
    });

    it('rédacte un VRAI secret (pattern sk-…) sans le persister', () => {
      const result = sanitizeRuntimeSystemMessage('erreur provider: token sk-abcdefghijklmnopqrstuvwx');
      expect(result.message).not.toContain('sk-abcdefghijklmnopqrstuvwx');
      expect(result.message).toContain('[redacted]');
      expect(containsSensitiveRunEventValue({ message: result.message })).toBe(false);
    });

    it('tronque les messages longs à la borne contrat (2000) et reste acceptable au scan', () => {
      const longMessage = `Erreur réseau: ${'timeout après 30000 ms, nouvelle tentative. '.repeat(100)}`;
      const result = sanitizeRuntimeSystemMessage(longMessage);
      expect(result.message.length).toBeLessThanOrEqual(2000);
      expect(containsSensitiveRunEventValue({ message: result.message })).toBe(false);
    });

    it('replie un message vide/blanc sur un libellé sûr', () => {
      expect(sanitizeRuntimeSystemMessage('   ')).toEqual({ message: 'erreur runtime sans message', masked: false });
    });
  });

  describe('garde-fou store appendRunEvent + worker de bout en bout', () => {
    let storageRoot: string;
    let workspace: RunWorkspace;
    let queue: MongoWorkflowQueue;
    let store: WorkflowRuntimeStore;

    beforeAll(async () => {
      storageRoot = mkdtempSync(path.join(tmpdir(), 'j10-29-workspace-'));
      workspace = createRunWorkspace({ storageRoot });
      await Promise.all([WorkflowRun.syncIndexes(), WorkflowQueueJob.syncIndexes()]);
    });

    afterAll(() => {
      rmSync(storageRoot, { recursive: true, force: true });
    });

    beforeEach(async () => {
      queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
      store = new WorkflowRuntimeStore(queue, workspace);
      // Release avec graphe trigger -> agent : le worker exécute le graphe multi-nœuds
      // (chemin `step:failed` du bug insight-39), pas la tranche verticale historique.
      await store.createRelease(
        buildWorkflowRelease({
          releaseId: RELEASE_ID,
          workflowId: WORKFLOW_ID,
          version: 1,
          authorUserId: OWNER_ID,
          validation: { status: 'valid', issues: [] },
          snapshot: executionSnapshot(),
          createdAt: '2026-12-08T10:00:00.000Z',
        }),
      );
    });

    afterEach(() => {
      setJ10EffectHandlersWired(false);
      delete process.env[FAKE_LLM_ENV_KEY];
    });

    it("errorClass hors enum ('provider') -> fallback 'unknown' persisté, pas d'exception", async () => {
      await createProductionRun(store, 'j1029-fallback-class');
      const run = await store.findRun(RUN_ID);
      expect(run).not.toBeNull();

      const event = await store.appendRunEvent(
        { runId: RUN_ID, workflowId: WORKFLOW_ID, seq: run!.seq },
        { type: 'run:failed', payload: { errorClass: 'provider', message: 'fake llm HTTP 500' } },
      );

      expect(event.payload).toMatchObject({ errorClass: 'unknown' });
    });

    it('message système à haute entropie -> event accepté (masqué), run passe failed', async () => {
      await createProductionRun(store, 'j1029-fallback-entropy');
      const run = await store.findRun(RUN_ID);
      expect(run).not.toBeNull();

      const event = await store.appendRunEvent(
        { runId: RUN_ID, workflowId: WORKFLOW_ID, seq: run!.seq },
        { type: 'run:failed', payload: { errorClass: 'unknown', message: ENTROPIC_MESSAGE } },
      );
      expect(event.payload.message).toContain('masqué');

      await store.transitionRun(RUN_ID, 'queued', 'running', { startedAt: new Date() }, new Date());
      await store.transitionRun(RUN_ID, 'running', 'failed', { finishedAt: new Date() }, new Date());
      expect((await store.findRun(RUN_ID))?.status).toBe('failed');
    });

    it('un VRAI secret (pattern) dans un message -> TOUJOURS rejeté (non-régression US-J10-14)', async () => {
      await createProductionRun(store, 'j1029-secret');
      const run = await store.findRun(RUN_ID);
      expect(run).not.toBeNull();

      await expect(
        store.appendRunEvent(
          { runId: RUN_ID, workflowId: WORKFLOW_ID, seq: run!.seq },
          { type: 'run:failed', payload: { errorClass: 'unknown', message: 'token sk-abcdefghijklmnopqrstuvwx' } },
        ),
      ).rejects.toThrow(/sensitive data/);
    });

    it("BOUT EN BOUT : faux provider LLM HTTP 500 (hook protocole) -> run failed, errorClass dans l'enum", async () => {
      const server = http.createServer((_req, res) => {
        res.statusCode = 500;
        res.end();
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;

      try {
        // Le hook route le llmCaller du runtime câblé vers CE faux serveur (500).
        process.env[FAKE_LLM_ENV_KEY] = `http://127.0.0.1:${port}`;
        setJ10EffectHandlersWired(true);
        await createProductionRun(store, 'j1029-e2e-provider-500');

        const worker = new GenericWorkflowWorker({
          workerId: 'worker-j1029',
          queue,
          store,
          workspace, // workspace tmpdir injecté : jamais d'artefact dans backend/storage
          pollIntervalMs: 10,
          heartbeatIntervalMs: 10_000,
          effectHandlersFactory: createRealEffectHandlersFactory({ store }),
          now: () => new Date(),
        });
        const claimed = await queue.claim(worker.id);
        expect(claimed).not.toBeNull();
        await worker.processJob(claimed!);

        const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
        expect(run?.status).toBe('failed');

        const job = await WorkflowQueueJob.findOne({ idempotencyKey: 'j1029-e2e-provider-500' }).lean();
        expect(job?.status).toBe('failed');
        expect(job?.errorClass).toBe('unknown');

        const events = await store.listRunEvents(RUN_ID);
        const stepFailed = events.find((event) => event.type === 'step:failed');
        expect(stepFailed).toBeDefined();
        expect(stepFailed?.payload).toMatchObject({ errorClass: 'unknown' });
        expect(String(stepFailed?.payload.message)).toContain('fake llm HTTP 500');

        const runFailed = events.find((event) => event.type === 'run:failed');
        expect(runFailed?.payload).toMatchObject({ errorClass: 'unknown' });

        // Garde globale : AUCUN event persisté ne porte une errorClass hors enum.
        for (const event of events) {
          const errorClass = (event.payload as { errorClass?: string }).errorClass;
          if (errorClass !== undefined) {
            expect(RUN_EVENT_ERROR_CLASS_VALUES).toContain(errorClass);
          }
        }
        assertMonotoneRunEventSeq(events);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
