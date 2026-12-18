import mongoose from 'mongoose';
import { WebhookSecret } from '../models/WebhookSecret.model';
import { logger } from '../services/logger';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/aitest';

export async function ensureJ10WebhookSecretIndexes(): Promise<{ collection: string; indexes: number }> {
  await WebhookSecret.syncIndexes();
  const indexes = await WebhookSecret.listIndexes();
  const summary = { collection: WebhookSecret.collection.name, indexes: indexes.length };
  logger.info('[Migration 014] index synchronisés', summary);
  return summary;
}

async function runUp(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
  await mongoose.connect(mongoUri);
  try {
    await ensureJ10WebhookSecretIndexes();
    logger.info('[Migration 014] persistance des secrets webhook J10 prête (idempotent)');
  } finally {
    await mongoose.connection.close();
  }
}

const direction = process.argv[2] || 'up';
const isDirectCliInvocation = /(^|[\\/])014_j10_webhook_secrets\.(ts|js)$/.test(process.argv[1] ?? '');

if (isDirectCliInvocation) {
  if (direction !== 'up') {
    logger.error(`[Migration 014] Direction non supportée: ${direction}. Seule la migration up est autorisée.`);
    process.exit(1);
  }
  runUp().catch((error) => {
    logger.error('[Migration 014] ERREUR:', error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
