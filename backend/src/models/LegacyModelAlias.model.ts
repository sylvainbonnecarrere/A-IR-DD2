/**
 * @file LegacyModelAlias.model.ts
 * @description Table `legacyAliases` (J9-LLM / US-J9-02) : migration des anciens
 * ids de modèles vers l'id canonique courant (ex. `gpt-4o` -> `gpt-5`).
 * Mongo = seule source persistante (aucune Map d'état) ; l'alias est unique,
 * normalisé en minuscules. Aucun secret n'est jamais stocké ici.
 */
import mongoose, { Document, Schema } from 'mongoose';

export type LegacyAliasSource = 'seed' | 'migration' | 'manual';

export interface ILegacyModelAlias extends Document {
  alias: string;
  targetModelId: string;
  providerId?: string;
  source: LegacyAliasSource;
  reason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const LegacyModelAliasSchema = new Schema<ILegacyModelAlias>(
  {
    alias: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 1,
    },
    targetModelId: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },
    providerId: {
      type: String,
      required: false,
      trim: true,
      lowercase: true,
      default: undefined,
    },
    source: {
      type: String,
      enum: ['seed', 'migration', 'manual'],
      default: 'manual',
    },
    reason: {
      type: String,
      required: false,
      trim: true,
      default: undefined,
    },
  },
  {
    timestamps: true,
    collection: 'legacy_model_aliases',
  },
);

LegacyModelAliasSchema.index({ alias: 1 }, { unique: true, name: 'idx_legacy_model_aliases_alias_unique' });
LegacyModelAliasSchema.index({ targetModelId: 1 }, { name: 'idx_legacy_model_aliases_target' });

export const LegacyModelAlias = mongoose.model<ILegacyModelAlias>('LegacyModelAlias', LegacyModelAliasSchema);
