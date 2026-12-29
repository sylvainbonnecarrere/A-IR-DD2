import mongoose from 'mongoose';

import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { WorkflowEdge } from '../../models/WorkflowEdge.model';
import { AgentInstance } from '../../models/AgentInstance.model';
import { AgentPrototype } from '../../models/AgentPrototype.model';
import { WorkflowRelease, toReleaseContract } from '../../models/WorkflowRelease.model';
import {
  buildWorkflowRelease,
  type ReleaseSnapshot,
  type WorkflowRelease as WorkflowReleaseContract,
} from '../../domain/workflow/workflowRelease.contract';
import { buildReleaseSnapshotFromGraph } from './releaseSnapshotBuilder';

/**
 * US-J10-E06 (Jalon 3) — Restauration d'un snapshot dans l'Atelier.
 *
 * Principe (réversibilité, WF-10) :
 * 1. Un snapshot `pre_restore` du graphe COURANT est créé AVANT l'écrasement
 *    (origin `pre_restore`, rétention glissante 10 — arbitrage J).
 * 2. Le graphe V2 (WorkflowNodeV2 + WorkflowEdge) est REMPLACÉ par le snapshot
 *    de la release cible.
 *
 * Les nœuds `agent` du snapshot référencent un prototypeId/prototypeVersion :
 * la restauration recrée les AgentInstance correspondantes (ou reutilise
 * l'instance existante si le prototypeId/version matchent).
 */

export interface RestoreSnapshotResult {
  ok: boolean;
  preRestoreRelease?: WorkflowReleaseContract;
  error?: { code: string; message: string; status: number };
}

const PRE_RESTORE_RETENTION_LIMIT = 10;

/** Crée un snapshot `pre_restore` du graphe courant (avant écrasement). */
async function createPreRestoreSnapshot(
  workflowId: string,
  userId: string,
): Promise<{ release: WorkflowReleaseContract } | { error: { code: string; message: string; status: number } }> {
  const built = await buildReleaseSnapshotFromGraph(workflowId);
  const blockingIssues = built.issues.filter((issue) => !issue.includes('no persisted V2 nodes'));
  if (blockingIssues.length > 0) {
    return {
      error: {
        code: 'RESTORE_PRE_SNAPSHOT_FAILED',
        message: `Impossible de créer le snapshot pre_restore : ${blockingIssues.join('; ')}`,
        status: 422,
      },
    };
  }
  const last = await WorkflowRelease.findOne({ workflowId: new mongoose.Types.ObjectId(workflowId) }).sort({ version: -1 });
  const version = (last?.version ?? 0) + 1;
  const release = buildWorkflowRelease({
    releaseId: new mongoose.Types.ObjectId().toHexString(),
    workflowId,
    version,
    authorUserId: userId,
    validation: { status: 'valid', issues: [] },
    snapshot: built.snapshot,
    origin: 'pre_restore',
    hiddenFromHistory: false,
  });
  await WorkflowRelease.fromContract(release).save();
  // Rétention glissante 10 sur pre_restore (arbitrage J).
  const workflowObjectId = new mongoose.Types.ObjectId(workflowId);
  const snapshots = await WorkflowRelease.find({
    workflowId: workflowObjectId,
    origin: 'pre_restore',
    hiddenFromHistory: { $ne: true },
  })
    .sort({ version: -1 })
    .lean();
  const toHide = snapshots.slice(PRE_RESTORE_RETENTION_LIMIT);
  if (toHide.length > 0) {
    await WorkflowRelease.updateMany({ _id: { $in: toHide.map((doc) => doc._id) } }, { $set: { hiddenFromHistory: true } });
  }
  return { release };
}

/** Remplace le graphe V2 du workflow par le snapshot fourni. */
async function replaceGraphFromSnapshot(workflowId: string, userId: string, snapshot: ReleaseSnapshot): Promise<void> {
  const workflowObjectId = new mongoose.Types.ObjectId(workflowId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  // Supprime les arêtes puis les nœuds existants.
  await WorkflowEdge.deleteMany({ workflowId: workflowObjectId });
  await WorkflowNodeV2.deleteMany({ workflowId: workflowObjectId });

  // Recrée les nœuds depuis le snapshot.
  const nodeIdMap = new Map<string, mongoose.Types.ObjectId>();
  for (const snapNode of snapshot.nodes) {
    const newNodeId = new mongoose.Types.ObjectId();
    nodeIdMap.set(snapNode.nodeId, newNodeId);

    const nodeData: Record<string, unknown> = { ...(snapNode.config ?? {}) };
    const doc: Record<string, unknown> = {
      _id: newNodeId,
      workflowId: workflowObjectId,
      ownerId: userObjectId, // WorkflowNodeV2.ownerId est REQUIS (ref User)
      nodeType: snapNode.kind ?? 'agent',
      nodeData,
      position: { x: 240, y: 80 },
    };

    if ((snapNode.kind ?? 'agent') === 'agent' && snapNode.prototypeId) {
      // Retrouve une AgentInstance EXISTANTE du workflow (même prototype/version),
      // sinon la CRÉE depuis le AgentPrototype — AgentInstance exige des champs
      // requis (workflowId, userId, executionId, name, role, systemPrompt,
      // llmProvider, llmModel) ABSENTS du snapshot de release.
      const prototypeObjectId = new mongoose.Types.ObjectId(snapNode.prototypeId);
      let instance = await AgentInstance.findOne({
        workflowId: workflowObjectId,
        prototypeId: prototypeObjectId,
        prototypeVersion: snapNode.prototypeVersion,
      });
      if (!instance) {
        const prototype = await AgentPrototype.findById(prototypeObjectId);
        if (!prototype) {
          throw new Error(`AgentPrototype ${snapNode.prototypeId} introuvable pour la restauration du nœud agent`);
        }
        instance = await AgentInstance.create({
          workflowId: workflowObjectId,
          userId: userObjectId,
          prototypeId: prototypeObjectId,
          prototypeVersion: snapNode.prototypeVersion,
          executionId: new mongoose.Types.ObjectId().toHexString(),
          name: prototype.name,
          role: prototype.role ?? 'agent',
          systemPrompt: prototype.systemPrompt ?? '',
          llmProvider: snapNode.llm?.provider ?? prototype.llmProvider,
          llmModel: snapNode.llm?.model ?? prototype.llmModel,
          capabilities: snapNode.capabilities ?? [],
        });
      }
      doc.instanceId = instance._id;
      nodeData.instanceId = instance._id.toHexString();
    } else if (snapNode.kind === 'trigger' && snapNode.triggerKey) {
      nodeData.triggerKey = snapNode.triggerKey;
      if (snapNode.schedule) nodeData.schedule = snapNode.schedule;
      if (snapNode.timezone) nodeData.timezone = snapNode.timezone;
      if (snapNode.missedRuns) nodeData.missedRuns = snapNode.missedRuns;
      if (snapNode.enabled !== undefined) nodeData.enabled = snapNode.enabled;
    } else if (snapNode.kind === 'event' && snapNode.eventKey) {
      nodeData.eventKey = snapNode.eventKey;
    } else if (snapNode.kind === 'action' && snapNode.actionKey) {
      nodeData.actionKey = snapNode.actionKey;
    }

    await WorkflowNodeV2.create(doc);
  }

  // Recrée les arêtes (en mappant les nodeId originaux → nouveaux).
  const EDGE_TYPES = new Set(['default', 'step', 'smoothstep', 'straight']);
  for (const snapEdge of snapshot.edges) {
    const sourceId = nodeIdMap.get(snapEdge.sourceNodeId);
    const targetId = nodeIdMap.get(snapEdge.targetNodeId);
    if (!sourceId || !targetId) continue;
    const edgeType = EDGE_TYPES.has(snapEdge.edgeType) ? (snapEdge.edgeType as 'default' | 'step' | 'smoothstep' | 'straight') : 'default';
    await WorkflowEdge.create({
      workflowId: workflowObjectId,
      userId: userObjectId, // WorkflowEdge.userId est REQUIS (ref User)
      sourceNodeId: sourceId,
      targetNodeId: targetId,
      edgeType,
      ...(snapEdge.label !== undefined ? { label: snapEdge.label } : {}),
      ...(snapEdge.condition !== undefined ? { condition: snapEdge.condition } : {}),
    });
  }
}

/**
 * Restaure une release dans l'Atelier du workflow.
 * Crée un snapshot `pre_restore` AVANT l'écrasement (réversibilité, WF-10).
 */
export async function restoreSnapshotToAtelier(workflowId: string, releaseId: string, userId: string): Promise<RestoreSnapshotResult> {
  const targetDoc = await WorkflowRelease.findOne({
    releaseId: new mongoose.Types.ObjectId(releaseId),
    workflowId: new mongoose.Types.ObjectId(workflowId),
  });
  if (!targetDoc) {
    return { ok: false, error: { code: 'RELEASE_NOT_FOUND', message: 'Release introuvable', status: 404 } };
  }
  const target = toReleaseContract(targetDoc);

  // 1. Snapshot pre_restore du graphe courant (réversibilité, WF-10).
  const preRestore = await createPreRestoreSnapshot(workflowId, userId);
  if ('error' in preRestore) {
    return { ok: false, error: preRestore.error };
  }

  // 2. Remplace le graphe V2 par le snapshot cible.
  try {
    await replaceGraphFromSnapshot(workflowId, userId, target.snapshot);
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'RESTORE_FAILED',
        message: err instanceof Error ? err.message : String(err),
        status: 500,
      },
    };
  }

  return { ok: true, preRestoreRelease: preRestore.release };
}
