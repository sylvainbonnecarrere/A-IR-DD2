import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';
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
import { buildWorkflowRunEvent } from '../../domain/workflow/workflowRun.contract';

/**
 * US-EZIM-G2-01 — Tests Gate 2 : supervision fidèle d'un run historique.
 * - GET /api/j10/runs/:runId expose la release FIGÉE (hash + snapshot whitelisté,
 *   `webhookSecretRef`/`vault://` retirés) ; `release: null` explicite pour un run
 *   interactif sans release ;
 * - GET /api/j10/runs/:runId/trace agrège par nœud (statut, durée, tokens/coût, erreur).
 */

const RUN_WITH_RELEASE_ID = '64b2f0c1a2b3c4d5e6f70831';
const RUN_INTERACTIVE_ID = '64b2f0c1a2b3c4d5e6f70832';

let ownerId: string;
let token: string;
let otherToken: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  app.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: (_req, _res, next) => next() }));
  // Montage identique à server.ts : j10RunsRoutes sur /api/j10/runs (routes /:runId/trace etc.).
  app.use(
    '/api/j10/runs',
    createJ10RunsRouter({ workspace: { rootPath: '/tmp/j10-g2-01-test' } as never, store, rateLimiter: (_req, _res, next) => next() }),
  );
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow G2-01 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedReleaseAndRun() {
  const release = goldenRelease();
  await WorkflowRelease.fromContract(release).save();

  const run = buildWorkflowRun({
    runId: RUN_WITH_RELEASE_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: ownerId,
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey: 'g2-01:cron:test',
    budget: BUDGET,
    releaseId: release.releaseId,
    triggerKey: 'cron:test',
  });
  await WorkflowRun.fromContract(run).save();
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
    idempotencyKey: 'g2-01:interactive:test',
    budget: BUDGET,
    draftRevision: 'draft-v1',
  });
  await WorkflowRun.fromContract(run).save();
  return run;
}

describe('US-EZIM-G2-01 — Supervision fidèle (Gate 2)', () => {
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
    await Workflow.deleteMany({});
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue);
    app = makeApp(store);
    const owner = await User.create({
      email: `j10-g201-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10g201${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    const other = await User.create({
      email: `j10-g201-other-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10g201other${Date.now()}`,
    });
    otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-g201-/i });
  });

  describe('GET /api/j10/runs/:runId — release figée (US-EZIM-G2-01 §1)', () => {
    it('200 avec release figée : hash + snapshot whitelisté (webhookSecretRef/vault:// absent)', async () => {
      await seedWorkflow();
      const { release } = await seedReleaseAndRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_WITH_RELEASE_ID}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.releaseId).toBe(release.releaseId);
      expect(res.body.release).toBeDefined();
      expect(res.body.release.releaseId).toBe(release.releaseId);
      expect(res.body.release.contentHash).toBe(release.contentHash);
      expect(res.body.release.version).toBe(release.version);
      expect(Array.isArray(res.body.release.snapshot.nodes)).toBe(true);
      // Sanitizer : webhookSecretRef JAMAIS exposé au navigateur (retiré de chaque nœud).
      // Note : `secretRefs` au niveau snapshot contient légitimement des références
      // `vault://` (ce sont des RÉFÉRENCES, pas des secrets) — le sanitizer ne les retire pas.
      const nodesStr = JSON.stringify(res.body.release.snapshot.nodes);
      expect(nodesStr).not.toContain('webhookSecretRef');
      expect(nodesStr).not.toContain('vault://');
    });

    it('release: null explicite pour un run interactif sans release', async () => {
      await seedWorkflow();
      await seedInteractiveRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_INTERACTIVE_ID}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.releaseId).toBeNull();
      expect(res.body.release).toBeNull();
    });

    it('403 RUN_FORBIDDEN si le run appartient à un autre utilisateur', async () => {
      await seedWorkflow();
      await seedReleaseAndRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_WITH_RELEASE_ID}`).set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('RUN_FORBIDDEN');
    });

    it("404 RUN_NOT_FOUND si le run n'existe pas", async () => {
      const res = await request(app).get('/api/j10/runs/64b2f0c1a2b3c4d5e6f70999').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RUN_NOT_FOUND');
    });
  });

  describe('GET /api/j10/runs/:runId/trace — agrégation par nœud (US-EZIM-G2-01 §2)', () => {
    it('200 avec nodes[] agrégé : statut, durée, tokens/coût, erreur par nodeId', async () => {
      await seedWorkflow();
      await seedReleaseAndRun();

      // Events de test : step:started + llm:turn + step:failed sur node-1.
      const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_WITH_RELEASE_ID) });
      let seq = run!.seq;
      const mkEvent = (type: string, nodeId: string, payload: Record<string, unknown>) => {
        seq += 1;
        const event = buildWorkflowRunEvent(
          { runId: RUN_WITH_RELEASE_ID, workflowId: WORKFLOW_ID, seq },
          { type: type as never, nodeId, payload },
        );
        return WorkflowRunEvent.fromContract(event).save();
      };
      await mkEvent('step:started', 'node-1', { message: 'démarrage' });
      await mkEvent('llm:turn', 'node-1', { tokensIn: 100, tokensOut: 50, costUsd: 0.001, durationMs: 1500 });
      await mkEvent('step:failed', 'node-1', { message: 'échec du nœud', errorClass: 'unknown', durationMs: 500 });
      await WorkflowRun.updateOne({ runId: new mongoose.Types.ObjectId(RUN_WITH_RELEASE_ID) }, { seq });

      const res = await request(app).get(`/api/j10/runs/${RUN_WITH_RELEASE_ID}/trace`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.nodes)).toBe(true);
      const node1 = res.body.nodes.find((n: { nodeId: string }) => n.nodeId === 'node-1');
      expect(node1).toBeDefined();
      expect(node1.status).toBe('failed');
      expect(node1.durationMs).toBe(2000); // 1500 + 500
      expect(node1.tokensIn).toBe(100);
      expect(node1.tokensOut).toBe(50);
      expect(node1.costUsd).toBe(0.001);
      expect(node1.error).toBeDefined();
      expect(node1.error.message).toBe('échec du nœud');
      expect(node1.error.errorClass).toBe('unknown');
    });

    it('nodes[] vide si aucun event avec nodeId', async () => {
      await seedWorkflow();
      await seedInteractiveRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_INTERACTIVE_ID}/trace`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.nodes)).toBe(true);
      expect(res.body.nodes).toHaveLength(0);
    });

    it('403 RUN_FORBIDDEN si le run appartient à un autre utilisateur', async () => {
      await seedWorkflow();
      await seedReleaseAndRun();

      const res = await request(app).get(`/api/j10/runs/${RUN_WITH_RELEASE_ID}/trace`).set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('RUN_FORBIDDEN');
    });
  });
});
