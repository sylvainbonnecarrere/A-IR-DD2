import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10RunsRouter } from '../j10Runs.routes';

import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';

import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';

import { Workflow } from '../../models/Workflow.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';

import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

import { BUDGET, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

import { buildWorkflowRun, buildWorkflowRunEvent } from '../../domain/workflow/workflowRun.contract';

/**
 * US-EZIM-G2-03 — waiting_human utilisable par stepId dans la Supervision.
 * - GET /api/j10/runs/:runId/trace expose `pendingHumanSteps[]` :
 *   events run:waiting_human non résolus (pas de run:human_input avec même stepId/toolCallId) ;
 * - POST /api/j10/runs/:runId/human-input accepte `stepId?` additif :
 *   409 STEP_NOT_WAITING_HUMAN si le stepId ne correspond à aucune attente en cours ;
 *   stepId persisté dans l'event run:human_input et le job de reprise.
 */

const RUN_WAITING_ID = '64b2f0c1a2b3c4d5e6f70851';
const RUN_RUNNING_ID = '64b2f0c1a2b3c4d5e6f70852';
const STEP_ID = 'step-validate-001';
const TOOL_CALL_ID = '64b2f0c1a2b3c4d5e6f70999';

let ownerId: string;
let token: string;
let otherToken: string;
let store: WorkflowRuntimeStore;

function makeApp(runtimeStore: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  app.use(
    '/api/j10/runs',
    createJ10RunsRouter({
      workspace: { rootPath: '/tmp/j10-g2-03-test' } as never,
      store: runtimeStore,
      rateLimiter: (_req, _res, next) => next(),
    }),
  );
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow G2-03 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedWaitingHumanRun() {
  const run = buildWorkflowRun({
    runId: RUN_WAITING_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: ownerId,
    origin: 'interactive_test',
    mode: 'interactive',
    executionLocus: 'server',
    idempotencyKey: 'g2-03:waiting:test',
    budget: BUDGET,
    draftRevision: 'draft-v1',
  });
  await WorkflowRun.fromContract(run).save();

  // Transitions : queued → running → waiting_human
  await store.transitionRun(RUN_WAITING_ID, 'queued', 'running');
  await store.transitionRun(RUN_WAITING_ID, 'running', 'waiting_human');

  // Event run:waiting_human avec stepId (top-level) + payload minimal
  // (RunLifecycleEventPayloadSchema est strict : pas de toolCallId dans le payload).
  const event = buildWorkflowRunEvent(
    { runId: RUN_WAITING_ID, workflowId: WORKFLOW_ID, seq: 2 },
    {
      type: 'run:waiting_human',
      stepId: STEP_ID,
      nodeId: 'node-1',
      payload: { message: 'Validation humaine requise' },
    },
  );
  await WorkflowRunEvent.fromContract(event).save();
  await WorkflowRun.updateOne({ runId: new mongoose.Types.ObjectId(RUN_WAITING_ID) }, { seq: 3 });
}

async function seedRunningRun() {
  const run = buildWorkflowRun({
    runId: RUN_RUNNING_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: ownerId,
    origin: 'interactive_test',
    mode: 'interactive',
    executionLocus: 'server',
    idempotencyKey: 'g2-03:running:test',
    budget: BUDGET,
    draftRevision: 'draft-v1',
  });
  await WorkflowRun.fromContract(run).save();
  await store.transitionRun(RUN_RUNNING_ID, 'queued', 'running');
}

describe('US-EZIM-G2-03 — waiting_human par stepId', () => {
  let app: Express;

  beforeEach(async () => {
    await Workflow.deleteMany({});
    await WorkflowRun.deleteMany({});
    await WorkflowRunEvent.deleteMany({});
    await WorkflowQueueJob.deleteMany({});
    await User.deleteMany({});

    store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }), { rootPath: '/tmp/j10-g2-03-test' } as never);
    app = makeApp(store);

    const owner = await User.create({
      email: `j10-g2-03-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10g203${Date.now()}`,
    });
    const other = await User.create({
      email: `j10-g2-03-other-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10g203oth${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });

    await seedWorkflow();
  });

  afterEach(async () => {
    await Workflow.deleteMany({});
    await WorkflowRun.deleteMany({});
    await WorkflowRunEvent.deleteMany({});
    await WorkflowQueueJob.deleteMany({});
    await User.deleteMany({});
  });

  describe('GET /api/j10/runs/:runId/trace — pendingHumanSteps', () => {
    it('retourne pendingHumanSteps[] avec le stepId en attente', async () => {
      await seedWaitingHumanRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_WAITING_ID}/trace`).set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.pendingHumanSteps).toBeDefined();
      expect(Array.isArray(res.body.pendingHumanSteps)).toBe(true);
      expect(res.body.pendingHumanSteps).toHaveLength(1);
      expect(res.body.pendingHumanSteps[0]).toMatchObject({
        stepId: STEP_ID,
        nodeId: 'node-1',
      });
      expect(res.body.pendingHumanSteps[0].occurredAt).toBeDefined();
    });

    it('retourne pendingHumanSteps[] vide si aucun waiting_human', async () => {
      await seedRunningRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_RUNNING_ID}/trace`).set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.pendingHumanSteps).toEqual([]);
    });

    it('ne liste pas un stepId déjà résolu par run:human_input', async () => {
      await seedWaitingHumanRun();

      // Résoudre le step avec human-input (stepId en top-level, payload whitelisté)
      const resolveEvent = buildWorkflowRunEvent(
        { runId: RUN_WAITING_ID, workflowId: WORKFLOW_ID, seq: 3 },
        {
          type: 'run:human_input',
          stepId: STEP_ID,
          payload: { decision: 'approve', toolCallId: TOOL_CALL_ID },
        },
      );
      await WorkflowRunEvent.fromContract(resolveEvent).save();
      await WorkflowRun.updateOne({ runId: new mongoose.Types.ObjectId(RUN_WAITING_ID) }, { seq: 4 });
      await store.transitionRun(RUN_WAITING_ID, 'waiting_human', 'running');

      const res = await request(app).get(`/api/j10/runs/${RUN_WAITING_ID}/trace`).set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.pendingHumanSteps).toEqual([]);
    });

    it('404 RUN_NOT_FOUND si run inconnu', async () => {
      const res = await request(app).get('/api/j10/runs/64b2f0c1a2b3c4d5e6f70899/trace').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
    });

    it('403 RUN_FORBIDDEN si le run appartient à un autre utilisateur', async () => {
      await seedWaitingHumanRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_WAITING_ID}/trace`).set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(403);
    });
  });

  describe('POST /api/j10/runs/:runId/human-input — stepId additif', () => {
    it('200 avec stepId valide correspondant à une attente en cours', async () => {
      await seedWaitingHumanRun();

      const res = await request(app)
        .post(`/api/j10/runs/${RUN_WAITING_ID}/human-input`)
        .set('Authorization', `Bearer ${token}`)
        .send({ decision: 'approve', stepId: STEP_ID, toolCallId: TOOL_CALL_ID, input: 'OK' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('running');

      // stepId persisté dans l'event
      const event = await WorkflowRunEvent.findOne({
        runId: new mongoose.Types.ObjectId(RUN_WAITING_ID),
        type: 'run:human_input',
      }).lean();
      expect(event).not.toBeNull();
      expect(event!.stepId).toBe(STEP_ID);
      expect(event!.payload).toMatchObject({ decision: 'approve', toolCallId: TOOL_CALL_ID });

      // stepId persisté dans le job de reprise
      const job = await WorkflowQueueJob.findOne({
        runId: new mongoose.Types.ObjectId(RUN_WAITING_ID),
        status: 'pending',
        'payload.humanInput': { $exists: true },
      }).lean();
      expect(job).not.toBeNull();
      expect((job!.payload as Record<string, unknown>).humanInput).toMatchObject({ stepId: STEP_ID });
    });

    it('409 STEP_NOT_WAITING_HUMAN si stepId ne correspond à aucune attente', async () => {
      await seedWaitingHumanRun();

      const res = await request(app)
        .post(`/api/j10/runs/${RUN_WAITING_ID}/human-input`)
        .set('Authorization', `Bearer ${token}`)
        .send({ decision: 'approve', stepId: 'step-inconnu-999' });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('STEP_NOT_WAITING_HUMAN');
    });

    it('422 INVALID_BODY si stepId > 160 caractères', async () => {
      await seedWaitingHumanRun();

      const res = await request(app)
        .post(`/api/j10/runs/${RUN_WAITING_ID}/human-input`)
        .set('Authorization', `Bearer ${token}`)
        .send({ decision: 'approve', stepId: 'x'.repeat(161) });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('INVALID_BODY');
    });

    it('200 sans stepId (comportement US-J10-10 inchangé)', async () => {
      await seedWaitingHumanRun();

      const res = await request(app)
        .post(`/api/j10/runs/${RUN_WAITING_ID}/human-input`)
        .set('Authorization', `Bearer ${token}`)
        .send({ decision: 'approve', toolCallId: TOOL_CALL_ID });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('running');
    });

    it("409 RUN_NOT_WAITING_HUMAN si le run n'est pas en waiting_human", async () => {
      await seedRunningRun();

      const res = await request(app)
        .post(`/api/j10/runs/${RUN_RUNNING_ID}/human-input`)
        .set('Authorization', `Bearer ${token}`)
        .send({ decision: 'approve', stepId: STEP_ID });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RUN_NOT_WAITING_HUMAN');
    });
  });
});
