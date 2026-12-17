import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import express, { type RequestHandler } from 'express';
import passport from 'passport';
import request from 'supertest';
import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { RunArtifact } from '../../models/RunArtifact.model';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { RunWorkspace } from '../../services/j10/runWorkspace';
import { ArtifactResolver } from '../../services/artifacts/artifactResolver';
import { WorkspaceManager } from '../../services/workspace/WorkspaceManager';
import { WorkspacePathResolver } from '../../services/workspace/WorkspacePathResolver';
import { ArtifactPublication } from '../../models/ArtifactPublication.model';
import { Workspace } from '../../models/Workspace.model';
import { Workflow } from '../../models/Workflow.model';
import { createJ10RunsRouter } from '../j10Runs.routes';
import { createJ10ArtifactsRouter } from '../j10Artifacts.routes';
import { generateAccessToken } from '../../utils/jwt';
import { BUDGET, RUN_ID, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

const OTHER_RUN_ID = '64b2f0c1a2b3c4d5e6f70831';

function buildApp(workspace: RunWorkspace, artifacts: ArtifactResolver) {
  const app = express();
  app.use(express.json());
  app.use(passport.initialize());
  // Limiter pass-through en test (le vrai j10RunsRateLimiter est à 5 req/min en NODE_ENV=test).
  const passThrough: RequestHandler = (_req, _res, next) => next();
  app.use('/api/j10/runs', createJ10RunsRouter({ workspace, artifacts, rateLimiter: passThrough }));
  app.use('/api/j10/workspaces', createJ10ArtifactsRouter({ artifacts, rateLimiter: passThrough }));
  return app;
}

describe('US-J10-04 — routes /api/j10/runs/:runId/artifacts (QA HTTP)', () => {
  let storageRoot: string;
  let workspace: RunWorkspace;
  let app: express.Express;
  let token: string;
  let otherToken: string;
  let ownerId: string;

  beforeAll(async () => {
    await Promise.all([RunArtifact.syncIndexes(), ArtifactPublication.syncIndexes(), Workspace.syncIndexes()]);
  });

  beforeEach(async () => {
    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'airdd2-j10-routes-'));
    workspace = new RunWorkspace({ storageRoot });
    const workspaceManager = new WorkspaceManager(new WorkspacePathResolver(path.join(storageRoot, 'legacy-workspaces')));
    const artifacts = new ArtifactResolver(workspace, workspaceManager);
    app = buildApp(workspace, artifacts);
    const owner = await User.create({
      email: `j10-runs-test-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10runs${Date.now()}`,
    });
    const other = await User.create({
      email: `j10-runs-other-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10other${Date.now()}`,
    });
    ownerId = owner.id;
    await Workflow.create({ _id: WORKFLOW_ID, userId: ownerId, name: 'Artifact routes workflow' });
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });

    const store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }), workspace);
    await store.createRunAtomically({
      runId: RUN_ID,
      workflowId: WORKFLOW_ID,
      ownerUserId: ownerId,
      origin: 'cron',
      mode: 'production',
      executionLocus: 'server',
      idempotencyKey: `route-test-${Date.now()}`,
      triggerKey: 'schedule-1@2026-12-08T10:00:00.000Z',
      releaseId: '64b2f0c1a2b3c4d5e6f70810',
      budget: BUDGET,
      now: '2026-12-08T10:00:00.000Z',
    });
    await workspace.writeArtifact(RUN_ID, 'output/result.json', '{"ok":true}', 'application/json');
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-runs-(test|other)-/i });
    await fs.rm(storageRoot, { recursive: true, force: true });
  });

  it('401 sans token', async () => {
    await request(app).get(`/api/j10/runs/${RUN_ID}/artifacts`).expect(401);
  });

  it('400 INVALID_PARAMS si runId invalide', async () => {
    const res = await request(app).get('/api/j10/runs/not-an-id/artifacts').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_PARAMS');
  });

  it('404 RUN_NOT_FOUND si run inconnu', async () => {
    const res = await request(app).get(`/api/j10/runs/${OTHER_RUN_ID}/artifacts`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('RUN_NOT_FOUND');
  });

  it('403 RUN_FORBIDDEN si le run appartient à un autre utilisateur', async () => {
    const res = await request(app).get(`/api/j10/runs/${RUN_ID}/artifacts`).set('Authorization', `Bearer ${otherToken}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('RUN_FORBIDDEN');
  });

  it("200 : liste des références d'artefacts (chemin relatif uniquement, jamais de chemin absolu serveur)", async () => {
    const res = await request(app).get(`/api/j10/runs/${RUN_ID}/artifacts`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.runId).toBe(RUN_ID);
    expect(res.body.artifacts).toHaveLength(1);
    expect(res.body.artifacts[0].relativePath).toBe('output/result.json');
    expect(res.body.artifacts[0]).toMatchObject({
      path: 'output/result.json',
      relativePath: 'output/result.json',
      mimeType: 'application/json',
      contentType: 'application/json',
      kind: 'json',
      destination: 'run',
      runId: RUN_ID,
    });
    expect(res.body.artifacts[0].sha256).toMatch(/^[a-f\d]{64}$/);
    expect(res.body.artifacts[0].size).toBe(res.body.artifacts[0].sizeBytes);
    expect(JSON.stringify(res.body)).not.toContain(storageRoot);
  });

  it('200 : téléchargement du contenu via le résolveur (hash en header, jamais de 500)', async () => {
    const res = await request(app)
      .get(`/api/j10/runs/${RUN_ID}/artifacts/content`)
      .query({ path: 'output/result.json' })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.text).toBe('{"ok":true}');
    expect(res.headers['x-artifact-sha256']).toMatch(/^[a-f\d]{64}$/);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it.each([
    ['traversal ../../etc', '../../etc/passwd'],
    ['traversal encodé ..%2f', '..%2f..%2fetc%2fpasswd'],
    ['chemin absolu', '/etc/passwd'],
  ])('400 PATH_ESCAPE pour %s (jamais de 500)', async (_label, evilPath) => {
    const res = await request(app)
      .get(`/api/j10/runs/${RUN_ID}/artifacts/content`)
      .query({ path: evilPath })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PATH_ESCAPE');
  });

  it('404 ARTIFACT_NOT_FOUND si artefact inconnu', async () => {
    const res = await request(app)
      .get(`/api/j10/runs/${RUN_ID}/artifacts/content`)
      .query({ path: 'output/missing.json' })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ARTIFACT_NOT_FOUND');
  });

  it('400 INVALID_PARAMS si le paramètre path manque', async () => {
    const res = await request(app).get(`/api/j10/runs/${RUN_ID}/artifacts/content`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_PARAMS');
  });

  it('409 ARTIFACT_HASH_MISMATCH si le contenu est altéré, sans chemin absolu', async () => {
    await fs.writeFile(path.join(workspace.runDir(RUN_ID), 'output', 'result.json'), 'tampered', 'utf8');
    const res = await request(app)
      .get(`/api/j10/runs/${RUN_ID}/artifacts/content`)
      .query({ path: 'output/result.json' })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ARTIFACT_HASH_MISMATCH');
    expect(JSON.stringify(res.body)).not.toContain(storageRoot);
  });

  it('publie une fois, réédite la même ref et sert workspace + catalogue via le même résolveur', async () => {
    const list = await request(app).get(`/api/j10/runs/${RUN_ID}/artifacts`).set('Authorization', `Bearer ${token}`);
    const ref = list.body.artifacts[0];
    const first = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/artifacts/publish`)
      .set('Authorization', `Bearer ${token}`)
      .send({ path: ref.path, sha256: ref.sha256 });
    expect(first.status).toBe(201);
    expect(first.body.replayed).toBe(false);
    expect(first.body.artifact).toMatchObject({
      path: `output/artifacts/${ref.sha256}`,
      relativePath: `output/artifacts/${ref.sha256}`,
      sha256: ref.sha256,
      destination: 'workspace',
    });
    expect(first.body.catalog.destination).toBe('catalog');
    expect(JSON.stringify(first.body)).not.toContain(storageRoot);

    const second = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/artifacts/publish`)
      .set('Authorization', `Bearer ${token}`)
      .send({ path: ref.path, sha256: ref.sha256 });
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.artifact).toEqual(first.body.artifact);
    expect(second.body.catalog).toEqual(first.body.catalog);
    expect(await ArtifactPublication.countDocuments({})).toBe(1);

    const workspaceList = await request(app)
      .get(`/api/j10/workspaces/${WORKFLOW_ID}/artifacts`)
      .query({ destination: 'workspace' })
      .set('Authorization', `Bearer ${token}`);
    expect(workspaceList.status).toBe(200);
    expect(workspaceList.body.artifacts.map((artifact: { path: string }) => artifact.path)).toContain(first.body.artifact.path);

    const catalogList = await request(app)
      .get(`/api/j10/workspaces/${WORKFLOW_ID}/artifacts`)
      .query({ destination: 'catalog' })
      .set('Authorization', `Bearer ${token}`);
    expect(catalogList.status).toBe(200);
    expect(catalogList.body.artifacts).toHaveLength(1);
    expect(catalogList.body.artifacts[0].destination).toBe('catalog');

    const download = await request(app)
      .get(`/api/j10/workspaces/${WORKFLOW_ID}/artifacts/content`)
      .query({ destination: 'catalog', path: first.body.catalog.path, sha256: first.body.catalog.sha256 })
      .set('Authorization', `Bearer ${token}`);
    expect(download.status).toBe(200);
    expect(download.text).toBe('{"ok":true}');
    expect(download.headers['x-artifact-sha256']).toBe(ref.sha256);
    expect(download.headers['x-artifact-destination']).toBe('catalog');

    const forbidden = await request(app).get(`/api/j10/workspaces/${WORKFLOW_ID}/artifacts`).set('Authorization', `Bearer ${otherToken}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.code).toBe('WORKSPACE_FORBIDDEN');
  });

  it('400 PATH_ESCAPE sur le workspace historique, sans chemin absolu', async () => {
    const res = await request(app)
      .get(`/api/j10/workspaces/${WORKFLOW_ID}/artifacts/content`)
      .query({ destination: 'workspace', path: 'output/%252e%252e/secret', sha256: 'a'.repeat(64) })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PATH_ESCAPE');
    expect(JSON.stringify(res.body)).not.toContain(storageRoot);
  });
});
