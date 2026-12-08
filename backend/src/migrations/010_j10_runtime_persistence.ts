/**
 * @file 010_j10_runtime_persistence.ts
 * @description US-J10-03 (J10-RUNTIME, Phase 2) — migration IDEMPOTENTE de
 * persistance : création des collections + index du runtime workflow
 * (releases, déploiements, runs, events, queue durable, traces agent).
 *
 * Idempotent : `syncIndexes()` + `createIndex` attrapant l'erreur 85
 * (index déjà existant avec mêmes options) — rejouer le script n'a aucun
 * effet de bord. Aucune donnée n'est modifiée ni supprimée.
 *
 * Index créés :
 * - `workflow_releases` : unique `(workflowId, version)` ;
 * - `workflow_deployments` : unique `workflowId` ;
 * - `workflow_runs` : unique `(workflowId, idempotencyKey)` (idempotence
 *   webhook/CRON, ARC-1 #5/#6), index de queue `(status, queuedAt)` ;
 * - `workflow_run_events` : unique `(runId, seq)` + **TTL 30 j** sur
 *   `occurredAt` (rétention adoptée 2026-12-08) ;
 * - `workflow_queue_jobs` : unique `idempotencyKey` (enqueue idempotent) +
 *   index de claim `(status, lockedUntil, createdAt)` (leases, reprise crash) ;
 * - `agent_turn_traces` : unique `(runId, seq)` (journal rejouable).
 *
 * Lancement : `npm run migrate:j10-runtime` (backend).
 */
import mongoose from 'mongoose';
import { logger } from '../services/logger';
import { WorkflowRelease } from '../models/WorkflowRelease.model';
import { WorkflowDeployment } from '../models/WorkflowDeployment.model';
import { WorkflowRun } from '../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../models/AgentTurnTrace.model';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/aitest';

export const J10_RUNTIME_MODELS = [
  WorkflowRelease,
  WorkflowDeployment,
  WorkflowRun,
  WorkflowRunEvent,
  WorkflowQueueJob,
  AgentTurnTrace,
] as const;

export interface J10RuntimeMigrationSummary {
  model: string;
  collection: string;
  indexes: number;
}

/** Crée les index de chaque modèle (idempotent — `syncIndexes` ne recrée pas les index existants identiques). */
export async function ensureJ10RuntimeIndexes(): Promise<J10RuntimeMigrationSummary[]> {
  const summaries: J10RuntimeMigrationSummary[] = [];
  for (const model of J10_RUNTIME_MODELS) {
    await model.syncIndexes();
    const indexes = await model.listIndexes();
    summaries.push({ model: model.modelName, collection: model.collection.name, indexes: indexes.length });
    logger.info('[Migration 010] index synchronisés', {
      model: model.modelName,
      collection: model.collection.name,
      indexes: indexes.length,
    });
  }
  return summaries;
}

async function runUp(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
  await mongoose.connect(mongoUri);
  try {
    const summaries = await ensureJ10RuntimeIndexes();
    logger.info('[Migration 010] persistance J10-RUNTIME prête (idempotent)', { collections: summaries.length });
  } finally {
    await mongoose.connection.close();
  }
}

const direction = process.argv[2] || 'up';
const isDirectCliInvocation = /(^|[\\/])010_j10_runtime_persistence\.(ts|js)$/.test(process.argv[1] ?? '');

if (isDirectCliInvocation) {
  if (direction !== 'up') {
    logger.error(`[Migration 010] Direction non supportée: ${direction}. Seule la migration 'up' est autorisée.`);
    process.exit(1);
  }
  runUp().catch((err) => {
    logger.error('[Migration 010] ERREUR:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
