import mongoose from 'mongoose';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { RUN_ID, WORKFLOW_ID } from './j10Persistence.fixtures';

describe('US-J10-03 — queue durable Mongo (leases)', () => {
  const queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });

  beforeAll(async () => {
    await WorkflowQueueJob.syncIndexes();
  });

  const enqueueInput = (idempotencyKey: string, jobId = `job-${idempotencyKey}`) => ({
    jobId,
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    idempotencyKey,
  });

  it('double enqueue idempotent : même idempotencyKey -> un seul job, kind existing', async () => {
    const first = await queue.enqueue(enqueueInput('idem-1'));
    expect(first.kind).toBe('enqueued');
    const second = await queue.enqueue(enqueueInput('idem-1', 'job-autre-id'));
    expect(second.kind).toBe('existing');
    expect(second.job.jobId).toBe(first.job.jobId);
    expect(await WorkflowQueueJob.countDocuments({ idempotencyKey: 'idem-1' })).toBe(1);
  });

  it('claim atomique : deux workers concurrents ne claimment jamais le même job', async () => {
    await queue.enqueue(enqueueInput('idem-claim'));
    const [a, b] = await Promise.all([queue.claim('worker-A'), queue.claim('worker-B')]);
    const claimed = [a, b].filter((x) => x !== null);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.job.lockedBy).toMatch(/^worker-/);
    expect(claimed[0]?.job.status).toBe('locked');
    expect(claimed[0]?.job.lockedUntil).toBeInstanceOf(Date);
  });

  it("un job claimé (lease valide) n'est pas re-claimable par un autre worker", async () => {
    await queue.enqueue(enqueueInput('idem-held'));
    const first = await queue.claim('worker-A');
    expect(first).not.toBeNull();
    expect(await queue.claim('worker-B')).toBeNull();
  });

  it('heartbeat prolonge le lease uniquement pour le détenteur', async () => {
    const now = new Date();
    await queue.enqueue({ ...enqueueInput('idem-hb', 'job-hb'), now });
    const claimed = await queue.claim('worker-A', { now });
    expect(claimed).not.toBeNull();
    const later = new Date(now.getTime() + 30_000);
    expect(await queue.heartbeat('job-hb', 'worker-B', { now: later })).toBe(false);
    expect(await queue.heartbeat('job-hb', 'worker-A', { now: later })).toBe(true);
    const reloaded = await WorkflowQueueJob.findOne({ jobId: 'job-hb' }).lean();
    expect(reloaded?.lockedUntil?.getTime()).toBe(later.getTime() + 60_000);
  });

  it('reprise après crash : un lease expiré (worker crashé, lease abandonné) est re-claimable', async () => {
    const now = new Date();
    await queue.enqueue({ ...enqueueInput('idem-crash', 'job-crash'), now });
    const crashed = await queue.claim('worker-A', { now });
    expect(crashed).not.toBeNull();
    // Le worker crashé n'acquitte jamais : tant que le lease est valide, personne ne re-claim.
    const beforeExpiry = new Date(now.getTime() + 30_000);
    expect(await queue.claim('worker-B', { now: beforeExpiry })).toBeNull();
    // Lease expiré (crash = lease abandonné) : un autre worker re-claim le job.
    const afterCrash = new Date(now.getTime() + 61_000);
    const recovered = await queue.claim('worker-B', { now: afterCrash });
    expect(recovered).not.toBeNull();
    expect(recovered?.job.jobId).toBe('job-crash');
    expect(recovered?.job.lockedBy).toBe('worker-B');
    expect(recovered?.job.attempts).toBe(2);
  });

  it('complete/fail : acquittement uniquement par le détenteur du lease, avec errorClass', async () => {
    await queue.enqueue(enqueueInput('idem-settle', 'job-settle'));
    await queue.claim('worker-A');
    expect(await queue.complete('job-settle', 'worker-B')).toBe(false);
    expect(await queue.complete('job-settle', 'worker-A')).toBe(true);
    const done = await WorkflowQueueJob.findOne({ jobId: 'job-settle' }).lean();
    expect(done?.status).toBe('completed');
    expect(done?.lockedBy).toBeNull();

    await queue.enqueue(enqueueInput('idem-fail', 'job-fail'));
    await queue.claim('worker-A');
    expect(await queue.fail('job-fail', 'worker-A', 'timeout', 'run timeout dépassé')).toBe(true);
    const failed = await WorkflowQueueJob.findOne({ jobId: 'job-fail' }).lean();
    expect(failed?.status).toBe('failed');
    expect(failed?.errorClass).toBe('timeout');
    expect(failed?.errorMessage).toContain('timeout');
  });

  it('claim FIFO : le job le plus ancien est claimé en premier', async () => {
    const now = new Date();
    await queue.enqueue({ ...enqueueInput('idem-fifo-old', 'job-old'), now: new Date(now.getTime() - 5_000) });
    await queue.enqueue({ ...enqueueInput('idem-fifo-new', 'job-new'), now });
    const claimed = await queue.claim('worker-A', { now: new Date(now.getTime() + 1_000) });
    expect(claimed?.job.jobId).toBe('job-old');
  });
});
