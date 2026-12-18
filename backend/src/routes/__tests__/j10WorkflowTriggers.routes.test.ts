import { createHmac } from 'crypto';

import express, { type Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';

import { createJ10WorkflowTriggersRouter, serializeTrigger, type J10WorkflowTriggersRouterDeps } from '../j10WorkflowTriggers.routes';
import { createJ10WebhooksRouter } from '../j10Webhooks.routes';
import { buildDeployment } from '../../domain/workflow/workflowDeployment.contract';
import { buildWorkflowRelease } from '../../domain/workflow/workflowRelease.contract';
import { computeReleaseContentHash } from '../../domain/workflow/releaseHash';
import { buildWorkflowTrigger } from '../../domain/workflow/workflowTrigger.contract';
import { createJ10TriggerTestRateLimiter } from '../../middleware/rateLimiter';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowDeployment, toDeploymentContract } from '../../models/WorkflowDeployment.model';
import { WorkflowDeploymentAudit } from '../../models/WorkflowDeploymentAudit.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { WorkflowRelease } from '../../models/WorkflowRelease.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowTrigger, toTriggerContract } from '../../models/WorkflowTrigger.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { WebhookSecret } from '../../models/WebhookSecret.model';
import { User } from '../../models/User.model';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { buildReleaseSnapshotFromGraph } from '../../services/j10/releaseSnapshotBuilder';
import { TriggerScheduler } from '../../services/j10/triggerScheduler.service';
import { vaultWebhookSecretResolver, WebhookReceiver } from '../../services/j10/webhookReceiver.service';
import { WebhookVaultUnavailableError } from '../../services/j10/webhookSecretVault.service';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { generateAccessToken } from '../../utils/jwt';

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const PASS_THROUGH = (_req: unknown, _res: unknown, next: () => void) => next();

interface TestContext {
  app: Express;
  store: WorkflowRuntimeStore;
  scheduler: TriggerScheduler;
}

function makeContext(overrides: Partial<J10WorkflowTriggersRouterDeps> = {}): TestContext {
  const app = express();
  app.use('/api/j10/webhooks', express.raw({ type: () => true, limit: '256kb' }));
  app.use(express.json());
  const store = new WorkflowRuntimeStore(new MongoWorkflowQueue());
  const scheduler = new TriggerScheduler({ store, now: () => NOW, isRuntimeWired: () => true });
  const receiver = new WebhookReceiver(scheduler, store, vaultWebhookSecretResolver);
  app.use(
    '/api/j10',
    createJ10WorkflowTriggersRouter({
      store,
      scheduler,
      receiver,
      rateLimiter: PASS_THROUGH as never,
      testRateLimiter: PASS_THROUGH as never,
      now: () => NOW,
      isRuntimeWired: () => true,
      ...overrides,
    }),
  );
  app.use('/api/j10', createJ10WebhooksRouter({ store, scheduler, receiver, rateLimiter: PASS_THROUGH as never, now: () => NOW }));
  return { app, store, scheduler };
}

describe('US-EZIM-G1-03 — routes de triggers configurables', () => {
  let context: TestContext;
  let ownerId: string;
  let ownerToken: string;
  let otherId: string;
  let otherToken: string;

  beforeAll(async () => {
    await Promise.all([
      WorkflowTrigger.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      WorkflowDeployment.syncIndexes(),
      WorkflowRelease.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
      WorkflowDeploymentAudit.syncIndexes(),
      WebhookSecret.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    context = makeContext();
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const owner = await User.create({
      email: `j10-g1-03-owner-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `g103o${suffix}`.slice(0, 30),
    });
    const other = await User.create({
      email: `j10-g1-03-other-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `g103x${suffix}`.slice(0, 30),
    });
    ownerId = owner.id;
    ownerToken = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    otherId = other.id;
    otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });
    await Workflow.create({
      _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
      userId: new mongoose.Types.ObjectId(ownerId),
      name: 'Workflow G1-03',
      isActive: true,
      isDefault: false,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
      isDirty: false,
      draftRevision: 'draft-v1',
    });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-g1-03-/i });
  });

  async function createTrigger(body: Record<string, unknown>, token = ownerToken) {
    return request(context.app).post(`/api/j10/workflows/${WORKFLOW_ID}/triggers`).set('Authorization', `Bearer ${token}`).send(body);
  }

  async function createCron(schedule = '* * * * *') {
    const response = await createTrigger({
      kind: 'cron',
      cronExpression: schedule,
      timezone: 'UTC',
      missedRuns: 'skip',
      name: 'Toutes les minutes',
    });
    expect(response.status).toBe(201);
    return response.body.trigger as { triggerKey: string; nextRunAt: string; armed: boolean; status: string };
  }

  async function activate() {
    const built = await buildReleaseSnapshotFromGraph(WORKFLOW_ID);
    expect(built.issues).toEqual([]);
    const version = (await WorkflowRelease.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) })) + 1;
    const release = buildWorkflowRelease({
      releaseId: new mongoose.Types.ObjectId().toHexString(),
      workflowId: WORKFLOW_ID,
      version,
      authorUserId: ownerId,
      validation: { status: 'valid', issues: [] },
      snapshot: built.snapshot,
      createdAt: NOW,
    });
    await WorkflowRelease.fromContract(release).save();
    const deploymentDoc = await context.store.findDeployment(WORKFLOW_ID);
    const current = deploymentDoc
      ? toDeploymentContract(deploymentDoc)
      : buildDeployment({
          deploymentId: new mongoose.Types.ObjectId().toHexString(),
          workflowId: WORKFLOW_ID,
        });
    const active = buildDeployment({
      ...current,
      status: 'active',
      activeReleaseId: release.releaseId,
      updatedAt: NOW,
    });
    await context.store.saveDeployment(active);
    await context.scheduler.syncAllTriggers(NOW);
    return { release, deployment: active };
  }

  it('crée un CRON persistant avec son nœud V2, armed effectif et nextRunAt', async () => {
    const trigger = await createCron();
    expect(trigger.armed).toBe(true);
    expect(trigger.status).toBe('configured');
    expect(trigger.nextRunAt).toBe('2026-12-08T10:01:00.000Z');
    const document = await WorkflowTrigger.findOne({ triggerKey: trigger.triggerKey }).lean();
    expect(document?.armed).toBeUndefined();
    expect(document?.timezone).toBe('UTC');
    const node = await WorkflowNodeV2.findOne({ 'nodeData.triggerKey': trigger.triggerKey }).lean();
    expect(node?.nodeType).toBe('trigger');
    expect(node?.nodeData?.schedule).toBe('* * * * *');
  });

  it.each([
    { enabled: true, armed: true, status: 'armed' },
    { enabled: true, armed: false, status: 'disarmed' },
    { enabled: false, armed: true, status: 'blocked' },
    { enabled: false, armed: false, status: 'disarmed' },
  ])('matrice enabled=$enabled × armed=$armed → $status', ({ enabled, armed, status }) => {
    const trigger = buildWorkflowTrigger({
      triggerId: '64b2f0c1a2b3c4d5e6f70803',
      workflowId: WORKFLOW_ID,
      deploymentId: '64b2f0c1a2b3c4d5e6f70802',
      nodeId: 'node-matrix',
      triggerKey: 'cron:matrix',
      kind: 'cron',
      schedule: '* * * * *',
      timezone: 'UTC',
      missedRuns: 'skip',
      armed,
      now: NOW,
    });
    const serialized = serializeTrigger(trigger, {
      req: {} as never,
      deployment: { status: 'active', killSwitch: false } as never,
      release: { snapshot: { nodes: [{ kind: 'trigger', triggerKey: trigger.triggerKey, enabled }] } } as never,
      now: NOW,
    });

    expect(serialized).toEqual(expect.objectContaining({ enabled, armed, status }));
    if (!armed) expect(serialized.nextRunAt).toBeUndefined();
  });

  it('refuse CRON et timezone invalides sans écriture', async () => {
    const cron = await createTrigger({ kind: 'cron', cronExpression: 'invalid', timezone: 'UTC', missedRuns: 'skip' });
    expect(cron.status).toBe(422);
    expect(cron.body.code).toBe('INVALID_CRON_EXPRESSION');
    const timezone = await createTrigger({ kind: 'cron', cronExpression: '* * * * *', timezone: 'Mars/Olympus', missedRuns: 'skip' });
    expect(timezone.status).toBe(422);
    expect(timezone.body.code).toBe('INVALID_TIMEZONE');
    expect(await WorkflowTrigger.countDocuments()).toBe(0);
    expect(await WorkflowNodeV2.countDocuments()).toBe(0);
  });

  it('liste un webhook sans secret ni référence vault et expose seulement son URL publique', async () => {
    const created = await createTrigger({ kind: 'webhook', name: 'Hook de test' });
    expect(created.status).toBe(201);
    expect(created.body.trigger.webhookUrl).toContain(`/api/j10/webhooks/${encodeURIComponent(created.body.trigger.triggerKey)}`);
    expect(JSON.stringify(created.body)).not.toContain('webhookSecretRef');
    expect(JSON.stringify(created.body)).not.toContain('vault://');

    const list = await request(context.app).get(`/api/j10/workflows/${WORKFLOW_ID}/triggers`).set('Authorization', `Bearer ${ownerToken}`);
    expect(list.status).toBe(200);
    expect(list.body.triggers).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain('webhookSecretRef');
    expect(JSON.stringify(list.body)).not.toContain('vault://');
    expect(JSON.stringify(list.body)).not.toContain('encryptedValue');

    const document = await WorkflowTrigger.findOne({ triggerKey: created.body.trigger.triggerKey }).lean();
    expect(document?.webhookSecretRef).toMatch(/^vault:\/\//);
    const secret = await vaultWebhookSecretResolver(document!.webhookSecretRef!, ownerId);
    expect(secret).toBeTruthy();
    expect(JSON.stringify(created.body)).not.toContain(secret!);
    expect(JSON.stringify(list.body)).not.toContain(secret!);
  });

  it('retourne 401/403/404 selon authentification et ownership', async () => {
    const anonymous = await request(context.app).get(`/api/j10/workflows/${WORKFLOW_ID}/triggers`);
    expect(anonymous.status).toBe(401);
    const forbidden = await request(context.app)
      .get(`/api/j10/workflows/${WORKFLOW_ID}/triggers`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(forbidden.status).toBe(403);
    const missing = await request(context.app)
      .get(`/api/j10/workflows/64b2f0c1a2b3c4d5e6f70999/triggers`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(missing.status).toBe(404);
  });

  it('retourne 404 TRIGGER_NOT_FOUND pour arm, disarm et test sur une clé absente', async () => {
    for (const action of ['arm', 'disarm', 'test']) {
      const response = await request(context.app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/cron:missing/${action}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({});
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('TRIGGER_NOT_FOUND');
    }
  });

  it('refuse arm sans déploiement actif puis gère arm/disarm atomiques et leurs 409', async () => {
    const trigger = await createCron();
    const inactive = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/arm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(inactive.status).toBe(422);
    expect(inactive.body.code).toBe('DEPLOYMENT_NOT_ACTIVE');

    await activate();
    const disarm = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/disarm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(disarm.status).toBe(200);
    expect(disarm.body.trigger.armed).toBe(false);
    expect(disarm.body.trigger.status).toBe('disarmed');
    expect(disarm.body.trigger.nextRunAt).toBeUndefined();

    const arm = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/arm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(arm.status).toBe(200);
    expect(arm.body.trigger.status).toBe('armed');
    const doubleArm = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/arm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(doubleArm.status).toBe(409);
    expect(doubleArm.body.code).toBe('TRIGGER_ALREADY_ARMED');
    const doubleDisarm = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/disarm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(doubleDisarm.status).toBe(200);
    const secondDisarm = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/disarm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(secondDisarm.status).toBe(409);
    expect(secondDisarm.body.code).toBe('TRIGGER_ALREADY_DISARMED');
    expect(await WorkflowDeploymentAudit.countDocuments({ action: { $in: ['trigger_armed', 'trigger_disarmed'] } })).toBeGreaterThanOrEqual(
      4,
    );
  });

  it('arm/disarm ne change pas le contentHash et les champs CRON restent dans la release', async () => {
    const trigger = await createCron();
    const { release } = await activate();
    expect(release.snapshot.nodes.find((node) => node.triggerKey === trigger.triggerKey)).toEqual(
      expect.objectContaining({
        name: 'Toutes les minutes',
        schedule: '* * * * *',
        timezone: 'UTC',
        missedRuns: 'skip',
        enabled: true,
      }),
    );

    await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/disarm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);
    await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/arm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);

    const rebuilt = await buildReleaseSnapshotFromGraph(WORKFLOW_ID);
    expect(rebuilt.issues).toEqual([]);
    expect(computeReleaseContentHash(rebuilt.snapshot)).toBe(release.contentHash);
  });

  it('un CRON désarmé ne crée aucun run, ne touche pas lastRunAt et audite le skip', async () => {
    const trigger = await createCron();
    await activate();
    await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/disarm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    await WorkflowTrigger.updateOne({ triggerKey: trigger.triggerKey }, { $set: { nextRunAt: NOW } });

    await context.scheduler.tick({ now: NOW });

    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) })).toBe(0);
    const document = await WorkflowTrigger.findOne({ triggerKey: trigger.triggerKey }).lean();
    expect(document?.lastRunAt).toBeUndefined();
    expect(document?.nextRunAt?.toISOString()).toBe('2026-12-08T10:01:00.000Z');
    expect(await WorkflowDeploymentAudit.countDocuments({ action: 'trigger_skipped_disarmed' })).toBe(1);
  });

  it('deux workers sur le même fireTime créent un seul run', async () => {
    const trigger = await createCron();
    const { release, deployment } = await activate();
    await WorkflowTrigger.updateOne({ triggerKey: trigger.triggerKey }, { $set: { nextRunAt: NOW } });
    const document = await WorkflowTrigger.findOne({ triggerKey: trigger.triggerKey });
    const contract = toTriggerContract(document!);
    const otherScheduler = new TriggerScheduler({
      store: new WorkflowRuntimeStore(new MongoWorkflowQueue()),
      now: () => NOW,
      isRuntimeWired: () => true,
    });

    const results = await Promise.all([
      context.scheduler.admitTriggerRun({ deployment, release, trigger: contract, kind: 'cron', fireKey: NOW.toISOString(), now: NOW }),
      otherScheduler.admitTriggerRun({ deployment, release, trigger: contract, kind: 'cron', fireKey: NOW.toISOString(), now: NOW }),
    ]);

    expect(results.map((result) => result.kind).sort()).toEqual(['created', 'replayed']);
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), origin: 'cron' })).toBe(1);
  });

  it('test webhook signé 202, double livraison avec la même clé -> un run, payload brut non persisté', async () => {
    const created = await createTrigger({ kind: 'webhook' });
    const triggerKey = created.body.trigger.triggerKey as string;
    await activate();
    const deliveryId = `test:${new mongoose.Types.ObjectId().toHexString().slice(0, 8)}-1234-4123-8123-${new mongoose.Types.ObjectId().toHexString().slice(0, 12)}`;

    const first = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${triggerKey}/test`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', deliveryId)
      .send({});
    expect(first.status).toBe(202);
    expect(first.body.testDeliveryId).toBe(deliveryId);
    const second = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${triggerKey}/test`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', deliveryId)
      .send({});
    expect(second.status).toBe(202);
    expect(second.body.runId).toBe(first.body.runId);
    expect(second.body.replayed).toBe(true);
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), origin: 'webhook' })).toBe(1);

    for (const collection of Object.values(mongoose.connection.collections)) {
      const documents = await collection.find({}).toArray();
      for (const document of documents) {
        expect(JSON.stringify(document)).not.toContain('{"test":true');
      }
    }
  });

  it('scope le test webhook au workflow autorisé quand un autre owner utilise la même triggerKey', async () => {
    const created = await createTrigger({ kind: 'webhook' });
    const triggerKey = created.body.trigger.triggerKey as string;
    const ownDocument = await WorkflowTrigger.findOne({
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      triggerKey,
    });
    expect(ownDocument?.webhookSecretRef).toMatch(/^vault:\/\//);
    await activate();

    const otherWorkflowId = new mongoose.Types.ObjectId();
    await Workflow.create({
      _id: otherWorkflowId,
      userId: new mongoose.Types.ObjectId(otherId),
      name: 'Workflow autre owner',
      isActive: true,
      isDefault: false,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
      isDirty: false,
      draftRevision: 'draft-v1',
    });
    await WorkflowTrigger.deleteOne({ _id: ownDocument!._id });
    await WorkflowTrigger.create({
      triggerId: new mongoose.Types.ObjectId(),
      workflowId: otherWorkflowId,
      deploymentId: new mongoose.Types.ObjectId(),
      nodeId: new mongoose.Types.ObjectId().toHexString(),
      triggerKey,
      kind: 'webhook',
      timezone: 'UTC',
      missedRuns: 'skip',
      webhookSecretRef: ownDocument!.webhookSecretRef,
      consecutiveFailures: 0,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await WorkflowTrigger.fromContract(toTriggerContract(ownDocument!)).save();

    const response = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${triggerKey}/test`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', 'test:123e4567-e89b-42d3-a456-426614174001')
      .send({});

    expect(response.status).toBe(202);
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) })).toBe(1);
    expect(await WorkflowRun.countDocuments({ workflowId: otherWorkflowId })).toBe(0);
  });

  it('test CRON 201 origin manual_test et rejeu idempotent', async () => {
    const trigger = await createCron();
    await activate();
    const deliveryId = 'test:123e4567-e89b-42d3-a456-426614174000';
    const first = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/test`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', deliveryId)
      .send({});
    expect(first.status).toBe(201);
    expect(first.body.origin).toBe('manual_test');
    const second = await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/test`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', deliveryId)
      .send({});
    expect(second.status).toBe(201);
    expect(second.body.runId).toBe(first.body.runId);
    expect(second.body.replayed).toBe(true);
    const runs = await WorkflowRun.find({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) }).lean();
    expect(runs).toHaveLength(1);
    expect(runs[0].origin).toBe('manual_test');
  });

  it('limite les tests à 429 RATE_LIMITED avec Retry-After sans créer de run supplémentaire', async () => {
    context = makeContext({ testRateLimiter: createJ10TriggerTestRateLimiter(1) });
    const trigger = await createCron();
    await activate();
    const path = `/api/j10/workflows/${WORKFLOW_ID}/triggers/${trigger.triggerKey}/test`;

    const first = await request(context.app)
      .post(path)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', 'test:123e4567-e89b-42d3-a456-426614174002')
      .send({});
    expect(first.status).toBe(201);
    const limited = await request(context.app)
      .post(path)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', 'test:123e4567-e89b-42d3-a456-426614174003')
      .send({});

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBe('60');
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) })).toBe(1);
  });

  it('webhook public désarmé -> 409 TRIGGER_DISARMED et aucun run', async () => {
    const created = await createTrigger({ kind: 'webhook' });
    const triggerKey = created.body.trigger.triggerKey as string;
    await activate();
    await request(context.app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${triggerKey}/disarm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    const document = await WorkflowTrigger.findOne({ triggerKey }).lean();
    const secret = await vaultWebhookSecretResolver(document!.webhookSecretRef!, ownerId);
    const payload = '{}';
    const timestamp = NOW.getTime();
    const signature = createHmac('sha256', secret!).update(`${timestamp}.${payload}`, 'utf8').digest('hex');

    const response = await request(context.app)
      .post(`/api/j10/webhooks/${triggerKey}`)
      .set('x-j10-signature', `sha256=${signature}`)
      .set('x-j10-timestamp', String(timestamp))
      .send(payload);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('TRIGGER_DISARMED');
    expect(await WorkflowRun.countDocuments()).toBe(0);
  });

  it('vault indisponible à la création webhook -> 503 sans trigger', async () => {
    context = makeContext({
      vault: {
        prepare: () => {
          throw new WebhookVaultUnavailableError();
        },
        save: async () => undefined,
        resolve: async () => null,
      },
    });
    const response = await createTrigger({ kind: 'webhook' });
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('VAULT_UNAVAILABLE');
    expect(await WorkflowTrigger.countDocuments()).toBe(0);
    expect(await WorkflowNodeV2.countDocuments()).toBe(0);
  });
});
