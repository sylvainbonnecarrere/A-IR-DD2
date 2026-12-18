import { ensureJ10WebhookSecretIndexes } from '../migrations/014_j10_webhook_secrets';
import { WebhookSecret } from '../models/WebhookSecret.model';

describe('Migration 014 — index des secrets webhook J10', () => {
  it('crée de façon idempotente les index uniques sans migrer de données', async () => {
    const first = await ensureJ10WebhookSecretIndexes();
    const second = await ensureJ10WebhookSecretIndexes();
    const indexes = await WebhookSecret.listIndexes();

    expect(first).toEqual(second);
    expect(first.collection).toBe('webhook_secrets');
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'uq_webhook_secrets_owner_ref', unique: true }),
        expect.objectContaining({ key: { secretId: 1 }, unique: true }),
        expect.objectContaining({ key: { secretRef: 1 }, unique: true }),
      ]),
    );
    expect(await WebhookSecret.countDocuments()).toBe(0);
  });
});
