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
import { createJ10RunsRouter } from '../j10Runs.routes';
import { generateAccessToken } from '../../utils/jwt';
import { BUDGET, RUN_ID, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

const OTHER_RUN_ID = '64b2f0c1a2b3c4d5e6f70831';

function buildApp(workspace: RunWorkspace) {
  const app = express();
  app.use(express.json());
  app.use(passport.initialize());
  // Limiter pass-through en test (le vrai j10RunsRateLimiter est à 5 req/min en NODE_ENV=test).
  const passThrough: RequestHandler = (_req, _res, next) => next();
  app.use('/api/j10/runs', createJ10RunsRouter({ workspace, rateLimiter: passThrough }));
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
    await RunArtifact.syncIndexes();
  });

  beforeEach(async () => {
    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'airdd2-j10-routes-'));
    workspace = new RunWorkspace({ storageRoot });
    app = buildApp(workspace);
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
    expect(res.body.artifacts[0].sha256).toMatch(/^[a-f\d]{64}$/);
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
});
