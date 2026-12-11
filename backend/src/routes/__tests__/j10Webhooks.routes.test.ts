import express, { type Express } from 'express';
import request from 'supertest';
import mongoose from 'mongoose';
import { createHmac } from 'crypto';

import { createJ10WebhooksRouter } from '../j10Webhooks.routes';
import { TriggerScheduler } from '../../services/j10/triggerScheduler.service';
import { WebhookReceiver } from '../../services/j10/webhookReceiver.service';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowRelease } from '../../models/WorkflowRelease.model';
import { WorkflowDeployment } from '../../models/WorkflowDeployment.model';
import { WorkflowTrigger } from '../../models/WorkflowTrigger.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { buildDeployment } from '../../domain/workflow/workflowDeployment.contract';
import { buildWorkflowRelease, type ReleaseSnapshot } from '../../domain/workflow/workflowRelease.contract';
import { BUDGET, DEPLOYMENT_ID, OWNER_ID, RELEASE_ID, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

/**
 * US-J10-08 — route webhook HMAC (Mongo + supertest) :
 * `POST /api/j10/webhooks/:triggerKey` → 202 (enqueue idempotent), 401
 * (signature invalide / triggerKey inconnu), 400 (timestamp expiré/malformé),
 * 409 (kill switch), payload JAMAIS persisté (vérifié en Mongo), rejoué → 202
 * même runId.
 */

const WEBHOOK_SECRET = 'test-webhook-secret-0123456789';
const TRIGGER_KEY = 'hook-main';
const NOW = new Date('2026-12-08T10:00:00.000Z');

function sign(rawBody: string, timestamp: number, secret: string = WEBHOOK_SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')}`;
}

function webhookSnapshot(): ReleaseSnapshot {
  return {
    nodes: [
      {
        nodeId: 'node-hook-1',
        kind: 'trigger',
        triggerKey: TRIGGER_KEY,
        webhookSecretRef: 'vault://credentials/webhook-main',
        capabilities: [],
        tools: [],
        config: {},
      },
    ],
    edges: [],
    capabilities: [],
    networkPolicy: { mode: 'none', webFetchAllowlist: [] },
    timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
    budgets: BUDGET,
    secretRefs: ['vault://credentials/webhook-main'],
  };
}

async function seedActiveWebhookDeployment(options: { killSwitch?: boolean } = {}) {
  await Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    name: 'Workflow J10-08 webhook test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
  const release = buildWorkflowRelease({
    releaseId: RELEASE_ID,
    workflowId: WORKFLOW_ID,
    version: 1,
    authorUserId: OWNER_ID,
    validation: { status: 'valid', issues: [] },
    snapshot: webhookSnapshot(),
    createdAt: '2026-12-08T09:00:00.000Z',
  });
  await WorkflowRelease.fromContract(release).save();
  const deployment = buildDeployment({
    deploymentId: DEPLOYMENT_ID,
    workflowId: WORKFLOW_ID,
    status: 'active',
    activeReleaseId: RELEASE_ID,
    maxConcurrentRuns: 5,
    killSwitch: options.killSwitch ?? false,
    updatedAt: '2026-12-08T09:30:00.000Z',
  });
  await WorkflowDeployment.fromContract(deployment).save();
  return { release, deployment };
}

function makeApp(scheduler: TriggerScheduler, store: WorkflowRuntimeStore) {
  const app: Express = express();
  // body RAW comme en prod (monté avant le parser JSON dans server.ts)
  app.use('/api/j10', express.raw({ type: () => true, limit: '256kb' }));
  const passThrough = (_req: unknown, _res: unknown, next: () => void) => next();
  const receiver = new WebhookReceiver(scheduler, store, async () => WEBHOOK_SECRET);
  app.use('/api/j10', createJ10WebhooksRouter({ store, scheduler, receiver, rateLimiter: passThrough as never, now: () => NOW }));
  return app;
}

describe('US-J10-08 — POST /api/j10/webhooks/:triggerKey (HMAC, anti-replay, rétention payload)', () => {
  let store: WorkflowRuntimeStore;
  let scheduler: TriggerScheduler;
  let app: Express;

  beforeEach(async () => {
    await WorkflowTrigger.syncIndexes();
    store = new WorkflowRuntimeStore(new MongoWorkflowQueue());
    scheduler = new TriggerScheduler({ store, now: () => NOW, isRuntimeWired: () => true });
    await seedActiveWebhookDeployment();
    await scheduler.syncAllTriggers(NOW); // crée le trigger webhook (kind webhook, secretRef vault://)
    app = makeApp(scheduler, store);
  });

  it('webhook HMAC valide → 202, run créé (origin webhook, production, release), rejoué → 202 même runId', async () => {
    const payload = JSON.stringify({ event: 'deploy', sha: 'abc123', marker: 'PAYLOAD_SECRET_MARKER_XYZ' });
    const ts = NOW.getTime();
    const res = await request(app)
      .post(`/api/j10/webhooks/${TRIGGER_KEY}`)
      .set('x-j10-signature', sign(payload, ts))
      .set('x-j10-timestamp', String(ts))
      .set('content-type', 'application/json')
      .send(payload);
    expect(res.status).toBe(202);
    expect(res.body.accepted).toBe(true);
    expect(res.body.replayed).toBe(false);
    const runId = res.body.runId as string;

    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(runId) }).lean();
    expect(run?.origin).toBe('webhook');
    expect(run?.triggerKey).toBe(TRIGGER_KEY);
    expect(run?.mode).toBe('production');
    expect(run?.executionLocus).toBe('server');
    expect(run?.releaseId?.toHexString()).toBe(RELEASE_ID);
    expect(await WorkflowQueueJob.countDocuments({ runId: run!.runId })).toBe(1);

    // rejeu du même payload + timestamp → 202, même runId (idempotent)
    const replay = await request(app)
      .post(`/api/j10/webhooks/${TRIGGER_KEY}`)
      .set('x-j10-signature', sign(payload, ts))
      .set('x-j10-timestamp', String(ts))
      .set('content-type', 'application/json')
      .send(payload);
    expect(replay.status).toBe(202);
    expect(replay.body.runId).toBe(runId);
    expect(replay.body.replayed).toBe(true);
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), origin: 'webhook' })).toBe(1);
  });

  it('payload webhook EFFACÉ après traitement : aucune collection Mongo ne contient le payload brut', async () => {
    const marker = 'PAYLOAD_SECRET_MARKER_XYZ';
    const payload = JSON.stringify({ event: 'deploy', marker });
    const ts = NOW.getTime();
    const res = await request(app)
      .post(`/api/j10/webhooks/${TRIGGER_KEY}`)
      .set('x-j10-signature', sign(payload, ts))
      .set('x-j10-timestamp', String(ts))
      .send(payload);
    expect(res.status).toBe(202);

    const collections = mongoose.connection.collections;
    for (const [, collection] of Object.entries(collections)) {
      const docs = await collection.find({}).toArray();
      for (const doc of docs) {
        expect(JSON.stringify(doc)).not.toContain(marker);
      }
    }
    // le job ne porte que l'empreinte sha256, jamais le payload
    const job = await WorkflowQueueJob.findOne({}).lean();
    expect(JSON.stringify(job?.payload ?? {})).not.toContain(marker);
    expect(JSON.stringify(job?.payload ?? {})).toContain('payloadSha256');
  });

  it('signature HMAC invalide → 401 (aucun run créé)', async () => {
    const payload = '{"event":"deploy"}';
    const ts = NOW.getTime();
    const res = await request(app)
      .post(`/api/j10/webhooks/${TRIGGER_KEY}`)
      .set('x-j10-signature', sign(payload, ts, 'mauvais-secret'))
      .set('x-j10-timestamp', String(ts))
      .send(payload);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    expect(await WorkflowRun.countDocuments({ origin: 'webhook' })).toBe(0);
  });

  it('timestamp expiré (anti-replay, > 5 min) → 400 WEBHOOK_TIMESTAMP_EXPIRED', async () => {
    const payload = '{"event":"old"}';
    const ts = NOW.getTime() - 10 * 60 * 1000; // il y a 10 min
    const res = await request(app)
      .post(`/api/j10/webhooks/${TRIGGER_KEY}`)
      .set('x-j10-signature', sign(payload, ts))
      .set('x-j10-timestamp', String(ts))
      .send(payload);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('WEBHOOK_TIMESTAMP_EXPIRED');
  });

  it('headers malformés → 400 (signature manquante / timestamp non numérique)', async () => {
    const res1 = await request(app).post(`/api/j10/webhooks/${TRIGGER_KEY}`).send('{}');
    expect(res1.status).toBe(400);
    const res2 = await request(app)
      .post(`/api/j10/webhooks/${TRIGGER_KEY}`)
      .set('x-j10-signature', 'sha256=deadbeef')
      .set('x-j10-timestamp', 'not-a-number')
      .send('{}');
    expect(res2.status).toBe(400);
  });

  it("triggerKey inconnu → 401 (pas d'oracle d'énumération)", async () => {
    const payload = '{}';
    const ts = NOW.getTime();
    const res = await request(app)
      .post('/api/j10/webhooks/does-not-exist')
      .set('x-j10-signature', sign(payload, ts))
      .set('x-j10-timestamp', String(ts))
      .send(payload);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('WEBHOOK_UNAUTHORIZED');
  });

  it('kill switch ON → 409 TRIGGERS_DISABLED, aucun run créé', async () => {
    await WorkflowDeployment.updateOne({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) }, { $set: { killSwitch: true } });
    const payload = '{"event":"deploy"}';
    const ts = NOW.getTime();
    const res = await request(app)
      .post(`/api/j10/webhooks/${TRIGGER_KEY}`)
      .set('x-j10-signature', sign(payload, ts))
      .set('x-j10-timestamp', String(ts))
      .send(payload);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TRIGGERS_DISABLED');
    expect(await WorkflowRun.countDocuments({ origin: 'webhook' })).toBe(0);
  });
});
