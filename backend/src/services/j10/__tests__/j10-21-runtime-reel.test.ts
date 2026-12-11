import express, { type Express } from 'express';
import request from 'supertest';
import mongoose from 'mongoose';

import { GenericWorkflowWorker } from '../GenericWorkflowWorker';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { createStubAgentTurnEffectHandlers, type StubEffectHandlers } from '../stubAgentTurnEffectHandlers';
import { TriggerScheduler } from '../triggerScheduler.service';
import { isJ10EffectHandlersWired, setJ10EffectHandlersWired } from '../effectHandlersWiring';
import { isBlockedIpAddress } from '../../urlValidator';
import { resolvePinnedAddress, WebFetchGuardError, WEB_FETCH_URL_BLOCKED } from '../webFetchGuard';
import { computeDraftGraphRevision } from '../releaseSnapshotBuilder';
import { createJ10WorkflowDeploymentsRouter } from '../../../routes/j10WorkflowDeployments.routes';
import { createJ10WorkflowRunsRouter } from '../../../routes/j10WorkflowRuns.routes';
import { Workflow } from '../../../models/Workflow.model';
import { WorkflowNodeV2 } from '../../../models/WorkflowNodeV2.model';
import { WorkflowEdge } from '../../../models/WorkflowEdge.model';
import { WorkflowRelease } from '../../../models/WorkflowRelease.model';
import { WorkflowDeploymentAudit } from '../../../models/WorkflowDeploymentAudit.model';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';
import { User } from '../../../models/User.model';
import { generateAccessToken } from '../../../utils/jwt';
import { BUDGET, WORKFLOW_ID, OWNER_ID, RELEASE_ID, RUN_ID, goldenRelease } from './j10Persistence.fixtures';

const IDEMPOTENCY_KEY = 'cron:schedule-1:2026-12-08T10:00:00.000Z';

async function createRun(store: WorkflowRuntimeStore, extra: Record<string, unknown> = {}) {
  // Run interactif (tranche verticale 1 nœud) : pas de release requise.
  return store.createRunAtomically({
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: OWNER_ID,
    origin: 'interactive_test',
    mode: 'interactive',
    executionLocus: 'server',
    idempotencyKey: IDEMPOTENCY_KEY,
    draftRevision: 'rev-1',
    releaseId: null,
    budget: BUDGET,
    now: '2026-12-08T10:00:00.000Z',
    ...extra,
  } as never);
}

function makeApp(store: WorkflowRuntimeStore, isRuntimeWired: () => boolean) {
  const app: Express = express();
  app.use(express.json());
  const rateLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
  app.use('/api/j10', createJ10WorkflowDeploymentsRouter({ store, rateLimiter: rateLimiter as never, isRuntimeWired }));
  app.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: rateLimiter as never }));
  return app;
}

describe('US-J10-21 — runtime RÉEL (C1/C3/C4/C5)', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;
  let stub: StubEffectHandlers;
  let ownerId: string;
  let token: string;

  beforeAll(async () => {
    await Promise.all([
      WorkflowRun.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      AgentTurnTrace.syncIndexes(),
      WorkflowDeploymentAudit.syncIndexes(),
    ]);
    const user = await User.create({
      email: 'j10-21@test.local',
      password: 'password-123',
      username: 'j1021test',
    } as never);
    ownerId = user.id;
    token = generateAccessToken({ sub: ownerId, email: user.email, role: user.role });
  });

  beforeEach(async () => {
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    stub = createStubAgentTurnEffectHandlers();
    setJ10EffectHandlersWired(false);
    // afterEach global vide les collections (sauf users) : re-seed à chaque test.
    await Workflow.create({
      _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
      userId: new mongoose.Types.ObjectId(ownerId),
      name: 'wf-j10-21',
      isActive: true,
      isDefault: false,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
      isDirty: false,
      draftRevision: 'rev-1',
    } as never);
    await WorkflowRelease.fromContract(goldenRelease({ authorUserId: ownerId })).save();
  });

  afterEach(() => {
    setJ10EffectHandlersWired(false);
  });

  // ---------------------------------------------------------------- C1
  describe("C1 — garde d'activation RUNTIME_NOT_WIRED", () => {
    it('flag de câblage : false par défaut, true après setJ10EffectHandlersWired(true)', () => {
      expect(isJ10EffectHandlersWired()).toBe(false);
      setJ10EffectHandlersWired(true);
      expect(isJ10EffectHandlersWired()).toBe(true);
    });

    it('POST .../deployments/activate → 422 RUNTIME_NOT_WIRED quand non câblé, 200 quand câblé', async () => {
      const appOff = makeApp(store, () => false);
      const off = await request(appOff)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: RELEASE_ID });
      expect(off.status).toBe(422);
      expect(off.body.code).toBe('RUNTIME_NOT_WIRED');

      const appOn = makeApp(store, () => true);
      const on = await request(appOn)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: RELEASE_ID });
      expect(on.status).toBe(200);
      expect(on.body.deployment.status).toBe('active');
    });

    it('GET .../deployments expose runtimeWired (bandeau Atelier/Supervision)', async () => {
      const app = makeApp(store, () => false);
      const res = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.runtimeWired).toBe(false);
    });

    it('scheduler refuse de tirer quand non câblé : trigger_blocked audité, aucun run créé', async () => {
      const scheduler = new TriggerScheduler({
        store,
        queue,
        isRuntimeWired: () => false,
        now: () => new Date('2026-12-08T10:00:00.000Z'),
      });
      const release = goldenRelease({ authorUserId: ownerId });
      const deployment = {
        deploymentId: '64b2f0c1a2b3c4d5e6f70840',
        workflowId: WORKFLOW_ID,
        status: 'active',
        activeReleaseId: RELEASE_ID,
        maxConcurrentRuns: 1,
        killSwitch: { enabled: false },
        updatedAt: '2026-12-08T10:00:00.000Z',
      } as never;
      const trigger = {
        triggerId: '64b2f0c1a2b3c4d5e6f70850',
        workflowId: WORKFLOW_ID,
        deploymentId: '64b2f0c1a2b3c4d5e6f70840',
        nodeId: 'node-2',
        triggerKey: 'schedule-1',
        kind: 'cron',
        schedule: '0 8 * * *',
        nextRunAt: '2026-12-08T10:00:00.000Z',
        missedRuns: 'skip',
      } as never;
      const result = await scheduler.admitTriggerRun({ deployment, release, trigger, kind: 'cron', fireKey: '2026-12-08T10:00:00.000Z' });
      expect(result.kind).toBe('blocked');
      expect((result as { reason: string }).reason).toBe('runtime_not_wired');
      expect(await WorkflowRun.countDocuments({})).toBe(0);
      const audit = await WorkflowDeploymentAudit.find({ action: 'trigger_blocked' }).lean();
      expect(audit.length).toBe(1);
    });
  });

  // ---------------------------------------------------------------- C3
  describe('C3 — intention avant exécution + résultat persisté, aucune fabrication', () => {
    it('trace persistée en deux temps : intended puis done avec effectResults, aucun [j10-stub] fabriqué', async () => {
      await createRun(store);
      const worker = new GenericWorkflowWorker({
        workerId: 'worker-j10-21',
        queue,
        store,
        effectHandlersFactory: () => stub,
        now: () => new Date(),
      });
      const claimed = await queue.claim(worker.id);
      await worker.processJob(claimed!);

      const trace = await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
        .sort({ seq: 1 })
        .lean();
      expect(trace.length).toBeGreaterThan(0);
      for (const entry of trace) {
        expect(entry.effectStatus).toBe('done');
        expect(Array.isArray(entry.effectResults)).toBe(true);
      }
      const serialized = JSON.stringify(trace);
      expect(serialized).not.toContain('[j10-stub] replayed');
      expect(serialized).not.toContain('"stub":true');
      expect(serialized).not.toContain('"replayed":true');
    });

    it('reprise après crash : résultats persistés re-délivrés sans ré-exécution (pas de fabrication)', async () => {
      await createRun(store);
      const worker = new GenericWorkflowWorker({
        workerId: 'worker-j10-21-resume',
        queue,
        store,
        effectHandlersFactory: () => stub,
        now: () => new Date(),
      });
      const claimed = await queue.claim(worker.id);
      await worker.processJob(claimed!);

      // Simule un crash + re-claim : le run est terminal → job acquitté, AUCUN
      // effet ré-exécuté, aucune entrée de trace fabriquée.
      const traceBefore = await AgentTurnTrace.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) });
      const worker2 = new GenericWorkflowWorker({
        workerId: 'worker-j10-21-resume-2',
        queue,
        store,
        effectHandlersFactory: () => stub,
        now: () => new Date(),
      });
      await queue
        .enqueue({
          jobId: `job-${RUN_ID}-reprise`,
          runId: RUN_ID,
          workflowId: WORKFLOW_ID,
          idempotencyKey: `reprise:${RUN_ID}`,
          payload: {},
        })
        .catch(() => undefined);
      const claimed2 = await queue.claim(worker2.id);
      expect(claimed2).not.toBeNull();
      await worker2.processJob(claimed2!);
      const traceAfter = await AgentTurnTrace.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) });
      expect(traceAfter).toBe(traceBefore);
      const serialized = JSON.stringify(await AgentTurnTrace.find({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean());
      expect(serialized).not.toContain('[j10-stub] replayed');
    });
  });

  // ---------------------------------------------------------------- C4
  describe('C4 — snapshot de brouillon figé + révision serveur', () => {
    it('POST /workflows/:id/runs fige draftSnapshot + draftSnapshotHash (sha256 64 hex)', async () => {
      await WorkflowNodeV2.create({
        _id: new mongoose.Types.ObjectId('64b2f0c1a2b3c4d5e6f70860'),
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        nodeType: 'trigger',
        position: { x: 0, y: 0 },
        nodeData: { triggerKey: 'manuel-1' },
      } as never);
      const app = makeApp(store, () => false);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: `interactive:${WORKFLOW_ID}:j10-21`, draftRevision: 'rev-1' });
      expect(res.status).toBe(201);
      expect(res.body.draftSnapshotHash).toMatch(/^[a-f0-9]{64}$/);
      const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(res.body.runId) }).lean();
      expect(run?.draftSnapshotHash).toBe(res.body.draftSnapshotHash);
      expect(run?.draftSnapshot).toBeDefined();
    });

    it('computeDraftGraphRevision : hash sha256 stable, change quand le graphe change', async () => {
      const rev1 = await computeDraftGraphRevision(WORKFLOW_ID);
      expect(rev1).toMatch(/^[a-f0-9]{64}$/);
      const rev2 = await computeDraftGraphRevision(WORKFLOW_ID);
      expect(rev2).toBe(rev1);
      await WorkflowEdge.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        userId: new mongoose.Types.ObjectId(ownerId),
        sourceNodeId: new mongoose.Types.ObjectId('64b2f0c1a2b3c4d5e6f70860'),
        targetNodeId: new mongoose.Types.ObjectId('64b2f0c1a2b3c4d5e6f70860'),
        edgeType: 'default',
      } as never);
      const rev3 = await computeDraftGraphRevision(WORKFLOW_ID);
      expect(rev3).not.toBe(rev1);
    });
  });

  // ---------------------------------------------------------------- C5
  describe('C5 — web_fetch : IP épinglée, DNS rebinding bloqué fail-closed', () => {
    it('isBlockedIpAddress bloque loopback/privées/link-local/CGNAT/IPv6', () => {
      expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
      expect(isBlockedIpAddress('10.1.2.3')).toBe(true);
      expect(isBlockedIpAddress('192.168.1.1')).toBe(true);
      expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
      expect(isBlockedIpAddress('100.64.0.1')).toBe(true);
      expect(isBlockedIpAddress('0.0.0.0')).toBe(true);
      expect(isBlockedIpAddress('::1')).toBe(true);
      expect(isBlockedIpAddress('fe80::1')).toBe(true);
      expect(isBlockedIpAddress('fd00::1')).toBe(true);
      expect(isBlockedIpAddress('::ffff:127.0.0.1')).toBe(true);
      expect(isBlockedIpAddress('8.8.8.8')).toBe(false);
      expect(isBlockedIpAddress('2606:4700:4700::1111')).toBe(false);
    });

    it('resolvePinnedAddress refuse une IP littérale privée (fail closed, sans DNS)', async () => {
      await expect(resolvePinnedAddress('127.0.0.1')).rejects.toMatchObject({ code: WEB_FETCH_URL_BLOCKED });
      await expect(resolvePinnedAddress('192.168.0.10')).rejects.toBeInstanceOf(WebFetchGuardError);
    });
  });
});
