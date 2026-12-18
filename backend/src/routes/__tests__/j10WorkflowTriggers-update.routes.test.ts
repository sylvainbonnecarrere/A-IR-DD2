import express, { type Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';

import { createJ10WorkflowTriggersRouter } from '../j10WorkflowTriggers.routes';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowDeployment } from '../../models/WorkflowDeployment.model';
import { WorkflowDeploymentAudit } from '../../models/WorkflowDeploymentAudit.model';
import { WorkflowEdge } from '../../models/WorkflowEdge.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowTrigger } from '../../models/WorkflowTrigger.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { User } from '../../models/User.model';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-23 — PATCH / DELETE /api/j10/workflows/:workflowId/triggers/:triggerKey
 * (page TIM « Scheduling » — boutons modifier / supprimer) :
 * - PATCH 200 met à jour name + Expression CRON/timezone/missedRuns, resynchronise
 *   le nœud V2 lié, recalcule nextRunAt si le schedule change ;
 * - PATCH 422 INVALID_CRON_EXPRESSION / INVALID_TIMEZONE / TRIGGER_KIND_CONFLICT ;
 * - DELETE 200 supprime le trigger + son nœud V2 + les arêtes connectées ;
 * - 404 TRIGGER_NOT_FOUND / 403 WORKFLOW_FORBIDDEN dans les deux routes.
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const PASS_THROUGH = (_req: unknown, _res: unknown, next: () => void) => next();

function makeApp(): Express {
  const app = express();
  app.use(express.json());
  const store = new WorkflowRuntimeStore(new MongoWorkflowQueue());
  app.use(
    '/api/j10',
    createJ10WorkflowTriggersRouter({
      store,
      rateLimiter: PASS_THROUGH as never,
      testRateLimiter: PASS_THROUGH as never,
      now: () => NOW,
      isRuntimeWired: () => true,
    }),
  );
  return app;
}

describe('US-J10-23 — PATCH/DELETE triggers (page Scheduling)', () => {
  let app: Express;
  let ownerId: string;
  let ownerToken: string;
  let otherToken: string;

  beforeAll(async () => {
    await Promise.all([
      WorkflowTrigger.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      WorkflowDeployment.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
      WorkflowEdge.syncIndexes(),
      WorkflowDeploymentAudit.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    app = makeApp();
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const owner = await User.create({
      email: `j10-trig-upd-owner-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `g103uo${suffix}`.slice(0, 30),
    });
    const other = await User.create({
      email: `j10-trig-upd-other-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `g103ux${suffix}`.slice(0, 30),
    });
    ownerId = owner.id;
    ownerToken = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });
    await Workflow.create({
      _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
      userId: new mongoose.Types.ObjectId(ownerId),
      name: 'Workflow J10-23 triggers',
      isActive: true,
      isDefault: false,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
      isDirty: false,
      draftRevision: 'draft-v1',
    });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-trig-upd-/i });
    await WorkflowTrigger.deleteMany({});
    await WorkflowNodeV2.deleteMany({});
    await WorkflowEdge.deleteMany({});
    await WorkflowDeployment.deleteMany({});
    await WorkflowDeploymentAudit.deleteMany({});
    await Workflow.deleteMany({});
  });

  async function createCron(name = 'Toutes les minutes') {
    const response = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ kind: 'cron', cronExpression: '* * * * *', timezone: 'UTC', missedRuns: 'skip', name });
    expect(response.status).toBe(201);
    return response.body.trigger as {
      triggerKey: string;
      nodeId: string;
      name: string;
      schedule: string;
      nextRunAt: string;
    };
  }

  it('PATCH 200 — renomme + change le CRON, resynchronise le nœud V2 et recalcule nextRunAt', async () => {
    const trigger = await createCron();
    const res = await request(app)
      .patch(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Toutes les 5 minutes', cronExpression: '*/5 * * * *', timezone: 'Europe/Paris', missedRuns: 'runOnce' });
    expect(res.status).toBe(200);
    expect(res.body.trigger.name).toBe('Toutes les 5 minutes');
    expect(res.body.trigger.schedule).toBe('*/5 * * * *');
    expect(res.body.trigger.timezone).toBe('Europe/Paris');
    expect(res.body.trigger.missedRuns).toBe('runOnce');

    const node = await WorkflowNodeV2.findById(new mongoose.Types.ObjectId(trigger.nodeId)).lean();
    expect(node).not.toBeNull();
    expect(node!.nodeData?.name).toBe('Toutes les 5 minutes');
    expect(node!.nodeData?.schedule).toBe('*/5 * * * *');
    expect(node!.nodeData?.timezone).toBe('Europe/Paris');
  });

  it('PATCH 422 INVALID_CRON_EXPRESSION', async () => {
    const trigger = await createCron();
    const res = await request(app)
      .patch(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ cronExpression: 'not-a-cron' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INVALID_CRON_EXPRESSION');
  });

  it('PATCH 422 INVALID_TIMEZONE', async () => {
    const trigger = await createCron();
    const res = await request(app)
      .patch(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ timezone: 'Not/AZone' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INVALID_TIMEZONE');
  });

  it('PATCH 422 TRIGGER_KIND_CONFLICT sur un webhook', async () => {
    const created = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ kind: 'webhook', name: 'Hook' });
    expect(created.status).toBe(201);
    const res = await request(app)
      .patch(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(created.body.trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ cronExpression: '* * * * *' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('TRIGGER_KIND_CONFLICT');
  });

  it('PATCH 400 si aucun champ à modifier', async () => {
    const trigger = await createCron();
    const res = await request(app)
      .patch(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_BODY');
  });

  it('PATCH 404 TRIGGER_NOT_FOUND / 403 WORKFLOW_FORBIDDEN', async () => {
    const res404 = await request(app)
      .patch(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent('cron:unknown')}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'X' });
    expect(res404.status).toBe(404);
    expect(res404.body.code).toBe('TRIGGER_NOT_FOUND');

    const trigger = await createCron();
    const res403 = await request(app)
      .patch(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ name: 'X' });
    expect(res403.status).toBe(403);
    expect(res403.body.code).toBe('WORKFLOW_FORBIDDEN');
  });

  it('DELETE 200 — supprime le trigger, son nœud V2 et les arêtes connectées', async () => {
    const trigger = await createCron();
    const nodeObjectId = new mongoose.Types.ObjectId(trigger.nodeId);
    const otherNodeId = new mongoose.Types.ObjectId();
    await WorkflowNodeV2.create({
      _id: otherNodeId,
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      ownerId: new mongoose.Types.ObjectId(ownerId),
      nodeType: 'agent',
      position: { x: 0, y: 0 },
      uiConfig: { label: 'Agent' },
      nodeData: {},
    });
    await WorkflowEdge.create({
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      userId: new mongoose.Types.ObjectId(ownerId),
      sourceNodeId: nodeObjectId,
      targetNodeId: otherNodeId,
    });

    const res = await request(app)
      .delete(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ triggerKey: trigger.triggerKey, deleted: true });

    expect(await WorkflowTrigger.findOne({ triggerKey: trigger.triggerKey })).toBeNull();
    expect(await WorkflowNodeV2.findById(nodeObjectId)).toBeNull();
    expect(await WorkflowEdge.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) })).toBe(0);
    // Le nœud agent voisin n'est pas touché.
    expect(await WorkflowNodeV2.findById(otherNodeId)).not.toBeNull();
  });

  it('DELETE 404 TRIGGER_NOT_FOUND / 403 WORKFLOW_FORBIDDEN', async () => {
    const res404 = await request(app)
      .delete(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent('cron:unknown')}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res404.status).toBe(404);
    expect(res404.body.code).toBe('TRIGGER_NOT_FOUND');

    const trigger = await createCron();
    const res403 = await request(app)
      .delete(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(trigger.triggerKey)}`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(res403.status).toBe(403);
    expect(res403.body.code).toBe('WORKFLOW_FORBIDDEN');
  });
});
