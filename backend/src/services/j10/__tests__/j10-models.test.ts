import mongoose from 'mongoose';
import { WorkflowRelease } from '../../../models/WorkflowRelease.model';
import { WorkflowDeployment } from '../../../models/WorkflowDeployment.model';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowRunEvent, WORKFLOW_RUN_EVENT_TTL_SECONDS } from '../../../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';
import { computeReleaseContentHash } from '../../../domain/workflow/releaseHash';
import { buildWorkflowRunEvent } from '../../../domain/workflow/workflowRun.contract';
import { GOLDEN_SNAPSHOT, goldenDeployment, goldenRelease, goldenRun, RUN_ID, WORKFLOW_ID } from './j10Persistence.fixtures';

describe('US-J10-03 — modèles Mongoose (round-trip contrats)', () => {
  beforeAll(async () => {
    await Promise.all([
      WorkflowRelease.syncIndexes(),
      WorkflowDeployment.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowRunEvent.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      AgentTurnTrace.syncIndexes(),
    ]);
  });

  it('round-trip WorkflowRelease : contrat -> Mongo -> contrat identique', async () => {
    const release = goldenRelease();
    const saved = await WorkflowRelease.fromContract(release).save();
    const reloaded = await WorkflowRelease.findOne({ releaseId: new mongoose.Types.ObjectId(release.releaseId) });
    expect(reloaded).not.toBeNull();
    expect((reloaded as unknown as { toContract(): unknown }).toContract()).toEqual(release);
    expect(saved.contentHash).toBe(computeReleaseContentHash(GOLDEN_SNAPSHOT));
  });

  it('re-vérifie le hash à la persistance : un snapshot muté sans nouvelle release est rejeté', async () => {
    const release = goldenRelease();
    const doc = WorkflowRelease.fromContract(release);
    doc.snapshot = { ...GOLDEN_SNAPSHOT, capabilities: ['mutated'] };
    await expect(doc.save()).rejects.toThrow(/contentHash/);
  });

  it('index unique (workflowId, version) sur les releases', async () => {
    await WorkflowRelease.fromContract(goldenRelease()).save();
    const duplicate = goldenRelease();
    await expect(WorkflowRelease.fromContract(duplicate).save()).rejects.toMatchObject({ code: 11000 });
  });

  it('round-trip WorkflowDeployment + index unique workflowId', async () => {
    const deployment = goldenDeployment();
    await WorkflowDeployment.fromContract(deployment).save();
    const reloaded = await WorkflowDeployment.findOne({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
    expect((reloaded as unknown as { toContract(): unknown }).toContract()).toEqual(deployment);
    await expect(WorkflowDeployment.fromContract(goldenDeployment()).save()).rejects.toMatchObject({ code: 11000 });
  });

  it('round-trip WorkflowRun + index unique (workflowId, idempotencyKey)', async () => {
    const run = goldenRun();
    await WorkflowRun.fromContract(run).save();
    const reloaded = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) });
    expect((reloaded as unknown as { toContract(): unknown }).toContract()).toEqual(run);
    const duplicate = goldenRun();
    await expect(WorkflowRun.fromContract(duplicate).save()).rejects.toMatchObject({ code: 11000 });
  });

  it('round-trip WorkflowRunEvent + index unique (runId, seq) + index TTL 30 j présent', async () => {
    const run = goldenRun();
    const event = buildWorkflowRunEvent(run, { type: 'run:queued', payload: { message: 'en file' } });
    await WorkflowRunEvent.fromContract(event).save();
    const reloaded = await WorkflowRunEvent.findOne({ eventId: event.eventId });
    expect((reloaded as unknown as { toContract(): unknown }).toContract()).toEqual(event);

    const duplicate = buildWorkflowRunEvent(run, { type: 'run:queued', payload: { message: 'doublon' } });
    await expect(WorkflowRunEvent.fromContract(duplicate).save()).rejects.toMatchObject({ code: 11000 });

    const indexes = await WorkflowRunEvent.listIndexes();
    const ttl = indexes.find((index) => index.name === 'ttl_workflow_run_events_30d');
    expect(ttl).toBeDefined();
    expect(ttl?.expireAfterSeconds).toBe(WORKFLOW_RUN_EVENT_TTL_SECONDS);
    expect(WORKFLOW_RUN_EVENT_TTL_SECONDS).toBe(30 * 24 * 60 * 60);
  });

  it("rejette à la persistance un payload d'event contenant une valeur sensible", async () => {
    const run = goldenRun();
    const event = buildWorkflowRunEvent(run, { type: 'run:progressed', payload: { message: 'ok' } });
    const doc = WorkflowRunEvent.fromContract(event);
    doc.payload = { message: 'token sk-abcdefghijklmnopqrstuvwx' };
    await expect(doc.save()).rejects.toThrow(/sensitive data/);
  });

  it('WorkflowQueueJob : index unique idempotencyKey + index de claim (status, lockedUntil, createdAt)', async () => {
    const now = new Date();
    await WorkflowQueueJob.create({
      jobId: 'job-1',
      runId: new mongoose.Types.ObjectId(RUN_ID),
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      idempotencyKey: 'key-1',
      status: 'pending',
      lockedBy: null,
      lockedUntil: null,
      attempts: 0,
      errorClass: null,
      errorMessage: null,
      payload: {},
      createdAt: now,
      updatedAt: now,
    });
    await expect(
      WorkflowQueueJob.create({
        jobId: 'job-2',
        runId: new mongoose.Types.ObjectId(RUN_ID),
        workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
        idempotencyKey: 'key-1',
        status: 'pending',
        lockedBy: null,
        lockedUntil: null,
        attempts: 0,
        errorClass: null,
        errorMessage: null,
        payload: {},
        createdAt: now,
        updatedAt: now,
      }),
    ).rejects.toMatchObject({ code: 11000 });

    const indexes = await WorkflowQueueJob.listIndexes();
    expect(indexes.some((index) => index.name === 'uq_workflow_queue_jobs_idempotency')).toBe(true);
    expect(indexes.some((index) => index.name === 'idx_workflow_queue_jobs_claim')).toBe(true);
  });

  it('AgentTurnTrace : index unique (runId, seq)', async () => {
    const base = {
      traceId: 'trace-1',
      runId: new mongoose.Types.ObjectId(RUN_ID),
      seq: 1,
      event: 'start' as const,
      from: 'pending' as const,
      to: 'running' as const,
      effects: [],
      effectIdempotencyKeys: [],
      machineSnapshot: {},
      occurredAt: new Date(),
    };
    await AgentTurnTrace.create(base);
    await expect(AgentTurnTrace.create({ ...base, traceId: 'trace-2' })).rejects.toMatchObject({ code: 11000 });
    const indexes = await AgentTurnTrace.listIndexes();
    expect(indexes.some((index) => index.name === 'uq_agent_turn_traces_run_seq')).toBe(true);
  });
});
