/**
 * @file CredentialAccessAudit.model.ts
 * @description Audit des accès aux credentials LLM (J8-SEC / US-SEC-02).
 * Métadonnées UNIQUEMENT (userId, provider, at, tokens) : la valeur de la
 * clé n'est JAMAIS persistée ici (contrat `CredentialAccessAuditEntrySchema`).
 */
import mongoose, { Document, Schema } from 'mongoose';

export interface ICredentialAccessAudit extends Document {
  userId: mongoose.Types.ObjectId;
  provider: string;
  at: Date;
  tokens?: number;
  createdAt: Date;
  updatedAt: Date;
}

const CredentialAccessAuditSchema = new Schema<ICredentialAccessAudit>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    provider: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },
    at: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    tokens: {
      type: Number,
      required: false,
      min: 0,
      default: undefined,
    },
  },
  {
    timestamps: true,
    collection: 'credential_access_audit',
  },
);

CredentialAccessAuditSchema.index({ userId: 1, provider: 1, at: -1 }, { name: 'idx_credential_access_audit_user_provider_at' });
CredentialAccessAuditSchema.index({ at: -1 }, { name: 'idx_credential_access_audit_at' });

export const CredentialAccessAudit = mongoose.model<ICredentialAccessAudit>('CredentialAccessAudit', CredentialAccessAuditSchema);
