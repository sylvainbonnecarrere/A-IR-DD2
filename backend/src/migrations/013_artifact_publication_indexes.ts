import mongoose from 'mongoose';
import { ArtifactPublication } from '../models/ArtifactPublication.model';
import { logger } from '../services/logger';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/aitest';

export async function ensureArtifactPublicationIndexes(): Promise<{ collection: string; indexes: number }> {
  await ArtifactPublication.syncIndexes();
  const indexes = await ArtifactPublication.listIndexes();
  const summary = { collection: ArtifactPublication.collection.name, indexes: indexes.length };
  logger.info('[Migration 013] index synchronisés', summary);
  return summary;
}

async function runUp(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
  await mongoose.connect(mongoUri);
  try {
    await ensureArtifactPublicationIndexes();
    logger.info('[Migration 013] persistance ArtifactPublication prête (idempotent)');
  } finally {
    await mongoose.connection.close();
  }
}

const direction = process.argv[2] || 'up';
const isDirectCliInvocation = /(^|[\\/])013_artifact_publication_indexes\.(ts|js)$/.test(process.argv[1] ?? '');

if (isDirectCliInvocation) {
  if (direction !== 'up') {
    logger.error(`[Migration 013] Direction non supportée: ${direction}. Seule la migration up est autorisée.`);
    process.exit(1);
  }
  runUp().catch((error) => {
    logger.error('[Migration 013] ERREUR:', error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
