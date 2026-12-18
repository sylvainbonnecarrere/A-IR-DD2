import mongoose, { Document, Schema } from 'mongoose';

/**
 * Modèle Mongoose `WorkflowDeploymentAudit` (US-J10-07, Phase 4) — journal
 * immuable des actions de déploiement (activation, swap `active→active`,
 * kill switch on, clear tracé avec raison obligatoire).
 *
 * - append-only : aucune route ne met à jour ni ne supprime une entrée ;
 * - la raison du `kill_switch_clear` y est tracée (contrat `clearKillSwitch`) ;
 * - rétention : conservée jusqu'à suppression explicite du workflow (pas de TTL).
 */

// US-J10-08 (Phase 5 — Tim) : actions de trigger journalisées (append-only) —
// réception webhook, fire CRON, throttle (concurrence bornée / kill switch),
// ouverture du circuit breaker (déploiement -> paused_error).
// US-J10-23 : `run_deleted` — suppression d'un run terminal depuis l'historique
// (peut survenir sans déploiement actif : `deploymentId` devient nullable).
export const WORKFLOW_DEPLOYMENT_AUDIT_ACTION_VALUES = [
  'activate',
  'deactivate',
  'swap',
  'kill_switch_on',
  'kill_switch_clear',
  'trigger_received',
  'trigger_fired',
  'trigger_tested',
  'trigger_armed',
  'trigger_disarmed',
  'trigger_skipped_disarmed',
  'trigger_throttled',
  'trigger_blocked',
  'circuit_breaker_open',
  'run_deleted',
] as const;

export type WorkflowDeploymentAuditAction = (typeof WORKFLOW_DEPLOYMENT_AUDIT_ACTION_VALUES)[number];

export interface IWorkflowDeploymentAudit extends Document {
  auditId: mongoose.Types.ObjectId;
  /** Null pour `run_deleted` hors déploiement actif (US-J10-23). */
  deploymentId: mongoose.Types.ObjectId | null;
  workflowId: mongoose.Types.ObjectId;
  action: WorkflowDeploymentAuditAction;
  fromReleaseId: mongoose.Types.ObjectId | null;
  toReleaseId: mongoose.Types.ObjectId | null;
  reason?: string;
  authorUserId: mongoose.Types.ObjectId;
  occurredAt: Date;
}

const WorkflowDeploymentAuditSchema = new Schema<IWorkflowDeploymentAudit>(
  {
    auditId: { type: Schema.Types.ObjectId, required: true, unique: true },
    // US-J10-23 : nullable — `run_deleted` peut survenir sans déploiement actif.
    deploymentId: { type: Schema.Types.ObjectId, ref: 'WorkflowDeployment', default: null },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true },
    action: { type: String, enum: [...WORKFLOW_DEPLOYMENT_AUDIT_ACTION_VALUES], required: true },
    fromReleaseId: { type: Schema.Types.ObjectId, ref: 'WorkflowRelease', default: null },
    toReleaseId: { type: Schema.Types.ObjectId, ref: 'WorkflowRelease', default: null },
    reason: { type: String, trim: true, maxlength: 500, default: undefined },
    authorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    occurredAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'workflow_deployment_audit',
  },
);

WorkflowDeploymentAuditSchema.index({ workflowId: 1, occurredAt: -1 }, { name: 'idx_wf_deployment_audit_workflow_occurred' });
WorkflowDeploymentAuditSchema.index({ deploymentId: 1, occurredAt: -1 }, { name: 'idx_wf_deployment_audit_deployment_occurred' });

export const WorkflowDeploymentAudit = mongoose.model<IWorkflowDeploymentAudit>('WorkflowDeploymentAudit', WorkflowDeploymentAuditSchema);
