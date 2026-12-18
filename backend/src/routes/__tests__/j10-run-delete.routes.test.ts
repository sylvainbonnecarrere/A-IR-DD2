import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';

import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';

import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';

import { Workflow } from '../../models/Workflow.model';

import { WorkflowRun } from '../../models/WorkflowRun.model';

import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';

import { WorkflowDeploymentAudit } from '../../models/WorkflowDeploymentAudit.model';

import { BUDGET, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

// Auth réelle (vrai JWT via generateAccessToken, comme j10-workflow-runs.routes.test.ts).
import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-23 — DELETE /api/j10/workflows/:workflowId/runs/:runId
 * Suppression d'un run TERMINAL depuis l'historique (mode Historique) :
 * - 200 + cascade (events supprimés) + audit append-only `run_deleted` ;
 * - 409 RUN_NOT_TERMINAL si le run est queued|running|waiting_human|blocked ;
 * - 404 RUN_NOT_FOUND (aussi au 2e appel — idempotence de la suppression) ;
 * - 403 RUN_FORBIDDEN (run d'un autre owner) / WORKFLOW_FORBIDDEN ;
 * - 404 WORKFLOW_NOT_FOUND ; 401 sans token.
 */

const OTHER_USER_ID = '64b2f0c1a2b3c4d5e6f70701';
const OTHER_WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70999';

let ownerId: string;
let token: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  app.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: (_req, _res, next) => next() }));
  return app;
}

async function seedWorkflow(userId: string = ownerId, workflowId: string = WORKFLOW_ID) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(workflowId),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow J10-23 delete test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedRun(overrides: Partial<Record<string, unknown>> = {}) {
  const runId = new mongoose.Types.ObjectId();
  const now = new Date();
  await WorkflowRun.create({
    runId,
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    ownerUserId: new mongoose.Types.ObjectId(ownerId),
    releaseId: null,
    draftRevision: 'draft-v1',
    origin: 'interactive_test',
    triggerKey: null,
    idempotencyKey: `delete-test-${runId.toHexString()}`,
    mode: 'interactive',
    executionLocus: 'server',
    status: 'completed',
    budget: BUDGET,
    seq: 3,
    queuedAt: now,
    startedAt: now,
    finishedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  });
  return runId.toHexString();
}

async function seedEvent(runId: string, seq: number) {
  await WorkflowRunEvent.create({
    eventId: `evt-${runId}-${seq}`,
    runId: new mongoose.Types.ObjectId(runId),
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    seq,
    type: 'run:progressed',
    nodeId: 'node-1',
    occurredAt: new Date(),
    payload: { stage: 'node-exec' },
  });
}

describe('US-J10-23 — DELETE /api/j10/workflows/:workflowId/runs/:runId', () => {
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowRunEvent.syncIndexes(),
      WorkflowDeploymentAudit.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    const queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    app = makeApp(store);
    const owner = await User.create({
      email: `j10-run-delete-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10rundel${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-run-delete-/i });
    await WorkflowRun.deleteMany({});
    await WorkflowRunEvent.deleteMany({});
    await WorkflowDeploymentAudit.deleteMany({});
    await Workflow.deleteMany({});
  });

  it('401 sans token', async () => {
    await seedWorkflow();
    const runId = await seedRun();
    const res = await request(app).delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${runId}`);
    expect(res.status).toBe(401);
  });

  it('403 si le workflow appartient à un autre utilisateur', async () => {
    await seedWorkflow(OTHER_USER_ID);
    const runId = await seedRun();
    const res = await request(app).delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${runId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('WORKFLOW_FORBIDDEN');
  });

  it("404 si le workflow n'existe pas", async () => {
    const runId = await seedRun();
    const res = await request(app).delete(`/api/j10/workflows/${OTHER_WORKFLOW_ID}/runs/${runId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('WORKFLOW_NOT_FOUND');
  });

  it('404 RUN_NOT_FOUND si le run n existe pas (et au 2e appel — idempotence)', async () => {
    await seedWorkflow();
    const res = await request(app)
      .delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${new mongoose.Types.ObjectId().toHexString()}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('RUN_NOT_FOUND');
  });

  it('403 RUN_FORBIDDEN si le run appartient à un autre utilisateur', async () => {
    await seedWorkflow();
    const runId = await seedRun({ ownerUserId: new mongoose.Types.ObjectId(OTHER_USER_ID) });
    const res = await request(app).delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${runId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('RUN_FORBIDDEN');
  });

  it.each(['queued', 'running', 'waiting_human', 'blocked'])('409 RUN_NOT_TERMINAL si le run est %s', async (status) => {
    await seedWorkflow();
    const runId = await seedRun({ status });
    const res = await request(app).delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${runId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RUN_NOT_TERMINAL');
    // Le run n'a pas été supprimé.
    expect(await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) })).not.toBeNull();
  });

  it('200 + cascade (events supprimés) + audit run_deleted pour un run terminal', async () => {
    await seedWorkflow();
    const runId = await seedRun({ status: 'completed' });
    await seedEvent(runId, 1);
    await seedEvent(runId, 2);

    const res = await request(app).delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${runId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ runId, deleted: true });

    // Cascade : run + events supprimés.
    expect(await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) })).toBeNull();
    expect(await WorkflowRunEvent.countDocuments({ runId: new mongoose.Types.ObjectId(runId) })).toBe(0);

    // Audit append-only `run_deleted` avec auteur + runId + statut dans la raison.
    const audit = await WorkflowDeploymentAudit.findOne({ action: 'run_deleted', workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
    expect(audit).not.toBeNull();
    expect(audit!.authorUserId.toHexString()).toBe(ownerId);
    expect(audit!.deploymentId).toBeNull();
    expect(audit!.reason).toContain(runId);
    expect(audit!.reason).toContain('completed');
  });

  it('404 au 2e appel de suppression (idempotence)', async () => {
    await seedWorkflow();
    const runId = await seedRun({ status: 'failed' });
    const first = await request(app).delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${runId}`).set('Authorization', `Bearer ${token}`);
    expect(first.status).toBe(200);
    const second = await request(app).delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/${runId}`).set('Authorization', `Bearer ${token}`);
    expect(second.status).toBe(404);
    expect(second.body.code).toBe('RUN_NOT_FOUND');
  });

  it('400 INVALID_PARAMS si les ids ne sont pas des ObjectId valides', async () => {
    await seedWorkflow();
    const res = await request(app)
      .delete(`/api/j10/workflows/${WORKFLOW_ID}/runs/not-an-object-id`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_PARAMS');
  });
});
