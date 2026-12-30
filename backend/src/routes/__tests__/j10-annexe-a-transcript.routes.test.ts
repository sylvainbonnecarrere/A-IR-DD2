import express, { type Express, type RequestHandler } from 'express';
import passport from 'passport';
import request from 'supertest';
import mongoose from 'mongoose';

import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { AgentTurnTrace } from '../../models/AgentTurnTrace.model';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { RunWorkspace } from '../../services/j10/runWorkspace';
import { ArtifactResolver } from '../../services/artifacts/artifactResolver';
import { WorkspaceManager } from '../../services/workspace/WorkspaceManager';
import { WorkspacePathResolver } from '../../services/workspace/WorkspacePathResolver';
import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';
import { createJ10RunsRouter } from '../j10Runs.routes';
import { generateAccessToken } from '../../utils/jwt';
import { BUDGET } from '../../services/j10/__tests__/j10Persistence.fixtures';
import * as zeroSecretSerializer from '../../services/j10/zeroSecretSerializer.service';
import { buildZeroSecretPreview, ZERO_SECRET_LIMITS, ZEROSECRET_CODES } from '../../services/j10/zeroSecretSerializer.service';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

/**
 * US-SEC-Annexe-A (solution ① — correctif lecture zero-secret) :
 * `GET /api/j10/runs/:runId` et `GET /api/j10/runs/:runId/trace` passent le
 * champ `transcript` (aplati depuis `AgentTurnTrace.machineSnapshot.transcript`)
 * par le sanitizer PARTAGÉ avant res.json — tests bloquants §3 du contrat
 * `CONTRAT-ZERO-SECRET-APERCU-IO.md` (annexe A).
 *
 * Fixtures assemblées DYNAMIQUEMENT (segments concaténés) : aucun secret
 * factice en littéral complet dans le source (GitGuardian Security Checks).
 */

const passThrough: RequestHandler = (_req, _res, next) => next();

// Fixtures assemblées dynamiquement (GitGuardian : aucun littéral complet).
const FAKE_SK = ['sk', '-1234567890abcdefghij'].join('');
const FAKE_BEARER = ['Bearer', ' abcdef123456'].join('');
const FAKE_PEM = ['-----BEGIN', ' PRIVATE KEY-----'].join('');
const FAKE_AKIA = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
const FAKE_JWT = [
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
  'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
].join('.');
const FAKE_CRED_URL = ['https://', 'user', ':pass', '@example.com/path'].join('');

const SECRET_SAMPLES = [FAKE_SK, FAKE_BEARER, FAKE_PEM, FAKE_AKIA, FAKE_JWT, FAKE_CRED_URL];

let ownerId: string;
let otherId: string;
let token: string;
let storageRoot: string;
let app: Express;
const runIds: string[] = [];

function buildApp(workspace: RunWorkspace, artifacts: ArtifactResolver, store: WorkflowRuntimeStore): Express {
  const instance: Express = express();
  instance.use(express.json());
  instance.use(passport.initialize());
  // Routers montés : le plus spécifique d'abord.
  instance.use('/api/j10/runs', createJ10RunsRouter({ workspace, artifacts, store, rateLimiter: passThrough }));
  instance.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: passThrough }));
  return instance;
}

async function seedWorkflow(userId: string) {
  return Workflow.create({
    _id: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(userId),
    name: 'Annexe A test workflow',
    isActive: true,
    isDefault: false,
    canvasState: { zoom: 1, panX: 0, panY: 0 },
    isDirty: false,
    draftRevision: 'draft-v1',
  });
}

/** Seed un run + une trace AgentTurnTrace portant le transcript donné. */
async function seedRunWithTranscript(transcript: unknown[], ownerUserId: string): Promise<string> {
  const runId = new mongoose.Types.ObjectId();
  runIds.push(runId.toHexString());
  const now = new Date();
  await WorkflowRun.create({
    runId,
    workflowId: new mongoose.Types.ObjectId(),
    ownerUserId: new mongoose.Types.ObjectId(ownerUserId),
    releaseId: null,
    draftRevision: 'draft-v1',
    origin: 'interactive_test',
    triggerKey: null,
    idempotencyKey: `annexe-a-${runId.toHexString()}`,
    mode: 'interactive',
    executionLocus: 'server',
    status: 'completed',
    budget: BUDGET,
    seq: 1,
    queuedAt: now,
    startedAt: now,
    finishedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await AgentTurnTrace.create({
    traceId: `annexe-a-trace-${runId.toHexString()}-1`,
    runId,
    seq: 1,
    event: 'llm_result',
    from: 'running',
    to: 'running',
    effects: [],
    effectIdempotencyKeys: [],
    // Fixture de test : snapshot PARTIEL (transcript seul) — la route le lit via
    // `entry.machineSnapshot as { transcript?: unknown[] }`.
    machineSnapshot: { transcript } as never,
    occurredAt: now,
  });
  return runId.toHexString();
}

describe('US-SEC-Annexe-A — transcript zero-secret sur GET /runs/:runId et /runs/:runId/trace (solution ①)', () => {
  beforeAll(async () => {
    await Promise.all([Workflow.syncIndexes(), WorkflowRun.syncIndexes(), AgentTurnTrace.syncIndexes(), User.syncIndexes()]);
  });

  beforeEach(async () => {
    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'airdd2-annexe-a-'));
    const workspace = new RunWorkspace({ storageRoot });
    const workspaceManager = new WorkspaceManager(new WorkspacePathResolver(path.join(storageRoot, 'legacy-workspaces')));
    const artifacts = new ArtifactResolver(workspace, workspaceManager);
    const store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }), workspace);
    app = buildApp(workspace, artifacts, store);

    const owner = await User.create({
      email: `j10-annexe-a-owner-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10annexao${Date.now()}`,
    });
    const other = await User.create({
      email: `j10-annexe-a-other-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10annexat${Date.now()}`,
    });
    ownerId = owner.id;
    otherId = other.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    await seedWorkflow(ownerId);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await AgentTurnTrace.deleteMany({ runId: { $in: runIds.map((id) => new mongoose.Types.ObjectId(id)) } });
    await WorkflowRun.deleteMany({ runId: { $in: runIds.map((id) => new mongoose.Types.ObjectId(id)) } });
    runIds.length = 0;
    await User.deleteMany({ email: /j10-annexe-a-/i });
    await Workflow.deleteMany({ name: 'Annexe A test workflow' });
    await fs.rm(storageRoot, { recursive: true, force: true });
  });

  describe('GET /api/j10/runs/:runId', () => {
    it('§3 — secrets en VALEUR sous clé anodine → [REDACTED] total, jamais en clair', async () => {
      const transcript = SECRET_SAMPLES.map((sample, i) => ({ role: 'assistant', content: `résultat ${i} : ${sample}` }));
      const runId = await seedRunWithTranscript(transcript, ownerId);

      const res = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const body = JSON.stringify(res.body.transcript);
      for (const sample of SECRET_SAMPLES) {
        expect(body).not.toContain(sample);
      }
      expect(body).toContain('[REDACTED]');
    });

    it('§3 — clés sensibles à tous niveaux (imbriquées) → caviardées', async () => {
      const transcript = [
        { content: 'ok', apiKey: 'valeur-caviardée', nested: { authorization: FAKE_BEARER, level2: { password: 'hunter2' } } },
      ];
      const runId = await seedRunWithTranscript(transcript, ownerId);

      const res = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const messages = res.body.transcript as Record<string, unknown>[];
      expect(messages[0].apiKey).toBe('[REDACTED]');
      const nested = messages[0].nested as Record<string, unknown>;
      expect(nested.authorization).toBe('[REDACTED]');
      expect((nested.level2 as Record<string, unknown>).password).toBe('[REDACTED]');
      expect(messages[0].content).toBe('ok'); // champ anodin préservé
    });

    it("§3 — test d'ORDRE : secret après la position de troncature absent + compteurs", async () => {
      // Message géant (~20 Ko via 40 champs × 512 car.) PUIS message avec secret :
      // la troncature globale 16 Ko coupe AVANT le secret. Le caviardage AVANT
      // troncature garantit qu'il ne transite JAMAIS en clair.
      const giant: Record<string, string> = {};
      for (let i = 0; i < 40; i += 1) {
        giant[`field${i}`] = 'y'.repeat(512);
      }
      const transcript = [giant, { content: `tail : ${FAKE_SK}` }];
      const runId = await seedRunWithTranscript(transcript, ownerId);

      const res = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const body = JSON.stringify(res.body.transcript);
      expect(body).not.toContain(FAKE_SK);
      expect(body).toContain('tronqué');

      // Compteurs du sanitizer sur le même payload (contrat §3).
      const result = buildZeroSecretPreview(transcript, { runId });
      expect(result.truncated).toBe(true);
      expect(result.originalSize).toBeGreaterThan(ZERO_SECRET_LIMITS.totalBytes);
      expect(result.previewSize).toBeLessThanOrEqual(ZERO_SECRET_LIMITS.totalBytes + 100); // convention existante : marge marqueur (cf. zeroSecretSerializer.test.ts §3.3)
      expect(result.codes).toContain(ZEROSECRET_CODES.TRUNCATED);
    });

    it('§3 — plafonds structurels : champ > 512 car., tableau > 20 él., profondeur > 5', async () => {
      let deep: unknown = 'value';
      for (let i = 0; i < 10; i += 1) {
        deep = { level: deep };
      }
      const transcript = [{ content: 'z'.repeat(600) }, Array.from({ length: 50 }, (_, i) => ({ value: i })), { deep }];
      const runId = await seedRunWithTranscript(transcript, ownerId);

      const res = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const body = JSON.stringify(res.body.transcript);
      expect(body).toContain('[tronqué:');
      expect(body).toContain('éléments supplémentaires tronqués');
      expect(body).toContain('profondeur limitée');
    });

    it('§3 — ownership : 404 inexistant / 403 autre propriétaire (anti-oracle)', async () => {
      const res404 = await request(app).get('/api/j10/runs/64b2f0c1a2b3c4d5e6f70999').set('Authorization', `Bearer ${token}`);
      expect(res404.status).toBe(404);
      expect(res404.body.code).toBe('RUN_NOT_FOUND');

      const runId = await seedRunWithTranscript([{ content: 'secret' }], otherId);
      const res403 = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res403.status).toBe(403);
      expect(res403.body.code).toBe('RUN_FORBIDDEN');
    });

    it('§3 — réponse 200 SANS secret inchangée (transcript propre identique)', async () => {
      const transcript = [
        { role: 'user', content: 'Bonjour' },
        { role: 'assistant', content: 'Réponse sans secret' },
      ];
      const runId = await seedRunWithTranscript(transcript, ownerId);

      const res = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.transcript).toEqual(transcript);
    });

    it('§4 — fail closed : échec de sanitisation simulé → 500 typé, aucun payload brut', async () => {
      const runId = await seedRunWithTranscript([{ content: `secret ${FAKE_SK}` }], ownerId);
      jest.spyOn(zeroSecretSerializer, 'buildZeroSecretPreview').mockImplementation(() => {
        const err = new Error('sanitisation échouée (simulé)') as Error & { code?: string };
        err.code = ZEROSECRET_CODES.PREVIEW_UNAVAILABLE;
        throw err;
      });

      const res = await request(app).get(`/api/j10/runs/${runId}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(500);
      expect(res.body.code).toBe(ZEROSECRET_CODES.PREVIEW_UNAVAILABLE);
      expect(JSON.stringify(res.body)).not.toContain(FAKE_SK);
    });
  });

  describe('GET /api/j10/runs/:runId/trace', () => {
    it('§3 — le transcript de la route trace reçoit le MÊME correctif (audit annexe A)', async () => {
      const transcript = [{ role: 'tool', content: `sortie web_fetch : ${FAKE_SK} et ${FAKE_BEARER}` }];
      const runId = await seedRunWithTranscript(transcript, ownerId);

      const res = await request(app).get(`/api/j10/runs/${runId}/trace`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const body = JSON.stringify(res.body.transcript);
      expect(body).not.toContain(FAKE_SK);
      expect(body).not.toContain(FAKE_BEARER);
      expect(body).toContain('[REDACTED]');
    });
  });
});
