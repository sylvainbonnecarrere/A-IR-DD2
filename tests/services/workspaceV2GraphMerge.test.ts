/**
 * US-J10-24 — tests unitaires du helper de fusion snapshot + graphe V2 :
 * dédoublonnage des nœuds agent par instanceId (identité snapshot conservée,
 * position du graphe V2), ajout des nœuds non-agent (trigger/event/action)
 * avec leur nodeData, résolution des refs d'edges vers les ids React Flow du
 * store fusionné, écartement des edges pendantes.
 */
import { RobotId, type V2WorkflowEdge, type V2WorkflowNode } from '../../types';
import { mergeV2GraphWithSnapshot } from '../../services/workspaceV2GraphMerge';

const agentSnapshotNode = (instanceId: string, position = { x: 100, y: 100 }): V2WorkflowNode => ({
  id: `node-${instanceId}`,
  type: 'agent',
  position,
  data: {
    robotId: RobotId.Bos,
    label: `Agent ${instanceId}`,
    agentInstance: { id: instanceId } as V2WorkflowNode['data']['agentInstance'],
  },
});

const agentGraphNode = (nodeId: string, instanceId: string, position = { x: 100, y: 100 }): V2WorkflowNode =>
  ({
    id: nodeId,
    type: 'agent',
    position,
    data: {
      robotId: RobotId.Bos,
      label: `Agent ${instanceId}`,
      instanceId,
    },
  }) as V2WorkflowNode;

const triggerGraphNode = (nodeId: string, triggerKey: string): V2WorkflowNode => ({
  id: nodeId,
  type: 'trigger',
  position: { x: 240, y: 80 },
  data: {
    robotId: RobotId.Tim,
    label: 'Scheduler E2E',
    triggerKey,
    triggerKind: 'cron',
    schedule: '*/15 * * * *',
    name: 'Scheduler E2E',
  },
});

const edge = (id: string, source: string, target: string): V2WorkflowEdge => ({ id, source, target });

describe('mergeV2GraphWithSnapshot (US-J10-24)', () => {
  it('dédoublonne le nœud agent snapshot/graphe par instanceId et prend la position du graphe V2', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [agentSnapshotNode('inst-1', { x: 100, y: 100 })],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-1', { x: 500, y: 320 })],
      graphEdges: [],
    });

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].id).toBe('node-inst-1');
    expect(result.nodes[0].position).toEqual({ x: 500, y: 320 });
    expect(result.nodes[0].data.agentInstance?.id).toBe('inst-1');
  });

  it('conserve la position snapshot quand le graphe V2 est identique', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [agentSnapshotNode('inst-1', { x: 100, y: 100 })],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-1', { x: 100, y: 100 })],
      graphEdges: [],
    });

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].position).toEqual({ x: 100, y: 100 });
  });

  it('ajoute le nœud trigger du graphe V2 avec son nodeData (triggerKey, schedule)', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [agentSnapshotNode('inst-1')],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-1'), triggerGraphNode('nodeV2-trigger-1', 'trig-1')],
      graphEdges: [],
    });

    expect(result.nodes).toHaveLength(2);
    const trigger = result.nodes.find((node) => node.id === 'nodeV2-trigger-1');
    expect(trigger).toBeDefined();
    expect(trigger?.type).toBe('trigger');
    expect(trigger?.data.triggerKey).toBe('trig-1');
    expect(trigger?.data.schedule).toBe('*/15 * * * *');
  });

  it('ajoute les nœuds event/action du graphe V2 (types non-agent génériques)', () => {
    const eventNode = { ...triggerGraphNode('nodeV2-event-1', 'evt-1'), type: 'event' as const };
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [],
      graphNodes: [eventNode],
      graphEdges: [],
    });

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].id).toBe('nodeV2-event-1');
  });

  it('résout l’edge trigger → instance agent vers les ids React Flow du store', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [agentSnapshotNode('inst-1')],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-1'), triggerGraphNode('nodeV2-trigger-1', 'trig-1')],
      graphEdges: [edge('edge-1', 'nodeV2-trigger-1', 'inst-1')],
    });

    expect(result.edges).toHaveLength(1);
    expect(result.edges[0].source).toBe('nodeV2-trigger-1');
    expect(result.edges[0].target).toBe('node-inst-1');
  });

  it('résout la ref id de nœud V2 d’un agent vers node-<instanceId>', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [agentSnapshotNode('inst-1')],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-1'), triggerGraphNode('nodeV2-trigger-1', 'trig-1')],
      graphEdges: [edge('edge-1', 'nodeV2-agent-1', 'nodeV2-trigger-1')],
    });

    expect(result.edges).toHaveLength(1);
    expect(result.edges[0].source).toBe('node-inst-1');
    expect(result.edges[0].target).toBe('nodeV2-trigger-1');
  });

  it('conserve une ref déjà préfixée node- et écarte les edges pendantes', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [agentSnapshotNode('inst-1')],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-1'), triggerGraphNode('nodeV2-trigger-1', 'trig-1')],
      graphEdges: [edge('edge-ok', 'node-inst-1', 'nodeV2-trigger-1'), edge('edge-pending', 'nodeV2-trigger-1', 'node-inconnu')],
    });

    expect(result.edges).toHaveLength(1);
    expect(result.edges[0].id).toBe('edge-ok');
    expect(result.edges[0].source).toBe('node-inst-1');
  });

  it('ignore un nœud agent du graphe absent du snapshot et écarte ses edges', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-orpheline'), triggerGraphNode('nodeV2-trigger-1', 'trig-1')],
      graphEdges: [edge('edge-1', 'nodeV2-agent-1', 'nodeV2-trigger-1')],
    });

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].id).toBe('nodeV2-trigger-1');
    expect(result.edges).toHaveLength(0);
  });

  it('ignore un nœud agent du graphe sans référence instance', () => {
    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [],
      graphNodes: [
        { id: 'nodeV2-agent-sans-instance', type: 'agent', position: { x: 0, y: 0 }, data: { robotId: RobotId.Bos, label: 'A' } },
      ],
      graphEdges: [],
    });

    expect(result.nodes).toHaveLength(0);
  });

  it('US-J10-27 : conserve l’état orphelin de l’instance au reload (nœud cassé, position graphe V2)', () => {
    const orphanedSnapshotNode: V2WorkflowNode = {
      id: 'node-inst-orphan-1',
      type: 'agent',
      position: { x: 100, y: 100 },
      data: {
        robotId: RobotId.Bos,
        label: 'Agent orphelin',
        agentInstance: { id: 'inst-orphan-1', snapshotStatus: 'orphaned' } as V2WorkflowNode['data']['agentInstance'],
      },
    };

    const result = mergeV2GraphWithSnapshot({
      snapshotNodes: [orphanedSnapshotNode],
      graphNodes: [agentGraphNode('nodeV2-agent-1', 'inst-orphan-1', { x: 500, y: 320 })],
      graphEdges: [],
    });

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].data.agentInstance?.snapshotStatus).toBe('orphaned');
    expect(result.nodes[0].position).toEqual({ x: 500, y: 320 });
  });
});
