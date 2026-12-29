import mongoose, { Document, Schema } from 'mongoose';
import {
  RELEASE_COMPATIBILITY_SCHEMA_VERSION,
  SNAPSHOT_ORIGIN_VALUES,
  ReleaseSnapshotSchema,
  WorkflowReleaseSchema,
  type ReleaseValidation,
  type SnapshotOrigin,
  type WorkflowRelease as WorkflowReleaseContract,
} from '../domain/workflow/workflowRelease.contract';

/**
 * Modèle Mongoose `WorkflowRelease` (US-J10-03, Phase 2) — persistance du contrat
 * pur US-J10-01 (`domain/workflow/workflowRelease.contract.ts`).
 *
 * Règles de persistance :
 * - le contrat Zod est RE-PARSÉ à chaque sauvegarde (`pre('save')`) : le
 *   `contentHash` est re-vérifié contre le snapshot (superRefine du contrat),
 *   une release mutée sans nouvelle release est rejetée à la persistance ;
 * - immuabilité : index unique `(workflowId, version)` — `version` monotone par
 *   workflow, toute mutation = nouvelle release (`assertReleaseImmutable`) ;
 * - rétention : releases conservées jusqu'à suppression explicite (pas de TTL) ;
 * - US-J10-E06 : métadonnées de snapshot unifié (`origin`, `label`,
 *   `hiddenFromHistory`, `isActivePublished`, `referencedByActiveRun`) —
 *   ADDITIVES, optionnelles, jamais de défaut qui casserait le hash.
 */

export interface IWorkflowRelease extends Document {
  releaseId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  version: number;
  contentHash: string;
  compatibilitySchemaVersion: number;
  createdAt: Date;
  authorUserId: mongoose.Types.ObjectId;
  validation: ReleaseValidation;
  snapshot: WorkflowReleaseContract['snapshot'];
  // US-J10-E06 (additif) :
  origin?: SnapshotOrigin;
  label?: string;
  hiddenFromHistory?: boolean;
  isActivePublished?: boolean;
  referencedByActiveRun?: boolean;
}

const ReleaseValidationMongooseSchema = new Schema<ReleaseValidation>(
  {
    status: { type: String, enum: ['valid', 'invalid'], required: true },
    issues: { type: [String], default: [] },
    warnings: { type: [String], default: undefined },
  },
  { _id: false },
);

const WorkflowReleaseMongooseSchema = new Schema<IWorkflowRelease>(
  {
    releaseId: { type: Schema.Types.ObjectId, required: true, unique: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true },
    version: { type: Number, required: true, min: 1 },
    contentHash: {
      type: String,
      required: true,
      match: /^[a-f\d]{64}$/i,
    },
    compatibilitySchemaVersion: {
      type: Number,
      required: true,
      enum: [RELEASE_COMPATIBILITY_SCHEMA_VERSION],
      default: RELEASE_COMPATIBILITY_SCHEMA_VERSION,
    },
    createdAt: { type: Date, required: true },
    authorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    validation: { type: ReleaseValidationMongooseSchema, required: true },
    snapshot: { type: Schema.Types.Mixed, required: true },
    // US-J10-E06 (additif, optionnel) :
    origin: { type: String, enum: SNAPSHOT_ORIGIN_VALUES, required: false },
    label: { type: String, required: false },
    hiddenFromHistory: { type: Boolean, required: false },
    isActivePublished: { type: Boolean, required: false },
    referencedByActiveRun: { type: Boolean, required: false },
  },
  {
    timestamps: false,
    collection: 'workflow_releases',
  },
);

WorkflowReleaseMongooseSchema.index({ workflowId: 1, version: 1 }, { unique: true, name: 'uq_workflow_releases_workflow_version' });
WorkflowReleaseMongooseSchema.index({ workflowId: 1, createdAt: -1 }, { name: 'idx_workflow_releases_workflow_created' });

export function toReleaseContract(
  doc: Pick<
    IWorkflowRelease,
    | 'releaseId'
    | 'workflowId'
    | 'version'
    | 'contentHash'
    | 'compatibilitySchemaVersion'
    | 'createdAt'
    | 'authorUserId'
    | 'validation'
    | 'snapshot'
    | 'origin'
    | 'label'
    | 'hiddenFromHistory'
    | 'isActivePublished'
    | 'referencedByActiveRun'
  >,
): WorkflowReleaseContract {
  return {
    releaseId: doc.releaseId.toHexString(),
    workflowId: doc.workflowId.toHexString(),
    version: doc.version,
    contentHash: doc.contentHash,
    compatibilitySchemaVersion: doc.compatibilitySchemaVersion as typeof RELEASE_COMPATIBILITY_SCHEMA_VERSION,
    createdAt: doc.createdAt.toISOString(),
    authorUserId: doc.authorUserId.toHexString(),
    validation: doc.validation,
    // Mongo ne conserve pas les objets vides imbriqués d'un Mixed : le snapshot
    // est re-parsé par le contrat (defaults zod ré-appliqués, ex. `config: {}`)
    // pour que le contentHash re-vérifié à la persistance reste identique.
    snapshot: ReleaseSnapshotSchema.parse(doc.snapshot),
    // US-J10-E06 (additif) : métadonnées de snapshot unifié.
    ...(doc.origin !== undefined ? { origin: doc.origin } : {}),
    ...(doc.label !== undefined ? { label: doc.label } : {}),
    ...(doc.hiddenFromHistory !== undefined ? { hiddenFromHistory: doc.hiddenFromHistory } : {}),
    ...(doc.isActivePublished !== undefined ? { isActivePublished: doc.isActivePublished } : {}),
    ...(doc.referencedByActiveRun !== undefined ? { referencedByActiveRun: doc.referencedByActiveRun } : {}),
  };
}

interface WorkflowReleaseModelStatic extends mongoose.Model<IWorkflowRelease> {
  fromContract(release: WorkflowReleaseContract): IWorkflowRelease;
}

/** Re-vérifie le contrat (hash inclus) à la persistance : toute mutation du snapshot sans nouveau hash échoue ici. */
WorkflowReleaseMongooseSchema.pre('save', function preValidateReleaseContract() {
  WorkflowReleaseSchema.parse(toReleaseContract(this.toObject() as unknown as IWorkflowRelease));
});

WorkflowReleaseMongooseSchema.statics.fromContract = function fromContract(release: WorkflowReleaseContract) {
  const parsed = WorkflowReleaseSchema.parse(release);
  return new this({
    releaseId: new mongoose.Types.ObjectId(parsed.releaseId),
    workflowId: new mongoose.Types.ObjectId(parsed.workflowId),
    version: parsed.version,
    contentHash: parsed.contentHash,
    compatibilitySchemaVersion: parsed.compatibilitySchemaVersion,
    createdAt: new Date(parsed.createdAt),
    authorUserId: new mongoose.Types.ObjectId(parsed.authorUserId),
    validation: parsed.validation,
    snapshot: parsed.snapshot,
    // US-J10-E06 (additif) :
    ...(parsed.origin !== undefined ? { origin: parsed.origin } : {}),
    ...(parsed.label !== undefined ? { label: parsed.label } : {}),
    ...(parsed.hiddenFromHistory !== undefined ? { hiddenFromHistory: parsed.hiddenFromHistory } : {}),
    ...(parsed.isActivePublished !== undefined ? { isActivePublished: parsed.isActivePublished } : {}),
    ...(parsed.referencedByActiveRun !== undefined ? { referencedByActiveRun: parsed.referencedByActiveRun } : {}),
  });
};

WorkflowReleaseMongooseSchema.methods.toContract = function toContract(): WorkflowReleaseContract {
  return toReleaseContract(this.toObject() as unknown as IWorkflowRelease);
};

export const WorkflowRelease = mongoose.model<IWorkflowRelease, WorkflowReleaseModelStatic>(
  'WorkflowRelease',
  WorkflowReleaseMongooseSchema,
);
