import mongoose from 'mongoose';

import { WorkflowNodeV2, type IWorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { isValidCronExpression } from '../../domain/workflow/workflowTrigger.contract';
import { WorkflowEdge } from '../../models/WorkflowEdge.model';
import { AgentInstance } from '../../models/AgentInstance.model';
import { UserTool } from '../../models/UserTool.model';
import { sha256Hex, stableStringify } from '../../domain/workflow/releaseHash';
import {
  detectGraphCycles,
  ReleaseEdgeConditionSchema,
  ReleaseNodeFailureStrategySchema,
  ReleaseSnapshotSchema,
  validateReleaseSnapshotGraph,
  type ReleaseBudget,
  type ReleaseNetworkPolicy,
  type ReleaseSnapshot,
  type ReleaseSnapshotEdge,
  type ReleaseSnapshotNode,
  type ReleaseSnapshotNodeKind,
  type ReleaseTimeouts,
} from '../../domain/workflow/workflowRelease.contract';

/**
 * US-J10-07 : construction du snapshot immuable d'une release à partir du graphe
 * V2 persisté (US-J10-15 : `WorkflowNodeV2` + `WorkflowEdge` référençant des
 * nœuds) + des instances d'agent (prototype/llm) et des user tools versionnés.
 *
 * - nœud `agent` : prototype/llm résolus depuis l'`AgentInstance` liée
 *   (`instanceId`) — jamais depuis le brouillon front ;
 * - nœuds `trigger` / `event` / `action` : clés lues dans `nodeData` ;
 * - arêtes legacy (sans `sourceNodeId`/`targetNodeId`) exclues : le graphe V2
 *   canonique est la source de vérité ;
 * - toute incohérence (agent sans instance, clé manquante, arête vers un nœud
 *   absent, schéma invalide) produit une `issue` → la release est invalide (422).
 */

export const DEFAULT_RELEASE_BUDGET: ReleaseBudget = {
  maxStepsPerRun: 10,
  maxLlmTurnsPerRun: 5,
  maxToolCallsPerRun: 5,
  maxWallTimeMs: 60_000,
  maxCostUsdPerRun: 2,
};

export const DEFAULT_RELEASE_NETWORK_POLICY: ReleaseNetworkPolicy = {
  mode: 'none',
  webFetchAllowlist: [],
};

// `timeouts` est requis par le contrat et sans défaut zod : un objet vide serait
// retiré par Mongoose (minimize) et casserait le hash au rechargement — d'où un
// défaut concret (jamais `{}`).
export const DEFAULT_RELEASE_TIMEOUTS: ReleaseTimeouts = {
  stepTimeoutMs: 30_000,
  runTimeoutMs: 600_000,
};

export interface ReleaseSnapshotOverrides {
  budgets?: ReleaseBudget;
  networkPolicy?: ReleaseNetworkPolicy;
  timeouts?: ReleaseTimeouts;
  capabilities?: string[];
  secretRefs?: string[];
  isolatedNodesPolicy?: 'warn' | 'strict';
}

export interface BuiltReleaseSnapshot {
  snapshot: ReleaseSnapshot;
  issues: string[];
}

const HELPER_NODE_TYPES: ReadonlySet<string> = new Set(['connection', 'file']);

function readString(data: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = data?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function readConfig(data: Record<string, unknown> | undefined): Record<string, unknown> {
  const value = data?.config;
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

async function buildAgentNode(node: IWorkflowNodeV2, issues: string[]): Promise<ReleaseSnapshotNode | null> {
  const nodeId = node._id.toHexString();
  if (!node.instanceId) {
    issues.push(`node '${nodeId}' (agent) has no linked AgentInstance (instanceId missing)`);
    return null;
  }
  const instance = await AgentInstance.findById(node.instanceId);
  if (!instance) {
    issues.push(`node '${nodeId}' (agent) references a missing AgentInstance ${node.instanceId.toHexString()}`);
    return null;
  }
  const prototypeId = instance.prototypeId;
  if (!prototypeId || !(prototypeId instanceof mongoose.Types.ObjectId)) {
    // US-J10-27 : libellé explicite pour les instances marquées orphelines par la
    // migration 015 — le nœud reste exclu du snapshot (issue bloquante depuis #155).
    issues.push(
      instance.snapshotStatus === 'orphaned'
        ? `node '${nodeId}' (agent): AgentInstance ${instance._id.toHexString()} is orphaned (snapshotStatus='orphaned') — no valid prototypeId, reattach a prototype`
        : `node '${nodeId}' (agent): AgentInstance has no prototypeId`,
    );
    return null;
  }
  const prototypeVersion = instance.prototypeVersion?.trim();
  if (!prototypeVersion) {
    issues.push(`node '${nodeId}' (agent): AgentInstance has no prototypeVersion`);
    return null;
  }
  if (!instance.llmProvider?.trim() || !instance.llmModel?.trim()) {
    issues.push(`node '${nodeId}' (agent): AgentInstance requires llmProvider + llmModel`);
    return null;
  }

  const tools: ReleaseSnapshot['nodes'][number]['tools'] = [];
  for (const selection of instance.toolSelections ?? []) {
    if (!mongoose.Types.ObjectId.isValid(selection.toolId)) {
      issues.push(`node '${nodeId}' (agent): toolSelections entry '${String(selection.toolId)}' is not a valid ObjectId`);
      continue;
    }
    const tool = await UserTool.findById(selection.toolId);
    if (!tool) {
      issues.push(`node '${nodeId}' (agent): tool ${selection.toolId} not found`);
      continue;
    }
    const wantedTag = selection.versionRef?.versionTag;
    const version = (wantedTag ? tool.versions.find((entry) => entry.versionTag === wantedTag) : undefined) ?? tool.currentVersion;
    tools.push({ toolId: tool._id.toHexString(), versionTag: version.versionTag, contentHash: version.contentHash });
  }

  return {
    nodeId,
    kind: 'agent',
    prototypeId: prototypeId.toHexString(),
    prototypeVersion,
    llm: {
      provider: instance.llmProvider,
      model: instance.llmModel,
      ...(instance.localLLMProfileId ? { localLLMProfileId: instance.localLLMProfileId } : {}),
    },
    capabilities: [...(instance.capabilities ?? [])],
    tools,
    config: readConfig(node.nodeData as Record<string, unknown> | undefined),
  };
}

function buildSimpleNode(
  node: IWorkflowNodeV2,
  kind: ReleaseSnapshotNodeKind,
  keyField: 'triggerKey' | 'eventKey' | 'actionKey',
  issues: string[],
): ReleaseSnapshotNode {
  const nodeId = node._id.toHexString();
  const data = node.nodeData as Record<string, unknown> | undefined;
  const nodeKey = readString(data, keyField);
  if (!nodeKey) {
    issues.push(`node '${nodeId}' (${node.nodeType}): '${keyField}' missing in nodeData`);
  }
  const snapshotNode: ReleaseSnapshotNode = {
    nodeId,
    kind,
    capabilities: [],
    tools: [],
    config: readConfig(data),
  };
  if (nodeKey) {
    (snapshotNode as Record<string, unknown>)[keyField] = nodeKey;
  }
  if (kind === 'trigger') {
    const name = readString(data, 'name');
    if (name) snapshotNode.name = name;
    const schedule = readString(data, 'schedule');
    if (schedule) {
      if (!isValidCronExpression(schedule)) issues.push(`node '${nodeId}' (trigger): invalid cron expression '${schedule}'`);
      snapshotNode.schedule = schedule;
    }
    const timezone = readString(data, 'timezone');
    if (timezone) snapshotNode.timezone = timezone;
    if (data?.missedRuns !== undefined) {
      if (data.missedRuns === 'skip' || data.missedRuns === 'runOnce') {
        snapshotNode.missedRuns = data.missedRuns;
      } else {
        issues.push(`node '${nodeId}' (trigger): invalid missedRuns`);
      }
    }
    if (data?.enabled !== undefined) {
      if (typeof data.enabled === 'boolean') {
        snapshotNode.enabled = data.enabled;
      } else {
        issues.push(`node '${nodeId}' (trigger): invalid enabled`);
      }
    }
    const webhookSecretRef = readString(data, 'webhookSecretRef');
    if (webhookSecretRef) snapshotNode.webhookSecretRef = webhookSecretRef;
  }
  return snapshotNode;
}

/**
 * US-J10-21 (C4) : révision du brouillon calculée CÔTÉ SERVEUR — hash sha256
 * (déterministe, clés triées) du graphe V2 courant (nœuds + arêtes canoniques).
 * Utilisée pour le contrôle de concurrence optimistic (`expectedRevision` →
 * 409 REVISION_CONFLICT) et comme base de comparaison avec le snapshot figé.
 */
export async function computeDraftGraphRevision(workflowId: string): Promise<string> {
  const workflowObjectId = new mongoose.Types.ObjectId(workflowId);
  const [nodes, edges] = await Promise.all([
    WorkflowNodeV2.find({ workflowId: workflowObjectId }).sort({ createdAt: 1 }).lean(),
    WorkflowEdge.find({
      workflowId: workflowObjectId,
      sourceNodeId: { $type: 'objectId' },
      targetNodeId: { $type: 'objectId' },
    })
      .sort({ createdAt: 1 })
      .lean(),
  ]);
  const plain = {
    nodes: nodes.map((node) => ({
      nodeId: node._id.toHexString(),
      nodeType: node.nodeType,
      position: node.position ?? null,
      instanceId: node.instanceId ? String(node.instanceId) : null,
      nodeData: node.nodeData ?? null,
    })),
    edges: edges.map((edge) => ({
      edgeId: edge._id.toHexString(),
      sourceNodeId: String(edge.sourceNodeId),
      targetNodeId: String(edge.targetNodeId),
      edgeType: edge.edgeType ?? 'default',
      label: edge.label ?? null,
      condition: edge.condition ?? null,
    })),
  };
  return sha256Hex(stableStringify(plain));
}

/**
 * Construit le snapshot d'une release depuis le graphe V2 persisté d'un workflow.
 * Ne persiste rien : renvoie le snapshot parsé par le contrat + les issues de
 * validation (vide = graphe valide).
 */
export async function buildReleaseSnapshotFromGraph(
  workflowId: string,
  overrides: ReleaseSnapshotOverrides = {},
): Promise<BuiltReleaseSnapshot> {
  const issues: string[] = [];
  const workflowObjectId = new mongoose.Types.ObjectId(workflowId);

  const [nodes, edges] = await Promise.all([
    WorkflowNodeV2.find({ workflowId: workflowObjectId }).sort({ createdAt: 1 }),
    WorkflowEdge.find({
      workflowId: workflowObjectId,
      sourceNodeId: { $type: 'objectId' },
      targetNodeId: { $type: 'objectId' },
    }).sort({ createdAt: 1 }),
  ]);

  if (nodes.length === 0) {
    issues.push('workflow has no persisted V2 nodes — nothing to release');
  }

  const snapshotNodes: ReleaseSnapshotNode[] = [];
  for (const node of nodes) {
    let built: ReleaseSnapshotNode | null = null;
    if (node.nodeType === 'agent') {
      built = await buildAgentNode(node, issues);
    } else if (node.nodeType === 'trigger') {
      built = buildSimpleNode(node, 'trigger', 'triggerKey', issues);
    } else if (node.nodeType === 'event') {
      built = buildSimpleNode(node, 'event', 'eventKey', issues);
    } else if (node.nodeType === 'action' || HELPER_NODE_TYPES.has(node.nodeType)) {
      built = buildSimpleNode(node, 'action', 'actionKey', issues);
    } else {
      issues.push(`node '${node._id.toHexString()}' has unsupported nodeType '${node.nodeType}'`);
    }
    if (built) snapshotNodes.push(built);
  }

  const snapshotEdges: ReleaseSnapshotEdge[] = edges.map((edge) => {
    const snapshotEdge: ReleaseSnapshotEdge = {
      edgeId: edge._id.toHexString(),
      sourceNodeId: edge.sourceNodeId!.toHexString(),
      targetNodeId: edge.targetNodeId!.toHexString(),
      edgeType: edge.edgeType ?? 'default',
      ...(edge.label !== undefined ? { label: edge.label } : {}),
    };
    // US-J10-16 : arête conditionnelle — prédicat validé par le contrat domaine.
    if (edge.condition !== undefined && edge.condition !== null) {
      const conditionParse = ReleaseEdgeConditionSchema.safeParse(edge.condition);
      if (conditionParse.success) {
        snapshotEdge.condition = conditionParse.data;
      } else {
        issues.push(
          `edge '${edge._id.toHexString()}': invalid condition — ${conditionParse.error.issues.map((i) => i.message).join('; ')}`,
        );
      }
    }
    return snapshotEdge;
  });

  // US-J10-16 : stratégie d'échec par nœud lue dans `nodeData` (optionnelle,
  // validée par le contrat domaine — toute valeur invalide produit une issue).
  for (const node of nodes) {
    const data = node.nodeData as Record<string, unknown> | undefined;
    const target = snapshotNodes.find((snapshotNode) => snapshotNode.nodeId === node._id.toHexString());
    if (!target || !data) continue;
    if (data.onFailure !== undefined) {
      const strategyParse = ReleaseNodeFailureStrategySchema.safeParse(data.onFailure);
      if (strategyParse.success) {
        target.onFailure = strategyParse.data;
      } else {
        issues.push(`node '${target.nodeId}': invalid onFailure '${String(data.onFailure)}' (fail-fast|continue|retry)`);
      }
    }
    if (data.maxRetries !== undefined) {
      if (typeof data.maxRetries === 'number' && Number.isInteger(data.maxRetries) && data.maxRetries >= 0 && data.maxRetries <= 20) {
        target.maxRetries = data.maxRetries;
      } else {
        issues.push(`node '${target.nodeId}': invalid maxRetries '${String(data.maxRetries)}' (entier 0..20)`);
      }
    }
  }

  const agentCapabilities = snapshotNodes.filter((node) => (node.kind ?? 'agent') === 'agent').flatMap((node) => node.capabilities);

  const candidate = {
    nodes: snapshotNodes,
    edges: snapshotEdges,
    capabilities: overrides.capabilities ?? [...new Set(agentCapabilities)],
    networkPolicy: overrides.networkPolicy ?? DEFAULT_RELEASE_NETWORK_POLICY,
    timeouts: overrides.timeouts ?? DEFAULT_RELEASE_TIMEOUTS,
    budgets: overrides.budgets ?? DEFAULT_RELEASE_BUDGET,
    secretRefs: overrides.secretRefs ?? [],
    ...(overrides.isolatedNodesPolicy !== undefined ? { isolatedNodesPolicy: overrides.isolatedNodesPolicy } : {}),
  };

  const parsed = ReleaseSnapshotSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push(`snapshot.${issue.path.join('.') || '<root>'}: ${issue.message}`);
    }
    // Graphe illisible par le schéma : on ne peut pas produire de snapshot valide.
    return {
      snapshot: candidate as ReleaseSnapshot,
      issues: [...issues, ...validateReleaseSnapshotGraph(candidate).errors],
    };
  }

  // US-J10-16 : boucle détectée → issue `GRAPH_CYCLE` (la route de publication
  // traduit ce marqueur en `422 GRAPH_CYCLE`).
  for (const cycle of detectGraphCycles(parsed.data)) {
    issues.push(`GRAPH_CYCLE: ${cycle.join(' -> ')}`);
  }

  return { snapshot: parsed.data, issues: [...issues, ...validateReleaseSnapshotGraph(parsed.data).errors] };
}
