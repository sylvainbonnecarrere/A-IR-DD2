import { RobotId, type V2WorkflowNode } from '../types';
import { useDesignStore } from '../stores/useDesignStore';
import type { J10WorkflowTrigger } from './j10RuntimeService';

/**
 * US-QA-TIM point 2 : `instanceName` (optionnel, additif) = nom d'instance donné
 * à la création via la modale « Ajouter au workflow ». Défaut = nom du trigger
 * (comportement historique préservé). `data.name` est le champ additif optionnel
 * lu par ReactFlowAgentNodeData — aucun changement backend (nodeData = record
 * libre optionnel, hash stable).
 */
export function buildJ10TriggerV2Node(
  trigger: J10WorkflowTrigger,
  workflowId: string,
  position: { x: number; y: number },
  instanceName?: string,
): V2WorkflowNode {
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
      name: instanceName ?? trigger.name,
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
  // US-QA-TIM point 2 : la synchro ne doit PAS écraser le nom d'instance
  // (data.name) avec le nom du prototype — préserver la valeur existante.
  const node = buildJ10TriggerV2Node(
    trigger,
    workflowId,
    existing?.position ?? { x: 240, y: 80 + triggerCount * 140 },
    existing?.data?.name,
  );
  const nodes = existing
    ? state.nodes.map((candidate) => (candidate.id === existing.id ? { ...node, id: existing.id } : candidate))
    : [...state.nodes, node];
  state.setNodes(nodes);
  return node;
}
