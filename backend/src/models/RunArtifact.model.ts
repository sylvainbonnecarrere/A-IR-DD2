import mongoose, { Document, Schema } from 'mongoose';
import { z } from 'zod';

/**
 * Modèle Mongoose `RunArtifact` (US-J10-04, Phase 2) — métadonnées des artefacts
 * écrits dans le `RunWorkspace` isolé d'un run (`<storageRoot>/runs/<runId>/`).
 *
 * - `relativePath` est TOUJOURS relatif à la racine du run (jamais de chemin
 *   absolu stocké ni renvoyé au front — uniquement des références d'artefact) ;
 * - index unique `(runId, relativePath)` : un artefact = un chemin par run ;
 * - `sha256` + `sizeBytes` : vérification d'intégrité à la lecture ;
 * - rétention (décision 2026-12-08) : PAS de TTL ici — les artefacts sont
 *   supprimés AVEC le run (cascade `RunWorkspace.deleteRun`) ; les events de
 *   run gardent leur TTL 30 j (`WorkflowRunEvent`).
 *
 * Le contrat Zod est défini ici (couche models) car `domain/` est en lecture
 * seule sur US-J10-04 ; il est re-parsé à chaque sauvegarde (`pre('save')`).
 */

export const RunArtifactSchema = z.object({
  artifactId: z.string().trim().min(1).max(160),
  runId: z.string().regex(/^[a-f\d]{24}$/i),
  relativePath: z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .refine((value) => !value.includes('\0') && !value.split('/').includes('..'), 'relativePath must be relative and escape-free'),
  sizeBytes: z.number().int().min(0),
  sha256: z.string().regex(/^[a-f\d]{64}$/i),
  contentType: z.string().trim().min(1).max(160),
  createdAt: z.string().datetime(),
});

export type RunArtifactContract = z.infer<typeof RunArtifactSchema>;

export interface IRunArtifact extends Document {
  artifactId: string;
  runId: mongoose.Types.ObjectId;
  relativePath: string;
  sizeBytes: number;
  sha256: string;
  contentType: string;
  createdAt: Date;
}

const RunArtifactMongooseSchema = new Schema<IRunArtifact>(
  {
    artifactId: { type: String, required: true, trim: true, maxlength: 160, unique: true },
    runId: { type: Schema.Types.ObjectId, ref: 'WorkflowRun', required: true },
    relativePath: { type: String, required: true, trim: true, maxlength: 1024 },
    sizeBytes: { type: Number, required: true, min: 0 },
    sha256: { type: String, required: true, match: /^[a-f\d]{64}$/i },
    contentType: { type: String, required: true, trim: true, maxlength: 160 },
    createdAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'run_artifacts',
  },
);

RunArtifactMongooseSchema.index({ runId: 1, relativePath: 1 }, { unique: true, name: 'uq_run_artifacts_run_path' });
RunArtifactMongooseSchema.index({ runId: 1, createdAt: -1 }, { name: 'idx_run_artifacts_run_created' });

export function toArtifactContract(
  doc: Pick<IRunArtifact, 'artifactId' | 'runId' | 'relativePath' | 'sizeBytes' | 'sha256' | 'contentType' | 'createdAt'>,
): RunArtifactContract {
  return {
    artifactId: doc.artifactId,
    runId: doc.runId.toHexString(),
    relativePath: doc.relativePath,
    sizeBytes: doc.sizeBytes,
    sha256: doc.sha256,
    contentType: doc.contentType,
    createdAt: doc.createdAt.toISOString(),
  };
}

interface RunArtifactModelStatic extends mongoose.Model<IRunArtifact> {
  fromContract(artifact: RunArtifactContract): IRunArtifact;
}

RunArtifactMongooseSchema.pre('save', function preValidateRunArtifactContract() {
  RunArtifactSchema.parse(toArtifactContract(this.toObject() as unknown as IRunArtifact));
});

RunArtifactMongooseSchema.statics.fromContract = function fromContract(artifact: RunArtifactContract) {
  const parsed = RunArtifactSchema.parse(artifact);
  return new this({
    artifactId: parsed.artifactId,
    runId: new mongoose.Types.ObjectId(parsed.runId),
    relativePath: parsed.relativePath,
    sizeBytes: parsed.sizeBytes,
    sha256: parsed.sha256,
    contentType: parsed.contentType,
    createdAt: new Date(parsed.createdAt),
  });
};

RunArtifactMongooseSchema.methods.toContract = function toContract(): RunArtifactContract {
  return toArtifactContract(this.toObject() as unknown as IRunArtifact);
};

export const RunArtifact = mongoose.model<IRunArtifact, RunArtifactModelStatic>('RunArtifact', RunArtifactMongooseSchema);
