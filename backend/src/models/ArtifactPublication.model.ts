import mongoose, { Document, Schema } from 'mongoose';

export interface IArtifactPublication extends Document {
  ownerUserId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  runId: mongoose.Types.ObjectId;
  sourceRunPath: string;
  path: string;
  sha256: string;
  mimeType: string;
  kind: string;
  size: number;
  destination: 'catalog';
  publishedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ArtifactPublicationSchema = new Schema<IArtifactPublication>(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true },
    runId: { type: Schema.Types.ObjectId, ref: 'WorkflowRun', required: true },
    sourceRunPath: { type: String, required: true, trim: true, maxlength: 1024 },
    path: { type: String, required: true, trim: true, maxlength: 1024 },
    sha256: { type: String, required: true, match: /^[a-f\d]{64}$/i },
    mimeType: { type: String, required: true, trim: true, maxlength: 160 },
    kind: { type: String, required: true, trim: true, maxlength: 80 },
    size: { type: Number, required: true, min: 0 },
    destination: { type: String, enum: ['catalog'], required: true },
    publishedAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'artifact_publications' },
);

ArtifactPublicationSchema.index(
  { ownerUserId: 1, workflowId: 1, sha256: 1 },
  { unique: true, name: 'uq_artifact_publication_owner_workflow_hash' },
);
ArtifactPublicationSchema.index(
  { ownerUserId: 1, workflowId: 1, path: 1 },
  { unique: true, name: 'uq_artifact_publication_owner_workflow_path' },
);
ArtifactPublicationSchema.index(
  { ownerUserId: 1, workflowId: 1, publishedAt: -1 },
  { name: 'idx_artifact_publication_owner_workflow_published' },
);

export const ArtifactPublication = mongoose.model<IArtifactPublication>('ArtifactPublication', ArtifactPublicationSchema);
