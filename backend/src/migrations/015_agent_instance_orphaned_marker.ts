/**
 * @file 015_agent_instance_orphaned_marker.ts
 * @description US-J10-27 (insight-30 A4) — marquage ADDITIF et IDEMPOTENT des
 * `agent_instances` orphelines : les documents legacy dont `prototypeId` est
 * absent ou invalide (créés avant US-J10-26, où `prototypeId` était optionnel
 * côté route) reçoivent `snapshotStatus: 'orphaned'`.
 *
 * Garanties :
 *   - additif : un seul `$set` sur un champ nouveau, aucune suppression,
 *     aucune donnée inventée (on ne fabrique pas de prototypeId) ;
 *   - idempotent : un document déjà marqué n'est pas réécrit — rejouer la
 *     migration ne change aucun document ;
 *   - validate-first, standalone-safe : lecture des candidats puis écriture
 *     document par document, SANS transaction (pas de replica set requis) ;
 *   - le champ `snapshotStatus` existe dans le schéma Mongoose
 *     `AgentInstance` (incident 2026-12-07 : tout champ migré DOIT exister
 *     dans le schéma, test round-trip Mongo obligatoire).
 *
 * Conséquence contractuelle : depuis US-J10-26, une instance sans prototypeId
 * valide produit une issue de snapshot BLOQUANTE (422 RUN_GRAPH_INVALID /
 * RELEASE_GRAPH_INVALID). Le marquage rend ces instances explicites côté UI
 * (nœud canvas cassé + CTA de rattachement) au lieu d'un échec opaque.
 * `prototypeId` reste OPTIONNEL en base : la migration marque les docs orphelins
 * au lieu d'y ajouter une référence — la garantie « requis » est portée par la
 * validation zod de la route (US-J10-26), pas par un required Mongoose qui
 * casserait la lecture des docs legacy.
 */
import mongoose from 'mongoose';
import { logger } from '../services/logger';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/aitest';

/**
 * Filtre raw Mongo : `prototypeId` absent, null ou d'un type BSON autre que
 * ObjectId (invalide). `$not` matche aussi les documents où le champ est absent.
 */
const ORPHANED_PROTOTYPE_FILTER: Record<string, unknown> = {
  prototypeId: { $not: { $type: 'objectId' } },
};

export interface OrphanedAgentInstancesSummary {
  collectionFound: boolean;
  candidates: number;
  marked: number;
  alreadyMarked: number;
}

/**
 * Marque `snapshotStatus: 'orphaned'` sur les instances sans prototypeId valide.
 * Rejouable : les documents déjà marqués sont comptés (`alreadyMarked`) mais
 * jamais réécrits.
 */
export async function markOrphanedAgentInstances(db: mongoose.mongo.Db): Promise<OrphanedAgentInstancesSummary> {
  const summary: OrphanedAgentInstancesSummary = {
    collectionFound: false,
    candidates: 0,
    marked: 0,
    alreadyMarked: 0,
  };

  const collections = await db.listCollections({ name: 'agent_instances' }).toArray();
  if (collections.length === 0) {
    return summary;
  }
  summary.collectionFound = true;

  const collection = db.collection('agent_instances');
  const candidates = await collection.find(ORPHANED_PROTOTYPE_FILTER).project({ _id: 1, snapshotStatus: 1 }).toArray();

  summary.candidates = candidates.length;
  for (const doc of candidates) {
    if (doc.snapshotStatus === 'orphaned') {
      summary.alreadyMarked += 1;
      continue;
    }
    await collection.updateOne({ _id: doc._id }, { $set: { snapshotStatus: 'orphaned' } });
    summary.marked += 1;
    logger.info('[Migration 015] instance orpheline marquée', { docId: doc._id.toString() });
  }

  return summary;
}

async function runUp(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
  await mongoose.connect(mongoUri);

  try {
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('MongoDB database handle unavailable');
    }

    const summary = await markOrphanedAgentInstances(db);
    logger.info('[Migration 015] marquage des instances orphelines terminé', summary);
  } finally {
    await mongoose.connection.close();
  }
}

const direction = process.argv[2] || 'up';
const isDirectCliInvocation = /(^|[\\/])015_agent_instance_orphaned_marker\.(ts|js)$/.test(process.argv[1] ?? '');

if (isDirectCliInvocation) {
  if (direction !== 'up') {
    logger.error(`[Migration 015] Direction non supportée: ${direction}. Seule la migration 'up' est autorisée.`);
    process.exit(1);
  }

  runUp().catch((err) => {
    logger.error('[Migration 015] ERREUR:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
