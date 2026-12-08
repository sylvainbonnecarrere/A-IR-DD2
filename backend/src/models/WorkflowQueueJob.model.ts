import mongoose, { Document, Schema } from 'mongoose';

/**
 * Modèle Mongoose `WorkflowQueueJob` (US-J10-03, Phase 2) — file d'attente
 * DURABLE Mongo dédiée (RAPPORT-ARC-1 §11 phase 2, critères #5/#6/#7 :
 * jamais de `Map` en mémoire).
 *
 * - enqueue ATOMIQUE + idempotent : index unique `idempotencyKey` (un double
 *   enqueue webhook/CRON retourne le job existant, jamais de doublon) ;
 * - lease : `lockedBy` + `lockedUntil` ; claim ATOMIQUE par `findOneAndUpdate` ;
 * - reprise après crash : un job `locked` dont le lease est expiré
 *   (`lockedUntil <= now`) est re-claimable par un autre worker ;
 * - index de queue `(status, lockedUntil, createdAt)` pour le claim FIFO.
 */

export const WORKFLOW_QUEUE_JOB_STATUS_VALUES = ['pending', 'locked', 'completed', 'failed'] as const;
export type WorkflowQueueJobStatus = (typeof WORKFLOW_QUEUE_JOB_STATUS_VALUES)[number];

export const WORKFLOW_QUEUE_JOB_ERROR_CLASS_VALUES = ['protocol', 'budget', 'timeout', 'worker_lost', 'security', 'unknown'] as const;
export type WorkflowQueueJobErrorClass = (typeof WORKFLOW_QUEUE_JOB_ERROR_CLASS_VALUES)[number];

export interface IWorkflowQueueJob extends Document {
  jobId: string;
  runId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  idempotencyKey: string;
  status: WorkflowQueueJobStatus;
  lockedBy: string | null;
  lockedUntil: Date | null;
  attempts: number;
  errorClass: WorkflowQueueJobErrorClass | null;
  errorMessage: string | null;
  payload: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const WorkflowQueueJobMongooseSchema = new Schema<IWorkflowQueueJob>(
  {
    jobId: { type: String, required: true, trim: true, unique: true },
    runId: { type: Schema.Types.ObjectId, ref: 'WorkflowRun', required: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 300 },
    status: { type: String, enum: [...WORKFLOW_QUEUE_JOB_STATUS_VALUES], required: true, default: 'pending' },
    lockedBy: { type: String, trim: true, default: null },
    lockedUntil: { type: Date, default: null },
    attempts: { type: Number, min: 0, default: 0 },
    errorClass: { type: String, enum: [...WORKFLOW_QUEUE_JOB_ERROR_CLASS_VALUES], default: null },
    errorMessage: { type: String, trim: true, maxlength: 2000, default: null },
    payload: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'workflow_queue_jobs',
  },
);

WorkflowQueueJobMongooseSchema.index({ idempotencyKey: 1 }, { unique: true, name: 'uq_workflow_queue_jobs_idempotency' });
WorkflowQueueJobMongooseSchema.index({ status: 1, lockedUntil: 1, createdAt: 1 }, { name: 'idx_workflow_queue_jobs_claim' });
WorkflowQueueJobMongooseSchema.index({ runId: 1 }, { name: 'idx_workflow_queue_jobs_run' });

export const WorkflowQueueJob = mongoose.model<IWorkflowQueueJob>('WorkflowQueueJob', WorkflowQueueJobMongooseSchema);
