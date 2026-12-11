import mongoose from 'mongoose';

import { J10WorkerMetrics } from '../workerMetrics';
import {
  collectQueueMetrics,
  listWorkerMetricsSnapshots,
  persistWorkerMetricsSnapshot,
  snapshotWorkerMetrics,
} from '../workerMetricsSnapshot.service';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../../../models/WorkflowRunEvent.model';
import { WorkflowWorkerMetricsSnapshot } from '../../../models/WorkflowWorkerMetricsSnapshot.model';
import { RUN_ID, WORKFLOW_ID, BUDGET } from './j10Persistence.fixtures';
import type { WorkflowRunStatus } from '../../../domain/workflow/workflowRun.contract';

/**
 * US-J10-11 — métriques multi-process (Mongo) :
 * - `persistWorkerMetricsSnapshot` : upsert par workerId (jamais de doublon) ;
 * - `listWorkerMetricsSnapshots` : derniers snapshots de tous les workers ;
 * - `collectQueueMetrics` : jobs pending/locked/failed/completed, staleLocked,
 *   âge du plus vieux job pending (latence de queue), runs queued/running ;
 * - `snapshotWorkerMetrics` : pousse les jauges runs dans les métriques en mémoire
 *   PUIS persiste le snapshot (cohérence jauge/snapshot).
 */

const OWNER_ID = '64b2f0c1a2b3c4d5e6f70700';

function queueJobBase(jobId: string, idempotencyKey: string, createdAt: Date) {
  return {
    jobId,
    runId: new mongoose.Types.ObjectId(RUN_ID),
    workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
    idempotencyKey,
    createdAt,
    updatedAt: createdAt,
  };
}

describe('US-J10-11 — snapshots métriques worker + métriques queue (Mongo)', () => {
  beforeAll(async () => {
    await Promise.all([
      WorkflowQueueJob.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowRunEvent.syncIndexes(),
      WorkflowWorkerMetricsSnapshot.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await Promise.all([
      WorkflowQueueJob.deleteMany({}),
      WorkflowRun.deleteMany({}),
      WorkflowRunEvent.deleteMany({}),
      WorkflowWorkerMetricsSnapshot.deleteMany({}),
    ]);
  });

  async function createQueuedRun(runId: string, status: WorkflowRunStatus): Promise<void> {
    const now = new Date('2026-12-11T10:00:00.000Z');
    await WorkflowRun.create({
      runId: new mongoose.Types.ObjectId(runId),
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      ownerUserId: new mongoose.Types.ObjectId(OWNER_ID),
      origin: 'manual',
      mode: 'interactive',
      executionLocus: 'server',
      idempotencyKey: `metrics-${runId}`,
      status,
      seq: 1,
      queuedAt: now,
      budget: BUDGET,
      draftRevision: 'rev-1',
      createdAt: now,
      updatedAt: now,
    });
  }

  it('persistWorkerMetricsSnapshot : upsert par workerId (un seul document, mis à jour)', async () => {
    const metrics = new J10WorkerMetrics();
    metrics.jobClaimed();
    metrics.jobCompleted();

    await persistWorkerMetricsSnapshot({
      workerId: 'worker-A',
      workerMode: 'dedicated',
      metrics: metrics.snapshot(),
      runsRunning: 1,
      runsQueued: 2,
    });
    await persistWorkerMetricsSnapshot({
      workerId: 'worker-A',
      workerMode: 'dedicated',
      metrics: metrics.snapshot(),
      runsRunning: 0,
      runsQueued: 3,
    });
    await persistWorkerMetricsSnapshot({
      workerId: 'worker-B',
      workerMode: 'dedicated',
      metrics: metrics.snapshot(),
      runsRunning: 0,
      runsQueued: 0,
    });

    expect(await WorkflowWorkerMetricsSnapshot.countDocuments({})).toBe(2);
    const doc = await WorkflowWorkerMetricsSnapshot.findOne({ workerId: 'worker-A' }).lean();
    expect(doc?.runsQueued).toBe(3);
    expect(doc?.metrics.counters.jobsClaimed).toBe(1);

    const listed = await listWorkerMetricsSnapshots();
    expect(listed.map((w) => w.workerId).sort()).toEqual(['worker-A', 'worker-B']);
  });

  it('collectQueueMetrics : compte les jobs par statut + âge du plus vieux pending + jauges runs', async () => {
    const now = new Date('2026-12-11T12:00:00.000Z');
    // pending ancien (latence de queue = 60 min) — créé directement pour contrôler createdAt.
    await WorkflowQueueJob.create({ ...queueJobBase('job-old', 'm-old', new Date('2026-12-11T11:00:00.000Z')), status: 'pending' });
    // locked avec lease expiré (stale) depuis 11:00.
    await WorkflowQueueJob.create({
      ...queueJobBase('job-stale', 'm-stale', new Date('2026-12-11T10:00:00.000Z')),
      status: 'locked',
      lockedBy: 'worker-dead',
      lockedUntil: new Date('2026-12-11T11:00:00.000Z'),
      attempts: 1,
    });
    await WorkflowQueueJob.create({
      ...queueJobBase('job-failed', 'm-failed', new Date('2026-12-11T10:30:00.000Z')),
      status: 'failed',
      errorClass: 'unknown',
      errorMessage: 'boom',
    });
    await WorkflowQueueJob.create({ ...queueJobBase('job-done', 'm-done', new Date('2026-12-11T10:45:00.000Z')), status: 'completed' });

    await createQueuedRun(RUN_ID, 'queued');
    await createQueuedRun(new mongoose.Types.ObjectId().toHexString(), 'running');

    const metrics = await collectQueueMetrics(now);
    expect(metrics.jobs.pending).toBe(1);
    expect(metrics.jobs.locked).toBe(1);
    expect(metrics.jobs.failed).toBe(1);
    expect(metrics.jobs.completed).toBe(1);
    expect(metrics.jobs.staleLocked).toBe(1);
    expect(metrics.oldestPendingAgeMs).toBe(60 * 60_000);
    expect(metrics.runs.queued).toBe(1);
    expect(metrics.runs.running).toBe(1);
    expect(metrics.measuredAt).toBe(now.toISOString());
  });

  it('collectQueueMetrics : oldestPendingAgeMs null quand aucun job pending', async () => {
    const metrics = await collectQueueMetrics(new Date());
    expect(metrics.oldestPendingAgeMs).toBeNull();
    expect(metrics.jobs.pending).toBe(0);
  });

  it('snapshotWorkerMetrics : pousse les jauges runs dans les métriques en mémoire puis persiste', async () => {
    await createQueuedRun(RUN_ID, 'queued');
    await createQueuedRun(new mongoose.Types.ObjectId().toHexString(), 'running');
    const metrics = new J10WorkerMetrics();

    const queueMetrics = await snapshotWorkerMetrics({ workerId: 'worker-snap', workerMode: 'dedicated', metrics });

    expect(queueMetrics.runs.running).toBe(1);
    const snapshot = metrics.snapshot();
    expect(snapshot.counters.runsRunning).toBe(1);
    expect(snapshot.counters.runsQueued).toBe(1);
    const doc = await WorkflowWorkerMetricsSnapshot.findOne({ workerId: 'worker-snap' }).lean();
    expect(doc?.runsRunning).toBe(1);
    expect(doc?.metrics.counters.runsQueued).toBe(1);
  });
});
