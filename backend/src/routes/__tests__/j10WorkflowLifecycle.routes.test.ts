import express, { type Express } from 'express';

import request from 'supertest';

import mongoose from 'mongoose';

import { createJ10WorkflowDeploymentsRouter } from '../j10WorkflowDeployments.routes';

import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';

import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';

import { Workflow } from '../../models/Workflow.model';

import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';

import { WorkflowEdge } from '../../models/WorkflowEdge.model';

import { AgentInstance } from '../../models/AgentInstance.model';

import { WorkflowDeployment } from '../../models/WorkflowDeployment.model';

import {
  buildWorkflowRelease,
  type ReleaseSnapshot,
  type WorkflowRelease as WorkflowReleaseContract,
} from '../../domain/workflow/workflowRelease.contract';

import { buildDeployment } from '../../domain/workflow/workflowDeployment.contract';

import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-E01 (Jalon 2, audit v3) — Tests HTTP (Mongo) de la couche cycle de vie :
 * - WF-06 : `publishing` persisté côté serveur, survit à une nouvelle requête ;
 * - WF-08 : republication en échec → `publish_failed`, ancienne version active ;
 * - activation → `published`, désactivation → `disabled` ;
 * - US-J10-E11 : « Activer l'atelier » `disabled → workshop` sans réactiver les triggers.
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70888';

let ownerId: string;
let token: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  const rateLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
  app.use('/api/j10', createJ10WorkflowDeploymentsRouter({ store, rateLimiter: rateLimiter as never, isRuntimeWired: () => true }));
  return app;
}

async function seedWorkflow(userId: string = ownerId) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Workflow cycle de vie test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedAgentInstance(workflowId: string, userId: string) {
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
    llmProvider: 'openai',
    llmModel: 'gpt-5',
    capabilities: ['web_search'],
    toolSelections: [],
    robotId: 'AR_001',
    position: { x: 0, y: 0 },
    metrics: { totalTokens: 0, totalErrors: 0, totalMediaGenerated: 0, callCount: 0 },
  });
}

/** Graphe V2 valide : 1 nœud agent + 1 nœud trigger + 1 arête. */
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
  await WorkflowEdge.create({
    workflowId: new mongoose.Types.ObjectId(workflowId),
    userId: new mongoose.Types.ObjectId(userId),
    sourceNodeId: agentNode._id,
    targetNodeId: triggerNode._id,
    edgeType: 'default',
  });
  return { agentNode, triggerNode };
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

function makeRelease(version: number): WorkflowReleaseContract {
  return buildWorkflowRelease({
    releaseId: new mongoose.Types.ObjectId().toHexString(),
    workflowId: WORKFLOW_ID,
    version,
    authorUserId: ownerId,
    validation: { status: 'valid', issues: [] },
    snapshot: snapshotWithLlm('openai', 'gpt-5'),
  });
}

describe('US-J10-E01 — Routes cycle de vie (Jalon 2)', () => {
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([Workflow.syncIndexes(), WorkflowNodeV2.syncIndexes(), WorkflowEdge.syncIndexes(), WorkflowDeployment.syncIndexes()]);
  });

  beforeEach(async () => {
    store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }));
    app = makeApp(store);
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const owner = await User.create({
      email: `j10-lifecycle-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `j10lc${suffix}`.slice(0, 30),
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-lifecycle-/i });
  });

  async function activateWithRelease(release: WorkflowReleaseContract) {
    const res = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ releaseId: release.releaseId });
    expect(res.status).toBe(200);
    return res;
  }

  it('WF-06 — POST /releases persiste le cycle de vie côté serveur (déploiement créé, état final workshop)', async () => {
    await seedWorkflow();
    await seedValidGraph();
    const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(201);

    const doc = await WorkflowDeployment.findOne({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
    expect(doc).not.toBeNull();
    expect(doc!.lifecycleState).toBe('workshop');
    expect(doc!.status).toBe('not_configured');

    const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.deployment.lifecycleState).toBe('workshop');
  });

  it('WF-06 — l’état publishing persisté survit à une nouvelle requête (simulation refresh en cours de publication)', async () => {
    await seedWorkflow();
    await store.saveDeployment(
      buildDeployment({
        deploymentId: new mongoose.Types.ObjectId().toHexString(),
        workflowId: WORKFLOW_ID,
        lifecycleState: 'publishing',
      }),
    );
    const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.deployment.lifecycleState).toBe('publishing');
  });

  it('activation atomique → lifecycleState published (réponse + relecture)', async () => {
    await seedWorkflow();
    const release = makeRelease(1);
    await store.createRelease(release);
    const res = await activateWithRelease(release);
    expect(res.body.deployment.lifecycleState).toBe('published');

    const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
    expect(getRes.body.deployment.lifecycleState).toBe('published');
    expect(getRes.body.acceptsNewTriggers).toBe(true);
  });

  it('WF-08 — republication en échec → publish_failed, l’ancienne version publiée reste active', async () => {
    await seedWorkflow();
    const { agentNode } = await seedValidGraph();
    const release = makeRelease(1);
    await store.createRelease(release);
    await activateWithRelease(release);

    // Graphe devenu invalide : arête vers un nœud fantôme → 422 à la republication.
    await WorkflowEdge.create({
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      userId: new mongoose.Types.ObjectId(ownerId),
      sourceNodeId: agentNode._id,
      targetNodeId: new mongoose.Types.ObjectId(),
      edgeType: 'default',
    });
    const publishRes = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(publishRes.status).toBe(422);

    const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
    expect(getRes.body.deployment.lifecycleState).toBe('publish_failed');
    // WF-08 : la machine de déploiement est intacte — ancienne version toujours active.
    expect(getRes.body.deployment.status).toBe('active');
    expect(getRes.body.deployment.activeReleaseId).toBe(release.releaseId);
    expect(getRes.body.acceptsNewTriggers).toBe(true);
  });

  it('désactivation → disabled, puis « Activer l’atelier » → workshop sans réactiver les triggers', async () => {
    await seedWorkflow();
    const release = makeRelease(1);
    await store.createRelease(release);
    await activateWithRelease(release);

    const deactivateRes = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/deactivate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'arrêt planifié' });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.deployment.lifecycleState).toBe('disabled');
    expect(deactivateRes.body.deployment.status).toBe('inactive');

    const atelierRes = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/atelier`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(atelierRes.status).toBe(200);
    expect(atelierRes.body.deployment.lifecycleState).toBe('workshop');
    // Les triggers ne sont PAS réactivés : statut inchangé, release conservée pour l’historique.
    expect(atelierRes.body.deployment.status).toBe('inactive');
    expect(atelierRes.body.deployment.activeReleaseId).toBe(release.releaseId);

    const getRes = await request(app).get(`/api/j10/workflows/${WORKFLOW_ID}/deployments`).set('Authorization', `Bearer ${token}`);
    expect(getRes.body.deployment.lifecycleState).toBe('workshop');
    expect(getRes.body.acceptsNewTriggers).toBe(false);

    // Idempotence refusée : plus désactivé.
    const secondRes = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/atelier`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(secondRes.status).toBe(409);
    expect(secondRes.body.code).toBe('LIFECYCLE_NOT_DISABLED');
  });

  it('« Activer l’atelier » 409 si aucun déploiement ou workflow non désactivé', async () => {
    await seedWorkflow();
    const noDeployment = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/atelier`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(noDeployment.status).toBe(409);
    expect(noDeployment.body.code).toBe('LIFECYCLE_NOT_DISABLED');

    const release = makeRelease(1);
    await store.createRelease(release);
    await activateWithRelease(release);
    const published = await request(app)
      .post(`/api/j10/workflows/${WORKFLOW_ID}/deployments/atelier`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(published.status).toBe(409);
    expect(published.body.code).toBe('LIFECYCLE_NOT_DISABLED');
  });
});
