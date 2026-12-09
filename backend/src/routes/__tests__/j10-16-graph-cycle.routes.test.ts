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
import { WorkflowRelease } from '../../models/WorkflowRelease.model';
import { User } from '../../models/User.model';
import { generateAccessToken } from '../../utils/jwt';

/**
 * US-J10-16 — Test HTTP (Mongo) : publication d'une release sur graphe cyclique
 * → `422 GRAPH_CYCLE` (les arêtes V2 insérées directement ici contournent le
 * rejet de boucle à la création d'arête US-J10-15 : la publication est le dernier
 * rempart). Contrôle positif : graphe acyclique avec arête conditionnelle → 201
 * et la `condition` est figée dans le snapshot.
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const PROTOTYPE_ID = '64b2f0c1a2b3c4d5e6f70888';

let ownerId: string;
let token: string;

function makeApp(store: WorkflowRuntimeStore) {
  const app: Express = express();
  app.use(express.json());
  const rateLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
  app.use('/api/j10', createJ10WorkflowDeploymentsRouter({ store, rateLimiter: rateLimiter as never }));
  return app;
}

async function seedWorkflow() {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(ownerId),
    name: 'Workflow J10-16 test',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

async function seedAgentNode(nodeIdSuffix: string, extraNodeData: Record<string, unknown> = {}) {
  const instance = await AgentInstance.create({
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(ownerId),
    prototypeId: new mongoose.Types.ObjectId(PROTOTYPE_ID),
    prototypeVersion: 'v1',
    executionId: `exec-${nodeIdSuffix}`,
    status: 'stopped',
    name: `Agent ${nodeIdSuffix}`,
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
    nodeData: extraNodeData,
  });
}

async function seedTriggerNode() {
  return WorkflowNodeV2.create({
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    ownerId: new mongoose.Types.ObjectId(ownerId),
    nodeType: 'trigger',
    position: { x: 0, y: 200 },
    nodeData: { triggerKey: 'cron:j10-16', schedule: '0 8 * * *' },
  });
}

async function seedEdge(source: mongoose.Types.ObjectId, target: mongoose.Types.ObjectId, condition?: Record<string, unknown>) {
  return WorkflowEdge.create({
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    userId: new mongoose.Types.ObjectId(ownerId),
    sourceNodeId: source,
    targetNodeId: target,
    edgeType: 'default',
    ...(condition !== undefined ? { condition } : {}),
  });
}

describe('US-J10-16 — Publication : 422 GRAPH_CYCLE + arête conditionnelle figée (201)', () => {
  let store: WorkflowRuntimeStore;
  let app: Express;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
      WorkflowEdge.syncIndexes(),
      WorkflowRelease.syncIndexes(),
      User.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await Promise.all([
      Workflow.deleteMany({}),
      WorkflowNodeV2.deleteMany({}),
      WorkflowEdge.deleteMany({}),
      WorkflowRelease.deleteMany({}),
      AgentInstance.deleteMany({}),
    ]);
    store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }));
    app = makeApp(store);
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const owner = await User.create({
      email: `j10-16-${suffix}@test.com`,
      password: 'test-only-password-123',
      username: `j1016${suffix}`.slice(0, 30),
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    await seedWorkflow();
  });

  it('422 GRAPH_CYCLE — boucle à 2 nœuds détectée à la publication', async () => {
    const a = await seedAgentNode('a');
    const b = await seedAgentNode('b');
    // Boucle insérée directement (contourne le rejet US-J10-15 à la création).
    await seedEdge(a._id, b._id);
    await seedEdge(b._id, a._id);

    const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('GRAPH_CYCLE');
    expect(JSON.stringify(res.body.details)).toContain('GRAPH_CYCLE');
    expect(await WorkflowRelease.countDocuments({})).toBe(0);
  });

  it('201 — graphe acyclique avec arête conditionnelle : la condition est figée dans le snapshot', async () => {
    const t = await seedTriggerNode();
    const a = await seedAgentNode('a');
    const b = await seedAgentNode('b', { onFailure: 'retry', maxRetries: 3 });
    await seedEdge(t._id, a._id);
    await seedEdge(a._id, b._id, { field: 'status', op: 'eq', value: 'completed' });

    const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(201);
    const snapshot = res.body.release.snapshot;
    const condEdge = snapshot.edges.find((e: { condition?: unknown }) => e.condition !== undefined);
    expect(condEdge.condition).toEqual({ field: 'status', op: 'eq', value: 'completed' });
    const bNode = snapshot.nodes.find((n: { nodeId: string }) => n.nodeId === b._id.toHexString());
    expect(bNode.onFailure).toBe('retry');
    expect(bNode.maxRetries).toBe(3);
  });

  it('422 RELEASE_GRAPH_INVALID — condition invalide sur une arête (op inconnu)', async () => {
    const t = await seedTriggerNode();
    const a = await seedAgentNode('a');
    const b = await seedAgentNode('b');
    await seedEdge(t._id, a._id);
    await WorkflowEdge.create({
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      userId: new mongoose.Types.ObjectId(ownerId),
      sourceNodeId: a._id,
      targetNodeId: b._id,
      edgeType: 'default',
      condition: { field: 'status', op: 'wat', value: 1 },
    });

    const res = await request(app).post(`/api/j10/workflows/${WORKFLOW_ID}/releases`).set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('RELEASE_GRAPH_INVALID');
  });
});
