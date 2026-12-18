/**
 * @file workspaceV2GraphMerge.ts
 * @description US-J10-24 — fusion à l'hydratation du workspace : le SNAPSHOT ne
 * porte que l'état runtime des agents (instances), la TOPOLOGIE du graphe vient
 * de la lecture canonique V2 (`GET /api/workflows/:id/v2/graph`).
 *
 * Identité des nœuds conservée :
 * - les nœuds agent gardent l'identité du snapshot (`node-<instanceId>`, avec
 *   `data.agent`/`data.agentInstance` requis par V2AgentNode et le store runtime
 *   qui clé les messages sur `node-<instanceId>`) — le graphe V2 fournit leur
 *   POSITION (vérité de persistance de la topologie) ;
 * - les nœuds non-agent (trigger/event/action/…) sont ajoutés TEL QUELS depuis
 *   le graphe V2 (id bare = `_id` du WorkflowNodeV2, `nodeData` préservé).
 *
 * Edges : les refs du graphe V2 (id de nœud V2 ou instance legacy) sont résolues
 * vers les ids React Flow du store fusionné ; une edge dont une extrémité ne
 * correspond à aucun nœud hydraté est écartée (jamais d'edge pendante).
 */
import type { V2WorkflowEdge, V2WorkflowNode } from '../types';

/** `data.instanceId` existe au runtime sur les nœuds agent du graphe V2 (non
 * déclaré dans le type V2WorkflowNode — lecture typée via intersection). */
type V2NodeDataWithInstanceRef = V2WorkflowNode['data'] & { instanceId?: string };

export interface MergeV2GraphWithSnapshotParams {
  /** Nœuds du snapshot (agents hydratés depuis les instances). */
  snapshotNodes: V2WorkflowNode[];
  /** Nœuds du graphe V2 canonique (tous types, ids bare serveur). */
  graphNodes: V2WorkflowNode[];
  /** Edges du graphe V2 canonique (refs bare serveur). */
  graphEdges: V2WorkflowEdge[];
}

export interface MergedV2Graph {
  nodes: V2WorkflowNode[];
  edges: V2WorkflowEdge[];
}

function getInstanceIdFromNode(node: V2WorkflowNode): string | undefined {
  const data = node.data as V2NodeDataWithInstanceRef;
  return data.agentInstance?.id ?? data.instanceId;
}

export function mergeV2GraphWithSnapshot({ snapshotNodes, graphNodes, graphEdges }: MergeV2GraphWithSnapshotParams): MergedV2Graph {
  const snapshotAgentByInstanceId = new Map<string, V2WorkflowNode>();
  for (const node of snapshotNodes) {
    const instanceId = getInstanceIdFromNode(node);
    if (instanceId) {
      snapshotAgentByInstanceId.set(instanceId, node);
    }
  }

  // Position de topologie du graphe V2 par instance agent.
  const graphPositionByInstanceId = new Map<string, { x: number; y: number }>();
  // ref serveur (id de nœud V2 ou instance) → id React Flow du store fusionné.
  const storeIdByRef = new Map<string, string>();

  for (const graphNode of graphNodes) {
    const instanceId = getInstanceIdFromNode(graphNode);
    const isAgentNode = graphNode.type === 'agent' || Boolean(instanceId);

    if (isAgentNode) {
      if (!instanceId) {
        // Nœud agent sans référence instance : non hydratable (pas de données agent).
        continue;
      }
      const snapshotNode = snapshotAgentByInstanceId.get(instanceId);
      const storeNodeId = snapshotNode ? snapshotNode.id : `node-${instanceId}`;
      storeIdByRef.set(graphNode.id, storeNodeId);
      storeIdByRef.set(instanceId, storeNodeId);
      if (graphNode.position) {
        graphPositionByInstanceId.set(instanceId, graphNode.position);
      }
      // Le nœud agent n'est PAS ajouté depuis le graphe : l'identité snapshot
      // (données agent + id `node-<instanceId>`) est conservée.
      continue;
    }

    storeIdByRef.set(graphNode.id, graphNode.id);
  }

  // Topologie : la position du graphe V2 prime pour les nœuds agent.
  const nodes: V2WorkflowNode[] = snapshotNodes.map((node) => {
    const instanceId = getInstanceIdFromNode(node);
    const graphPosition = instanceId ? graphPositionByInstanceId.get(instanceId) : undefined;
    if (graphPosition && (graphPosition.x !== node.position.x || graphPosition.y !== node.position.y)) {
      return { ...node, position: graphPosition };
    }
    return node;
  });
  const nodeIds = new Set(nodes.map((node) => node.id));

  // Nœuds non-agent du graphe V2 ajoutés tels quels (trigger/event/action…).
  for (const graphNode of graphNodes) {
    const instanceId = getInstanceIdFromNode(graphNode);
    const isAgentNode = graphNode.type === 'agent' || Boolean(instanceId);
    if (isAgentNode || nodeIds.has(graphNode.id)) {
      continue;
    }
    nodes.push(graphNode);
    nodeIds.add(graphNode.id);
  }

  const resolveRef = (ref: string | undefined): string | undefined => {
    if (!ref) {
      return undefined;
    }
    if (ref.startsWith('node-')) {
      return ref;
    }
    return storeIdByRef.get(ref) ?? ref;
  };

  const edges: V2WorkflowEdge[] = [];
  for (const edge of graphEdges) {
    const source = resolveRef(edge.source);
    const target = resolveRef(edge.target);
    if (!source || !target || !nodeIds.has(source) || !nodeIds.has(target)) {
      continue;
    }
    edges.push({ ...edge, source, target });
  }

  return { nodes, edges };
}
