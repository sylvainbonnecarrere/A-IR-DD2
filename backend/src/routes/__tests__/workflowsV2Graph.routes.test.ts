/**
 * US-J10-15 — tests Mongo (supertest) des routes V2 canoniques de mutation du
 * graphe (nodes/edges) + brouillon (draftRevision) + migration 011.
 *
 * Scénarios : round-trip nœuds+edges, 422 edge invalide (nœud supprimé/inexistant,
 * boucle), 403 non-owner, 409 doublon, rollback observable (échec partiel → aucune
 * écriture), brouillon save + lecture, migration idempotente.
 */
import express from 'express';
import mongoose from 'mongoose';
import passport from 'passport';
import request from 'supertest';
import '../../middleware/auth.middleware';
import workflowsRoutes from '../workflows.routes';
import { User } from '../../models/User.model';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowEdge } from '../../models/WorkflowEdge.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { generateAccessToken } from '../../utils/jwt';
import { runWorkflowV2EdgesMigration, validateExistingWorkflowEdges } from '../../migrations/011_workflow_v2_edges_draft';
import { computeDraftGraphRevision } from '../../services/j10/releaseSnapshotBuilder';

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/workflows', workflowsRoutes);

const TEST_EMAIL_RE = /j10-15-v2-graph-/i;

async function cleanupFixtures() {
  const users = await User.find({ email: TEST_EMAIL_RE }).select('_id').lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await WorkflowEdge.deleteMany({ userId: { $in: userIds } });
    await WorkflowNodeV2.deleteMany({ ownerId: { $in: userIds } });
    await Workflow.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: TEST_EMAIL_RE });
}

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `j10-15-v2-graph-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `j1015${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

async function createWorkflowFixture(userId: string) {
  return Workflow.create({ userId, name: `WF J10-15 ${Date.now()}`, isActive: true });
}

async function createNodeFixture(workflowId: string, ownerId: string, position = { x: 0, y: 0 }) {
  return WorkflowNodeV2.create({ workflowId, ownerId, nodeType: 'agent', position });
}

describe('US-J10-15 — routes V2 de mutation du graphe + brouillon', () => {
  beforeEach(async () => {
    await WorkflowEdge.syncIndexes();
  });

  afterEach(async () => {
    await cleanupFixtures();
  });

  describe('POST /:id/v2/nodes + POST /:id/v2/edges — round-trip', () => {
    it('crée 2 nœuds et 1 edge, puis GET /v2/graph retourne le graphe complet', async () => {
      const { user, accessToken } = await createUserFixture('roundtrip');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };

      const nodeA = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/nodes`)
        .set(auth)
        .send({ nodeType: 'agent', position: { x: 10, y: 20 }, nodeData: { config: { value: 'node-data-not-for-graph' } } })
        .expect(201);
      expect(nodeA.body.success).toBe(true);
      expect(nodeA.body.node).toEqual(expect.objectContaining({ type: 'agent', position: { x: 10, y: 20 } }));

      const nodeB = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/nodes`)
        .set(auth)
        .send({
          nodeType: 'trigger',
          position: { x: 300, y: 20 },
          nodeData: { triggerKey: 'cron:test', enabled: true, webhookSecretRef: 'vault://j10/webhooks/secret' },
        })
        .expect(201);

      const edge = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.body.node.id, target: nodeB.body.node.id, type: 'smoothstep', label: 'vers B' })
        .expect(201);
      expect(edge.body.edge).toEqual(
        expect.objectContaining({
          source: nodeA.body.node.id,
          target: nodeB.body.node.id,
          type: 'smoothstep',
          label: 'vers B',
        }),
      );

      // Rechargement : le graphe complet (nodes + edges) vient du serveur.
      const graph = await request(app).get(`/api/workflows/${workflow.id}/v2/graph`).set(auth).expect(200);
      expect(graph.body.nodes).toHaveLength(2);
      expect(graph.body.edges).toHaveLength(1);
      expect(JSON.stringify(graph.body)).not.toContain('node-data-not-for-graph');
      expect(graph.body.nodes.find((node: { id: string }) => node.id === nodeB.body.node.id)?.data).toEqual(
        expect.objectContaining({ triggerKey: 'cron:test', enabled: true }),
      );
      expect(JSON.stringify(graph.body)).not.toContain('webhookSecretRef');
      expect(JSON.stringify(graph.body)).not.toContain('vault://');

      const replaced = await request(app)
        .put(`/api/workflows/${workflow.id}/v2/nodes/${nodeB.body.node.id}`)
        .set(auth)
        .send({ position: { x: 300, y: 20 }, nodeData: { triggerKey: 'cron:test', enabled: true } })
        .expect(200);
      expect(JSON.stringify(replaced.body)).not.toContain('webhookSecretRef');
      expect(JSON.stringify(replaced.body)).not.toContain('vault://');
      const persisted = await WorkflowNodeV2.findById(nodeB.body.node.id).lean();
      expect(persisted?.nodeData?.webhookSecretRef).toBe('vault://j10/webhooks/secret');

      const patched = await request(app)
        .patch(`/api/workflows/${workflow.id}/v2/nodes/${nodeB.body.node.id}`)
        .set(auth)
        .send({ position: { x: 310, y: 30 } })
        .expect(200);
      expect(JSON.stringify(patched.body)).not.toContain('webhookSecretRef');
      expect(JSON.stringify(patched.body)).not.toContain('vault://');

      expect(graph.body.edges[0]).toEqual(
        expect.objectContaining({ id: edge.body.edge.id, source: nodeA.body.node.id, target: nodeB.body.node.id }),
      );
      expect(graph.body.workflow.draftRevision).toBeNull();
    });

    it('US-J10-24 — GET /v2/graph inclut le nodeData des nœuds non-agent (event), sanitisé', async () => {
      const { user, accessToken } = await createUserFixture('j10-24-event');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };

      const eventNode = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/nodes`)
        .set(auth)
        .send({
          nodeType: 'event',
          position: { x: 50, y: 60 },
          nodeData: { eventKey: 'evt-1', payload: { foo: 'bar' }, webhookSecretRef: 'vault://j10/webhooks/secret' },
        })
        .expect(201);

      const graph = await request(app).get(`/api/workflows/${workflow.id}/v2/graph`).set(auth).expect(200);
      const node = graph.body.nodes.find((candidate: { id: string }) => candidate.id === eventNode.body.node.id);
      expect(node?.data).toEqual(expect.objectContaining({ eventKey: 'evt-1' }));
      expect(node?.data?.payload).toEqual({ foo: 'bar' });
      expect(JSON.stringify(graph.body)).not.toContain('webhookSecretRef');
      expect(JSON.stringify(graph.body)).not.toContain('vault://');
    });

    it('DELETE /:id/v2/edges/:edgeId supprime l’edge (round-trip delete)', async () => {
      const { user, accessToken } = await createUserFixture('deleteedge');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id, { x: 50, y: 0 });

      const created = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeB.id })
        .expect(201);

      await request(app).delete(`/api/workflows/${workflow.id}/v2/edges/${created.body.edge.id}`).set(auth).expect(200);

      const graph = await request(app).get(`/api/workflows/${workflow.id}/v2/graph`).set(auth).expect(200);
      expect(graph.body.edges).toHaveLength(0);
      await request(app).delete(`/api/workflows/${workflow.id}/v2/edges/${created.body.edge.id}`).set(auth).expect(404);
    });
  });

  describe('422 — edge invalide à l’écriture', () => {
    it('edge vers un nœud inexistant → 422 et aucune edge persistée', async () => {
      const { user, accessToken } = await createUserFixture('edge422');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const missingNodeId = new mongoose.Types.ObjectId().toString();

      const response = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: missingNodeId })
        .expect(422);
      expect(response.body.code).toBe('INVALID_GRAPH_EDGE');
      expect(response.body.issues.join(' ')).toMatch(/targetNodeId/);

      const count = await WorkflowEdge.countDocuments({ workflowId: workflow.id });
      expect(count).toBe(0);
    });

    it('edge vers un nœud supprimé → 422 (nœud supprimé entre-temps)', async () => {
      const { user, accessToken } = await createUserFixture('edgedeleted');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);
      await request(app).delete(`/api/workflows/${workflow.id}/v2/nodes/${nodeB.id}`).set(auth).expect(200);

      await request(app).post(`/api/workflows/${workflow.id}/v2/edges`).set(auth).send({ source: nodeA.id, target: nodeB.id }).expect(422);
    });

    it('boucle (source === target) → 422', async () => {
      const { user, accessToken } = await createUserFixture('selfloop');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);

      const response = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeA.id })
        .expect(422);
      expect(response.body.issues.join(' ')).toMatch(/self-loop/);
    });

    it('PUT edge vers un nœud inexistant → 422 et edge inchangée', async () => {
      const { user, accessToken } = await createUserFixture('put422');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);
      const created = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeB.id })
        .expect(201);

      const missing = new mongoose.Types.ObjectId().toString();
      await request(app)
        .put(`/api/workflows/${workflow.id}/v2/edges/${created.body.edge.id}`)
        .set(auth)
        .send({ target: missing })
        .expect(422);

      const persisted = await WorkflowEdge.findById(created.body.edge.id).lean();
      expect(persisted?.targetNodeId?.toString()).toBe(nodeB.id);
    });

    it('doublon (mêmes source/target/handles) → 409', async () => {
      const { user, accessToken } = await createUserFixture('dup409');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);
      await request(app).post(`/api/workflows/${workflow.id}/v2/edges`).set(auth).send({ source: nodeA.id, target: nodeB.id }).expect(201);

      await request(app).post(`/api/workflows/${workflow.id}/v2/edges`).set(auth).send({ source: nodeA.id, target: nodeB.id }).expect(409);
    });
  });

  describe('US-EZIM-G1-01 — idempotence clientEdgeId + handles', () => {
    it('clientEdgeId rejoué → 409 EDGE_ALREADY_EXISTS avec l’arête existante (pas de doublon)', async () => {
      const { user, accessToken } = await createUserFixture('idem');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);

      const first = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeB.id, clientEdgeId: '123e4567-e89b-42d3-a456-426614174000' })
        .expect(201);

      const replay = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeB.id, clientEdgeId: '123e4567-e89b-42d3-a456-426614174000' })
        .expect(409);

      expect(replay.body.code).toBe('EDGE_ALREADY_EXISTS');
      expect(replay.body.edge.id).toBe(first.body.edge.id);

      const count = await WorkflowEdge.countDocuments({ workflowId: workflow.id, clientEdgeId: '123e4567-e89b-42d3-a456-426614174000' });
      expect(count).toBe(1);
    });

    it('clientEdgeId non-uuid → 400 (validation zod stricte)', async () => {
      const { user, accessToken } = await createUserFixture('idem400');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);

      await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeB.id, clientEdgeId: 'pas-un-uuid' })
        .expect(400);

      const count = await WorkflowEdge.countDocuments({ workflowId: workflow.id });
      expect(count).toBe(0);
    });

    it('handles persistés et relus via GET /v2/graph ; clientEdgeId absent → hash de révision stable', async () => {
      const { user, accessToken } = await createUserFixture('handles');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);

      await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeB.id, sourceHandle: 'out-1', targetHandle: 'in-2', type: 'smoothstep' })
        .expect(201);

      const graph = await request(app).get(`/api/workflows/${workflow.id}/v2/graph`).set(auth).expect(200);
      const edge = graph.body.edges.find((e: { source: string }) => e.source === nodeA.id);
      expect(edge).toMatchObject({ target: nodeB.id, sourceHandle: 'out-1', targetHandle: 'in-2', type: 'smoothstep' });

      // Le hash de brouillon ne dépend pas de clientEdgeId (champ optionnel, sans défaut).
      const revisionWith = await computeDraftGraphRevision(workflow.id);
      const doc = await WorkflowEdge.findOne({ workflowId: workflow.id }).lean();
      expect(doc?.clientEdgeId).toBeUndefined();
      expect(revisionWith).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  describe('403 — non-owner', () => {
    it('un autre utilisateur obtient 403 sur les mutations nœuds/edges/brouillon', async () => {
      const owner = await createUserFixture('owner');
      const other = await createUserFixture('other');
      const workflow = await createWorkflowFixture(owner.user.id);
      const nodeA = await createNodeFixture(workflow.id, owner.user.id);
      const nodeB = await createNodeFixture(workflow.id, owner.user.id);
      const otherAuth = { Authorization: `Bearer ${other.accessToken}` };

      await request(app)
        .post(`/api/workflows/${workflow.id}/v2/nodes`)
        .set(otherAuth)
        .send({ nodeType: 'agent', position: { x: 0, y: 0 } })
        .expect(403);
      await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(otherAuth)
        .send({ source: nodeA.id, target: nodeB.id })
        .expect(403);
      await request(app).put(`/api/workflows/${workflow.id}/draft`).set(otherAuth).send({ draftRevision: 'draft-x' }).expect(403);
      await request(app).get(`/api/workflows/${workflow.id}/v2/graph`).set(otherAuth).expect(403);
    });
  });

  describe('PUT /:id/v2/nodes/:nodeId + PUT /:id/v2/edges/:edgeId', () => {
    it('met à jour position/uiConfig du nœud et les champs de l’edge', async () => {
      const { user, accessToken } = await createUserFixture('puts');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);

      const updatedNode = await request(app)
        .put(`/api/workflows/${workflow.id}/v2/nodes/${nodeA.id}`)
        .set(auth)
        .send({ position: { x: 42, y: 24 }, uiConfig: { label: 'A renommé' } })
        .expect(200);
      expect(updatedNode.body.node.position).toEqual({ x: 42, y: 24 });
      expect(updatedNode.body.node.data.label).toBe('A renommé');

      const created = await request(app)
        .post(`/api/workflows/${workflow.id}/v2/edges`)
        .set(auth)
        .send({ source: nodeA.id, target: nodeB.id })
        .expect(201);
      const updatedEdge = await request(app)
        .put(`/api/workflows/${workflow.id}/v2/edges/${created.body.edge.id}`)
        .set(auth)
        .send({ label: 'maj', animated: true })
        .expect(200);
      expect(updatedEdge.body.edge).toEqual(expect.objectContaining({ label: 'maj', animated: true, source: nodeA.id, target: nodeB.id }));
    });
  });

  describe('PUT /:id/draft — brouillon (draftRevision)', () => {
    it('sauvegarde draftRevision sur le workflow et les nœuds, relu via GET /v2/graph', async () => {
      const { user, accessToken } = await createUserFixture('draft');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);

      const saved = await request(app)
        .put(`/api/workflows/${workflow.id}/draft`)
        .set(auth)
        .send({ draftRevision: 'draft-2026-12-09-a', nodes: [{ nodeId: nodeA.id, draftRevision: 'node-draft-1' }] })
        .expect(200);
      expect(saved.body).toEqual(expect.objectContaining({ success: true, draftRevision: 'draft-2026-12-09-a' }));
      expect(saved.body.nodes).toEqual([{ nodeId: nodeA.id, draftRevision: 'node-draft-1' }]);

      const workflowDoc = await Workflow.findById(workflow.id).lean();
      expect(workflowDoc?.draftRevision).toBe('draft-2026-12-09-a');
      const nodeDoc = await WorkflowNodeV2.findById(nodeA.id).lean();
      expect(nodeDoc?.draftRevision).toBe('node-draft-1');

      const graph = await request(app).get(`/api/workflows/${workflow.id}/v2/graph`).set(auth).expect(200);
      expect(graph.body.workflow.draftRevision).toBe('draft-2026-12-09-a');
    });

    it('échec partiel (nœud inconnu) → 422 et AUCUNE écriture (rollback observable)', async () => {
      const { user, accessToken } = await createUserFixture('draftrollback');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      const nodeA = await createNodeFixture(workflow.id, user.id);
      await request(app).put(`/api/workflows/${workflow.id}/draft`).set(auth).send({ draftRevision: 'avant' }).expect(200);

      const missingNodeId = new mongoose.Types.ObjectId().toString();
      const response = await request(app)
        .put(`/api/workflows/${workflow.id}/draft`)
        .set(auth)
        .send({
          draftRevision: 'apres-echec',
          nodes: [
            { nodeId: nodeA.id, draftRevision: 'ok' },
            { nodeId: missingNodeId, draftRevision: 'ko' },
          ],
        })
        .expect(422);
      expect(response.body.code).toBe('INVALID_DRAFT');

      // Rollback : le brouillon du workflow ET du nœud sont inchangés.
      const workflowDoc = await Workflow.findById(workflow.id).lean();
      expect(workflowDoc?.draftRevision).toBe('avant');
      const nodeDoc = await WorkflowNodeV2.findById(nodeA.id).lean();
      expect(nodeDoc?.draftRevision ?? null).toBeNull();
    });

    it('draftRevision vide → 400 (validation zod)', async () => {
      const { user, accessToken } = await createUserFixture('draftempty');
      const workflow = await createWorkflowFixture(user.id);
      await request(app)
        .put(`/api/workflows/${workflow.id}/draft`)
        .set({ Authorization: `Bearer ${accessToken}` })
        .send({ draftRevision: '' })
        .expect(400);
    });

    it('US-J10-21 (C4) : expectedRevision faux → 409 REVISION_CONFLICT ; correct → 200 + revision serveur', async () => {
      const { user, accessToken } = await createUserFixture('draftrev');
      const workflow = await createWorkflowFixture(user.id);
      const auth = { Authorization: `Bearer ${accessToken}` };
      await createNodeFixture(workflow.id, user.id);
      const revision = await computeDraftGraphRevision(workflow.id);
      expect(revision).toMatch(/^[a-f0-9]{64}$/);

      const conflict = await request(app)
        .put(`/api/workflows/${workflow.id}/draft`)
        .set(auth)
        .send({ draftRevision: 'x', expectedRevision: 'a'.repeat(64) })
        .expect(409);
      expect(conflict.body.code).toBe('REVISION_CONFLICT');
      expect(conflict.body.currentRevision).toBe(revision);

      const ok = await request(app)
        .put(`/api/workflows/${workflow.id}/draft`)
        .set(auth)
        .send({ draftRevision: 'x', expectedRevision: revision })
        .expect(200);
      expect(ok.body.revision).toBe(revision);
    });
  });

  describe('migration 011 — index + validation idempotente des edges existantes', () => {
    it('supprime les arêtes orphelines, garde les valides, idempotent au 2e passage', async () => {
      const { user } = await createUserFixture('migration');
      const workflow = await createWorkflowFixture(user.id);
      const nodeA = await createNodeFixture(workflow.id, user.id);
      const nodeB = await createNodeFixture(workflow.id, user.id);

      await WorkflowEdge.create({
        workflowId: workflow._id,
        userId: user._id,
        sourceNodeId: nodeA._id,
        targetNodeId: nodeB._id,
        edgeType: 'default',
        animated: false,
      });
      const orphan = await WorkflowEdge.create({
        workflowId: workflow._id,
        userId: user._id,
        sourceInstanceId: new mongoose.Types.ObjectId(),
        targetInstanceId: new mongoose.Types.ObjectId(),
        edgeType: 'default',
        animated: false,
      });

      const first = await runWorkflowV2EdgesMigration();
      expect(first.edgesScanned).toBe(2);
      expect(first.edgesValid).toBe(1);
      expect(first.edgesRemoved).toBe(1);
      expect(first.removedEdgeIds).toEqual([orphan.id]);
      expect(first.indexesSynced.length).toBeGreaterThan(0);

      const second = await validateExistingWorkflowEdges();
      expect(second.edgesScanned).toBe(1);
      expect(second.edgesValid).toBe(1);
      expect(second.edgesRemoved).toBe(0);

      const remaining = await WorkflowEdge.find({ workflowId: workflow._id }).lean();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].sourceNodeId?.toString()).toBe(nodeA.id);
    });
  });
});
