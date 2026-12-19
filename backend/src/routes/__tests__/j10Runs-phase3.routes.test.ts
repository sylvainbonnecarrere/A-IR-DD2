import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import express, { type Express, type RequestHandler } from 'express';
import passport from 'passport';
import request from 'supertest';
import mongoose from 'mongoose';
import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../../models/AgentTurnTrace.model';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { RunWorkspace } from '../../services/j10/runWorkspace';
import { createJ10RunsRouter } from '../j10Runs.routes';
import { createJ10WorkflowRunsRouter } from '../j10WorkflowRuns.routes';
import { generateAccessToken } from '../../utils/jwt';
import { BUDGET, RUN_ID, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';
import { createAgentTurnStateMachine, dispatchAgentTurn } from '../../domain/agentTurn/agentTurnStateMachine';

/**
 * US-J10-06 — Tests HTTP (QA) :
 * - GET  /api/j10/runs/:runId/trace   → 200 (seq monotone, events, transcript, clés d'idempotence) / 400 / 403 / 404
 * - POST /api/j10/runs/:runId/cancel  → 200 cancelled / 409 RUN_ALREADY_TERMINAL / 403 / 404
 * - POST /api/j10/runs/:runId/replay  → 201 nouveau run / 409 RUN_NOT_TERMINAL / 422 WEB_FETCH_NOT_ALLOWED / 403 / 404
 * - POST /api/j10/workflows/:id/runs avec webFetchAllowedHosts invalide → 400 INVALID_BODY
 */

const OTHER_RUN_ID = '64b2f0c1a2b3c4d5e6f70831';
const SOURCE_RUN_ID = '64b2f0c1a2b3c4d5e6f70832';

function buildApp(store: WorkflowRuntimeStore, workspace: RunWorkspace): Express {
  const app = express();
  app.use(express.json());
  app.use(passport.initialize());
  const passThrough: RequestHandler = (_req, _res, next) => next();
  app.use('/api/j10/runs', createJ10RunsRouter({ workspace, store, rateLimiter: passThrough }));
  app.use('/api/j10', createJ10WorkflowRunsRouter({ store, rateLimiter: passThrough }));
  return app;
}

/** Insère une entrée de trace avec un effet run_tool web_fetch (run source « avec fetch »). */
async function seedWebFetchTrace(store: WorkflowRuntimeStore, runId: string): Promise<void> {
  let machine = createAgentTurnStateMachine({ maxTurns: 8, knownTools: ['web_fetch'], requireHumanForTools: [] });
  const dispatched = dispatchAgentTurn(machine, { type: 'start' });
  machine = dispatched.machine;
  const webFetchEffect = {
    kind: 'run_tool',
    toolCall: { toolCallId: 'tc-qa-1', name: 'web_fetch', arguments: { url: 'https://example.com/qa' } },
  } as never;
  await store.appendTraceEntry(runId, { ...dispatched.entry, seq: 1, effects: [webFetchEffect], machineSnapshot: machine }, [
    `${runId}#1#run_tool#tc-qa-1`,
  ]);
}

describe('US-J10-06 — Routes phase 3 (trace / cancel / replay — QA HTTP)', () => {
  let storageRoot: string;
  let workspace: RunWorkspace;
  let queue: MongoWorkflowQueue;
  let store: WorkflowRuntimeStore;
  let app: Express;
  let token: string;
  let otherToken: string;
  let ownerId: string;

  beforeAll(async () => {
    await Promise.all([
      Workflow.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowRunEvent.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      AgentTurnTrace.syncIndexes(),
      WorkflowNodeV2.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await WorkflowNodeV2.deleteMany({});
    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'airdd2-j10-p3-'));
    workspace = new RunWorkspace({ storageRoot });
    queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    store = new WorkflowRuntimeStore(queue, workspace);
    app = buildApp(store, workspace);
    const owner = await User.create({
      email: `j10-p3-test-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10p3${Date.now()}`,
    });
    const other = await User.create({
      email: `j10-p3-other-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10p3other${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });

    await Workflow.create({
      _id: new mongoose.Types.ObjectId(WORKFLOW_ID),
      userId: new mongoose.Types.ObjectId(ownerId),
      name: 'Workflow J10-06 test',
      isActive: true,
      isDefault: false,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
      isDirty: false,
      draftRevision: 'draft-v1',
    });

    // Run "running" pour cancel + trace.
    await store.createRunAtomically({
      runId: RUN_ID,
      workflowId: WORKFLOW_ID,
      ownerUserId: ownerId,
      origin: 'interactive_test',
      mode: 'interactive',
      executionLocus: 'server',
      idempotencyKey: `p3-${Date.now()}`,
      draftRevision: 'draft-v1',
      budget: BUDGET,
      now: '2026-12-09T11:00:00.000Z',
    });
    await store.transitionRun(RUN_ID, 'queued', 'running', { startedAt: new Date() }, new Date());
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-p3-(test|other)-/i });
    await Workflow.deleteMany({ name: 'Workflow J10-06 test' });
    await fs.rm(storageRoot, { recursive: true, force: true });
  });

  describe('GET /api/j10/runs/:runId/trace', () => {
    it('401 sans token', async () => {
      await request(app).get(`/api/j10/runs/${RUN_ID}/trace`).expect(401);
    });
    it('400 INVALID_PARAMS si runId invalide', async () => {
      const res = await request(app).get('/api/j10/runs/not-an-id/trace').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_PARAMS');
    });
    it('404 RUN_NOT_FOUND si run inconnu', async () => {
      const res = await request(app).get(`/api/j10/runs/${OTHER_RUN_ID}/trace`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RUN_NOT_FOUND');
    });
    it('403 RUN_FORBIDDEN si autre propriétaire', async () => {
      const res = await request(app).get(`/api/j10/runs/${RUN_ID}/trace`).set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('RUN_FORBIDDEN');
    });
    it("200 : trace seq monotone + events + transcript + clés d'idempotence (lecture seule)", async () => {
      await seedWebFetchTrace(store, RUN_ID);
      const res = await request(app).get(`/api/j10/runs/${RUN_ID}/trace`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.runId).toBe(RUN_ID);
      expect(res.body.status).toBe('running');
      expect(Array.isArray(res.body.trace)).toBe(true);
      expect(res.body.trace.length).toBeGreaterThan(0);
      const seqs: number[] = res.body.trace.map((t: { seq: number }) => t.seq);
      expect(seqs).toEqual([...seqs].sort((a: number, b: number) => a - b));
      expect(seqs).toEqual(seqs.map((_: number, i: number) => i + 1));
      expect(res.body.trace[0].effectIdempotencyKeys).toContain(`${RUN_ID}#1#run_tool#tc-qa-1`);
      expect(Array.isArray(res.body.events)).toBe(true);
      expect(Array.isArray(res.body.transcript)).toBe(true);
    });
  });

  describe('POST /api/j10/runs/:runId/cancel', () => {
    it('404 RUN_NOT_FOUND si run inconnu', async () => {
      const res = await request(app).post(`/api/j10/runs/${OTHER_RUN_ID}/cancel`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RUN_NOT_FOUND');
    });
    it('403 RUN_FORBIDDEN si autre propriétaire', async () => {
      const res = await request(app).post(`/api/j10/runs/${RUN_ID}/cancel`).set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('RUN_FORBIDDEN');
    });
    it('200 running→cancelled (finishedAt renseigné, event run:cancelled)', async () => {
      const res = await request(app).post(`/api/j10/runs/${RUN_ID}/cancel`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('cancelled');
      const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
      expect(run?.status).toBe('cancelled');
      expect(run?.finishedAt).toBeDefined();
      const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
        .sort({ seq: 1 })
        .lean();
      expect(events.map((e) => e.type)).toContain('run:cancelled');
    });
    it('409 RUN_ALREADY_TERMINAL si déjà annulé (ou terminal)', async () => {
      await request(app).post(`/api/j10/runs/${RUN_ID}/cancel`).set('Authorization', `Bearer ${token}`).expect(200);
      const res = await request(app).post(`/api/j10/runs/${RUN_ID}/cancel`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RUN_ALREADY_TERMINAL');
    });
    it('200 (jamais 500) si le worker append un event PENDANT le cancel (course sur le seq — vu en E2E 2026-12-11)', async () => {
      // Store « racy » : à chaque appendRunEvent de la route, on fait d'abord avancer le seq
      // (comme le ferait le worker entre le chargement du run et l'append du cancel).
      // Ancien code : append au seq périmé → doublon (runId, seq) → 500 RUN_CANCEL_FAILED.
      let injected = false;
      const racyStore = new Proxy(store, {
        get(target, prop, receiver) {
          if (prop === 'appendRunEvent') {
            return async (run: { runId: string; workflowId: string; seq: number }, input: never) => {
              if (!injected) {
                // Le worker append UN event concurrent (fait avancer le seq) au milieu du cancel.
                injected = true;
                await target.appendRunEvent(run, { type: 'run:progressed', payload: { stage: 'worker' } } as never);
              }
              return target.appendRunEvent(run, input);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      const racyApp = buildApp(racyStore, workspace);
      const res = await request(racyApp).post(`/api/j10/runs/${RUN_ID}/cancel`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('cancelled');
      const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) }).lean();
      expect(run?.status).toBe('cancelled');
      const events = await WorkflowRunEvent.find({ runId: new mongoose.Types.ObjectId(RUN_ID) })
        .sort({ seq: 1 })
        .lean();
      expect(events.map((e) => e.type)).toContain('run:cancelled');
      const seqs = events.map((e) => e.seq);
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
      expect(new Set(seqs).size).toBe(seqs.length); // pas de doublon de seq
    });
  });

  describe('POST /api/j10/runs/:runId/replay', () => {
    async function makeTerminalRun(runId: string, idempotencyKey: string, jobPayload?: Record<string, unknown>) {
      await store.createRunAtomically(
        {
          runId,
          workflowId: WORKFLOW_ID,
          ownerUserId: ownerId,
          origin: 'interactive_test',
          mode: 'interactive',
          executionLocus: 'server',
          idempotencyKey,
          draftRevision: 'draft-v1',
          budget: BUDGET,
          now: '2026-12-09T11:05:00.000Z',
        },
        { jobPayload },
      );
      await store.transitionRun(runId, 'queued', 'running', { startedAt: new Date() }, new Date());
      await store.transitionRun(runId, 'running', 'completed', { finishedAt: new Date() }, new Date());
    }

    it('404 / 403', async () => {
      const res404 = await request(app).post(`/api/j10/runs/${OTHER_RUN_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res404.status).toBe(404);
      const res403 = await request(app).post(`/api/j10/runs/${RUN_ID}/replay`).set('Authorization', `Bearer ${otherToken}`);
      expect(res403.status).toBe(403);
      expect(res403.body.code).toBe('RUN_FORBIDDEN');
    });
    it('409 RUN_NOT_TERMINAL si le run source est encore running', async () => {
      const res = await request(app).post(`/api/j10/runs/${RUN_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RUN_NOT_TERMINAL');
    });
    it('422 WEB_FETCH_NOT_ALLOWED : trace source avec web_fetch et aucune allowlist', async () => {
      await makeTerminalRun(SOURCE_RUN_ID, `p3-replay-422-${Date.now()}`);
      await seedWebFetchTrace(store, SOURCE_RUN_ID);
      const res = await request(app).post(`/api/j10/runs/${SOURCE_RUN_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('WEB_FETCH_NOT_ALLOWED');
    });
    it('201 : nouveau run depuis la trace (replayOf dans le payload du job, allowlist reprise)', async () => {
      await makeTerminalRun(SOURCE_RUN_ID, `p3-replay-201-${Date.now()}`, { allowedHosts: ['example.com'] });
      await seedWebFetchTrace(store, SOURCE_RUN_ID);
      const res = await request(app).post(`/api/j10/runs/${SOURCE_RUN_ID}/replay`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(201);
      expect(res.body.replayOf).toBe(SOURCE_RUN_ID);
      expect(res.body.runId).not.toBe(RUN_ID);
      expect(res.body.status).toBe('queued');
      expect(res.body.plan).toBeDefined();
      const newJob = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(res.body.runId) }).lean();
      expect(newJob?.payload).toMatchObject({ replayOf: SOURCE_RUN_ID, allowedHosts: ['example.com'] });
      const newRun = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(res.body.runId) }).lean();
      expect(newRun?.status).toBe('queued');
    });
  });

  describe('POST /api/j10/workflows/:workflowId/runs — config run webFetchAllowedHosts', () => {
    it("400 INVALID_BODY si une entrée d'allowlist est invalide (IP, schéma, espace)", async () => {
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({ draftRevision: 'draft-v1', webFetchAllowedHosts: ['127.0.0.1'] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_BODY');
    });
    it('201 avec webFetchAllowedHosts valides → allowlist portée par le job', async () => {
      // US-J10-26 : graphe vide → 422 RUN_GRAPH_INVALID (Voie A). Seeder un nœud trigger.
      await WorkflowNodeV2.create({
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        ownerId: new mongoose.Types.ObjectId(ownerId),
        nodeType: 'trigger',
        position: { x: 0, y: 0 },
        nodeData: { triggerKey: 'cron:j10-p3-test', schedule: '0 8 * * *' },
      });
      const res = await request(app)
        .post(`/api/j10/workflows/${WORKFLOW_ID}/runs`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          idempotencyKey: `p3-allow-${Date.now()}`,
          draftRevision: 'draft-v1',
          webFetchAllowedHosts: ['example.com', 'api.example.org'],
        });
      expect(res.status).toBe(201);
      const job = await WorkflowQueueJob.findOne({ runId: new mongoose.Types.ObjectId(res.body.runId) }).lean();
      expect(job?.payload).toMatchObject({ allowedHosts: ['example.com', 'api.example.org'] });
    });
  });
});
