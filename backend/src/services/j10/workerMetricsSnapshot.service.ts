import mongoose from 'mongoose';

import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowWorkerMetricsSnapshot } from '../../models/WorkflowWorkerMetricsSnapshot.model';
import type { WorkerMetricsSnapshot } from './workerMetrics';
import { logger } from '../logger';

/**
 * Service de persistance/agrégation des métriques J10 multi-process (US-J10-11, Phase 7) :
 *
 * - `persistWorkerMetricsSnapshot` : le worker DÉDIÉ upsert périodiquement (10 s) son
 *   snapshot en mémoire dans `j10_worker_metrics_snapshots` (un document par `workerId`,
 *   TTL 15 min — un worker mort disparaît de l'agrégation) ;
 * - `listWorkerMetricsSnapshots` : derniers snapshots connus de tous les workers (API) ;
 * - `collectQueueMetrics` : métriques de la queue Mongo (jobs pending/locked/failed/
 *   completed, âge du plus vieux job pending = latence de queue, jobs `locked` dont le
 *   lease est expiré = potentiellement abandonnés) + jauges runs queued/running.
 *
 * Aucun secret, aucun chemin absolu dans les snapshots.
 */

export interface J10QueueMetrics {
  measuredAt: string;
  jobs: {
    pending: number;
    locked: number;
    failed: number;
    completed: number;
    /** Jobs `locked` dont le lease est expiré (worker crashé — re-claimables). */
    staleLocked: number;
  };
  /** Âge du plus vieux job `pending` (latence de queue), null si aucun. */
  oldestPendingAgeMs: number | null;
  runs: {
    queued: number;
    running: number;
  };
}

export interface WorkerMetricsSnapshotRecord {
  workerId: string;
  workerMode: string;
  recordedAt: string;
  runsRunning: number;
  runsQueued: number;
  metrics: WorkerMetricsSnapshot;
}

export interface PersistWorkerMetricsInput {
  workerId: string;
  workerMode: string;
  metrics: WorkerMetricsSnapshot;
  runsRunning: number;
  runsQueued: number;
  now?: Date;
}

/** Upsert du snapshot d'un worker (un document par workerId — jamais de doublon). */
export async function persistWorkerMetricsSnapshot(input: PersistWorkerMetricsInput): Promise<void> {
  const now = input.now ?? new Date();
  await WorkflowWorkerMetricsSnapshot.findOneAndUpdate(
    { workerId: input.workerId },
    {
      $set: {
        workerId: input.workerId,
        workerMode: input.workerMode,
        metrics: input.metrics,
        runsRunning: input.runsRunning,
        runsQueued: input.runsQueued,
        recordedAt: now,
      },
      $setOnInsert: { snapshotId: new mongoose.Types.ObjectId() },
    },
    { upsert: true, returnDocument: 'after' },
  );
}

/** Derniers snapshots de tous les workers (triés du plus récent au plus ancien). */
export async function listWorkerMetricsSnapshots(): Promise<WorkerMetricsSnapshotRecord[]> {
  const docs = await WorkflowWorkerMetricsSnapshot.find({}).sort({ recordedAt: -1 }).lean();
  return docs.map((doc) => ({
    workerId: doc.workerId,
    workerMode: doc.workerMode,
    recordedAt: doc.recordedAt.toISOString(),
    runsRunning: doc.runsRunning,
    runsQueued: doc.runsQueued,
    metrics: doc.metrics as WorkerMetricsSnapshot,
  }));
}

/**
 * Métriques agrégées de la queue Mongo + jauges runs (instantanées, lues dans Mongo —
 * aucune `Map` en mémoire ne porte l'état). `oldestPendingAgeMs` est la latence de
 * queue observée (exposée dans `GET /api/j10/admin/metrics` et les alertes).
 */
export async function collectQueueMetrics(now: Date = new Date()): Promise<J10QueueMetrics> {
  const [pending, locked, failed, completed, staleLocked, oldestPending, runsQueued, runsRunning] = await Promise.all([
    WorkflowQueueJob.countDocuments({ status: 'pending' }),
    WorkflowQueueJob.countDocuments({ status: 'locked' }),
    WorkflowQueueJob.countDocuments({ status: 'failed' }),
    WorkflowQueueJob.countDocuments({ status: 'completed' }),
    WorkflowQueueJob.countDocuments({ status: 'locked', lockedUntil: { $lte: now } }),
    WorkflowQueueJob.findOne({ status: 'pending' }).sort({ createdAt: 1, _id: 1 }).select('createdAt').lean(),
    WorkflowRun.countDocuments({ status: 'queued' }),
    WorkflowRun.countDocuments({ status: 'running' }),
  ]);
  return {
    measuredAt: now.toISOString(),
    jobs: { pending, locked, failed, completed, staleLocked },
    oldestPendingAgeMs: oldestPending ? Math.max(0, now.getTime() - oldestPending.createdAt.getTime()) : null,
    runs: { queued: runsQueued, running: runsRunning },
  };
}

/**
 * Helper worker dédié : calcule les jauges runs depuis la queue Mongo, les pousse
 * dans les métriques en mémoire du process (`setRunGauges`) puis persiste le snapshot.
 */
export async function snapshotWorkerMetrics(
  input: Omit<PersistWorkerMetricsInput, 'runsRunning' | 'runsQueued' | 'metrics'> & {
    metrics: { snapshot(): WorkerMetricsSnapshot; setRunGauges(running: number, queued: number): void };
  },
): Promise<J10QueueMetrics> {
  const queue = await collectQueueMetrics();
  input.metrics.setRunGauges(queue.runs.running, queue.runs.queued);
  await persistWorkerMetricsSnapshot({
    workerId: input.workerId,
    workerMode: input.workerMode,
    metrics: input.metrics.snapshot(),
    runsRunning: queue.runs.running,
    runsQueued: queue.runs.queued,
  });
  logger.info('[J10 worker metrics] snapshot persisté', {
    workerId: input.workerId,
    runsRunning: queue.runs.running,
    runsQueued: queue.runs.queued,
  });
  return queue;
}
