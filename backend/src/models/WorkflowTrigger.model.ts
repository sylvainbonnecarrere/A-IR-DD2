import mongoose, { Document, Schema } from 'mongoose';
import {
  MISSED_RUNS_VALUES,
  TRIGGER_TIMEZONE,
  WORKFLOW_TRIGGER_KIND_VALUES,
  WorkflowTriggerSchema,
  type MissedRunsPolicy,
  type WorkflowTrigger as WorkflowTriggerContract,
  type WorkflowTriggerKind,
} from '../domain/workflow/workflowTrigger.contract';

/**
 * Modèle Mongoose `WorkflowTrigger` (US-J10-08, Phase 5 — Tim) — planification
 * persistée d'un trigger CRON ou état d'un trigger webhook d'un déploiement
 * actif (jamais de `setInterval`/`Map` en mémoire : tout vit dans Mongo).
 *
 * - unicité `(workflowId, triggerKey)` : un seul état par trigger et workflow ;
 * - claim atomique du scheduler : index `(kind, nextRunAt)` pour le
 *   `findOneAndUpdate({ nextRunAt: { $lte: now } })` — une seule instance fait
 *   fire un `fireTime` donné, même avec plusieurs schedulers ;
 * - le contrat Zod est re-parsé à chaque sauvegarde (`pre('save')`), y compris
 *   la validation de l'expression CRON ;
 * - `webhookSecretRef` = référence `vault://` UNIQUEMENT (jamais la valeur) ;
 *   les payloads webhook reçus ne sont JAMAIS persistés ici (rétention
 *   décision 2026-12-08, US-J10-20).
 */

export interface IWorkflowTrigger extends Document {
  triggerId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  deploymentId: mongoose.Types.ObjectId;
  nodeId: string;
  triggerKey: string;
  kind: WorkflowTriggerKind;
  name?: string;
  armed?: boolean;
  schedule?: string;
  timezone: string;
  nextRunAt?: Date;
  lastRunAt?: Date;
  missedRuns: MissedRunsPolicy;
  webhookSecretRef?: string;
  consecutiveFailures: number;
  createdAt: Date;
  updatedAt: Date;
}

const WorkflowTriggerMongooseSchema = new Schema<IWorkflowTrigger>(
  {
    triggerId: { type: Schema.Types.ObjectId, required: true, unique: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true },
    deploymentId: { type: Schema.Types.ObjectId, ref: 'WorkflowDeployment', required: true },
    nodeId: { type: String, required: true, trim: true, maxlength: 160 },
    triggerKey: { type: String, required: true, trim: true, maxlength: 300 },
    kind: { type: String, enum: [...WORKFLOW_TRIGGER_KIND_VALUES], required: true },
    name: { type: String, trim: true, maxlength: 120, default: undefined },
    armed: { type: Boolean, default: undefined },
    schedule: { type: String, trim: true, maxlength: 120, default: undefined },
    timezone: { type: String, required: true, default: TRIGGER_TIMEZONE, trim: true, maxlength: 100 },
    nextRunAt: { type: Date, default: undefined },
    lastRunAt: { type: Date, default: undefined },
    missedRuns: { type: String, enum: [...MISSED_RUNS_VALUES], required: true, default: 'skip' },
    webhookSecretRef: { type: String, trim: true, maxlength: 200, default: undefined },
    consecutiveFailures: { type: Number, min: 0, required: true, default: 0 },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'workflow_triggers',
  },
);

WorkflowTriggerMongooseSchema.index({ workflowId: 1, triggerKey: 1 }, { unique: true, name: 'uq_workflow_triggers_workflow_key' });
WorkflowTriggerMongooseSchema.index({ kind: 1, nextRunAt: 1 }, { name: 'idx_workflow_triggers_cron_due' });
WorkflowTriggerMongooseSchema.index({ triggerKey: 1, kind: 1 }, { name: 'idx_workflow_triggers_key_kind' });

export function toTriggerContract(doc: IWorkflowTrigger): WorkflowTriggerContract {
  const obj = (typeof (doc as { toObject?: () => unknown }).toObject === 'function'
    ? (doc as unknown as { toObject: () => unknown }).toObject()
    : doc) as unknown as IWorkflowTrigger;
  return {
    triggerId: obj.triggerId.toHexString(),
    workflowId: obj.workflowId.toHexString(),
    deploymentId: obj.deploymentId.toHexString(),
    nodeId: obj.nodeId,
    triggerKey: obj.triggerKey,
    kind: obj.kind,
    ...(obj.name !== undefined ? { name: obj.name } : {}),
    ...(obj.armed !== undefined ? { armed: obj.armed } : {}),
    ...(obj.schedule !== undefined ? { schedule: obj.schedule } : {}),
    timezone: obj.timezone,
    ...(obj.nextRunAt !== undefined ? { nextRunAt: obj.nextRunAt.toISOString() } : {}),
    ...(obj.lastRunAt !== undefined ? { lastRunAt: obj.lastRunAt.toISOString() } : {}),
    missedRuns: obj.missedRuns,
    ...(obj.webhookSecretRef !== undefined ? { webhookSecretRef: obj.webhookSecretRef } : {}),
    consecutiveFailures: obj.consecutiveFailures,
    createdAt: obj.createdAt.toISOString(),
    updatedAt: obj.updatedAt.toISOString(),
  };
}

interface WorkflowTriggerModelStatic extends mongoose.Model<IWorkflowTrigger> {
  fromContract(trigger: WorkflowTriggerContract): IWorkflowTrigger;
}

WorkflowTriggerMongooseSchema.pre('save', function preValidateTriggerContract() {
  WorkflowTriggerSchema.parse(toTriggerContract(this as unknown as IWorkflowTrigger));
});

WorkflowTriggerMongooseSchema.statics.fromContract = function fromContract(trigger: WorkflowTriggerContract) {
  const parsed = WorkflowTriggerSchema.parse(trigger);
  return new this({
    triggerId: new mongoose.Types.ObjectId(parsed.triggerId),
    workflowId: new mongoose.Types.ObjectId(parsed.workflowId),
    deploymentId: new mongoose.Types.ObjectId(parsed.deploymentId),
    nodeId: parsed.nodeId,
    triggerKey: parsed.triggerKey,
    kind: parsed.kind,
    ...(parsed.name !== undefined ? { name: parsed.name } : {}),
    ...(parsed.armed !== undefined ? { armed: parsed.armed } : {}),
    ...(parsed.schedule !== undefined ? { schedule: parsed.schedule } : {}),
    timezone: parsed.timezone,
    ...(parsed.nextRunAt !== undefined ? { nextRunAt: new Date(parsed.nextRunAt) } : {}),
    ...(parsed.lastRunAt !== undefined ? { lastRunAt: new Date(parsed.lastRunAt) } : {}),
    missedRuns: parsed.missedRuns,
    ...(parsed.webhookSecretRef !== undefined ? { webhookSecretRef: parsed.webhookSecretRef } : {}),
    consecutiveFailures: parsed.consecutiveFailures,
    createdAt: new Date(parsed.createdAt),
    updatedAt: new Date(parsed.updatedAt),
  });
};

WorkflowTriggerMongooseSchema.methods.toContract = function toContract(): WorkflowTriggerContract {
  return toTriggerContract(this as unknown as IWorkflowTrigger);
};

export const WorkflowTrigger = mongoose.model<IWorkflowTrigger, WorkflowTriggerModelStatic>(
  'WorkflowTrigger',
  WorkflowTriggerMongooseSchema,
);
