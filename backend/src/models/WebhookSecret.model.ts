import mongoose, { Document, Schema } from 'mongoose';

export interface IWebhookSecret extends Document {
  secretId: mongoose.Types.ObjectId;
  ownerUserId: mongoose.Types.ObjectId;
  secretRef: string;
  encryptedValue?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WebhookSecretSchema = new Schema<IWebhookSecret>(
  {
    secretId: { type: Schema.Types.ObjectId, required: true, unique: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    secretRef: { type: String, required: true, unique: true, trim: true, maxlength: 200 },
    encryptedValue: { type: String, required: true, select: false },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'webhook_secrets',
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.encryptedValue;
        return ret;
      },
    },
  },
);

WebhookSecretSchema.index({ ownerUserId: 1, secretRef: 1 }, { unique: true, name: 'uq_webhook_secrets_owner_ref' });

export const WebhookSecret = mongoose.model<IWebhookSecret>('WebhookSecret', WebhookSecretSchema);
