import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import express, { type RequestHandler } from 'express';
import passport from 'passport';
import request from 'supertest';
import mongoose from 'mongoose';
import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';
import { MongoWorkflowQueue } from '../../services/j10/MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../../services/j10/workflowRuntimeStore';
import { RunWorkspace } from '../../services/j10/runWorkspace';
import { createJ10RunsRouter } from '../j10Runs.routes';
import { generateAccessToken } from '../../utils/jwt';
import { BUDGET, RUN_ID, WORKFLOW_ID } from '../../services/j10/__tests__/j10Persistence.fixtures';

const OTHER_RUN_ID = '64b2f0c1a2b3c4d5e6f70831';
const TOOL_CALL_ID = '64b2f0c1a2b3c4d5e6f70999';

function buildApp(workspace: RunWorkspace) {
  const app = express();
  app.use(express.json());
  app.use(passport.initialize());
  // Limiter pass-through en test (le vrai j10RunsRateLimiter est à 5 req/min en NODE_ENV=test).
  const passThrough: RequestHandler = (_req, _res, next) => next();
  app.use('/api/j10/runs', createJ10RunsRouter({ workspace, rateLimiter: passThrough }));
  return app;
}

describe('US-J10-10 — POST /api/j10/runs/:runId/human-input (QA HTTP)', () => {
  let storageRoot: string;
  let workspace: RunWorkspace;
  let app: express.Express;
  let store: WorkflowRuntimeStore;
  let token: string;
  let otherToken: string;
  let ownerId: string;

  async function createWaitingHumanRun(runId: string, owner: string): Promise<void> {
    await store.createRunAtomically({
      runId,
      workflowId: WORKFLOW_ID,
      ownerUserId: owner,
      origin: 'interactive_test',
      mode: 'interactive',
      executionLocus: 'server',
      idempotencyKey: `human-input-test-${runId}-${Date.now()}`,
      budget: BUDGET,
      draftRevision: 'rev-1',
    });
    await store.transitionRun(runId, 'queued', 'running');
    await store.transitionRun(runId, 'running', 'waiting_human');
  }

  beforeEach(async () => {
    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'airdd2-j10-human-input-'));
    workspace = new RunWorkspace({ storageRoot });
    store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }), workspace);
    app = buildApp(workspace);
    const owner = await User.create({
      email: `j10-human-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10human${Date.now()}`,
    });
    const other = await User.create({
      email: `j10-human-other-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10humanoth${Date.now()}`,
    });
    ownerId = owner.id;
    token = generateAccessToken({ sub: owner.id, email: owner.email, role: owner.role });
    otherToken = generateAccessToken({ sub: other.id, email: other.email, role: other.role });
    await createWaitingHumanRun(RUN_ID, ownerId);
  });

  afterEach(async () => {
    await User.deleteMany({ email: /j10-human-(|other-)/i });
    await WorkflowQueueJob.deleteMany({ runId: { $in: [new mongoose.Types.ObjectId(RUN_ID), new mongoose.Types.ObjectId(OTHER_RUN_ID)] } });
    await WorkflowRunEvent.deleteMany({ runId: { $in: [new mongoose.Types.ObjectId(RUN_ID), new mongoose.Types.ObjectId(OTHER_RUN_ID)] } });
    await fs.rm(storageRoot, { recursive: true, force: true });
  });

  it('401 sans token', async () => {
    const res = await request(app).post(`/api/j10/runs/${RUN_ID}/human-input`).send({ decision: 'approve' });
    expect(res.status).toBe(401);
  });

  it('400 INVALID_PARAMS si runId invalide', async () => {
    const res = await request(app)
      .post('/api/j10/runs/not-an-id/human-input')
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_PARAMS');
  });

  it('404 RUN_NOT_FOUND si run inconnu', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${OTHER_RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve' });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('RUN_NOT_FOUND');
  });

  it('403 RUN_FORBIDDEN si le run appartient à un autre utilisateur', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ decision: 'approve' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('RUN_FORBIDDEN');
  });

  it('422 INVALID_BODY si decision invalide', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'maybe' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INVALID_BODY');
  });

  it('422 INVALID_BODY si champ inconnu (body strict)', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve', secret: 'sk-1234567890abcdef' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INVALID_BODY');
  });

  it('422 INVALID_BODY si toolCallId ni 24-hex ni UUID', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve', toolCallId: 'not-a-valid-id!!' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INVALID_BODY');
  });

  it('422 INVALID_BODY si input dépasse 4000 caractères', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'reject', input: 'x'.repeat(4001) });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INVALID_BODY');
  });

  it("409 RUN_NOT_WAITING_HUMAN si le run n'est pas en waiting_human", async () => {
    // Run encore en queued (jamais passé par running).
    const queuedRunId = '64b2f0c1a2b3c4d5e6f70840';
    await store.createRunAtomically({
      runId: queuedRunId,
      workflowId: WORKFLOW_ID,
      ownerUserId: ownerId,
      origin: 'interactive_test',
      mode: 'interactive',
      executionLocus: 'server',
      idempotencyKey: `human-input-queued-${Date.now()}`,
      budget: BUDGET,
      draftRevision: 'rev-1',
    });
    const res = await request(app)
      .post(`/api/j10/runs/${queuedRunId}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RUN_NOT_WAITING_HUMAN');
  });

  it('200 approve : event run:human_input persisté (payload whitelisté), transition running, job de reprise re-dispatché', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve', toolCallId: TOOL_CALL_ID, input: 'texte libre humain' });
    expect(res.status).toBe(200);
    expect(res.body.runId).toBe(RUN_ID);
    expect(res.body.status).toBe('running');
    expect(res.body.replayed).toBe(false);
    expect(typeof res.body.seq).toBe('number');

    // Event persisté : payload whitelisté (decision + toolCallId), JAMAIS le texte libre.
    const event = await WorkflowRunEvent.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID), type: 'run:human_input' }).lean();
    expect(event).not.toBeNull();
    expect(event!.seq).toBe(res.body.seq);
    expect(event!.payload).toMatchObject({ decision: 'approve', toolCallId: TOOL_CALL_ID });
    expect(JSON.stringify(event!.payload)).not.toContain('texte libre humain');

    // Run débloqué.
    const run = await store.findRun(RUN_ID);
    expect(run!.status).toBe('running');

    // Job de reprise enqueued avec la décision complète (texte libre côté serveur uniquement).
    const job = await WorkflowQueueJob.findOne({
      runId: new mongoose.Types.ObjectId(RUN_ID),
      status: 'pending',
      'payload.humanInput': { $exists: true },
    }).lean();
    expect(job).not.toBeNull();
    expect(job!.jobId).toBe(`job-${RUN_ID}-human-input-${res.body.seq}`);
    expect((job!.payload as Record<string, unknown>).humanInput).toMatchObject({
      decision: 'approve',
      toolCallId: TOOL_CALL_ID,
      input: 'texte libre humain',
    });
  });

  it('200 reject sans toolCallId (décision globale)', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'reject' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('running');
    const event = await WorkflowRunEvent.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID), type: 'run:human_input' }).lean();
    expect(event!.payload).toMatchObject({ decision: 'reject' });
    expect(event!.payload).not.toHaveProperty('toolCallId');
  });

  it('idempotence par toolCallId : second POST avec le même toolCallId → 200 replayed, un seul event persisté', async () => {
    const first = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve', toolCallId: TOOL_CALL_ID });
    expect(first.status).toBe(200);
    expect(first.body.replayed).toBe(false);

    const second = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'reject', toolCallId: TOOL_CALL_ID });
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.seq).toBe(first.body.seq);

    const events = await WorkflowRunEvent.find({
      runId: new mongoose.Types.ObjectId(RUN_ID),
      type: 'run:human_input',
    }).lean();
    const matching = events.filter((event) => {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      return payload.toolCallId === TOOL_CALL_ID;
    });
    expect(matching).toHaveLength(1);
    expect(matching[0].payload).toMatchObject({ decision: 'approve' });
  });

  it('toolCallId UUID accepté (contrat 24-hex OU uuid)', async () => {
    const res = await request(app)
      .post(`/api/j10/runs/${RUN_ID}/human-input`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve', toolCallId: '3f6b2a1c-9d4e-4f5a-8b7c-1d2e3f4a5b6c' });
    expect(res.status).toBe(200);
    expect(res.body.replayed).toBe(false);
  });
});
