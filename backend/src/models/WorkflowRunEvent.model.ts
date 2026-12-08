import mongoose, { Document, Schema } from 'mongoose';
import {
  WORKFLOW_RUN_EVENT_TYPE_VALUES,
  WorkflowRunEventSchema,
  type WorkflowRunEvent as WorkflowRunEventContract,
} from '../domain/workflow/workflowRun.contract';

/**
 * Modèle Mongoose `WorkflowRunEvent` (US-J10-03, Phase 2) — persistance du
 * contrat pur US-J10-01 (`domain/workflow/workflowRun.contract.ts`).
 *
 * - `seq` strictement monotone par run : index unique `(runId, seq)` ;
 * - rétention adoptée 2026-12-08 : **index TTL 30 jours** sur `occurredAt` ;
 * - le contrat Zod (union discriminée + scan des valeurs sensibles) est re-parsé
 *   à chaque sauvegarde (`pre('save')`) : un payload contenant un secret est
 *   rejeté à la persistance.
 */

export const WORKFLOW_RUN_EVENT_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface IWorkflowRunEvent extends Document {
  eventId: string;
  runId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  seq: number;
  type: (typeof WORKFLOW_RUN_EVENT_TYPE_VALUES)[number];
  stepId?: string;
  nodeId?: string;
  occurredAt: Date;
  payload: Record<string, unknown>;
}

const WorkflowRunEventMongooseSchema = new Schema<IWorkflowRunEvent>(
  {
    eventId: { type: String, required: true, trim: true, maxlength: 120, unique: true },
    runId: { type: Schema.Types.ObjectId, ref: 'WorkflowRun', required: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true },
    seq: { type: Number, required: true, min: 1 },
    type: { type: String, enum: [...WORKFLOW_RUN_EVENT_TYPE_VALUES], required: true },
    stepId: { type: String, trim: true, maxlength: 160, default: undefined },
    nodeId: { type: String, trim: true, maxlength: 160, default: undefined },
    occurredAt: { type: Date, required: true },
    payload: { type: Schema.Types.Mixed, required: true, default: {} },
  },
  {
    timestamps: false,
    collection: 'workflow_run_events',
  },
);

WorkflowRunEventMongooseSchema.index({ runId: 1, seq: 1 }, { unique: true, name: 'uq_workflow_run_events_run_seq' });
WorkflowRunEventMongooseSchema.index(
  { occurredAt: 1 },
  { expireAfterSeconds: WORKFLOW_RUN_EVENT_TTL_SECONDS, name: 'ttl_workflow_run_events_30d' },
);
WorkflowRunEventMongooseSchema.index({ workflowId: 1, occurredAt: -1 }, { name: 'idx_workflow_run_events_workflow_occurred' });

export function toRunEventContract(
  doc: Pick<IWorkflowRunEvent, 'eventId' | 'runId' | 'workflowId' | 'seq' | 'type' | 'stepId' | 'nodeId' | 'occurredAt' | 'payload'>,
): WorkflowRunEventContract {
  return {
    eventId: doc.eventId,
    runId: doc.runId.toHexString(),
    workflowId: doc.workflowId.toHexString(),
    seq: doc.seq,
    type: doc.type,
    ...(doc.stepId !== undefined ? { stepId: doc.stepId } : {}),
    ...(doc.nodeId !== undefined ? { nodeId: doc.nodeId } : {}),
    occurredAt: doc.occurredAt.toISOString(),
    payload: doc.payload,
  } as WorkflowRunEventContract;
}

interface WorkflowRunEventModelStatic extends mongoose.Model<IWorkflowRunEvent> {
  fromContract(event: WorkflowRunEventContract): IWorkflowRunEvent;
}

WorkflowRunEventMongooseSchema.pre('save', function preValidateRunEventContract() {
  WorkflowRunEventSchema.parse(toRunEventContract(this.toObject() as unknown as IWorkflowRunEvent));
});

WorkflowRunEventMongooseSchema.statics.fromContract = function fromContract(event: WorkflowRunEventContract) {
  const parsed = WorkflowRunEventSchema.parse(event);
  return new this({
    eventId: parsed.eventId,
    runId: new mongoose.Types.ObjectId(parsed.runId),
    workflowId: new mongoose.Types.ObjectId(parsed.workflowId),
    seq: parsed.seq,
    type: parsed.type,
    ...(parsed.stepId !== undefined ? { stepId: parsed.stepId } : {}),
    ...(parsed.nodeId !== undefined ? { nodeId: parsed.nodeId } : {}),
    occurredAt: new Date(parsed.occurredAt),
    payload: parsed.payload,
  });
};

WorkflowRunEventMongooseSchema.methods.toContract = function toContract(): WorkflowRunEventContract {
  return toRunEventContract(this.toObject() as unknown as IWorkflowRunEvent);
};

export const WorkflowRunEvent = mongoose.model<IWorkflowRunEvent, WorkflowRunEventModelStatic>(
  'WorkflowRunEvent',
  WorkflowRunEventMongooseSchema,
);
