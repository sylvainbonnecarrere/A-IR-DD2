import { randomBytes } from 'crypto';

import mongoose, { type ClientSession } from 'mongoose';

import { WebhookSecret } from '../../models/WebhookSecret.model';
import { decrypt, encrypt, isEncrypted } from '../../utils/encryption';

export interface PreparedWebhookSecret {
  secretId: string;
  ownerUserId: string;
  secretRef: string;
  encryptedValue: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookSecretVaultPort {
  prepare(ownerUserId: string, now?: Date): PreparedWebhookSecret;
  save(prepared: PreparedWebhookSecret, session?: ClientSession | null): Promise<void>;
  resolve(secretRef: string, ownerUserId: string): Promise<string | null>;
}

export class WebhookVaultUnavailableError extends Error {
  constructor() {
    super('Webhook vault unavailable');
    this.name = 'WebhookVaultUnavailableError';
  }
}

export class WebhookSecretVault implements WebhookSecretVaultPort {
  prepare(ownerUserId: string, now: Date = new Date()): PreparedWebhookSecret {
    if (!mongoose.Types.ObjectId.isValid(ownerUserId)) {
      throw new Error('Invalid webhook vault owner');
    }
    const secretId = new mongoose.Types.ObjectId();
    const secretRef = `vault://j10/webhooks/${secretId.toHexString()}`;
    let encryptedValue: string;
    try {
      encryptedValue = encrypt(randomBytes(32).toString('base64url'), ownerUserId);
    } catch {
      throw new WebhookVaultUnavailableError();
    }
    return {
      secretId: secretId.toHexString(),
      ownerUserId,
      secretRef,
      encryptedValue,
      createdAt: now,
      updatedAt: now,
    };
  }

  async save(prepared: PreparedWebhookSecret, session?: ClientSession | null): Promise<void> {
    try {
      await WebhookSecret.create(
        [
          {
            secretId: new mongoose.Types.ObjectId(prepared.secretId),
            ownerUserId: new mongoose.Types.ObjectId(prepared.ownerUserId),
            secretRef: prepared.secretRef,
            encryptedValue: prepared.encryptedValue,
            createdAt: prepared.createdAt,
            updatedAt: prepared.updatedAt,
          },
        ],
        session ? { session } : {},
      );
    } catch {
      throw new WebhookVaultUnavailableError();
    }
  }

  async resolve(secretRef: string, ownerUserId: string): Promise<string | null> {
    if (!/^vault:\/\/j10\/webhooks\/[a-f\d]{24}$/i.test(secretRef) || !mongoose.Types.ObjectId.isValid(ownerUserId)) {
      return null;
    }
    const document = await WebhookSecret.findOne({
      secretRef,
      ownerUserId: new mongoose.Types.ObjectId(ownerUserId),
    }).select('+encryptedValue');
    if (!document?.encryptedValue || !isEncrypted(document.encryptedValue)) {
      return null;
    }
    try {
      return decrypt(document.encryptedValue, ownerUserId);
    } catch {
      return null;
    }
  }
}

export const webhookSecretVault = new WebhookSecretVault();
