import mongoose, { Document, Schema } from 'mongoose';
import {
  EXECUTION_LOCUS_VALUES,
  WORKFLOW_RUN_MODE_VALUES,
  WORKFLOW_RUN_ORIGIN_VALUES,
  WORKFLOW_RUN_STATUS_VALUES,
  WorkflowRunSchema,
  type RunBudget,
  type WorkflowRun as WorkflowRunContract,
} from '../domain/workflow/workflowRun.contract';

/**
 * Modèle Mongoose `WorkflowRun` (US-J10-03, Phase 2) — persistance du contrat
 * pur US-J10-01 (`domain/workflow/workflowRun.contract.ts`).
 *
 * - index unique `(workflowId, idempotencyKey)` : création atomique idempotente
 *   du run (ARC-1 #5/#6) — un double POST webhook/CRON rejoue le run existant ;
 * - index de queue `(status, queuedAt)` pour le dispatch par le worker ;
 * - le contrat Zod est re-parsé à chaque sauvegarde (`pre('save')`).
 */

export interface IWorkflowRun extends Document {
  runId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  ownerUserId: mongoose.Types.ObjectId;
  releaseId: mongoose.Types.ObjectId | null;
  draftRevision: string | null;
  // US-J10-21 (C4) : snapshot de brouillon figé à la création du run + hash sha256.
  draftSnapshot?: unknown;
  draftSnapshotHash?: string;
  origin: (typeof WORKFLOW_RUN_ORIGIN_VALUES)[number];
  triggerKey: string | null;
  idempotencyKey: string;
  mode: (typeof WORKFLOW_RUN_MODE_VALUES)[number];
  executionLocus: (typeof EXECUTION_LOCUS_VALUES)[number];
  status: (typeof WORKFLOW_RUN_STATUS_VALUES)[number];
  budget: RunBudget;
  seq: number;
  queuedAt: Date;
  startedAt?: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const RunBudgetMongooseSchema = new Schema<RunBudget>(
  {
    maxStepsPerRun: { type: Number, required: true, min: 1 },
    maxLlmTurnsPerRun: { type: Number, required: true, min: 1 },
    maxToolCallsPerRun: { type: Number, required: true, min: 1 },
    maxWallTimeMs: { type: Number, required: true, min: 1 },
    maxTokensIn: { type: Number, min: 0, default: undefined },
    maxTokensOut: { type: Number, min: 0, default: undefined },
    maxCostUsdPerRun: { type: Number, min: 0, default: undefined },
  },
  { _id: false },
);

const WorkflowRunMongooseSchema = new Schema<IWorkflowRun>(
  {
    runId: { type: Schema.Types.ObjectId, required: true, unique: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    releaseId: { type: Schema.Types.ObjectId, ref: 'WorkflowRelease', default: null },
    draftRevision: { type: String, trim: true, maxlength: 120, default: null },
    draftSnapshot: { type: Schema.Types.Mixed, default: undefined },
    draftSnapshotHash: { type: String, trim: true, minlength: 64, maxlength: 64, default: undefined },
    origin: { type: String, enum: [...WORKFLOW_RUN_ORIGIN_VALUES], required: true },
    triggerKey: { type: String, trim: true, maxlength: 300, default: null },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 300 },
    mode: { type: String, enum: [...WORKFLOW_RUN_MODE_VALUES], required: true },
    executionLocus: { type: String, enum: [...EXECUTION_LOCUS_VALUES], required: true },
    status: { type: String, enum: [...WORKFLOW_RUN_STATUS_VALUES], required: true, default: 'queued' },
    budget: { type: RunBudgetMongooseSchema, required: true },
    seq: { type: Number, required: true, min: 0, default: 0 },
    queuedAt: { type: Date, required: true },
    startedAt: { type: Date, default: undefined },
    finishedAt: { type: Date, default: undefined },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'workflow_runs',
  },
);

WorkflowRunMongooseSchema.index({ workflowId: 1, idempotencyKey: 1 }, { unique: true, name: 'uq_workflow_runs_workflow_idempotency' });
WorkflowRunMongooseSchema.index({ status: 1, queuedAt: 1 }, { name: 'idx_workflow_runs_queue' });
WorkflowRunMongooseSchema.index({ workflowId: 1, createdAt: -1 }, { name: 'idx_workflow_runs_workflow_created' });
WorkflowRunMongooseSchema.index({ runId: 1, seq: 1 }, { name: 'idx_workflow_runs_run_seq' });

export function toRunContract(
  doc: Pick<
    IWorkflowRun,
    | 'runId'
    | 'workflowId'
    | 'ownerUserId'
    | 'releaseId'
    | 'draftRevision'
    | 'draftSnapshot'
    | 'draftSnapshotHash'
    | 'origin'
    | 'triggerKey'
    | 'idempotencyKey'
    | 'mode'
    | 'executionLocus'
    | 'status'
    | 'budget'
    | 'seq'
    | 'queuedAt'
    | 'startedAt'
    | 'finishedAt'
    | 'createdAt'
    | 'updatedAt'
  >,
): WorkflowRunContract {
  return {
    runId: doc.runId.toHexString(),
    workflowId: doc.workflowId.toHexString(),
    ownerUserId: doc.ownerUserId.toHexString(),
    releaseId: doc.releaseId ? doc.releaseId.toHexString() : null,
    draftRevision: doc.draftRevision,
    ...(doc.draftSnapshot !== undefined ? { draftSnapshot: doc.draftSnapshot } : {}),
    ...(doc.draftSnapshotHash !== undefined ? { draftSnapshotHash: doc.draftSnapshotHash } : {}),
    origin: doc.origin,
    triggerKey: doc.triggerKey,
    idempotencyKey: doc.idempotencyKey,
    mode: doc.mode,
    executionLocus: doc.executionLocus,
    status: doc.status,
    budget: doc.budget,
    seq: doc.seq,
    queuedAt: doc.queuedAt.toISOString(),
    ...(doc.startedAt !== undefined ? { startedAt: doc.startedAt.toISOString() } : {}),
    ...(doc.finishedAt !== undefined ? { finishedAt: doc.finishedAt.toISOString() } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

interface WorkflowRunModelStatic extends mongoose.Model<IWorkflowRun> {
  fromContract(run: WorkflowRunContract): IWorkflowRun;
}

WorkflowRunMongooseSchema.pre('save', function preValidateRunContract() {
  WorkflowRunSchema.parse(toRunContract(this.toObject() as unknown as IWorkflowRun));
});

WorkflowRunMongooseSchema.statics.fromContract = function fromContract(run: WorkflowRunContract) {
  const parsed = WorkflowRunSchema.parse(run);
  return new this({
    runId: new mongoose.Types.ObjectId(parsed.runId),
    workflowId: new mongoose.Types.ObjectId(parsed.workflowId),
    ownerUserId: new mongoose.Types.ObjectId(parsed.ownerUserId),
    releaseId: parsed.releaseId ? new mongoose.Types.ObjectId(parsed.releaseId) : null,
    draftRevision: parsed.draftRevision,
    ...(parsed.draftSnapshot !== undefined ? { draftSnapshot: parsed.draftSnapshot } : {}),
    ...(parsed.draftSnapshotHash !== undefined ? { draftSnapshotHash: parsed.draftSnapshotHash } : {}),
    origin: parsed.origin,
    triggerKey: parsed.triggerKey,
    idempotencyKey: parsed.idempotencyKey,
    mode: parsed.mode,
    executionLocus: parsed.executionLocus,
    status: parsed.status,
    budget: parsed.budget,
    seq: parsed.seq,
    queuedAt: new Date(parsed.queuedAt),
    ...(parsed.startedAt !== undefined ? { startedAt: new Date(parsed.startedAt) } : {}),
    ...(parsed.finishedAt !== undefined ? { finishedAt: new Date(parsed.finishedAt) } : {}),
    createdAt: new Date(parsed.createdAt),
    updatedAt: new Date(parsed.updatedAt),
  });
};

WorkflowRunMongooseSchema.methods.toContract = function toContract(): WorkflowRunContract {
  return toRunContract(this.toObject() as unknown as IWorkflowRun);
};

export const WorkflowRun = mongoose.model<IWorkflowRun, WorkflowRunModelStatic>('WorkflowRun', WorkflowRunMongooseSchema);
