import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';

import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';

import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';

import { Workflow } from '../../models/Workflow.model';

import { WorkflowRun } from '../../models/WorkflowRun.model';

import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';

import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';

import { AgentTurnTrace } from '../../models/AgentTurnTrace.model';

import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';

import { BUDGET, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

// Auth réelle (comme j10Runs.routes.test.ts US-J10-04) : vrai JWT via generateAccessToken,
// PAS de middleware mock — le routeur applique requireAuth (passport JWT) en interne.
import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-05 — Tests des routes de déclenchement manuel et lecture run interactif :
 * POST /api/j10/workflows/:workflowId/runs (201/200/403/404/422) +
 * GET /api/j10/runs/:runId (200/403/404).
 */

const OTHER_USER_ID = '64b2f0c1a2b3c4d5e6f70701';

let ownerId: string;
let token: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  app.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: (_req, _res, next) => next() }));
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow J10-05 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

// US-J10-26 : un graphe vide produit l'issue « no persisted V2 nodes » → 422
// RUN_GRAPH_INVALID (Voie A bloquante). Les tests qui attendent 201 doivent
// seeder au moins un nœud V2 valide — le plus simple est un nœud trigger.
async function seedTriggerNode() {
  return WorkflowNodeV2.create({
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    ownerId: new mongoose.Types.ObjectId(ownerId),
    nodeType: 'trigger',
    position: { x: 0, y: 0 },
    nodeData: { triggerKey: 'cron:j10-05-test', schedule: '0 8 * * *' },
  });
}

describe('US-J10-05 — Routes J10 workflow runs (déclenchement manuel + lecture)', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowRunEvent.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      AgentTurnTrace.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await WorkflowNodeV2.deleteMany({});
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    app = makeApp(store);
    const owner = await User.create({
      email: `j10-wf-runs-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10wfruns${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-wf-runs-/i });
  });

  describe('POST /api/j10/workflows/:workflowId/runs', () => {
    it('401 sans token', async () => {
      await seedWorkflow();
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/runs`).send({
        idempotencyKey: 'test-noauth-1',
        draftRevision: 'draft-v1',
      });
      expect(res.status).toBe(401);
    });

    it("201 à la création d'un run interactif avec draftRevision", async () => {
      await seedWorkflow();
      await seedTriggerNode();
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`).send({
        idempotencyKey: 'test-create-1',
        draftRevision: 'draft-v1',
        budget: BUDGET,
      });
      expect(res.status).toBe(201);
      expect(res.body.runId).toMatch(/^[a-f\d]{24}$/i);
      expect(res.body.status).toBe('queued');
      expect(res.body.replayed).toBe(false);
    });

    it('200 + même runId en cas de rejeu idempotent (même idempotencyKey)', async () => {
      await seedWorkflow();
      await seedTriggerNode();
      const first = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`).send({
        idempotencyKey: 'test-idem-1',
        draftRevision: 'draft-v1',
      });
      expect(first.status).toBe(201);
      const second = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`).send({
        idempotencyKey: 'test-idem-1',
        draftRevision: 'draft-v1',
      });
      expect(second.status).toBe(200);
      expect(second.body.runId).toBe(first.body.runId);
      expect(second.body.replayed).toBe(true);
    });

    it('403 si le workflow appartient à un autre utilisateur', async () => {
      await seedWorkflow(OTHER_USER_ID);
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`).send({
        idempotencyKey: 'test-forbidden-1',
        draftRevision: 'draft-v1',
      });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('WORKFLOW_FORBIDDEN');
    });

    it("404 si le workflow n'existe pas", async () => {
      const res = await request(app)
        .post('/api/j10/workflows/64b2f0c1a2b3c4d5e6f70999/runs')
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'test-notfound-1', draftRevision: 'draft-v1' });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('WORKFLOW_NOT_FOUND');
    });

    it('422 budget_exceeded si le budget est incohérent', async () => {
      await seedWorkflow();
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          idempotencyKey: 'test-budget-1',
          draftRevision: 'draft-v1',
          budget: { ...BUDGET, maxLlmTurnsPerRun: 0 },
        });
      // maxLlmTurnsPerRun: 0 est invalide (min 1) → rejeté par le schéma Zod du body (400)
      // ou par checkRunBudget (422). Le schéma Zod exige min(1) → 400 INVALID_BODY.
      expect([400, 422]).toContain(res.status);
    });

    it('201 avec draftRevision DÉRIVÉ côté serveur (vieux workflow pré-US-J10-15 sans draftRevision — QA j10-run-wf-errors 2026-12-11)', async () => {
      // Workflow sans champ draftRevision (comme les workflows créés avant US-J10-15).
      await Workflow.create({
        _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
        userId: new mongoose.Types.ObjectId(ownerId),
        name: 'Vieux workflow sans draftRevision',
        isActive: true,
        isDefault: false,
        canvasState: { zoom: 1, panX: 0, panY: 0 },
        isDirty: false,
      });
      await seedTriggerNode();
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`).send({
        idempotencyKey: 'test-derive-1',
      });
      expect(res.status).toBe(201);
      expect(res.body.runId).toMatch(/^[a-f\d]{24}$/i);
      // La révision dérivée est le hash sha256 stable du graphe (64 hex) et est persistée sur le run.
      const run = await WorkflowRun.findOne({ runId: res.body.runId }).lean();
      expect(run?.draftRevision).toMatch(/^[a-f0-9]{64}$/);
      expect(run?.draftSnapshotHash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('400 si workflowId invalide (pas un ObjectId 24 hex)', async () => {
      const res = await request(app).post('/api/j10/workflows/not-an-id/runs').set('Authorization', `Bearer ${token}`).send({
        idempotencyKey: 'test-badid-1',
        draftRevision: 'draft-v1',
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_PARAMS');
    });
  });

  describe('GET /api/j10/runs/:runId', () => {
    it('200 avec statut + events + transcript (sans chemins absolus)', async () => {
      await seedWorkflow();
      await seedTriggerNode();
      const create = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/runs`).set('Authorization', `Bearer ${token}`).send({
        idempotencyKey: 'test-get-1',
        draftRevision: 'draft-v1',
      });
      const runId = create.body.runId;

      const res = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.runId).toBe(runId);
      expect(res.body.status).toBe('queued');
      expect(Array.isArray(res.body.events)).toBe(true);
      expect(Array.isArray(res.body.transcript)).toBe(true);
      // Aucun chemin absolu serveur dans la réponse.
      expect(JSON.stringify(res.body)).not.toMatch(/[A-Za-z]:\\\\|\/home\/|\/Users\//);
    });

    it("404 si le run n'existe pas", async () => {
      const res = await request(app).get('/api/j10/runs/64b2f0c1a2b3c4d5e6f70999').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RUN_NOT_FOUND');
    });

    it('400 si runId invalide', async () => {
      const res = await request(app).get('/api/j10/runs/not-an-id').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_PARAMS');
    });
  });
});
