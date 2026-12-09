/**
 * @file 012_j10_triggers_persistence.ts
 * @description US-J10-08 (J10-RUNTIME, Phase 5 — Tim) — migration IDEMPOTENTE de
 * persistance : collection + index du scheduler de triggers (`workflow_triggers`).
 *
 * Index créés :
 * - `workflow_triggers` : unique `(workflowId, triggerKey)` (un état par trigger
 *   et workflow) ; `(kind, nextRunAt)` pour le claim atomique des CRON dus
 *   (`findOneAndUpdate({ nextRunAt: { $lte: now } })`) ; `(triggerKey, kind)`
 *   pour la résolution des webhooks entrants.
 *
 * Aucune donnée n'est modifiée ni supprimée. Lancement :
 * `npm run migrate:j10-triggers` (backend).
 */
import mongoose from 'mongoose';
import { logger } from '../services/logger';
import { WorkflowTrigger } from '../models/WorkflowTrigger.model';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/aitest';

export async function ensureJ10TriggersIndexes(): Promise<{ collection: string; indexes: number }> {
  await WorkflowTrigger.syncIndexes();
  const indexes = await WorkflowTrigger.listIndexes();
  const summary = { collection: WorkflowTrigger.collection.name, indexes: indexes.length };
  logger.info('[Migration 012] index synchronisés', summary);
  return summary;
}

async function runUp(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
  await mongoose.connect(mongoUri);
  try {
    await ensureJ10TriggersIndexes();
    logger.info('[Migration 012] persistance triggers J10 prête (idempotent)');
  } finally {
    await mongoose.connection.close();
  }
}

const direction = process.argv[2] || 'up';
const isDirectCliInvocation = /(^|[\\/])012_j10_triggers_persistence\.(ts|js)$/.test(process.argv[1] ?? '');

if (isDirectCliInvocation) {
  if (direction !== 'up') {
    logger.error(`[Migration 012] Direction non supportée: ${direction}. Seule la migration 'up' est autorisée.`);
    process.exit(1);
  }
  runUp().catch((err) => {
    logger.error('[Migration 012] ERREUR:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
