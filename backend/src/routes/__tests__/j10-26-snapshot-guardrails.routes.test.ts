import express, { type Express } from 'express';
import mongoose from 'mongoose';
import passport from 'passport';
import request from 'supertest';

import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';
import workflowsRoutes from '../workflows.routes';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { WorkflowEdge } from '../../models/WorkflowEdge.model';
import { AgentInstance } from '../../models/AgentInstance.model';
import { AgentPrototype } from '../../models/AgentPrototype.model';
import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';
import { WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

import '../../middleware/auth.middleware';

/**
 * US-J10-26 (insight-27 A2) — Guardrails anti-faux-succès :
 * - Voie A : TOUTE issue de snapshot est bloquante à la création de run
 *   (422 RUN_GRAPH_INVALID avec details), plus seulement GRAPH_CYCLE.
 * - Voie B : POST /api/workflows/:id/v2/instances exige prototypeId (400 sinon)
 *   et résout prototypeVersion depuis le prototype (updatedAt) si absent du body.
 */

const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70888';

let ownerId: string;
let token: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  app.use(passport.initialize());
  app.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: (_req, _res, next) => next() }));
  app.use('/api/workflows', workflowsRoutes);
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow J10-26 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedPrototype(overrides: Record<string, unknown> = {}) {
  return AgentPrototype.create({
    _id: new mongoose.Types.ObjectId(PROTOTYPE_ID),
    userId: new mongoose.Types.ObjectId(ownerId),
    name: 'Prototype J10-26',
    role: 'assistant',
    systemPrompt: 'Tu es un assistant de test.',
    llmProvider: 'openai',
    llmModel: 'gpt-5',
    capabilities: [],
    robotId: 'AR_001',
    isPrototype: true,
    persistenceConfig: {},
    ...overrides,
  });
}

async function seedAgentNodeWithInstance(
  options: { withPrototype?: boolean; withPrototypeVersion?: boolean; snapshotStatus?: 'ok' | 'orphaned' } = {},
) {
  const { withPrototype = true, withPrototypeVersion = true, snapshotStatus } = options;
  const instance = await AgentInstance.create({
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(ownerId),
    ...(withPrototype ? { prototypeId: new mongoose.Types.ObjectId(PROTOTYPE_ID) } : {}),
    ...(withPrototypeVersion ? { prototypeVersion: 'v1' } : {}),
    // US-J10-27 : marqueur orphelin (migration 015) — additif, optionnel
    ...(snapshotStatus ? { snapshotStatus } : {}),
    executionId: `exec-j1026-${Date.now()}`,
    status: 'stopped',
    name: 'Agent J10-26',
    role: 'assistant',
    systemPrompt: 'agent de test',
    llmProvider: 'openai',
    llmModel: 'gpt-5',
    capabilities: [],
    toolSelections: [],
    robotId: 'AR_001',
    position: { x: 0, y: 0 },
    metrics: { totalTokens: 0, totalErrors: 0, totalMediaGenerated: 0, callCount: 0 },
  });
  return WorkflowNodeV2.create({
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    ownerId: new mongoose.Types.ObjectId(ownerId),
    nodeType: 'agent',
    instanceId: instance._id,
    position: { x: 0, y: 0 },
  });
}

describe('US-J10-26 — Guardrails snapshot bloquants + prototypeId garanti', () => {
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
      WorkflowEdge.syncIndexes(),
      AgentInstance.syncIndexes(),
      AgentPrototype.syncIndexes(),
      User.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await Promise.all([
      Workflow.deleteMany({}),
      WorkflowRun.deleteMany({}),
      WorkflowNodeV2.deleteMany({}),
      WorkflowEdge.deleteMany({}),
      AgentInstance.deleteMany({}),
      AgentPrototype.deleteMany({}),
    ]);
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    app = makeApp(store);
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const owner = await User.create({
      email: `j10-26-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `j1026${suffix}`.slice(0, 30),
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    await seedWorkflow();
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-26-/i });
  });

  describe('Voie A — POST /api/j10/workflows/:workflowId/runs : issues bloquantes', () => {
    it('422 RUN_GRAPH_INVALID — instance agent sans prototypeId (nœud exclu silencieusement avant)', async () => {
      await seedAgentNodeWithInstance({ withPrototype: false });

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'j1026-no-proto-1', draftRevision: 'draft-v1' });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RUN_GRAPH_INVALID');
      expect(JSON.stringify(res.body.details)).toContain('prototypeId');
      expect(await WorkflowRun.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
    });

    it('422 RUN_GRAPH_INVALID — instance agent sans prototypeVersion', async () => {
      await seedAgentNodeWithInstance({ withPrototypeVersion: false });

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'j1026-no-version-1', draftRevision: 'draft-v1' });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RUN_GRAPH_INVALID');
      expect(JSON.stringify(res.body.details)).toContain('prototypeVersion');
      expect(await WorkflowRun.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
    });

    it('422 GRAPH_CYCLE — régression : boucle détectée garde son code dédié', async () => {
      const a = await seedAgentNodeWithInstance();
      const b = await seedAgentNodeWithInstance();
      await WorkflowEdge.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        userId: new mongoose.Types.ObjectId(ownerId),
        sourceNodeId: a._id,
        targetNodeId: b._id,
        edgeType: 'default',
      });
      await WorkflowEdge.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        userId: new mongoose.Types.ObjectId(ownerId),
        sourceNodeId: b._id,
        targetNodeId: a._id,
        edgeType: 'default',
      });

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'j1026-cycle-1', draftRevision: 'draft-v1' });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('GRAPH_CYCLE');
      expect(await WorkflowRun.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
    });

    it('US-J10-27 — 422 RUN_GRAPH_INVALID — instance orpheline : libellé explicite (non-régression #155)', async () => {
      await seedAgentNodeWithInstance({ withPrototype: false, snapshotStatus: 'orphaned' });

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'j1027-orphaned-1', draftRevision: 'draft-v1' });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RUN_GRAPH_INVALID');
      expect(JSON.stringify(res.body.details)).toContain('orphaned');
      expect(JSON.stringify(res.body.details)).toContain('prototypeId');
      expect(await WorkflowRun.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
    });

    it('201 — graphe valide avec prototype complet : run créé (régression)', async () => {
      await seedPrototype();
      await seedAgentNodeWithInstance({ withPrototype: true, withPrototypeVersion: true });

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'j1026-valid-1', draftRevision: 'draft-v1' });

      expect(res.status).toBe(201);
      expect(res.body.runId).toBeDefined();
      expect(await WorkflowRun.countDocuments({ workflowId: WORKFLOW_ID })).toBe(1);
    });
  });

  describe('Voie B — POST /api/workflows/:id/v2/instances : prototypeId requis', () => {
    it('400 — prototypeId absent du body', async () => {
      const res = await request(app)
        .post(`/api/workflows/${WORKFLOW_ID}/v2/instances`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          agentConfig: {
            name: 'Agent sans prototype',
            role: 'Testeur',
            configuration: { llmProvider: 'openai', llmModel: 'gpt-5', systemPrompt: 'test' },
          },
          position: { x: 100, y: 100 },
        });

      expect(res.status).toBe(400);
      expect(await AgentInstance.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
      expect(await WorkflowNodeV2.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
    });

    it('400 — prototypeId format invalide (pas un ObjectId)', async () => {
      const res = await request(app)
        .post(`/api/workflows/${WORKFLOW_ID}/v2/instances`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          agentConfig: {
            name: 'Agent prototype invalide',
            role: 'Testeur',
            prototypeId: 'not-an-objectid',
            configuration: { llmProvider: 'openai', llmModel: 'gpt-5', systemPrompt: 'test' },
          },
          position: { x: 100, y: 100 },
        });

      expect(res.status).toBe(400);
      expect(await AgentInstance.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
    });

    it('404 — prototypeId valide mais prototype introuvable', async () => {
      const res = await request(app)
        .post(`/api/workflows/${WORKFLOW_ID}/v2/instances`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          agentConfig: {
            name: 'Agent prototype fantôme',
            role: 'Testeur',
            prototypeId: '64b2f0c1a2b3c4d5e6f70999',
            configuration: { llmProvider: 'openai', llmModel: 'gpt-5', systemPrompt: 'test' },
          },
          position: { x: 100, y: 100 },
        });

      expect(res.status).toBe(404);
      expect(await AgentInstance.countDocuments({ workflowId: WORKFLOW_ID })).toBe(0);
    });

    it('201 — prototypeId valide, prototypeVersion résolu depuis le prototype (updatedAt)', async () => {
      const prototype = await seedPrototype();

      const res = await request(app)
        .post(`/api/workflows/${WORKFLOW_ID}/v2/instances`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          agentConfig: {
            name: 'Agent avec prototype',
            role: 'Testeur',
            prototypeId: PROTOTYPE_ID,
            configuration: { llmProvider: 'openai', llmModel: 'gpt-5', systemPrompt: 'test' },
          },
          position: { x: 100, y: 100 },
        });

      expect(res.status).toBe(201);
      const instance = await AgentInstance.findById(res.body.instance._id);
      expect(instance).not.toBeNull();
      expect(instance!.prototypeId?.toHexString()).toBe(PROTOTYPE_ID);
      expect(instance!.prototypeVersion).toBe(prototype.updatedAt?.toISOString());
    });

    it('201 — prototypeId + prototypeVersion fournis dans le body', async () => {
      await seedPrototype();

      const res = await request(app)
        .post(`/api/workflows/${WORKFLOW_ID}/v2/instances`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          agentConfig: {
            name: 'Agent avec version explicite',
            role: 'Testeur',
            prototypeId: PROTOTYPE_ID,
            prototypeVersion: 'v2-explicit',
            configuration: { llmProvider: 'openai', llmModel: 'gpt-5', systemPrompt: 'test' },
          },
          position: { x: 100, y: 100 },
        });

      expect(res.status).toBe(201);
      const instance = await AgentInstance.findById(res.body.instance._id);
      expect(instance!.prototypeVersion).toBe('v2-explicit');
    });
  });
});
