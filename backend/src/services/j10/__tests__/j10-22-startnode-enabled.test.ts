import {
  graphDefFromSnapshot,
  orchestrateGraphRun,
  truncateGraphToStartNode,
  type GraphDef,
  type NodeTurnResult,
} from '../graphRunOrchestrator';
import type { ArtifactRef } from '../../../domain/workflow/workflowRelease.contract';

/**
 * US-J10-22 C1 — consommation par l'orchestrateur des champs optionnels du
 * contrat de release :
 * - `startNodeId` : tronque le plan au sous-graphe d'un seul nœud (« exécuter
 *   ce nœud ») ; startNodeId inconnu → échec protocol START_NODE_NOT_FOUND ;
 * - `enabled: false` sur un nœud : passe-plat (skipped), jamais exécuté, et les
 *   nœuds aval sans autre arête entrante active sont sautés aussi.
 *
 * Tests purs (sans Mongo) : exécution/persistance injectées par callbacks.
 */

const completedTurn = (nodeId: string): NodeTurnResult => ({ status: 'completed', data: { nodeId }, artifacts: [] });

function makeGraph(): GraphDef {
  return {
    nodes: [
      { nodeId: 'a', kind: 'agent' },
      { nodeId: 'b', kind: 'agent' },
      { nodeId: 'c', kind: 'agent' },
    ],
    edges: [
      { edgeId: 'e1', sourceNodeId: 'a', targetNodeId: 'b' },
      { edgeId: 'e2', sourceNodeId: 'b', targetNodeId: 'c' },
    ],
  };
}

function makeOptions(executed: string[]) {
  return {
    executeNode: async (node: { nodeId: string }): Promise<NodeTurnResult> => {
      executed.push(node.nodeId);
      return completedTurn(node.nodeId);
    },
    writeNodeOutput: async (output: { nodeId: string }): Promise<ArtifactRef> => ({
      relativePath: `output/nodes/${output.nodeId}/result.json`,
      sha256: 'd'.repeat(64),
      contentType: 'application/json',
      sizeBytes: 2,
    }),
  };
}

describe('US-J10-22 C1 — truncateGraphToStartNode (pur)', () => {
  it('sans startNodeId : le graphe est inchangé', () => {
    const graph = makeGraph();
    const result = truncateGraphToStartNode(graph);
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') expect(result.graph).toBe(graph);
  });

  it('avec startNodeId : le graphe est tronqué au seul nœud (arêtes supprimées)', () => {
    const result = truncateGraphToStartNode({ ...makeGraph(), startNodeId: 'b' });
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.graph.nodes.map((node) => node.nodeId)).toEqual(['b']);
      expect(result.graph.edges).toEqual([]);
    }
  });

  it('startNodeId inconnu : kind missing', () => {
    const result = truncateGraphToStartNode({ ...makeGraph(), startNodeId: 'zzz' });
    expect(result).toEqual({ kind: 'missing', startNodeId: 'zzz' });
  });
});

describe('US-J10-22 C1 — orchestrateGraphRun (passe-plat + startNodeId)', () => {
  it('startNodeId : seul ce nœud est exécuté, le plan est tronqué au sous-graphe', async () => {
    const executed: string[] = [];
    const outcome = await orchestrateGraphRun({ ...makeGraph(), startNodeId: 'b' }, makeOptions(executed));
    expect(outcome.status).toBe('completed');
    expect(executed).toEqual(['b']);
    expect(outcome.nodeResults.map((result) => result.nodeId)).toEqual(['b']);
    expect(outcome.nodeResults[0].status).toBe('completed');
  });

  it('startNodeId inconnu : run failed, errorClass protocol, aucun nœud exécuté', async () => {
    const executed: string[] = [];
    const outcome = await orchestrateGraphRun({ ...makeGraph(), startNodeId: 'inconnu' }, makeOptions(executed));
    expect(outcome.status).toBe('failed');
    expect(outcome.errorClass).toBe('protocol');
    expect(outcome.message).toContain('START_NODE_NOT_FOUND');
    expect(executed).toEqual([]);
    expect(outcome.nodeResults).toEqual([]);
  });

  it('enabled:false → nœud passe-plat (skipped), jamais exécuté, aval sauté faute d’arête active', async () => {
    const executed: string[] = [];
    const graph: GraphDef = {
      nodes: [
        { nodeId: 'a', kind: 'agent', enabled: false },
        { nodeId: 'b', kind: 'agent' },
      ],
      edges: [{ edgeId: 'e1', sourceNodeId: 'a', targetNodeId: 'b' }],
    };
    const outcome = await orchestrateGraphRun(graph, makeOptions(executed));
    expect(outcome.status).toBe('completed');
    expect(executed).toEqual([]);
    const byId = new Map(outcome.nodeResults.map((result) => [result.nodeId, result]));
    expect(byId.get('a')?.status).toBe('skipped');
    expect(byId.get('a')?.output.message).toContain('enabled=false');
    expect(byId.get('b')?.status).toBe('skipped');
  });

  it('enabled:false sur un nœud médian : l’amont s’exécute, l’aval direct est sauté', async () => {
    const executed: string[] = [];
    const graph = makeGraph();
    graph.nodes = graph.nodes.map((node) => (node.nodeId === 'b' ? { ...node, enabled: false } : node));
    const outcome = await orchestrateGraphRun(graph, makeOptions(executed));
    expect(outcome.status).toBe('completed');
    expect(executed).toEqual(['a']);
    const byId = new Map(outcome.nodeResults.map((result) => [result.nodeId, result]));
    expect(byId.get('a')?.status).toBe('completed');
    expect(byId.get('b')?.status).toBe('skipped');
    expect(byId.get('c')?.status).toBe('skipped');
  });

  it('graphDefFromSnapshot propage startNodeId et enabled du snapshot', () => {
    const graphDef = graphDefFromSnapshot({
      nodes: [
        {
          nodeId: '64b2f0c1a2b3c4d5e6f70801',
          kind: 'agent',
          prototypeId: '64b2f0c1a2b3c4d5e6f70888',
          prototypeVersion: 'v1',
          llm: { provider: 'OpenAI', model: 'gpt-5' },
          capabilities: [],
          tools: [],
          config: {},
          enabled: false,
        },
      ],
      edges: [],
      startNodeId: '64b2f0c1a2b3c4d5e6f70801',
    });
    expect(graphDef.startNodeId).toBe('64b2f0c1a2b3c4d5e6f70801');
    expect(graphDef.nodes[0].enabled).toBe(false);
  });
});
