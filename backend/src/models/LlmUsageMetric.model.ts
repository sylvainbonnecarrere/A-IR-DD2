/**
 * @file LlmUsageMetric.model.ts
 * @description Métriques d'usage du proxy LLM (J8-SEC / US-SEC-09) : **compteurs
 * et métadonnées UNIQUEMENT** (userId, provider, model, tokensIn/tokensOut/
 * totalTokens, agentInstanceId?, runId?, createdAt).
 *
 * RGPD : JAMAIS de contenu de prompt/complétion (champ interdit, schéma strict).
 * Aucun champ `cost` : le coût est calculé côté métrique Bos à partir de
 * `usage` + grille tarifaire (insight-09 §4).
 */
import mongoose, { Document, Schema } from 'mongoose';

// `Omit<Document, 'model'>` : le champ métier `model` (nom du modèle LLM)
// entre en conflit avec la propriété `model` de mongoose.Document.
export interface ILlmUsageMetric extends Omit<Document, 'model'> {
  userId: mongoose.Types.ObjectId;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  agentInstanceId?: mongoose.Types.ObjectId;
  runId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const LlmUsageMetricSchema = new Schema<ILlmUsageMetric>(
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
      maxlength: 64,
    },
    model: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 128,
    },
    tokensIn: {
      type: Number,
      required: true,
      min: 0,
    },
    tokensOut: {
      type: Number,
      required: true,
      min: 0,
    },
    totalTokens: {
      type: Number,
      required: true,
      min: 0,
    },
    agentInstanceId: {
      type: Schema.Types.ObjectId,
      ref: 'AgentInstance',
      required: false,
      default: undefined,
    },
    runId: {
      type: String,
      required: false,
      trim: true,
      maxlength: 120,
      default: undefined,
    },
  },
  {
    timestamps: true,
    collection: 'llm_usage_metrics',
  },
);

LlmUsageMetricSchema.index({ userId: 1, createdAt: -1 }, { name: 'idx_llm_usage_metric_user_created_at' });
LlmUsageMetricSchema.index({ provider: 1, createdAt: -1 }, { name: 'idx_llm_usage_metric_provider_created_at' });

export const LlmUsageMetric = mongoose.model<ILlmUsageMetric>('LlmUsageMetric', LlmUsageMetricSchema);
