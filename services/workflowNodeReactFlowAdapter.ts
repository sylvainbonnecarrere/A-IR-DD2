import type { Node } from 'reactflow';
import type { Agent, AgentInstance, ResolvedAgentInstance, WorkflowNode, V2WorkflowNode } from '../types';

export interface ReactFlowAgentNodeData {
  robotId: string;
  label: string;
  agent: Agent | null;
  agentInstance?: AgentInstance | null;
  workflowId?: string;
  triggerKey?: string;
  triggerKind?: 'cron' | 'webhook';
  /** US-J10-23 : nom du trigger (node CRON rouge — repli sur triggerKey si absent). */
  name?: string;
  enabled?: boolean;
  schedule?: string;
  timezone?: string;
  missedRuns?: 'skip' | 'runOnce';
}

export type CanvasWorkflowNode = WorkflowNode | V2WorkflowNode;

interface ProjectWorkflowNodeToReactFlowNodeParams {
  workflowNode: CanvasWorkflowNode;
  index: number;
  workflowId: string;
  agents?: Agent[];
  agentInstances?: AgentInstance[];
  resolveInstance?: (instanceId: string) => ResolvedAgentInstance | null | undefined;
}

interface ProjectWorkflowNodesToReactFlowNodesParams {
  workflowNodes: CanvasWorkflowNode[];
  workflowId: string;
  agents?: Agent[];
  agentInstances?: AgentInstance[];
  resolveInstance?: (instanceId: string) => ResolvedAgentInstance | null | undefined;
}

const DEFAULT_NODE_POSITION_ORIGIN = Object.freeze({ x: 100, y: 100 });
const DEFAULT_NODE_POSITION_STEP = Object.freeze({ x: 200, y: 150 });

function isV2CanvasWorkflowNode(node: CanvasWorkflowNode): node is V2WorkflowNode {
  return 'data' in node;
}

function getDefaultNodePosition(index: number) {
  return {
    x: DEFAULT_NODE_POSITION_ORIGIN.x + index * DEFAULT_NODE_POSITION_STEP.x,
    y: DEFAULT_NODE_POSITION_ORIGIN.y + index * DEFAULT_NODE_POSITION_STEP.y,
  };
}

function resolvePrototypeById(agents: Agent[], prototypeId?: string | null): Agent | null {
  if (!prototypeId) {
    return null;
  }

  return agents.find((candidate) => candidate.id === prototypeId) ?? null;
}

function ensureWorkflowScopedInstance(instance: AgentInstance | null | undefined, workflowId: string): AgentInstance | null {
  if (!instance) {
    return null;
  }

  if (instance.workflowId) {
    return instance;
  }

  return {
    ...instance,
    workflowId,
  };
}

export function projectWorkflowNodeToReactFlowNode({
  workflowNode,
  index,
  workflowId,
  agents = [],
  agentInstances = [],
  resolveInstance,
}: ProjectWorkflowNodeToReactFlowNodeParams): Node<ReactFlowAgentNodeData> {
  let nodeWorkflowId = workflowId;
  let position = workflowNode.position ?? getDefaultNodePosition(index);
  let agent: Agent | null = null;
  let agentInstance: AgentInstance | null = null;
  let robotId = 'unknown';
  let label: string | null = null;
  let triggerData: Partial<ReactFlowAgentNodeData> = {};

  if (isV2CanvasWorkflowNode(workflowNode)) {
    nodeWorkflowId = workflowNode.data.workflowId || workflowId;
    position = workflowNode.position || position;
    agentInstance = ensureWorkflowScopedInstance(workflowNode.data.agentInstance ?? null, nodeWorkflowId);
    agent = workflowNode.data.agent ?? resolvePrototypeById(agents, agentInstance?.prototypeId) ?? null;
    robotId = workflowNode.data.robotId || agent?.creator_id || 'unknown';
    if (workflowNode.type === 'trigger') {
      label = workflowNode.data.label;
      triggerData = {
        triggerKey: workflowNode.data.triggerKey,
        triggerKind: workflowNode.data.triggerKind ?? (workflowNode.data.schedule ? 'cron' : 'webhook'),
        name: workflowNode.data.name,
        enabled: workflowNode.data.enabled ?? true,
        schedule: workflowNode.data.schedule,
        timezone: workflowNode.data.timezone,
        missedRuns: workflowNode.data.missedRuns,
      };
    }
  } else {
    const resolved = workflowNode.instanceId ? resolveInstance?.(workflowNode.instanceId) : null;
    const directInstance =
      !resolved?.instance && workflowNode.instanceId
        ? (agentInstances.find((candidate) => candidate.id === workflowNode.instanceId) ?? null)
        : null;
    const resolvedWorkflowId = resolved?.instance.workflowId || directInstance?.workflowId || workflowId;

    position = workflowNode.position || position;
    agentInstance = ensureWorkflowScopedInstance(resolved?.instance ?? directInstance, resolvedWorkflowId);
    nodeWorkflowId = agentInstance?.workflowId || workflowId;
    agent = workflowNode.agent ?? resolved?.prototype ?? resolvePrototypeById(agents, agentInstance?.prototypeId) ?? null;
    robotId = workflowNode.agent?.id || resolved?.prototype?.creator_id || resolved?.prototype?.id || 'unknown';
  }

  const isTrigger = isV2CanvasWorkflowNode(workflowNode) && workflowNode.type === 'trigger';
  return {
    id: workflowNode.id || `node-${index}`,
    type: isTrigger ? 'customTrigger' : 'customAgent',
    position,
    data: {
      robotId,
      label: label || agentInstance?.name || agent?.name || (isTrigger ? 'Trigger' : 'Agent'),
      agent,
      agentInstance,
      workflowId: nodeWorkflowId,
      ...triggerData,
    },
  };
}

export function projectWorkflowNodesToReactFlowNodes({
  workflowNodes,
  workflowId,
  agents = [],
  agentInstances = [],
  resolveInstance,
}: ProjectWorkflowNodesToReactFlowNodesParams): Node<ReactFlowAgentNodeData>[] {
  return workflowNodes.map((workflowNode, index) =>
    projectWorkflowNodeToReactFlowNode({
      workflowNode,
      index,
      workflowId,
      agents,
      agentInstances,
      resolveInstance,
    }),
  );
}
