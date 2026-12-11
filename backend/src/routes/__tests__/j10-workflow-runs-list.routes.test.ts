import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';

import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';

import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';

import { Workflow } from '../../models/Workflow.model';

import { WorkflowRun } from '../../models/WorkflowRun.model';

import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';

import { BUDGET, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

// Auth réelle (vrai JWT via generateAccessToken, comme j10-workflow-runs.routes.test.ts).
import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-09 — Tests de la liste des runs d'un workflow :
 * GET /api/j10/workflows/:workflowId/runs?status=&limit=&cursor=
 * (200 liste paginée + whitelist, 400 query invalide, 401 sans token,
 *  403 autre propriétaire, 404 workflow inexistant).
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
    name: 'Workflow J10-09 list test',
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
    idempotencyKey: `list-test-${runId.toHexString()}`,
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

async function seedEvent(runId: string, seq: number, nodeId: string, payload: Record<string, unknown> = {}) {
  await WorkflowRunEvent.create({
    eventId: `evt-${runId}-${seq}`,
    runId: new mongoose.Types.ObjectId(runId),
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    seq,
    type: 'run:progressed',
    // Contrat persisté : nodeId top-level, payload strict { message?, reason?, errorClass?, progress?, stage? }.
    nodeId,
    occurredAt: new Date(),
    payload: { stage: 'node-exec', ...payload },
  });
}

/** Insertion brute (hors validation Mongoose) d'un payload avec clés non whitelistées. */
async function seedRawEventWithRogueKeys(runId: string, seq: number) {
  await WorkflowRunEvent.collection.insertOne({
    eventId: `evt-raw-${runId}-${seq}`,
    runId: new mongoose.Types.ObjectId(runId),
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    seq,
    type: 'run:progressed',
    nodeId: 'node-rogue',
    occurredAt: new Date(),
    payload: { seq, status: 'running', stage: 'rogue-stage', secretLike: 'sk-should-not-leak', absolutePath: '/home/appuser/secret' },
  });
}

describe('US-J10-09 — GET /api/j10/workflows/:workflowId/runs (liste paginée)', () => {
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([Workflow.syncIndexes(), WorkflowRun.syncIndexes(), WorkflowRunEvent.syncIndexes()]);
  });

  beforeEach(async () => {
    const queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    app = makeApp(store);
    const owner = await User.create({
      email: `j10-wf-runs-list-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10wfrunslist${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-wf-runs-list-/i });
    await WorkflowRun.deleteMany({});
    await WorkflowRunEvent.deleteMany({});
    await Workflow.deleteMany({});
  });

  it('401 sans token', async () => {
    await seedWorkflow();
    const res = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/runs`);
    expect(res.status).toBe(401);
  });

  it('403 si le workflow appartient à un autre utilisateur', async () => {
    await seedWorkflow(OTHER_USER_ID);
    const res = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('WORKFLOW_FORBIDDEN');
  });

  it("404 si le workflow n'existe pas", async () => {
    const res = await request(app).get(`/api/j10/workflows/${OTHER_WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('WORKFLOW_NOT_FOUND');
  });

  it('400 INVALID_PARAMS si limit est hors bornes ou status invalide', async () => {
    await seedWorkflow();
    const resBadLimit = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/runs?limit=500`).set('Authorization', `Bearer ${token}`);
    expect(resBadLimit.status).toBe(400);
    expect(resBadLimit.body.code).toBe('INVALID_PARAMS');

    const resBadStatus = await request(app)
      .get(`/api/j10/workflows/${WORKFLOW_ID}/runs?status=not-a-status`)
      .set('Authorization', `Bearer ${token}`);
    expect(resBadStatus.status).toBe(400);
    expect(resBadStatus.body.code).toBe('INVALID_PARAMS');
  });

  it('200 liste whitelistée avec lastEvent réduit à la whitelist (pas de fuite de payload)', async () => {
    await seedWorkflow();
    const runId = await seedRun();
    await seedEvent(runId, 1, 'node-1');
    await seedEvent(runId, 3, 'node-2');
    // Event brut (hors validation Mongoose) avec clés non whitelistées : la route doit les filtrer.
    await seedRawEventWithRogueKeys(runId, 7);

    const res = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.runs)).toBe(true);
    expect(res.body.runs).toHaveLength(1);
    const run = res.body.runs[0];
    expect(run.runId).toBe(runId);
    expect(run.status).toBe('completed');
    expect(run.seq).toBe(3);
    // Dernier event (seq max = 7, doc brut) whitelisté : pas de clés hors whitelist.
    expect(run.lastEvent.seq).toBe(7);
    expect(run.lastEvent.type).toBe('run:progressed');
    expect(run.lastEvent.nodeId).toBe('node-rogue');
    expect(run.lastEvent.stage).toBe('rogue-stage');
    expect(run.lastEvent).not.toHaveProperty('secretLike');
    expect(run.lastEvent).not.toHaveProperty('absolutePath');
    expect(run.lastEvent).not.toHaveProperty('payload');
    // Aucun champ non whitelisté au niveau run.
    expect(run).not.toHaveProperty('budget');
    expect(run).not.toHaveProperty('idempotencyKey');
    expect(res.body.nextCursor).toBeNull();
  });

  it('filtre par status et pagine via cursor (limit=1 → nextCursor puis page 2)', async () => {
    await seedWorkflow();
    const older = await seedRun({
      status: 'completed',
      createdAt: new Date(Date.now() - 60_000),
      updatedAt: new Date(Date.now() - 60_000),
      queuedAt: new Date(Date.now() - 60_000),
    });
    const running = await seedRun({ status: 'running' });
    const newestCompleted = await seedRun({ status: 'completed' });

    const page1 = await request(app)
      .get(`/api/j10/workflows/${WORKFLOW_ID}/runs?status=completed&limit=1`)
      .set('Authorization', `Bearer ${token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.runs).toHaveLength(1);
    // Tri createdAt décroissant : le completed le plus récent en premier.
    expect(page1.body.runs[0].runId).toBe(newestCompleted);
    expect(page1.body.nextCursor).toMatch(/^[a-f\d]{24}$/i);

    const page2 = await request(app)
      .get(`/api/j10/workflows/${WORKFLOW_ID}/runs?status=completed&limit=1&cursor=${page1.body.nextCursor}`)
      .set('Authorization', `Bearer ${token}`);
    expect(page2.status).toBe(200);
    expect(page2.body.runs).toHaveLength(1);
    expect(page2.body.runs[0].runId).toBe(older);
    expect(page2.body.runs[0].status).toBe('completed');

    // Le run 'running' n'apparaît pas dans le filtre completed.
    expect(page1.body.runs[0].runId).not.toBe(running);
    expect(page2.body.runs[0].runId).not.toBe(running);
  });
});
