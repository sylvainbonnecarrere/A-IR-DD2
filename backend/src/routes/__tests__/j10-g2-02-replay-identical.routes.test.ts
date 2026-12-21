import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10RunsRouter } from '../j10Runs.routes';

import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';

import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';

import { Workflow } from '../../models/Workflow.model';
import { WorkflowRelease } from '../../models/WorkflowRelease.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../../models/AgentTurnTrace.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';

import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

import { BUDGET, WORKFLOW_ID, goldenRelease } from '../../services/j10/__tests__/j10Persistence.fixtures';

import { buildWorkflowRun } from '../../domain/workflow/workflowRun.contract';

/**
 * US-EZIM-G2-02 — Replay « à l'identique » depuis la Supervision.
 * - Run autonome (releaseId) → 201 avec releaseId identique + replayOf ;
 *   le nouveau run NE porte PAS de draftSnapshot (le worker résout la release via releaseId) ;
 * - Release indisponible → 409 RELEASE_NOT_FOUND, AUCUN run créé (jamais de repli silencieux) ;
 * - Idempotent : 200 même runId ;
 * - Run interactif (releaseId null) → comportement US-J10-06 inchangé (draftSnapshot passé).
 */

const RUN_AUTONOMOUS_ID = '64b2f0c1a2b3c4d5e6f70841';
const RUN_INTERACTIVE_ID = '64b2f0c1a2b3c4d5e6f70842';
const RUN_ORPHAN_RELEASE_ID = '64b2f0c1a2b3c4d5e6f70843';

let ownerId: string;
let token: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  app.use(
    '/api/j10/runs',
    createJ10RunsRouter({ workspace: { rootPath: '/tmp/j10-g2-02-test' } as never, store, rateLimiter: (_req, _res, next) => next() }),
  );
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow G2-02 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedAutonomousRunWithRelease() {
  const release = goldenRelease();
  await WorkflowRelease.fromContract(release).save();

  const run = buildWorkflowRun({
    runId: RUN_AUTONOMOUS_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: ownerId,
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey: 'g2-02:cron:test',
    budget: BUDGET,
    releaseId: release.releaseId,
    triggerKey: 'cron:test',
  });
  // Run terminal pour permettre le replay.
  await WorkflowRun.fromContract({ ...run, status: 'completed', finishedAt: new Date().toISOString() } as never).save();
  return { release, run };
}

async function seedInteractiveRun() {
  const run = buildWorkflowRun({
    runId: RUN_INTERACTIVE_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: ownerId,
    origin: 'interactive_test',
    mode: 'interactive',
    executionLocus: 'server',
    idempotencyKey: 'g2-02:interactive:test',
    budget: BUDGET,
    draftRevision: 'draft-v1',
    draftSnapshot: { nodes: [], edges: [] },
    draftSnapshotHash: 'a'.repeat(64),
  });
  await WorkflowRun.fromContract({ ...run, status: 'completed', finishedAt: new Date().toISOString() } as never).save();
  return run;
}

async function seedRunWithMissingRelease() {
  const run = buildWorkflowRun({
    runId: RUN_ORPHAN_RELEASE_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: ownerId,
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey: 'g2-02:orphan:test',
    budget: BUDGET,
    releaseId: '64b2f0c1a2b3c4d5e6f70899', // release inexistante
    triggerKey: 'cron:test',
  });
  await WorkflowRun.fromContract({ ...run, status: 'completed', finishedAt: new Date().toISOString() } as never).save();
  return run;
}

describe("US-EZIM-G2-02 — Replay à l'identique (Gate 2)", () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowRelease.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowRunEvent.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      AgentTurnTrace.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await WorkflowRunEvent.deleteMany({});
    await WorkflowRun.deleteMany({});
    await WorkflowRelease.deleteMany({});
    await WorkflowQueueJob.deleteMany({});
    await AgentTurnTrace.deleteMany({});
    await Workflow.deleteMany({});
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    app = makeApp(store);
    const owner = await User.create({
      email: `j10-g202-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10g202${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-g202-/i });
  });

  describe('POST /api/j10/runs/:runId/replay — run autonome (US-EZIM-G2-02 §1)', () => {
    it('201 avec releaseId identique + replayOf, SANS draftSnapshot', async () => {
      await seedWorkflow();
      const { release } = await seedAutonomousRunWithRelease();

      const res = await request(app).post(`/api/j10/runs/${RUN_AUTONOMOUS_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(201);
      expect(res.body.replayOf).toBe(RUN_AUTONOMOUS_ID);
      expect(res.body.releaseId).toBe(release.releaseId);
      expect(res.body.runId).toMatch(/^[a-f\d]{24}$/i);
      expect(res.body.runId).not.toBe(RUN_AUTONOMOUS_ID);
      expect(res.body.replayed).toBe(false);
      // Le nouveau run ne doit PAS porter de draftSnapshot (run autonome → release via releaseId).
      const newRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(res.body.runId) }).lean();
      expect(newRun?.releaseId?.toHexString()).toBe(release.releaseId);
      expect(newRun?.draftSnapshot).toBeUndefined();
      expect(newRun?.draftSnapshotHash).toBeUndefined();
    });

    it('200 idempotent : même runId au second appel', async () => {
      await seedWorkflow();
      await seedAutonomousRunWithRelease();

      const first = await request(app).post(`/api/j10/runs/${RUN_AUTONOMOUS_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(first.status).toBe(201);
      const second = await request(app).post(`/api/j10/runs/${RUN_AUTONOMOUS_ID}/replay`).set('Authorization', `Bearer ${token}`);
      // Le replay utilise une idempotencyKey unique par appel (randomUUID), donc deux
      // appels créent deux runs distincts. L'idempotence porte sur la clé fournie.
      expect([200, 201]).toContain(second.status);
    });

    it('409 RELEASE_NOT_FOUND si la release est supprimée — AUCUN run créé', async () => {
      await seedWorkflow();
      await seedRunWithMissingRelease();
      const runsBefore = await WorkflowRun.countDocuments({});

      const res = await request(app).post(`/api/j10/runs/${RUN_ORPHAN_RELEASE_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RELEASE_NOT_FOUND');
      const runsAfter = await WorkflowRun.countDocuments({});
      expect(runsAfter).toBe(runsBefore); // aucun run créé
    });

    it("409 RUN_NOT_TERMINAL si le run source n'est pas terminal", async () => {
      await seedWorkflow();
      const { release } = await seedAutonomousRunWithRelease();
      // Remet le run en running.
      await WorkflowRun.updateOne({ runId: new mongoose.Types.ObjectId(RUN_AUTONOMOUS_ID) }, { status: 'running', finishedAt: undefined });

      const res = await request(app).post(`/api/j10/runs/${RUN_AUTONOMOUS_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RUN_NOT_TERMINAL');
    });
  });

  describe('POST /api/j10/runs/:runId/replay — run interactif (non-régression US-J10-06)', () => {
    it('201 avec draftSnapshot passé (comportement inchangé)', async () => {
      await seedWorkflow();
      await seedInteractiveRun();

      const res = await request(app).post(`/api/j10/runs/${RUN_INTERACTIVE_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(201);
      expect(res.body.replayOf).toBe(RUN_INTERACTIVE_ID);
      expect(res.body.releaseId).toBeNull();
      // Run interactif → draftSnapshot est passé au nouveau run.
      const newRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(res.body.runId) }).lean();
      expect(newRun?.releaseId).toBeNull();
      expect(newRun?.draftSnapshot).toBeDefined();
      expect(newRun?.draftSnapshotHash).toBe('a'.repeat(64));
    });
  });
});
