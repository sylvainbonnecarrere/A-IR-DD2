/**
 * @file 011_workflow_v2_edges_draft.ts
 * @description US-J10-15 — migration IDEMPOTENTE : index des arêtes V2 par nœud
 * (workflow_edges: sourceNodeId/targetNodeId + unicité partielle) et validation
 * des arêtes existantes (chaque extrémité doit résoudre vers un nœud V2 existant ;
 * les arêtes orphelines sont supprimées et comptées). Aucun secret touché.
 *
 * Idempotent : `syncIndexes()` ne recrée pas les index identiques, et la
 * validation ne supprime que les arêtes invalides (aucun effet au second passage).
 *
 * Lancement : `npm run migrate:j10-graph-v2` (backend).
 */
import mongoose from 'mongoose';
import { logger } from '../services/logger';
import { WorkflowEdge } from '../models/WorkflowEdge.model';
import { WorkflowNodeV2 } from '../models/WorkflowNodeV2.model';
import { Workflow } from '../models/Workflow.model';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/aitest';

export interface WorkflowV2EdgesMigrationSummary {
  indexesSynced: string[];
  edgesScanned: number;
  edgesValid: number;
  edgesRemoved: number;
  removedEdgeIds: string[];
}

/**
 * Résout l'extrémité d'une arête vers un nœud V2 existant :
 * - `sourceNodeId`/`targetNodeId` (arête V2 canonique) → nœud avec cet `_id` ;
 * - repli legacy `sourceInstanceId`/`targetInstanceId` (migration 008) → nœud
 *   dont `instanceId` correspond.
 */
async function resolveEdgeEndpointNode(
  edge: { sourceNodeId?: unknown; targetNodeId?: unknown; sourceInstanceId?: unknown; targetInstanceId?: unknown },
  endpoint: 'source' | 'target',
): Promise<mongoose.Types.ObjectId | null> {
  const nodeId = endpoint === 'source' ? edge.sourceNodeId : edge.targetNodeId;
  if (nodeId != null) {
    const node = await WorkflowNodeV2.findById(nodeId as mongoose.Types.ObjectId)
      .select('_id')
      .lean();
    return node ? node._id : null;
  }
  const instanceId = endpoint === 'source' ? edge.sourceInstanceId : edge.targetInstanceId;
  if (instanceId != null) {
    const node = await WorkflowNodeV2.findOne({ instanceId: instanceId as mongoose.Types.ObjectId })
      .select('_id')
      .lean();
    return node ? node._id : null;
  }
  return null;
}

export async function validateExistingWorkflowEdges(): Promise<Omit<WorkflowV2EdgesMigrationSummary, 'indexesSynced'>> {
  const summary: Omit<WorkflowV2EdgesMigrationSummary, 'indexesSynced'> = {
    edgesScanned: 0,
    edgesValid: 0,
    edgesRemoved: 0,
    removedEdgeIds: [],
  };

  const edges = await WorkflowEdge.find({}).lean();
  summary.edgesScanned = edges.length;

  for (const edge of edges) {
    const sourceNode = await resolveEdgeEndpointNode(edge, 'source');
    const targetNode = await resolveEdgeEndpointNode(edge, 'target');
    if (sourceNode && targetNode) {
      summary.edgesValid += 1;
      continue;
    }

    await WorkflowEdge.deleteOne({ _id: edge._id });
    summary.edgesRemoved += 1;
    summary.removedEdgeIds.push(String(edge._id));
    logger.warn('[Migration 011] arête orpheline supprimée (extrémité sans nœud V2)', {
      edgeId: String(edge._id),
      workflowId: String(edge.workflowId),
      sourceResolved: Boolean(sourceNode),
      targetResolved: Boolean(targetNode),
    });
  }

  return summary;
}

export async function runWorkflowV2EdgesMigration(): Promise<WorkflowV2EdgesMigrationSummary> {
  // Index idempotents (syncIndexes ne recrée pas les index identiques).
  await WorkflowEdge.syncIndexes();
  await WorkflowNodeV2.syncIndexes();
  await Workflow.syncIndexes();
  const edgeIndexes = await WorkflowEdge.listIndexes();
  const indexesSynced = edgeIndexes.map((index) => index.name ?? JSON.stringify(index.key));

  const validation = await validateExistingWorkflowEdges();

  return { indexesSynced, ...validation };
}

async function runUp(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
  await mongoose.connect(mongoUri);
  try {
    const summary = await runWorkflowV2EdgesMigration();
    logger.info('[Migration 011] arêtes V2 + brouillon prêts (idempotent)', {
      indexes: summary.indexesSynced.length,
      edgesScanned: summary.edgesScanned,
      edgesValid: summary.edgesValid,
      edgesRemoved: summary.edgesRemoved,
    });
  } finally {
    await mongoose.connection.close();
  }
}

const direction = process.argv[2] || 'up';
const isDirectCliInvocation = /(^|[\\/])011_workflow_v2_edges_draft\.(ts|js)$/.test(process.argv[1] ?? '');

if (isDirectCliInvocation) {
  if (direction !== 'up') {
    logger.error(`[Migration 011] Direction non supportée: ${direction}. Seule la migration 'up' est autorisée.`);
    process.exit(1);
  }
  runUp().catch((err) => {
    logger.error('[Migration 011] ERREUR:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
