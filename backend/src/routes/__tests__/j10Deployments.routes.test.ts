import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10WorkflowDeploymentsRouter } from '../j10WorkflowDeployments.routes';

import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';

import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';

import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';

import { Workflow } from '../../models/Workflow.model';

import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';

import { WorkflowEdge } from '../../models/WorkflowEdge.model';

import { AgentInstance } from '../../models/AgentInstance.model';

import { WorkflowRelease } from '../../models/WorkflowRelease.model';

import { WorkflowDeploymentAudit } from '../../models/WorkflowDeploymentAudit.model';

import { WorkflowRun } from '../../models/WorkflowRun.model';

import {
  buildWorkflowRelease,
  type ReleaseSnapshot,
  type WorkflowRelease as WorkflowReleaseContract,
} from '../../domain/workflow/workflowRelease.contract';
import { WorkflowValidationError, WorkflowValidator } from '../../validators/workflow-validator';
import { UpdateWorkflowUseCase } from '../../application/workflows/updateWorkflow.usecase';
import { WorkflowRepository } from '../../repositories/WorkflowRepository';
import { UserRepository } from '../../repositories/UserRepository';

import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-07 — Tests HTTP (Mongo) des routes Phase 4 :
 * - POST /api/j10/workflows/:id/releases (201 hash stable, 422 graphe invalide, 403/404/401)
 * - POST .../deployments/activate (200/409/404/422 modèle local/403) + kill switch préservé
 * - POST .../deployments/swap (200 journalisé, 409 même release, 422 non actif, rollback)
 * - POST .../deployments/kill-switch (200/409) + /clear (200 tracé, 409 off, 422 raison vide)
 * - GET  .../deployments (acceptsNewTriggers) + budget par release à la création du run.
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const OTHER_USER_ID = '64b2f0c1a2b3c4d5e6f70701';
const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70888';

let ownerId: string;
let token: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  const rateLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
  app.use('/api/j10', createJ10WorkflowDeploymentsRouter({ store, rateLimiter: rateLimiter as never, isRuntimeWired: () => true }));
  app.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: rateLimiter as never }));
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow J10-07 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedAgentInstance(workflowId: string, userId: string, llmProvider = 'openai', llmModel = 'gpt-5') {
  return AgentInstance.create({
    workflowId: new mongoose.Types.ObjectId(workflowId),
    userId: new mongoose.Types.ObjectId(userId),
    prototypeId: new mongoose.Types.ObjectId(PROTOTYPE_ID),
    prototypeVersion: 'v1',
    executionId: `exec-${new mongoose.Types.ObjectId().toHexString()}`,
    status: 'stopped',
    name: 'Agent test',
    role: 'assistant',
    systemPrompt: 'Tu es un agent de test.',
    llmProvider,
    llmModel,
    capabilities: ['web_search'],
    toolSelections: [],
    robotId: 'AR_001',
    position: { x: 0, y: 0 },
    metrics: { totalTokens: 0, totalErrors: 0, totalMediaGenerated: 0, callCount: 0 },
  });
}

/** Graphe V2 valide : 1 nœud agent (instance liée) + 1 nœud trigger + 1 arête. */
async function seedValidGraph(workflowId: string = WORKFLOW_ID, userId: string = ownerId) {
  const instance = await seedAgentInstance(workflowId, userId);
  const agentNode = await WorkflowNodeV2.create({
    workflowId: new mongoose.Types.ObjectId(workflowId),
    ownerId: new mongoose.Types.ObjectId(userId),
    nodeType: 'agent',
    instanceId: instance._id,
    position: { x: 0, y: 0 },
  });
  const triggerNode = await WorkflowNodeV2.create({
    workflowId: new mongoose.Types.ObjectId(workflowId),
    ownerId: new mongoose.Types.ObjectId(userId),
    nodeType: 'trigger',
    position: { x: 200, y: 0 },
    nodeData: { triggerKey: 'cron:daily-report', schedule: '0 8 * * *' },
  });
  const edge = await WorkflowEdge.create({
    workflowId: new mongoose.Types.ObjectId(workflowId),
    userId: new mongoose.Types.ObjectId(userId),
    sourceNodeId: agentNode._id,
    targetNodeId: triggerNode._id,
    edgeType: 'default',
  });
  return { instance, agentNode, triggerNode, edge };
}

function snapshotWithLlm(provider: string, model: string): ReleaseSnapshot {
  return {
    nodes: [
      {
        nodeId: 'node-1',
        kind: 'agent',
        prototypeId: PROTOTYPE_ID,
        prototypeVersion: 'v1',
        llm: { provider, model },
        capabilities: [],
        tools: [],
        config: {},
      },
    ],
    edges: [],
    capabilities: [],
    networkPolicy: { mode: 'none', webFetchAllowlist: [] },
    timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
    budgets: { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60_000 },
    secretRefs: [],
  };
}

function makeRelease(version: number, overrides: Partial<Parameters<typeof buildWorkflowRelease>[0]> = {}): WorkflowReleaseContract {
  return buildWorkflowRelease({
    releaseId: new mongoose.Types.ObjectId().toHexString(),
    workflowId: WORKFLOW_ID,
    version,
    authorUserId: ownerId,
    validation: { status: 'valid', issues: [] },
    snapshot: snapshotWithLlm('openai', 'gpt-5'),
    ...overrides,
  });
}

describe('US-J10-07 — Routes releases + deployments (Phase 4)', () => {
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
      WorkflowEdge.syncIndexes(),
      WorkflowRelease.syncIndexes(),
      WorkflowDeploymentAudit.syncIndexes(),
      WorkflowRun.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }));
    app = makeApp(store);
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const owner = await User.create({
      email: `j10-07-deploy-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `j1007${suffix}`.slice(0, 30),
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-07-deploy-/i });
  });

  describe('POST /api/j10/workflows/:workflowId/releases', () => {
    it('401 sans token', async () => {
      await seedWorkflow();
      await seedValidGraph();
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).send({});
      expect(res.status).toBe(401);
    });

    it('201 — fige le graphe V2 en release immuable (hash sha256, snapshot persisté)', async () => {
      await seedWorkflow();
      const { agentNode, triggerNode } = await seedValidGraph();
      await WorkflowNodeV2.updateOne(
        { _id: triggerNode._id },
        {
          $set: {
            nodeData: {
              triggerKey: 'webhook:daily-report',
              webhookSecretRef: 'vault://j10/webhooks/release-secret',
            },
          },
        },
      );
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
      expect(res.status).toBe(201);
      expect(res.body.release.version).toBe(1);
      expect(res.body.release.contentHash).toMatch(/^[a-f\d]{64}$/);
      expect(res.body.release.validation.status).toBe('valid');
      const nodeIds = res.body.release.snapshot.nodes.map((n: { nodeId: string }) => n.nodeId).sort();
      expect(nodeIds).toEqual([agentNode.id, triggerNode.id].sort());
      const agentNodeSnap = res.body.release.snapshot.nodes.find((n: { nodeId: string }) => n.nodeId === agentNode.id);
      expect(agentNodeSnap.kind).toBe('agent');
      expect(agentNodeSnap.prototypeId).toBe(PROTOTYPE_ID);
      expect(agentNodeSnap.llm).toEqual({ provider: 'openai', model: 'gpt-5' });
      const triggerSnap = res.body.release.snapshot.nodes.find((n: { nodeId: string }) => n.nodeId === triggerNode.id);
      expect(triggerSnap.kind).toBe('trigger');
      expect(triggerSnap.triggerKey).toBe('webhook:daily-report');
      expect(JSON.stringify(res.body)).not.toContain('webhookSecretRef');
      expect(JSON.stringify(res.body)).not.toContain('vault://');
      // Persisté + relecture : le hash re-vérifié à la persistance reste identique.
      const doc = await WorkflowRelease.findOne({ releaseId: new mongoose.Types.ObjectId(res.body.release.releaseId) });
      expect(doc).not.toBeNull();
      expect(doc!.contentHash).toBe(res.body.release.contentHash);
      const persistedTrigger = doc!.snapshot.nodes.find((node) => node.nodeId === triggerNode.id);
      expect(persistedTrigger?.webhookSecretRef).toBe('vault://j10/webhooks/release-secret');
    });

    it('round-trip : même graphe → contentHash stable, version incrémentée (immuabilité = nouvelle release)', async () => {
      await seedWorkflow();
      await seedValidGraph();
      const first = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
      const second = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body.release.version).toBe(2);
      expect(second.body.release.contentHash).toBe(first.body.release.contentHash);
      expect(second.body.release.releaseId).not.toBe(first.body.release.releaseId);
    });

    it('422 RELEASE_GRAPH_INVALID — arête vers un nœud inexistant', async () => {
      await seedWorkflow();
      const { agentNode } = await seedValidGraph();
      await WorkflowEdge.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        userId: new mongoose.Types.ObjectId(ownerId),
        sourceNodeId: agentNode._id,
        targetNodeId: new mongoose.Types.ObjectId(), // nœud fantôme
        edgeType: 'default',
      });
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RELEASE_GRAPH_INVALID');
      expect(res.body.details.join(' ')).toMatch(/does not exist/);
    });

    it('422 RELEASE_GRAPH_INVALID — nœud agent sans instance liée', async () => {
      await seedWorkflow();
      await WorkflowNodeV2.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        nodeType: 'agent',
        position: { x: 0, y: 0 },
      });
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RELEASE_GRAPH_INVALID');
    });

    it('403 si le workflow appartient à un autre utilisateur', async () => {
      await seedWorkflow(OTHER_USER_ID);
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('WORKFLOW_FORBIDDEN');
    });

    it('404 si le workflow n’existe pas', async () => {
      const res = await request(app)
        .post('/api/j10/workflows/64b2f0c1a2b3c4d5e6f70999/releases')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('WORKFLOW_NOT_FOUND');
    });
  });

  describe('POST .../deployments/activate', () => {
    it('200 — activation atomique, audit tracé, acceptsNewTriggers true', async () => {
      await seedWorkflow();
      const release = makeRelease(1);
      await store.createRelease(release);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: release.releaseId });
      expect(res.status).toBe(200);
      expect(res.body.deployment.status).toBe('active');
      expect(res.body.deployment.activeReleaseId).toBe(release.releaseId);
      expect(res.body.deployment.killSwitch).toBe(false);
      const audit = await WorkflowDeploymentAudit.find({ workflowId: WORKFLOW_ID, action: 'activate' });
      expect(audit).toHaveLength(1);
      expect(audit[0].toReleaseId!.toHexString()).toBe(release.releaseId);

      const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.acceptsNewTriggers).toBe(true);
    });

    it('409 DEPLOYMENT_ALREADY_ACTIVE si déjà actif (hint vers le swap)', async () => {
      await seedWorkflow();
      const r1 = makeRelease(1);
      const r2 = makeRelease(2);
      await store.createRelease(r1);
      await store.createRelease(r2);
      await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r1.releaseId })
        .expect(200);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r2.releaseId });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DEPLOYMENT_ALREADY_ACTIVE');
      expect(res.body.hint).toMatch(/swap/);
    });

    it('404 RELEASE_NOT_FOUND si release inconnue', async () => {
      await seedWorkflow();
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: new mongoose.Types.ObjectId().toHexString() });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RELEASE_NOT_FOUND');
    });

    it('422 LOCAL_MODEL_NOT_ALLOWED — modèle local/browser refusé en prod (ARC-1 #9)', async () => {
      await seedWorkflow();
      const localRelease = makeRelease(1, { snapshot: snapshotWithLlm('lmstudio', 'local-model') });
      await store.createRelease(localRelease);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: localRelease.releaseId });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('LOCAL_MODEL_NOT_ALLOWED');
    });

    it('422 RELEASE_INVALID — release au statut invalide refusée', async () => {
      await seedWorkflow();
      const invalidRelease = makeRelease(1, { validation: { status: 'invalid', issues: ['graphe invalide'] } });
      await store.createRelease(invalidRelease);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: invalidRelease.releaseId });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RELEASE_INVALID');
    });

    it('403 autre utilisateur / 404 workflow inconnu', async () => {
      await seedWorkflow(OTHER_USER_ID);
      const release = makeRelease(1);
      await store.createRelease(release);
      const forbidden = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: release.releaseId });
      expect(forbidden.status).toBe(403);

      const notFound = await request(app)
        .post('/api/j10/workflows/64b2f0c1a2b3c4d5e6f70999/deployments/activate')
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: release.releaseId });
      expect(notFound.status).toBe(404);
    });

    it('kill switch préservé à l’activation (jamais réinitialisé implicitement)', async () => {
      await seedWorkflow();
      const release = makeRelease(1);
      await store.createRelease(release);
      await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch`)
        .set('Authorization', `Bearer ${token}`)
        .send({ enabled: true })
        .expect(200);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: release.releaseId });
      expect(res.status).toBe(200);
      expect(res.body.deployment.killSwitch).toBe(true);
      const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
      expect(getRes.body.acceptsNewTriggers).toBe(false);
    });
  });

  describe('POST .../deployments/swap', () => {
    async function activateTwoReleases() {
      await seedWorkflow();
      const r1 = makeRelease(1);
      const r2 = makeRelease(2);
      await store.createRelease(r1);
      await store.createRelease(r2);
      await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r1.releaseId })
        .expect(200);
      return { r1, r2 };
    }

    it('200 — swap active→active journalisé (from/to), kill switch préservé', async () => {
      const { r1, r2 } = await activateTwoReleases();
      await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch`)
        .set('Authorization', `Bearer ${token}`)
        .send({ enabled: true })
        .expect(200);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/swap`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r2.releaseId });
      expect(res.status).toBe(200);
      expect(res.body.deployment.status).toBe('active');
      expect(res.body.deployment.activeReleaseId).toBe(r2.releaseId);
      expect(res.body.deployment.killSwitch).toBe(true);
      expect(res.body.journal.fromReleaseId).toBe(r1.releaseId);
      expect(res.body.journal.toReleaseId).toBe(r2.releaseId);
      const audit = await WorkflowDeploymentAudit.find({ workflowId: WORKFLOW_ID, action: 'swap' });
      expect(audit).toHaveLength(1);
      // Jamais de désactivation : acceptsNewTriggers reste false à cause du kill switch, pas du statut.
      const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
      expect(getRes.body.deployment.status).toBe('active');
      expect(getRes.body.acceptsNewTriggers).toBe(false);
    });

    it('409 RELEASE_ALREADY_ACTIVE — swap vers la release déjà active', async () => {
      const { r1 } = await activateTwoReleases();
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/swap`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r1.releaseId });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RELEASE_ALREADY_ACTIVE');
    });

    it('422 DEPLOYMENT_NOT_ACTIVE — swap sans activation préalable', async () => {
      await seedWorkflow();
      const r1 = makeRelease(1);
      await store.createRelease(r1);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/swap`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r1.releaseId });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('DEPLOYMENT_NOT_ACTIVE');
    });

    it('rollback = swap vers l’ancienne release (journalisé)', async () => {
      const { r1, r2 } = await activateTwoReleases();
      await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/swap`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r2.releaseId })
        .expect(200);
      const rollback = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/swap`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: r1.releaseId });
      expect(rollback.status).toBe(200);
      expect(rollback.body.deployment.activeReleaseId).toBe(r1.releaseId);
      expect(rollback.body.journal.fromReleaseId).toBe(r2.releaseId);
      const swaps = await WorkflowDeploymentAudit.find({ workflowId: WORKFLOW_ID, action: 'swap' }).sort({ occurredAt: 1 });
      expect(swaps).toHaveLength(2);
    });
  });

  describe('POST .../deployments/kill-switch + /clear', () => {
    it('200 kill switch on, 409 si déjà on, clear 200 tracé avec raison, 409 si déjà off, 422 raison vide', async () => {
      await seedWorkflow();
      const on = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch`)
        .set('Authorization', `Bearer ${token}`)
        .send({ enabled: true });
      expect(on.status).toBe(200);
      expect(on.body.deployment.killSwitch).toBe(true);

      const onAgain = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch`)
        .set('Authorization', `Bearer ${token}`)
        .send({ enabled: true });
      expect(onAgain.status).toBe(409);
      expect(onAgain.body.code).toBe('KILL_SWITCH_ALREADY_ON');

      const clearNoReason = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch/clear`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: '   ' });
      expect(clearNoReason.status).toBe(422);
      expect(clearNoReason.body.code).toBe('KILL_SWITCH_REASON_REQUIRED');

      const clear = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch/clear`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'incident résolu, reprise du trafic' });
      expect(clear.status).toBe(200);
      expect(clear.body.deployment.killSwitch).toBe(false);
      expect(clear.body.audit.reason).toBe('incident résolu, reprise du trafic');
      const clearAudit = await WorkflowDeploymentAudit.findOne({ workflowId: WORKFLOW_ID, action: 'kill_switch_clear' });
      expect(clearAudit).not.toBeNull();
      expect(clearAudit!.reason).toBe('incident résolu, reprise du trafic');

      const clearAgain = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch/clear`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'rien à faire' });
      expect(clearAgain.status).toBe(409);
      expect(clearAgain.body.code).toBe('KILL_SWITCH_ALREADY_OFF');
    });
  });

  describe('Budget par release appliqué à la création du run', () => {
    it('POST runs avec releaseId → budget du snapshot de release (sans budget explicite)', async () => {
      await seedWorkflow();
      const customBudget = { maxStepsPerRun: 42, maxLlmTurnsPerRun: 7, maxToolCallsPerRun: 3, maxWallTimeMs: 120_000 };
      const release = makeRelease(1, {
        snapshot: { ...snapshotWithLlm('openai', 'gpt-5'), budgets: customBudget },
      });
      await store.createRelease(release);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'j10-07-budget-1', releaseId: release.releaseId, draftRevision: 'draft-v1' });
      expect(res.status).toBe(201);
      const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(res.body.runId) });
      expect(run).not.toBeNull();
      expect(run!.budget.maxStepsPerRun).toBe(42);
      expect(run!.budget.maxWallTimeMs).toBe(120_000);
      expect(run!.releaseId!.toHexString()).toBe(release.releaseId);
    });

    it('POST runs avec releaseId inconnu → 404 RELEASE_NOT_FOUND', async () => {
      await seedWorkflow();
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ idempotencyKey: 'j10-07-budget-2', releaseId: new mongoose.Types.ObjectId().toHexString(), draftRevision: 'draft-v1' });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RELEASE_NOT_FOUND');
    });
  });

  describe('US-EZIM-G1-02 — deactivate (arrêt normal) + activate sans releaseId', () => {
    async function seedRunningRun(workflowId: string, status: 'running' | 'queued' = 'running', releaseId: string | null = null) {
      const now = new Date();
      return WorkflowRun.create({
        runId: new mongoose.Types.ObjectId(),
        workflowId: new mongoose.Types.ObjectId(workflowId),
        ownerUserId: new mongoose.Types.ObjectId(ownerId),
        // mode 'production' exige un releaseId (contrat run) — on réutilise la release active.
        releaseId: releaseId ? new mongoose.Types.ObjectId(releaseId) : null,
        draftRevision: 'draft-v1',
        origin: 'cron',
        triggerKey: 'cron:daily-report',
        idempotencyKey: `g1-02-${status}-${now.getTime()}-${Math.floor(Math.random() * 1e6)}`,
        mode: 'production',
        executionLocus: 'server',
        status,
        budget: { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60_000 },
        seq: 0,
        queuedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }

    async function seedActiveDeployment() {
      await seedWorkflow();
      await seedValidGraph();
      const release = makeRelease(1);
      await store.createRelease(release);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: release.releaseId });
      expect(res.status).toBe(200);
      return release;
    }

    it('deactivate 200 — active→inactive, runningRuns comptés, runs non annulés, audit tracé, activeReleaseId conservé', async () => {
      const release = await seedActiveDeployment();
      await seedRunningRun(WORKFLOW_ID, 'running', release.releaseId);
      await seedRunningRun(WORKFLOW_ID, 'queued', release.releaseId);

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/deactivate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'arrêt planifié' });

      expect(res.status).toBe(200);
      expect(res.body.deployment.status).toBe('inactive');
      expect(res.body.deployment.activeReleaseId).toBe(release.releaseId);
      expect(res.body.acceptsNewTriggers).toBe(false);
      expect(res.body.runningRuns).toBe(2);

      // Les runs en cours continuent (aucune annulation) — distinct du kill switch.
      const stillRunning = await WorkflowRun.countDocuments({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        status: { $in: ['queued', 'running'] },
      });
      expect(stillRunning).toBe(2);

      const audit = await WorkflowDeploymentAudit.find({ workflowId: WORKFLOW_ID, action: 'deactivate' });
      expect(audit).toHaveLength(1);
      expect(audit[0].reason).toBe('arrêt planifié');

      const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
      expect(getRes.body.deployment.status).toBe('inactive');
      expect(getRes.body.acceptsNewTriggers).toBe(false);
    });

    it('deactivate 409 DEPLOYMENT_NOT_ACTIVE si pas de déploiement actif', async () => {
      await seedWorkflow();
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/deactivate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DEPLOYMENT_NOT_ACTIVE');
    });

    it('deactivate 403 autre utilisateur / 404 workflow inconnu', async () => {
      await seedWorkflow();
      const other = await User.create({
        email: `j10-07-deploy-other-${Date.now()}@test.com`,
        password: 'test-only-password-123',
        username: `j1007o${Date.now()}`.slice(0, 30),
      });
      const otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });
      const forbidden = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/deactivate`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({});
      expect(forbidden.status).toBe(403);

      const missing = await request(app)
        .post(`/api/j10/workflows/${new mongoose.Types.ObjectId().toHexString()}/deployments/deactivate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(missing.status).toBe(404);
    });

    it('activate sans releaseId → crée la release depuis le brouillon (hash 64 hex) + active atomiquement', async () => {
      await seedWorkflow();
      await seedValidGraph();

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.deployment.status).toBe('active');
      expect(res.body.release).toBeDefined();
      expect(res.body.release.contentHash).toMatch(/^[a-f0-9]{64}$/);
      expect(res.body.release.version).toBe(1);
      expect(res.body.deployment.activeReleaseId).toBe(res.body.release.releaseId);

      const persisted = await WorkflowRelease.findOne({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
      expect(persisted).not.toBeNull();
      expect(persisted!.version).toBe(1);

      const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
      expect(getRes.body.acceptsNewTriggers).toBe(true);
    });

    it('activate sans releaseId + expectedRevision faux → 409 REVISION_CONFLICT, aucune release créée', async () => {
      await seedWorkflow();
      await seedValidGraph();

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ expectedRevision: 'a'.repeat(64) });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('REVISION_CONFLICT');
      const count = await WorkflowRelease.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
      expect(count).toBe(0);
      const deploymentDoc = await store.findDeployment(WORKFLOW_ID);
      expect(deploymentDoc?.status ?? 'not_configured').not.toBe('active');
    });

    it('activate sans releaseId sur graphe cyclique → 422 GRAPH_CYCLE, aucune release, déploiement inchangé', async () => {
      await seedWorkflow();
      const { agentNode, triggerNode } = await seedValidGraph();
      // Boucle : trigger → agent en plus de agent → trigger.
      await WorkflowEdge.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        userId: new mongoose.Types.ObjectId(ownerId),
        sourceNodeId: triggerNode._id,
        targetNodeId: agentNode._id,
        edgeType: 'default',
      });

      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('GRAPH_CYCLE');
      const count = await WorkflowRelease.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
      expect(count).toBe(0);
    });

    it('activate (releaseId ou brouillon) → 422 RUNTIME_NOT_WIRED si le process n’est pas câblé', async () => {
      const unwiredApp: Express = express();
      unwiredApp.use(express.json());
      const rateLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
      unwiredApp.use(
        '/api/j10',
        createJ10WorkflowDeploymentsRouter({ store, rateLimiter: rateLimiter as never, isRuntimeWired: () => false }),
      );

      await seedWorkflow();
      await seedValidGraph();
      const release = makeRelease(1);
      await store.createRelease(release);

      const res = await request(unwiredApp)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ releaseId: release.releaseId });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RUNTIME_NOT_WIRED');

      const deploymentDoc = await store.findDeployment(WORKFLOW_ID);
      expect(deploymentDoc?.status ?? 'not_configured').not.toBe('active');
    });

    it('activate sans releaseId en non câblé → 422 RUNTIME_NOT_WIRED et AUCUNE release créée (état inchangé)', async () => {
      const unwiredApp: Express = express();
      unwiredApp.use(express.json());
      const rateLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
      unwiredApp.use(
        '/api/j10',
        createJ10WorkflowDeploymentsRouter({ store, rateLimiter: rateLimiter as never, isRuntimeWired: () => false }),
      );

      await seedWorkflow();
      await seedValidGraph();

      const res = await request(unwiredApp)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RUNTIME_NOT_WIRED');

      const releaseCount = await WorkflowRelease.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
      expect(releaseCount).toBe(0);
      const deploymentDoc = await store.findDeployment(WORKFLOW_ID);
      expect(deploymentDoc?.status ?? 'not_configured').not.toBe('active');
    });
  });
  describe('US-J9-05 + QA 2026-12-18 — garde-fous web_fetch bloquants côté J10 (la sélection /select ne valide plus)', () => {
    async function seedWebFetchGraph(withGuardrails: boolean) {
      await seedWorkflow();
      const { instance } = await seedValidGraph();
      await AgentInstance.updateOne(
        { _id: instance._id },
        {
          $set: {
            capabilities: ['Web Fetch Tool'],
            ...(withGuardrails ? { webSearchParams: { allowed_domains: ['example.com'], max_uses: 3 } } : {}),
          },
        },
      );
      return instance;
    }

    it('POST /releases → 422 WEB_FETCH_GUARDRAILS_MISSING sans garde-fous, aucune release persistée', async () => {
      await seedWebFetchGraph(false);
      const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      expect(res.body.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'WEB_FETCH_GUARDRAILS_MISSING' })]));
      const count = await WorkflowRelease.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
      expect(count).toBe(0);
    });

    it('POST .../deployments/activate (sans releaseId) → 422 WEB_FETCH_GUARDRAILS_MISSING, aucune release, déploiement inchangé', async () => {
      await seedWebFetchGraph(false);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      const count = await WorkflowRelease.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
      expect(count).toBe(0);
      const deploymentDoc = await store.findDeployment(WORKFLOW_ID);
      expect(deploymentDoc?.status ?? 'not_configured').not.toBe('active');
    });

    it('la garde web_fetch prime sur RUNTIME_NOT_WIRED (422 même en process non câblé)', async () => {
      const unwiredApp: Express = express();
      unwiredApp.use(express.json());
      const rateLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
      unwiredApp.use(
        '/api/j10',
        createJ10WorkflowDeploymentsRouter({ store, rateLimiter: rateLimiter as never, isRuntimeWired: () => false }),
      );
      await seedWebFetchGraph(false);
      const res = await request(unwiredApp)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
    });

    it('POST .../deployments/activate → 200 avec garde-fous configurés (allowed_domains + max_uses)', async () => {
      await seedWebFetchGraph(true);
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.deployment.status).toBe('active');
      expect(res.body.deployment.killSwitch).toBe(false);
    });
  });

  // H6(c) — scoping du garde-fou web_fetch au graphe V2 câblé (C1 présente + C2 câblée).
  // R2 (PR #213, amendement validé @02 #issuecomment-8268466192) : scope = C1 seul
  // (nœud agent V2 présent, câblé OU isolé — les nœuds isolés s'exécutent) + preuves
  // multi-chemins RÉELLES (4 chemins appelés, mêmes verdicts sur même graphe).
  describe('H6(c) R2 — scope C1 + preuves multi-chemins réelles', () => {
    async function seedWebFetchInstance(withGuardrails = false) {
      const instance = await seedAgentInstance(WORKFLOW_ID, ownerId);
      await AgentInstance.updateOne(
        { _id: instance._id },
        {
          $set: {
            capabilities: ['Web Fetch Tool'],
            ...(withGuardrails ? { webSearchParams: { allowed_domains: ['example.com'], max_uses: 3 } } : {}),
          },
        },
      );
      return instance;
    }

    async function seedIsolatedAgentNode(instanceId: mongoose.Types.ObjectId) {
      return WorkflowNodeV2.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        nodeType: 'agent',
        instanceId,
        position: { x: 500, y: 0 },
      }); // AUCUNE arête
    }

    const guardrailIssueIds = (body: { issues?: Array<{ code: string; details?: { instanceId?: string } }> }) =>
      (body.issues ?? [])
        .filter((issue) => issue.code === 'WEB_FETCH_GUARDRAILS_MISSING')
        .map((issue) => String(issue.details?.instanceId))
        .sort();

    const postReleases = () =>
      request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
    const postActivate = (body: Record<string, unknown>) =>
      request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`).set('Authorization', `Bearer ${token}`).send(body);

    it('instance orpheline (aucun nœud) sans garde-fous → pas de 422 WEB_FETCH_GUARDRAILS_MISSING', async () => {
      await seedWorkflow();
      await seedValidGraph(); // graphe câblé valide, instance sans capability web_fetch
      await seedWebFetchInstance(); // capability web_fetch SANS garde-fous, AUCUN nœud
      const res = await postReleases();
      expect(res.body.code).not.toBe('WEB_FETCH_GUARDRAILS_MISSING');
      expect(res.body.issues ?? []).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ code: 'WEB_FETCH_GUARDRAILS_MISSING' })]),
      );
    });

    it("R2/C1 — nœud ISOLÉ (aucune arête) sans garde-fous → 422 AUSSI (les isolés s'exécutent)", async () => {
      await seedWorkflow();
      await seedValidGraph();
      const isolatedInstance = await seedWebFetchInstance();
      await seedIsolatedAgentNode(isolatedInstance._id);
      const res = await postReleases();
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      const issues = (res.body.issues as Array<{ code: string; details?: { instanceId?: string } }>).filter(
        (issue) => issue.code === 'WEB_FETCH_GUARDRAILS_MISSING',
      );
      expect(issues).toHaveLength(1);
      expect(issues[0].details?.instanceId).toBe(isolatedInstance._id.toString());
    });

    it('R2/C1 — câblé + isolé sans garde-fous → 422 vise les DEUX instances en scope', async () => {
      await seedWorkflow();
      const { instance: wiredInstance } = await seedValidGraph();
      await AgentInstance.updateOne({ _id: wiredInstance._id }, { $set: { capabilities: ['Web Fetch Tool'] } });
      const isolatedInstance = await seedWebFetchInstance();
      await seedIsolatedAgentNode(isolatedInstance._id);
      const res = await postReleases();
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      expect(guardrailIssueIds(res.body)).toEqual([isolatedInstance._id.toString(), wiredInstance._id.toString()].sort());
    });

    it('multi-chemins RÉELS — mêmes verdicts 422 sur même graphe (releases / activate / activate+releaseId / use case isActive)', async () => {
      await seedWorkflow();
      const { instance: wiredInstance, agentNode } = await seedValidGraph();
      await AgentInstance.updateOne({ _id: wiredInstance._id }, { $set: { capabilities: ['Web Fetch Tool'] } });
      const isolatedInstance = await seedWebFetchInstance();
      const isoNode = await seedIsolatedAgentNode(isolatedInstance._id);
      const expectedIds = [wiredInstance._id.toString(), isolatedInstance._id.toString()].sort();

      // Chemin 1 : POST /releases (état courant)
      const r1 = await postReleases();
      expect(r1.status).toBe(422);
      expect(r1.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      expect(guardrailIssueIds(r1.body)).toEqual(expectedIds);

      // Chemin 2 : POST .../deployments/activate SANS releaseId (état courant, avant création de release)
      const r2 = await postActivate({});
      expect(r2.status).toBe(422);
      expect(r2.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      expect(guardrailIssueIds(r2.body)).toEqual(expectedIds);

      // Chemin 3 : POST .../deployments/activate AVEC releaseId (scope sur le SNAPSHOT de la release)
      const baseSnapshot = snapshotWithLlm('openai', 'gpt-5');
      const release = makeRelease(1, {
        snapshot: {
          ...baseSnapshot,
          nodes: [
            { ...baseSnapshot.nodes[0], nodeId: agentNode.id, capabilities: ['Web Fetch Tool'] },
            {
              nodeId: isoNode._id.toHexString(),
              kind: 'agent',
              prototypeId: PROTOTYPE_ID,
              prototypeVersion: 'v1',
              llm: { provider: 'openai', model: 'gpt-5' },
              capabilities: ['Web Fetch Tool'],
              tools: [],
              config: {},
            },
          ],
        },
      });
      await store.createRelease(release);
      const r3 = await postActivate({ releaseId: release.releaseId });
      expect(r3.status).toBe(422);
      expect(r3.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      expect(guardrailIssueIds(r3.body)).toEqual(expectedIds);

      // Chemin 4 : UpdateWorkflowUseCase.execute({ isActive: true }) — vrai use case, vrais repositories
      const useCase = new UpdateWorkflowUseCase(new WorkflowRepository(), new UserRepository(), new WorkflowValidator());
      let caught: unknown;
      try {
        await useCase.execute({ workflowId: WORKFLOW_ID, userId: ownerId, updates: { isActive: true } });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(WorkflowValidationError);
      const usecaseIds = (((caught as WorkflowValidationError).issues ?? []) as Array<{ code: string; details?: { instanceId?: string } }>)
        .filter((issue) => issue.code === 'WEB_FETCH_GUARDRAILS_MISSING')
        .map((issue) => String(issue.details?.instanceId))
        .sort();
      expect(usecaseIds).toEqual(expectedIds);
    });

    it('multi-chemins RÉELS — mêmes verdicts (succès) quand garde-fous configurés', async () => {
      await seedWorkflow();
      const { instance: wiredInstance } = await seedValidGraph();
      await AgentInstance.updateOne(
        { _id: wiredInstance._id },
        { $set: { capabilities: ['Web Fetch Tool'], webSearchParams: { allowed_domains: ['example.com'], max_uses: 3 } } },
      );

      // Chemin 1 : POST /releases → 201
      const r1 = await postReleases();
      expect(r1.status).toBe(201);
      expect(r1.body.code).not.toBe('WEB_FETCH_GUARDRAILS_MISSING');

      // Chemin 3 : activate AVEC releaseId (la release publiée en chemin 1) → 200
      const r3 = await postActivate({ releaseId: r1.body.release.releaseId });
      expect(r3.status).toBe(200);
      expect(r3.body.deployment.activeReleaseId).toBe(r1.body.release.releaseId);

      // Chemin 4 : use case isActive:true → résout (garde-fous OK)
      const useCase = new UpdateWorkflowUseCase(new WorkflowRepository(), new UserRepository(), new WorkflowValidator());
      const updated = await useCase.execute({ workflowId: WORKFLOW_ID, userId: ownerId, updates: { isActive: true } });
      expect(updated).not.toBeNull();

      // Chemin 2 : activate SANS releaseId sur un graphe identique (workflow frais) → 200
      const wf2 = new mongoose.Types.ObjectId().toHexString();
      await Workflow.create({
        _id: new mongoose.Types.ObjectId(wf2),
        userId: new mongoose.Types.ObjectId(ownerId),
        name: 'wf2',
        isActive: false,
        isDefault: false,
        canvasState: { zoom: 1, panX: 0, panY: 0 },
        isDirty: false,
        draftRevision: 'draft-v1',
      });
      const inst2 = await seedAgentInstance(wf2, ownerId);
      const node2 = await WorkflowNodeV2.create({
        workflowId: new mongoose.Types.ObjectId(wf2),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        nodeType: 'agent',
        instanceId: inst2._id,
        position: { x: 0, y: 0 },
      });
      const trig2 = await WorkflowNodeV2.create({
        workflowId: new mongoose.Types.ObjectId(wf2),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        nodeType: 'trigger',
        position: { x: 200, y: 0 },
        nodeData: { triggerKey: 'cron:daily-report', schedule: '0 8 * * *' },
      });
      await WorkflowEdge.create({
        workflowId: new mongoose.Types.ObjectId(wf2),
        userId: new mongoose.Types.ObjectId(ownerId),
        sourceNodeId: node2._id,
        targetNodeId: trig2._id,
      });
      await AgentInstance.updateOne(
        { _id: inst2._id },
        { $set: { capabilities: ['Web Fetch Tool'], webSearchParams: { allowed_domains: ['example.com'], max_uses: 3 } } },
      );
      const r2 = await request(app).post(`/api/j10/workflows/${wf2}/deployments/activate`).set('Authorization', `Bearer ${token}`).send({});
      expect(r2.status).toBe(200);
      expect(r2.body.code).not.toBe('WEB_FETCH_GUARDRAILS_MISSING');
    });

    it('R2 — activate avec releaseId dont la release manque de garde-fous (brouillon OK) → 422, jamais validé sur le brouillon', async () => {
      await seedWorkflow();
      const { instance: wiredInstance, agentNode } = await seedValidGraph();
      // Brouillon OK : garde-fous configurés sur l'instance courante
      await AgentInstance.updateOne(
        { _id: wiredInstance._id },
        { $set: { capabilities: ['Web Fetch Tool'], webSearchParams: { allowed_domains: ['example.com'], max_uses: 3 } } },
      );
      // Release publiée AVANT : son snapshot fige un nœud agent web_fetch (capability dans
      // le snapshot) — le brouillon courant est volontairement modifié ensuite.
      const baseSnapshot = snapshotWithLlm('openai', 'gpt-5');
      const release = makeRelease(1, {
        snapshot: {
          ...baseSnapshot,
          nodes: [{ ...baseSnapshot.nodes[0], nodeId: agentNode.id, capabilities: ['Web Fetch Tool'] }],
        },
      });
      await store.createRelease(release);
      // Brouillon modifié après publication : nœud agent retiré du canvas (brouillon « OK »)
      await WorkflowNodeV2.deleteOne({ _id: agentNode._id });
      // et garde-fous retirés de l'instance (la release, elle, manque de garde-fous)
      await AgentInstance.updateOne({ _id: wiredInstance._id }, { $unset: { webSearchParams: '' } });

      // Chemin état courant : plus de nœud agent → pas de 422 (instance orpheline, hors scope C1)
      const r1 = await postReleases();
      expect(r1.body.code).not.toBe('WEB_FETCH_GUARDRAILS_MISSING');

      // Chemin activate sans releaseId : créé depuis le brouillon courant → pas de 422 garde-fous
      const r2 = await postActivate({});
      expect(r2.body.code).not.toBe('WEB_FETCH_GUARDRAILS_MISSING');

      // Chemin activate AVEC releaseId : scope sur le snapshot de la release → 422 fail-closed
      // (nœud web_fetch du snapshot dont l'instance n'est plus résolvable dans le brouillon)
      const r3 = await postActivate({ releaseId: release.releaseId });
      expect(r3.status).toBe(422);
      expect(r3.body.code).toBe('WEB_FETCH_GUARDRAILS_MISSING');
      // R3 (critique @02 #8293434911, commit d56aa8a) : le nœud web_fetch du snapshot n'est
      // plus résolvable dans le brouillon courant (nœud supprimé après publication) → code
      // dédié actionnable WEB_FETCH_INSTANCE_UNRESOLVED (« republier »), pas le bloc
      // webSearchParams impossible à satisfaire sur un snapshot figé.
      const issues = (r3.body.issues as Array<{ code: string; details?: { nodeId?: string; instanceId?: string } }>).filter(
        (issue) => issue.code === 'WEB_FETCH_INSTANCE_UNRESOLVED',
      );
      expect(issues.length).toBeGreaterThan(0);
    });
  });

  describe('US-J10-25 — GET /deployments/audit (lecture bornée du journal)', () => {
    const createdWorkflowIds: string[] = [];

    async function seedAuditWorkflow(auditCount: number, ownerUserId: string = ownerId): Promise<string> {
      const workflowId = new mongoose.Types.ObjectId().toHexString();
      createdWorkflowIds.push(workflowId);
      await Workflow.create({
        _id: new mongoose.Types.ObjectId(workflowId),
        userId: new mongoose.Types.ObjectId(ownerUserId),
        name: 'Workflow audit J10-25',
        isActive: true,
      });
      const actions = ['run_deleted', 'activate', 'trigger_fired'] as const;
      await WorkflowDeploymentAudit.create(
        Array.from({ length: auditCount }, (_, index) => ({
          auditId: new mongoose.Types.ObjectId(),
          deploymentId: null,
          workflowId: new mongoose.Types.ObjectId(workflowId),
          action: actions[index % actions.length],
          fromReleaseId: null,
          toReleaseId: null,
          ...(index === 0 ? { reason: 'run terminal supprimé de l’historique' } : {}),
          authorUserId: new mongoose.Types.ObjectId(ownerUserId),
          occurredAt: new Date(Date.UTC(2026, 11, 18, 10, index, 0)),
        })),
      );
      return workflowId;
    }

    afterEach(async () => {
      const objectIds = createdWorkflowIds.splice(0).map((id) => new mongoose.Types.ObjectId(id));
      if (objectIds.length > 0) {
        await WorkflowDeploymentAudit.deleteMany({ workflowId: { $in: objectIds } });
        await Workflow.deleteMany({ _id: { $in: objectIds } });
      }
    });

    it('401 sans token', async () => {
      const workflowId = await seedAuditWorkflow(1);
      const res = await request(app).get(`/api/j10/workflows/${workflowId}/deployments/audit`);
      expect(res.status).toBe(401);
    });

    it('200 — liste triée occurredAt desc, whitelist de champs (aucun champ interne)', async () => {
      const workflowId = await seedAuditWorkflow(3);
      const res = await request(app).get(`/api/j10/workflows/${workflowId}/deployments/audit`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.audits).toHaveLength(3);
      // Tri desc : la plus récente (index 2 seedé à 10:02) en premier.
      expect(res.body.audits[0].occurredAt).toBe('2026-12-18T10:02:00.000Z');
      expect(res.body.audits[2].occurredAt).toBe('2026-12-18T10:00:00.000Z');
      expect(res.body.audits[2].action).toBe('run_deleted');
      expect(res.body.audits[2].reason).toBe('run terminal supprimé de l’historique');
      for (const entry of res.body.audits) {
        expect(Object.keys(entry)).not.toContain('deploymentId');
        expect(Object.keys(entry)).not.toContain('_id');
        expect(Object.keys(entry)).toEqual(expect.arrayContaining(['auditId', 'action', 'authorUserId', 'occurredAt']));
      }
    });

    it('limit respecté — ?limit=2 retourne les 2 entrées les plus récentes', async () => {
      const workflowId = await seedAuditWorkflow(3);
      const res = await request(app)
        .get(`/api/j10/workflows/${workflowId}/deployments/audit?limit=2`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.audits).toHaveLength(2);
      expect(res.body.audits[0].occurredAt).toBe('2026-12-18T10:02:00.000Z');
    });

    it.each(['0', 'abc', '500'])('400 INVALID_PARAMS si limit invalide (%s)', async (limit) => {
      const workflowId = await seedAuditWorkflow(1);
      const res = await request(app)
        .get(`/api/j10/workflows/${workflowId}/deployments/audit?limit=${limit}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_PARAMS');
    });

    it('403 WORKFLOW_FORBIDDEN si le workflow appartient à un autre utilisateur', async () => {
      const workflowId = await seedAuditWorkflow(1, OTHER_USER_ID);
      const res = await request(app).get(`/api/j10/workflows/${workflowId}/deployments/audit`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('WORKFLOW_FORBIDDEN');
    });

    it('404 WORKFLOW_NOT_FOUND si le workflow n’existe pas', async () => {
      const res = await request(app)
        .get(`/api/j10/workflows/${new mongoose.Types.ObjectId().toHexString()}/deployments/audit`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('WORKFLOW_NOT_FOUND');
    });
  });
});

/**
 * US-J10-E06 (Jalon 3, WF-10) — Test d'intégration du restore de snapshot.
 * Couvre le parcours de bout en bout : graphe V2 → release → restore →
 * 200 + snapshot `pre_restore` créé AVANT l'écrasement.
 * Régression : WorkflowNodeV2.ownerId / WorkflowEdge.userId requis non
 * fournis → 500 (capturé en local via reproduction API).
 */
describe('US-J10-E06 — Restore snapshot (WF-10)', () => {
  let store: WorkflowRuntimeStore;
  let app: Express;
  let ownerId: string;
  let token: string;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
      WorkflowEdge.syncIndexes(),
      WorkflowRelease.syncIndexes(),
      AgentInstance.syncIndexes(),
    ]);
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const user = await User.create({
      email: `e06-restore-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `e06${suffix}`.slice(0, 30),
    });
    ownerId = user.id;
    token = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
    store = new WorkflowRuntimeStore();
    app = makeApp(store);
  });

  afterAll(async () => {
    await Workflow.deleteMany({});
    await WorkflowNodeV2.deleteMany({});
    await WorkflowEdge.deleteMany({});
    await WorkflowRelease.deleteMany({});
    await AgentInstance.deleteMany({});
    await User.deleteMany({ email: /e06-restore-/ });
  });

  it('POST /releases/:id/restore → 200 + pre_restore créé (réversibilité WF-10)', async () => {
    // Seed workflow + graphe V2 valide (1 agent + 1 trigger + 1 arête).
    const workflow = await seedWorkflow(ownerId);
    const workflowId = workflow._id.toHexString();
    await seedValidGraph(workflowId, ownerId);

    // Créer une release via la route (origin manual = Marquer une version).
    const createRes = await request(app)
      .post(`/api/j10/workflows/${workflowId}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .send({ origin: 'manual', label: 'Version de test' });
    expect(createRes.status).toBe(201);
    const releaseId = createRes.body.release.releaseId;
    expect(createRes.body.release.origin).toBe('manual');

    // Restore : doit retourner 200 et créer un snapshot pre_restore.
    const restoreRes = await request(app)
      .post(`/api/j10/workflows/${workflowId}/releases/${releaseId}/restore`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.restoredReleaseId).toBe(releaseId);
    expect(restoreRes.body.preRestoreRelease).toBeTruthy();
    expect(restoreRes.body.preRestoreRelease.origin).toBe('pre_restore');
    expect(restoreRes.body.preRestoreRelease.hiddenFromHistory).toBe(false);

    // Le pre_restore est persisté avec sa version monotone (> version de la release).
    const preRestore = await WorkflowRelease.findOne({
      releaseId: new mongoose.Types.ObjectId(restoreRes.body.preRestoreRelease.releaseId),
    });
    expect(preRestore).toBeTruthy();
    expect(preRestore!.origin).toBe('pre_restore');
    expect(preRestore!.version).toBeGreaterThan(createRes.body.release.version);

    // Le graphe V2 a été restauré (nœuds recréés avec ownerId).
    const nodes = await WorkflowNodeV2.find({ workflowId: new mongoose.Types.ObjectId(workflowId) });
    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) {
      expect(node.ownerId).toBeDefined();
    }
  });

  it('POST /releases/:id/restore → 404 si release inconnue', async () => {
    const workflow = await seedWorkflow(ownerId);
    const workflowId = workflow._id.toHexString();
    const res = await request(app)
      .post(`/api/j10/workflows/${workflowId}/releases/${new mongoose.Types.ObjectId().toHexString()}/restore`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('RELEASE_NOT_FOUND');
  });
});
