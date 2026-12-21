import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import workflowsRouter from '../workflows.routes';

import { Workflow } from '../../models/Workflow.model';
import { AgentInstance } from '../../models/AgentInstance.model';
import { AgentPrototype } from '../../models/AgentPrototype.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';

import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-28 — Reattach-in-place d'une instance orpheline.
 * PUT /api/workflows/:id/v2/instances/:instanceId/prototype
 * - 200 : prototypeId + prototypeVersion + snapshotStatus:'ok' posés sur l'instance EXISTANTE
 * - 404 prototype inconnu/autre user, instance introuvable, workflow introuvable
 * - 400 ObjectId invalide (sanitizer CodeQL explicite)
 * - 409 INSTANCE_NOT_ORPHANED si déjà réparée (idempotence : 2e appel 409)
 * - 403/404 ownership
 *
 * Règles insight-34 : seed raw ⇒ deleteMany({}) explicite en beforeEach ;
 * executionId uniques ; imports statiques.
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70900';
const INSTANCE_ID = '64b2f0c1a2b3c4d5e6f70901';
const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70902';
const OTHER_USER_ID = '64b2f0c1a2b3c4d5e6f70903';

let ownerId: string;
let token: string;

function makeApp() {
  const app: Express = express();
  app.use(express.json());
  app.use('/api/workflows', workflowsRouter);
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow J10-28 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
  });
}

async function seedPrototype(userId: string = ownerId) {
  return AgentPrototype.create({
    _id: new mongoose.Types.ObjectId(PROTOTYPE_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Prototype Test',
    role: 'tester',
    systemPrompt: 'You are a test agent.',
    llmProvider: 'openai',
    llmModel: 'gpt-4',
    robotId: 'AR_001',
  });
}

/** Instance orpheline (snapshotStatus:'orphaned', pas de prototypeId) — seed raw. */
async function seedOrphanedInstance() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('DB not connected');
  await db.collection('agent_instances').insertOne({
    _id: new mongoose.Types.ObjectId(INSTANCE_ID),
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(ownerId),
    executionId: `exec-orphan-${Date.now()}`,
    status: 'completed',
    name: 'Orphaned Instance',
    role: 'tester',
    systemPrompt: 'test',
    llmProvider: 'openai',
    llmModel: 'gpt-4',
    robotId: 'AR_001',
    position: { x: 0, y: 0 },
    snapshotStatus: 'orphaned',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/** Instance déjà réparée (snapshotStatus:'ok' + prototypeId). */
async function seedRepairedInstance() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('DB not connected');
  await db.collection('agent_instances').insertOne({
    _id: new mongoose.Types.ObjectId(INSTANCE_ID),
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(ownerId),
    executionId: `exec-repaired-${Date.now()}`,
    status: 'completed',
    name: 'Repaired Instance',
    role: 'tester',
    systemPrompt: 'test',
    llmProvider: 'openai',
    llmModel: 'gpt-4',
    robotId: 'AR_001',
    position: { x: 0, y: 0 },
    prototypeId: new mongoose.Types.ObjectId(PROTOTYPE_ID),
    prototypeVersion: '2026-12-21T00:00:00.000Z',
    snapshotStatus: 'ok',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

describe('US-J10-28 — Reattach-in-place (PUT /v2/instances/:instanceId/prototype)', () => {
  let app: Express;

  beforeAll(async () => {
    await Promise.all([Workflow.syncIndexes(), AgentInstance.syncIndexes(), AgentPrototype.syncIndexes(), WorkflowNodeV2.syncIndexes()]);
  });

  beforeEach(async () => {
    // Insight-34 : cleanup explicite pour les collections seedées en raw.
    await AgentInstance.deleteMany({});
    await AgentPrototype.deleteMany({});
    await Workflow.deleteMany({});
    await WorkflowNodeV2.deleteMany({});
    if (mongoose.connection.db) {
      await mongoose.connection.db.collection('agent_instances').deleteMany({});
    }
    app = makeApp();
    const owner = await User.create({
      email: `j10-28-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j1028${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    await User.create({
      email: `j10-28-other-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j1028other${Date.now()}`,
    });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-28-/i });
  });

  it('200 : reattach-in-place pose prototypeId + prototypeVersion + snapshotStatus:ok', async () => {
    await seedWorkflow();
    await seedPrototype();
    await seedOrphanedInstance();

    const res = await request(app)
      .put(`/api/workflows/${WORKFLOW_ID}/v2/instances/${INSTANCE_ID}/prototype`)
      .set('Authorization', `Bearer ${token}`)
      .send({ prototypeId: PROTOTYPE_ID });

    expect(res.status).toBe(200);
    expect(res.body.instance._id).toBe(INSTANCE_ID);
    expect(res.body.instance.prototypeId).toBe(PROTOTYPE_ID);
    expect(res.body.instance.snapshotStatus).toBe('ok');
    expect(res.body.instance.prototypeVersion).toBeDefined();

    // Vérification en base : l'instance EXISTANTE est mise à jour (pas de nouvelle).
    const instance = await AgentInstance.findById(INSTANCE_ID).lean();
    expect(instance?.prototypeId?.toHexString()).toBe(PROTOTYPE_ID);
    expect(instance?.snapshotStatus).toBe('ok');
    const count = await AgentInstance.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
    expect(count).toBe(1); // pas de nouvelle instance créée
  });

  it("409 INSTANCE_NOT_ORPHANED si l'instance est déjà réparée (2e appel)", async () => {
    await seedWorkflow();
    await seedPrototype();
    await seedRepairedInstance();

    const res = await request(app)
      .put(`/api/workflows/${WORKFLOW_ID}/v2/instances/${INSTANCE_ID}/prototype`)
      .set('Authorization', `Bearer ${token}`)
      .send({ prototypeId: PROTOTYPE_ID });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSTANCE_NOT_ORPHANED');
  });

  it('404 prototype inconnu', async () => {
    await seedWorkflow();
    await seedOrphanedInstance();

    const res = await request(app)
      .put(`/api/workflows/${WORKFLOW_ID}/v2/instances/${INSTANCE_ID}/prototype`)
      .set('Authorization', `Bearer ${token}`)
      .send({ prototypeId: '64b2f0c1a2b3c4d5e6f70999' });

    expect(res.status).toBe(404);
  });

  it('404 prototype appartient à un autre utilisateur', async () => {
    await seedWorkflow();
    await seedPrototype(OTHER_USER_ID);
    await seedOrphanedInstance();

    const res = await request(app)
      .put(`/api/workflows/${WORKFLOW_ID}/v2/instances/${INSTANCE_ID}/prototype`)
      .set('Authorization', `Bearer ${token}`)
      .send({ prototypeId: PROTOTYPE_ID });

    expect(res.status).toBe(404);
  });

  it('400 prototypeId invalide (pas un ObjectId 24 hex)', async () => {
    await seedWorkflow();
    await seedOrphanedInstance();

    const res = await request(app)
      .put(`/api/workflows/${WORKFLOW_ID}/v2/instances/${INSTANCE_ID}/prototype`)
      .set('Authorization', `Bearer ${token}`)
      .send({ prototypeId: 'not-an-object-id' });

    expect(res.status).toBe(400);
  });

  it('404 instance introuvable', async () => {
    await seedWorkflow();
    await seedPrototype();

    const res = await request(app)
      .put(`/api/workflows/${WORKFLOW_ID}/v2/instances/64b2f0c1a2b3c4d5e6f70998/prototype`)
      .set('Authorization', `Bearer ${token}`)
      .send({ prototypeId: PROTOTYPE_ID });

    expect(res.status).toBe(404);
  });

  it('404 workflow introuvable', async () => {
    await seedPrototype();
    await seedOrphanedInstance();

    const res = await request(app)
      .put(`/api/workflows/64b2f0c1a2b3c4d5e6f70997/v2/instances/${INSTANCE_ID}/prototype`)
      .set('Authorization', `Bearer ${token}`)
      .send({ prototypeId: PROTOTYPE_ID });

    expect(res.status).toBe(404);
  });

  it('401 sans token', async () => {
    const res = await request(app)
      .put(`/api/workflows/${WORKFLOW_ID}/v2/instances/${INSTANCE_ID}/prototype`)
      .send({ prototypeId: PROTOTYPE_ID });

    expect(res.status).toBe(401);
  });
});
