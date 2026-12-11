import mongoose, { Document, Schema } from 'mongoose';

import type { WorkerMetricsSnapshot } from '../services/j10/workerMetrics';

/**
 * Modèle Mongoose `WorkflowWorkerMetricsSnapshot` (US-J10-11, Phase 7) —
 * snapshot périodique des métriques d'un worker J10 DÉDIÉ, persisté dans Mongo
 * pour permettre l'agrégation multi-process côté API (`GET /api/j10/admin/metrics`).
 *
 * - un document PAR worker (`workerId` unique, upsert) : dernier snapshot connu ;
 * - TTL sur `recordedAt` (15 min) : un worker mort cesse de réécrire son snapshot,
 *   le document expire et disparaît de l'agrégation (pas de snapshot fantôme) ;
 * - le payload `metrics` est le snapshot en mémoire du worker (compteurs + par
 *   minute) — aucun secret, aucun chemin absolu.
 */

export const WORKER_METRICS_SNAPSHOT_TTL_SECONDS = 15 * 60;

export interface IWorkflowWorkerMetricsSnapshot extends Document {
  snapshotId: mongoose.Types.ObjectId;
  workerId: string;
  workerMode: string;
  metrics: WorkerMetricsSnapshot;
  runsRunning: number;
  runsQueued: number;
  recordedAt: Date;
}

const WorkflowWorkerMetricsSnapshotSchema = new Schema<IWorkflowWorkerMetricsSnapshot>(
  {
    snapshotId: { type: Schema.Types.ObjectId, required: true, unique: true },
    workerId: { type: String, required: true, trim: true, maxlength: 200 },
    workerMode: { type: String, required: true, trim: true, maxlength: 20 },
    metrics: { type: Schema.Types.Mixed, required: true },
    runsRunning: { type: Number, min: 0, required: true, default: 0 },
    runsQueued: { type: Number, min: 0, required: true, default: 0 },
    recordedAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'j10_worker_metrics_snapshots',
  },
);

WorkflowWorkerMetricsSnapshotSchema.index({ workerId: 1 }, { unique: true, name: 'uq_j10_worker_metrics_workerId' });
WorkflowWorkerMetricsSnapshotSchema.index(
  { recordedAt: 1 },
  { name: 'ttl_j10_worker_metrics_recordedAt', expireAfterSeconds: WORKER_METRICS_SNAPSHOT_TTL_SECONDS },
);

export const WorkflowWorkerMetricsSnapshot = mongoose.model<IWorkflowWorkerMetricsSnapshot>(
  'WorkflowWorkerMetricsSnapshot',
  WorkflowWorkerMetricsSnapshotSchema,
);
