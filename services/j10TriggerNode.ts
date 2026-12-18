import { RobotId, type V2WorkflowNode } from '../types';
import { useDesignStore } from '../stores/useDesignStore';
import type { J10WorkflowTrigger } from './j10RuntimeService';

export function buildJ10TriggerV2Node(trigger: J10WorkflowTrigger, workflowId: string, position: { x: number; y: number }): V2WorkflowNode {
  return {
    id: trigger.nodeId,
    type: 'trigger',
    position,
    data: {
      robotId: RobotId.Tim,
      label: trigger.name,
      workflowId,
      triggerKey: trigger.triggerKey,
      triggerKind: trigger.kind,
      enabled: trigger.enabled,
      name: trigger.name,
      ...(trigger.schedule ? { schedule: trigger.schedule } : {}),
      timezone: trigger.timezone,
      missedRuns: trigger.missedRuns,
    },
  };
}

export function syncJ10TriggerNode(trigger: J10WorkflowTrigger, workflowId: string): V2WorkflowNode {
  const state = useDesignStore.getState();
  if (state.currentWorkflowId !== workflowId) {
    return buildJ10TriggerV2Node(trigger, workflowId, { x: 240, y: 80 });
  }
  const existing = state.nodes.find((node) => node.id === trigger.nodeId || node.data.triggerKey === trigger.triggerKey);
  const triggerCount = state.nodes.filter((node) => node.type === 'trigger').length;
  const node = buildJ10TriggerV2Node(trigger, workflowId, existing?.position ?? { x: 240, y: 80 + triggerCount * 140 });
  const nodes = existing
    ? state.nodes.map((candidate) => (candidate.id === existing.id ? { ...node, id: existing.id } : candidate))
    : [...state.nodes, node];
  state.setNodes(nodes);
  return node;
}
