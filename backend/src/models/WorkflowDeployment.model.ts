import mongoose, { Document, Schema } from 'mongoose';
import {
  WORKFLOW_DEPLOYMENT_STATUS_VALUES,
  WorkflowDeploymentSchema,
  type WorkflowDeployment as WorkflowDeploymentContract,
} from '../domain/workflow/workflowDeployment.contract';

/**
 * Modèle Mongoose `WorkflowDeployment` (US-J10-03, Phase 2) — persistance du
 * contrat pur US-J10-01 (`domain/workflow/workflowDeployment.contract.ts`).
 *
 * - un seul déploiement par workflow : index unique `workflowId` ;
 * - le contrat Zod est re-parsé à chaque sauvegarde (`pre('save')`) ;
 * - `activeReleaseId` + `status` + kill switch persistés tels quels ; l'activation
 *   atomique reste de la responsabilité du domaine (`buildDeploymentActivation`).
 */

export interface IWorkflowDeployment extends Document {
  deploymentId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  status: (typeof WORKFLOW_DEPLOYMENT_STATUS_VALUES)[number];
  activeReleaseId: mongoose.Types.ObjectId | null;
  maxConcurrentRuns: number;
  killSwitch: boolean;
  updatedAt: Date;
  lastError?: string;
}

const WorkflowDeploymentMongooseSchema = new Schema<IWorkflowDeployment>(
  {
    deploymentId: { type: Schema.Types.ObjectId, required: true, unique: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true, unique: true },
    status: { type: String, enum: [...WORKFLOW_DEPLOYMENT_STATUS_VALUES], required: true },
    activeReleaseId: { type: Schema.Types.ObjectId, ref: 'WorkflowRelease', default: null },
    maxConcurrentRuns: { type: Number, min: 1, default: 1 },
    killSwitch: { type: Boolean, default: false },
    updatedAt: { type: Date, required: true },
    lastError: { type: String, trim: true, maxlength: 500, default: undefined },
  },
  {
    timestamps: false,
    collection: 'workflow_deployments',
  },
);

WorkflowDeploymentMongooseSchema.index({ status: 1, updatedAt: -1 }, { name: 'idx_workflow_deployments_status_updated' });

export function toDeploymentContract(
  doc: Pick<
    IWorkflowDeployment,
    'deploymentId' | 'workflowId' | 'status' | 'activeReleaseId' | 'maxConcurrentRuns' | 'killSwitch' | 'updatedAt' | 'lastError'
  >,
): WorkflowDeploymentContract {
  return {
    deploymentId: doc.deploymentId.toHexString(),
    workflowId: doc.workflowId.toHexString(),
    status: doc.status,
    activeReleaseId: doc.activeReleaseId ? doc.activeReleaseId.toHexString() : null,
    maxConcurrentRuns: doc.maxConcurrentRuns,
    killSwitch: doc.killSwitch,
    updatedAt: doc.updatedAt.toISOString(),
    ...(doc.lastError !== undefined ? { lastError: doc.lastError } : {}),
  };
}

interface WorkflowDeploymentModelStatic extends mongoose.Model<IWorkflowDeployment> {
  fromContract(deployment: WorkflowDeploymentContract): IWorkflowDeployment;
}

WorkflowDeploymentMongooseSchema.pre('save', function preValidateDeploymentContract() {
  WorkflowDeploymentSchema.parse(toDeploymentContract(this.toObject() as unknown as IWorkflowDeployment));
});

WorkflowDeploymentMongooseSchema.statics.fromContract = function fromContract(deployment: WorkflowDeploymentContract) {
  const parsed = WorkflowDeploymentSchema.parse(deployment);
  return new this({
    deploymentId: new mongoose.Types.ObjectId(parsed.deploymentId),
    workflowId: new mongoose.Types.ObjectId(parsed.workflowId),
    status: parsed.status,
    activeReleaseId: parsed.activeReleaseId ? new mongoose.Types.ObjectId(parsed.activeReleaseId) : null,
    maxConcurrentRuns: parsed.maxConcurrentRuns,
    killSwitch: parsed.killSwitch,
    updatedAt: new Date(parsed.updatedAt),
    ...(parsed.lastError !== undefined ? { lastError: parsed.lastError } : {}),
  });
};

WorkflowDeploymentMongooseSchema.methods.toContract = function toContract(): WorkflowDeploymentContract {
  return toDeploymentContract(this.toObject() as unknown as IWorkflowDeployment);
};

export const WorkflowDeployment = mongoose.model<IWorkflowDeployment, WorkflowDeploymentModelStatic>(
  'WorkflowDeployment',
  WorkflowDeploymentMongooseSchema,
);
