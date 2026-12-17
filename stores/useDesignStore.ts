import { create } from 'zustand';
import { Agent, V2WorkflowNode, V2WorkflowEdge, RobotId, AgentInstance, ResolvedAgentInstance, defaultWebSearchParams } from '../types';
import type { UserFunction } from '../types/function.types';
import { GovernanceService } from '../services/governanceService';
import { hasSelectedToolNamed, resolveAgentSelectedToolIds, resolveAgentToolScope } from '../services/toolSelectionResolver';
import apiClient from '../utils/apiClient';

/** US-EZIM-G1-01 : état de synchro par entité (edge) — jamais "saved" avant acquittement serveur. */
export type EdgeSyncStatus = 'saving' | 'saved' | 'error' | 'conflict';

/**
 * Workflow Interface for Multiple Workflows Feature (Phase 2)
 */
interface Workflow {
  _id: string;
  userId: string;
  name: string;
  description?: string;
  isActive: boolean;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentExecutionSelectionContext {
  agentInstance: AgentInstance | undefined;
  workflowId: string | undefined;
  selectedToolIds: string[];
  scopedFunctions: UserFunction[];
}

export interface ResolvedAgentExecutionSelectionContext extends AgentExecutionSelectionContext {
  storedPrototype: Agent | undefined;
  resolvedAgent: Agent | null;
}

/**
 * Design Domain Store - Gère les prototypes et définitions statiques
 * Responsabilité : CRUD des agents, configuration des workflows,
 * données persistantes et sérialisables
 *
 * PHASE 1A: Séparation Prototype vs Instance
 * PHASE 2: Multiple Workflows Management
 */
interface DesignStore {
  // Current robot context for governance
  currentRobotId: RobotId;

  // Agents (prototypes)
  agents: Agent[];
  selectedAgentId: string | null;

  // Agent Instances (instances des prototypes dans les workflows)
  agentInstances: AgentInstance[];

  // V2 Workflow Design
  nodes: V2WorkflowNode[];
  edges: V2WorkflowEdge[];
  // US-EZIM-G1-01 : synchro par edge (source unique = ce store ; RF n'est qu'une projection)
  edgeSyncStatus: Record<string, EdgeSyncStatus>;

  // ⭐ PHASE 2: Multiple Workflows
  workflows: Workflow[];
  currentWorkflowId: string | null;
  viewportFitHistory: Record<string, string>;
  isLoadingWorkflows: boolean;
  workflowLoadError: string | null;

  // Actions - Robot Context
  setCurrentRobot: (robotId: RobotId) => void;

  // Actions - Agents (Prototypes) with Governance
  addAgent: (agent: Omit<Agent, 'id' | 'creator_id' | 'created_at' | 'updated_at'>) => {
    success: boolean;
    error?: string;
    agentId?: string;
  };
  updateAgent: (id: string, agent: Partial<Agent>) => { success: boolean; error?: string };
  updateAgentId: (tempId: string, realObjectId: string) => { success: boolean; error?: string };
  deleteAgent: (id: string, options?: { deleteInstances?: boolean }) => { success: boolean; error?: string };
  selectAgent: (id: string | null) => void;

  // Actions - Agent Instances
  addAgentInstance: (prototypeId: string, position: { x: number; y: number }, name?: string, workflowId?: string) => string;
  updateAgentInstance: (id: string, updates: Partial<AgentInstance>) => void;
  updateInstanceId: (tempId: string, realId: string) => void;
  updateInstanceConfig: (id: string, configUpdates: Partial<AgentInstance['configuration_json']>) => void;
  deleteAgentInstance: (id: string) => void;
  getResolvedInstance: (instanceId: string) => ResolvedAgentInstance | undefined;
  getInstancesOfPrototype: (prototypeId: string) => AgentInstance[];
  getInstanceCount: (prototypeId: string) => number;

  // PHASE 1B: Orphan detection and cleanup
  detectOrphanedInstances: () => AgentInstance[];
  cleanupOrphanedInstances: () => number;
  validateWorkflowIntegrity: () => { orphanedNodes: V2WorkflowNode[]; fixedCount: number };
  getDiagnostics: () => {
    prototypes: number;
    instances: number;
    nodes: number;
    orphanedInstances: number;
    integrity: string;
  };
  getPrototypeImpact: (prototypeId: string) => {
    instanceCount: number;
    nodeCount: number;
    instances: AgentInstance[];
    nodes: V2WorkflowNode[];
  };

  // Actions - Workflow Design
  addNode: (node: Omit<V2WorkflowNode, 'id'>) => void;
  updateNode: (id: string, updates: Partial<V2WorkflowNode>) => void;
  deleteNode: (id: string) => void;
  // US-EZIM-G1-01 : addEdge retourne l'id (temporaire ou fourni) pour la réconciliation serveur.
  addEdge: (edge: Omit<V2WorkflowEdge, 'id'> & { id?: string }) => string;
  deleteEdge: (id: string) => void;
  updateEdge: (id: string, updates: Partial<V2WorkflowEdge>) => void;
  // US-EZIM-G1-01 : réconcilie l'id temporaire client avec l'id serveur à l'acquittement.
  reconcileEdgeId: (tempId: string, serverEdge: V2WorkflowEdge) => void;
  setEdgeSyncStatus: (id: string, status: EdgeSyncStatus) => void;

  // Utility
  getAgentsByRobot: (robotId: RobotId) => Agent[];
  clearWorkflow: () => void;

  // ⭐ ÉTAPE 2.2-2.3: Reset & Hydration
  resetAll: () => void;
  hydrateFromServer: (data: {
    agents?: Agent[];
    agentInstances?: AgentInstance[];
    nodes?: V2WorkflowNode[];
    edges?: V2WorkflowEdge[];
  }) => void;

  // ⭐ Direct setters for testing and hydration
  setAgents: (agents: Agent[]) => void;
  setAgentInstances: (instances: AgentInstance[]) => void;
  setNodes: (nodes: V2WorkflowNode[]) => void;
  setEdges: (edges: V2WorkflowEdge[]) => void;

  // ⭐ PHASE 2: Multiple Workflows Actions
  setWorkflows: (workflows: Workflow[]) => void;
  setCurrentWorkflowId: (id: string | null) => void;
  markWorkflowViewportFit: (workflowId: string, signature: string) => void;
  clearWorkflowViewportFit: (workflowId: string) => void;
  loadUserWorkflows: () => Promise<void>;
  createWorkflow: (name: string, description?: string) => Promise<Workflow>;
  updateWorkflow: (id: string, name: string, description?: string, isDefault?: boolean) => Promise<void>;
  deleteWorkflow: (id: string) => Promise<void>;
  getActiveWorkflow: () => Workflow | undefined;
  getWorkflowStats: (id: string) => Promise<{ agentInstanceCount: number; nodeCount: number } | null>;
}

export function selectAgentExecutionSelectionContext(
  state: Pick<DesignStore, 'agentInstances'>,
  agent: Agent | null,
  instanceId: string | undefined,
  availableFunctions: UserFunction[],
): AgentExecutionSelectionContext {
  const agentInstances = state.agentInstances ?? [];
  const agentInstance = instanceId ? agentInstances.find((instance) => instance.id === instanceId) : undefined;

  if (!agent) {
    return {
      agentInstance,
      workflowId: agentInstance?.workflowId,
      selectedToolIds: [],
      scopedFunctions: [],
    };
  }

  return {
    agentInstance,
    workflowId: agentInstance?.workflowId,
    selectedToolIds: resolveAgentSelectedToolIds(agent, agentInstance),
    scopedFunctions: resolveAgentToolScope(agent, agentInstance, availableFunctions),
  };
}

export function selectStoredAgentPrototype(state: Pick<DesignStore, 'agents'>, agentId: string | undefined): Agent | undefined {
  const agents = state.agents ?? [];

  return agentId ? agents.find((candidate) => candidate.id === agentId) : undefined;
}

export function selectResolvedAgentExecutionSelectionContext(
  state: Pick<DesignStore, 'agents' | 'agentInstances'>,
  agent: Agent | null,
  instanceId: string | undefined,
  availableFunctions: UserFunction[],
): ResolvedAgentExecutionSelectionContext {
  const storedPrototype = selectStoredAgentPrototype(state, agent?.id);
  const resolvedAgent = storedPrototype ?? agent;
  const selectionContext = selectAgentExecutionSelectionContext(state, resolvedAgent, instanceId, availableFunctions);

  return {
    storedPrototype,
    resolvedAgent,
    ...selectionContext,
  };
}

export function selectResolvedAgentHasToolNamed(
  state: Pick<DesignStore, 'agents' | 'agentInstances'>,
  agent: Agent | null,
  instanceId: string | undefined,
  availableFunctions: UserFunction[],
  toolName: string,
): boolean {
  const { resolvedAgent, agentInstance } = selectResolvedAgentExecutionSelectionContext(state, agent, instanceId, availableFunctions);

  return resolvedAgent ? hasSelectedToolNamed(resolvedAgent, agentInstance, availableFunctions, toolName) : false;
}

/** US-EZIM-G1-01 : ids des edges connectés à un ensemble de nœuds. */
const collectEdgeIdsForNodes = (edges: V2WorkflowEdge[], nodeIds: string[]): string[] =>
  edges.filter((edge) => nodeIds.includes(edge.source) || nodeIds.includes(edge.target)).map((edge) => edge.id);

/** US-EZIM-G1-01 : retire les statuts de synchro des edges supprimées. */
const omitEdgeSyncStatus = (status: Record<string, EdgeSyncStatus>, removedIds: string[]): Record<string, EdgeSyncStatus> => {
  const removed = new Set(removedIds);
  const next: Record<string, EdgeSyncStatus> = {};
  for (const [key, value] of Object.entries(status)) {
    if (!removed.has(key)) {
      next[key] = value;
    }
  }
  return next;
};

export const useDesignStore = create<DesignStore>((set, get) => ({
  // Initial state with governance
  currentRobotId: RobotId.Archi, // Default to Archi for agent creation
  agents: [],
  selectedAgentId: null,
  agentInstances: [],
  nodes: [],
  edges: [],
  edgeSyncStatus: {},

  // ⭐ PHASE 2: Multiple Workflows - Initial state
  workflows: [],
  currentWorkflowId: null,
  viewportFitHistory: {},
  isLoadingWorkflows: false,
  workflowLoadError: null,

  // Robot context actions
  setCurrentRobot: (robotId) => set({ currentRobotId: robotId }),

  // Agent actions with governance
  addAgent: (agentData) => {
    const state = get();
    const currentTime = new Date().toISOString();

    // Create full agent object with governance metadata
    const fullAgent: Agent = {
      ...agentData,
      id: `agent-${Date.now()}`,
      creator_id: state.currentRobotId,
      created_at: currentTime,
      updated_at: currentTime,
    };

    // Validate governance
    const validation = GovernanceService.enforceGovernance(fullAgent, 'agent', 'create', state.currentRobotId);

    if (!validation.success) {
      return {
        success: false,
        error: validation.error,
      };
    }

    // Add agent if validation passes
    set((state) => ({
      agents: [...state.agents, fullAgent],
    }));

    return {
      success: true,
      agentId: fullAgent.id,
    };
  },

  updateAgent: (id, updates) => {
    const state = get();

    // Governance validation
    const validation = GovernanceService.enforceGovernance({ creator_id: state.currentRobotId }, 'agent', 'modify', state.currentRobotId);

    if (!validation.success) {
      return {
        success: false,
        error: validation.error,
      };
    }

    set((state) => {
      // Add updated_at timestamp for modifications
      const updatesWithTimestamp = {
        ...updates,
        updated_at: new Date().toISOString(),
      };

      // PRINCIPE DE NON-AFFECTATION STRICT:
      // Seule la définition du prototype est modifiée.
      // Les instances existantes conservent TOUTES leurs configurations actuelles.
      // Seules les FUTURES instances créées après cette modification utiliseront la nouvelle définition.

      const updatedAgents = state.agents.map((agent) => (agent.id === id ? { ...agent, ...updatesWithTimestamp } : agent));

      // NE PAS MODIFIER les instances existantes - elles restent inchangées
      // Ceci garantit que les agents déployés conservent leurs configurations personnalisées

      return {
        agents: updatedAgents,
        // agentInstances: INCHANGÉS - principe de non-affectation
        // nodes: INCHANGÉS - principe de non-affectation
      };
    });

    return { success: true };
  },

  /**
   * Replace temporary agent ID (created locally) with real ObjectId from backend
   * Called after successful API creation of AgentPrototype
   */
  updateAgentId: (tempId, realObjectId) => {
    const state = get();

    // Find agent with tempId
    const agentToUpdate = state.agents.find((a) => a.id === tempId);
    if (!agentToUpdate) {
      return {
        success: false,
        error: `Agent avec ID temporaire "${tempId}" non trouvé`,
      };
    }

    // Update agent ID in agents array
    set((state) => ({
      agents: state.agents.map((agent) => (agent.id === tempId ? { ...agent, id: realObjectId } : agent)),
      // Update all instances that reference this prototype
      agentInstances: state.agentInstances.map((instance) =>
        instance.prototypeId === tempId ? { ...instance, prototypeId: realObjectId } : instance,
      ),
      // Update selected agent if it's the one being updated
      selectedAgentId: state.selectedAgentId === tempId ? realObjectId : state.selectedAgentId,
      // Note: V2WorkflowNodes reference agents via data.agent.id, but those are local state nodes
      // They should automatically use the updated agent object
    }));

    console.debug(`[useDesignStore] ✅ Updated agent ID: "${tempId}" → "${realObjectId}"`);
    return { success: true };
  },

  deleteAgent: (id, options = { deleteInstances: true }) => {
    const state = get();

    // Governance validation
    const validation = GovernanceService.enforceGovernance({ creator_id: state.currentRobotId }, 'agent', 'delete', state.currentRobotId);

    if (!validation.success) {
      return {
        success: false,
        error: validation.error,
      };
    }

    if (options.deleteInstances) {
      // Suppression complète : prototype + instances + nodes
      const instancesToDelete = state.agentInstances.filter((instance) => instance.prototypeId === id).map((instance) => instance.id);

      // Identify nodes to delete (nodes with instances belonging to this prototype)
      const nodesToDelete = state.nodes
        .filter((node) => {
          const instanceId = node.data.agentInstance?.id;
          return instanceId && instancesToDelete.includes(instanceId);
        })
        .map((node) => node.id);

      set((state) => ({
        agents: state.agents.filter((agent) => agent.id !== id),
        selectedAgentId: state.selectedAgentId === id ? null : state.selectedAgentId,
        // Remove related instances
        agentInstances: state.agentInstances.filter((instance) => instance.prototypeId !== id),
        // Remove related nodes
        nodes: state.nodes.filter((node) => !nodesToDelete.includes(node.id)),
        // Remove related edges (edges connected to deleted nodes)
        edges: state.edges.filter((edge) => !nodesToDelete.includes(edge.source) && !nodesToDelete.includes(edge.target)),
        edgeSyncStatus: omitEdgeSyncStatus(state.edgeSyncStatus, collectEdgeIdsForNodes(state.edges, nodesToDelete)),
      }));
    } else {
      // Suppression du prototype uniquement : les instances deviennent orphelines
      set((state) => ({
        agents: state.agents.filter((agent) => agent.id !== id),
        selectedAgentId: state.selectedAgentId === id ? null : state.selectedAgentId,
        // Ne PAS supprimer les instances ni les nodes - ils restent orphelins
      }));
    }

    // PHASE 1B: Additional integrity validation after deletion
    setTimeout(() => {
      const { fixedCount } = get().validateWorkflowIntegrity();
      if (fixedCount > 0) {
        console.debug(`🔧 Post-deletion cleanup: fixed ${fixedCount} additional orphaned nodes`);
      }
    }, 0);

    return { success: true };
  },

  selectAgent: (id) => set({ selectedAgentId: id }),

  // Agent Instance actions
  addAgentInstance: (prototypeId, position, name, workflowId) => {
    const prototype = get().agents.find((a) => a.id === prototypeId);
    if (!prototype) throw new Error(`Prototype ${prototypeId} not found`);

    const instanceId = `instance-${Date.now()}`;

    // 🔥 CLONAGE PROFOND : Configuration indépendante du prototype
    const configuration_json = {
      role: prototype.role,
      model: prototype.model,
      llmProvider: prototype.llmProvider,
      systemPrompt: prototype.systemPrompt,
      tools: JSON.parse(JSON.stringify(prototype.tools || [])), // Deep clone
      outputConfig: prototype.outputConfig ? JSON.parse(JSON.stringify(prototype.outputConfig)) : undefined,
      webSearchParams: JSON.parse(JSON.stringify(prototype.webSearchParams || defaultWebSearchParams)),
      capabilities: prototype.capabilities ? [...prototype.capabilities] : undefined,
      historyConfig: prototype.historyConfig ? JSON.parse(JSON.stringify(prototype.historyConfig)) : undefined,
      // J9-LLM / US-J9-09 : config LLM autonome (copy-on-write) — l'instance reste
      // exécutable même si le prototype évolue ou est supprimé
      llmExecutionConfig: prototype.llmExecutionConfig ? JSON.parse(JSON.stringify(prototype.llmExecutionConfig)) : undefined,
      position,
      // Sections futures
      links: [],
      tasks: [],
      logs: [],
      errors: [],
    };

    const instance: AgentInstance = {
      id: instanceId,
      prototypeId,
      // J9-LLM / US-J9-09 : detach-on-edit — version du prototype figée, aucun champ personnalisé
      prototypeVersion: prototype.updated_at || undefined,
      customizedFields: [],
      workflowId, // ⭐ NOUVEAU: Stocker workflowId pour persistance journal
      name: name || prototype.name,
      position,
      isMinimized: false,
      isMaximized: false,
      configuration_json, // ✅ Configuration clonée et isolée
    };

    set((state) => ({
      agentInstances: [...state.agentInstances, instance],
    }));

    return instanceId;
  },

  updateAgentInstance: (id, updates) =>
    set((state) => ({
      agentInstances: state.agentInstances.map((instance) => (instance.id === id ? { ...instance, ...updates } : instance)),
    })),

  /**
   * Replace temporary instance ID (created locally) with real ID from backend
   * Called after successful API creation of AgentInstance
   *
   * ⭐ ÉTAPE 1 FIX: Also renames the node ID from 'node-tempId' to 'node-realId'
   * This ensures node.id matches instance.id, fixing "Instance non trouvée" errors
   */
  updateInstanceId: (tempId, realId) =>
    set((state) => ({
      agentInstances: state.agentInstances.map((instance) => (instance.id === tempId ? { ...instance, id: realId } : instance)),
      // ⭐ CRITICAL: Update nodes that reference this instance
      // Both rename the node ID itself AND update the instance reference inside
      nodes: state.nodes.map((node) => {
        // Check if node references this instance (by old tempId)
        if (node.data.agentInstance?.id === tempId) {
          return {
            ...node,
            // ⭐ ÉTAPE 1 FIX: Rename the node ID itself from 'node-tempId' to 'node-realId'
            id: `node-${realId}`,
            data: {
              ...node.data,
              agentInstance: {
                ...node.data.agentInstance,
                id: realId, // Also update the instance reference inside
              },
            },
          };
        }
        return node;
      }),
    })),

  updateInstanceConfig: (id, configUpdates) =>
    set((state) => ({
      agentInstances: state.agentInstances.map((instance) => {
        if (instance.id !== id) return instance;

        // Fusionner les mises à jour avec la configuration existante
        const updatedConfig: AgentInstance['configuration_json'] = instance.configuration_json
          ? { ...instance.configuration_json, ...configUpdates }
          : (configUpdates as AgentInstance['configuration_json']);

        return { ...instance, configuration_json: updatedConfig };
      }),
    })),

  deleteAgentInstance: (id) =>
    set((state) => {
      // Find nodes to delete (nodes with this instance)
      const nodesToDelete = state.nodes.filter((node) => node.data.agentInstance?.id === id).map((node) => node.id);

      return {
        agentInstances: state.agentInstances.filter((instance) => instance.id !== id),
        nodes: state.nodes.filter((node) => node.data.agentInstance?.id !== id),
        // Also delete edges connected to these nodes
        edges: state.edges.filter((edge) => !nodesToDelete.includes(edge.source) && !nodesToDelete.includes(edge.target)),
        edgeSyncStatus: omitEdgeSyncStatus(state.edgeSyncStatus, collectEdgeIdsForNodes(state.edges, nodesToDelete)),
      };
    }),

  getResolvedInstance: (instanceId) => {
    const state = get();
    const instance = state.agentInstances.find((i) => i.id === instanceId);
    if (!instance) return undefined;

    const prototype = state.agents.find((a) => a.id === instance.prototypeId);
    if (!prototype) return undefined;

    return { instance, prototype };
  },

  getInstancesOfPrototype: (prototypeId) => {
    // Return all instances of this prototype (they should match nodes 1:1 if cleanup is correct)
    return get().agentInstances.filter((instance) => instance.prototypeId === prototypeId);
  },

  getInstanceCount: (prototypeId) => {
    // Use the same logic as getInstancesOfPrototype to count only deployed instances
    return get().getInstancesOfPrototype(prototypeId).length;
  },

  // PHASE 1B: Orphan detection and cleanup
  detectOrphanedInstances: () => {
    const { agentInstances, agents } = get();
    const existingPrototypeIds = new Set(agents.map((agent) => agent.id));

    return agentInstances.filter((instance) => !existingPrototypeIds.has(instance.prototypeId));
  },

  cleanupOrphanedInstances: () => {
    const orphanedInstances = get().detectOrphanedInstances();
    const orphanedIds = orphanedInstances.map((instance) => instance.id);

    if (orphanedIds.length > 0) {
      set((state) => ({
        agentInstances: state.agentInstances.filter((instance) => !orphanedIds.includes(instance.id)),
      }));

      console.debug(`🧹 Cleaned up ${orphanedIds.length} orphaned instances:`, orphanedIds);
    }

    return orphanedIds.length;
  },

  validateWorkflowIntegrity: () => {
    const { nodes, agentInstances } = get();
    const existingInstanceIds = new Set(agentInstances.map((instance) => instance.id));

    // Find workflow nodes with missing agent instances
    const orphanedNodes = nodes.filter((node) => node.data.agentInstance && !existingInstanceIds.has(node.data.agentInstance.id));

    // Auto-fix by removing orphaned nodes
    if (orphanedNodes.length > 0) {
      const orphanedNodeIds = orphanedNodes.map((node) => node.id);
      set((state) => ({
        nodes: state.nodes.filter((node) => !orphanedNodeIds.includes(node.id)),
        edges: state.edges.filter((edge) => !orphanedNodeIds.includes(edge.source) && !orphanedNodeIds.includes(edge.target)),
        edgeSyncStatus: omitEdgeSyncStatus(state.edgeSyncStatus, collectEdgeIdsForNodes(state.edges, orphanedNodeIds)),
      }));

      console.debug(`🔧 Fixed ${orphanedNodes.length} orphaned workflow nodes:`, orphanedNodeIds);
    }

    return { orphanedNodes, fixedCount: orphanedNodes.length };
  },

  getDiagnostics: () => {
    const { agents, agentInstances, nodes } = get();
    const orphanedInstances = get().detectOrphanedInstances();
    const agentInstanceNodes = nodes.filter((node) => node.data.agentInstance);

    return {
      prototypes: agents.length,
      instances: agentInstances.length,
      nodes: nodes.length,
      orphanedInstances: orphanedInstances.length,
      integrity:
        orphanedInstances.length === 0 && agentInstanceNodes.length === agentInstances.length
          ? 'OK'
          : `${orphanedInstances.length} orphaned instances, ${agentInstanceNodes.length}/${agentInstances.length} instances in workflow`,
    };
  },

  getPrototypeImpact: (prototypeId) => {
    const state = get();

    // 1. Trouver les nodes actuellement déployés pour ce prototype
    const affectedNodes = state.nodes.filter((node) => node.data.agentInstance?.prototypeId === prototypeId);

    // 2. Extraire les IDs des instances actuellement déployées
    const deployedInstanceIds = new Set(affectedNodes.map((node) => node.data.agentInstance?.id).filter(Boolean) as string[]);

    // 3. Ne compter que les instances qui sont effectivement déployées sur le workflow
    const affectedInstances = state.agentInstances.filter(
      (instance) => instance.prototypeId === prototypeId && deployedInstanceIds.has(instance.id),
    );

    return {
      instanceCount: affectedInstances.length, // Nombre réel d'instances déployées
      nodeCount: affectedNodes.length,
      instances: affectedInstances,
      nodes: affectedNodes,
    };
  },

  // Workflow design actions
  addNode: (nodeData) =>
    set((state) => ({
      nodes: [...state.nodes, { ...nodeData, id: `node-${Date.now()}` }],
    })),

  updateNode: (id, updates) =>
    set((state) => ({
      nodes: state.nodes.map((node) => (node.id === id ? { ...node, ...updates } : node)),
    })),

  deleteNode: (id) =>
    set((state) => {
      // Find the node being deleted to get its instance ID
      const nodeToDelete = state.nodes.find((node) => node.id === id);
      const instanceId = nodeToDelete?.data.agentInstance?.id;

      const removedEdgeIds = collectEdgeIdsForNodes(state.edges, [id]);
      return {
        nodes: state.nodes.filter((node) => node.id !== id),
        edges: state.edges.filter((edge) => edge.source !== id && edge.target !== id),
        edgeSyncStatus: omitEdgeSyncStatus(state.edgeSyncStatus, removedEdgeIds),
        // CRITICAL: Also delete the associated agentInstance to maintain consistency
        agentInstances: instanceId ? state.agentInstances.filter((instance) => instance.id !== instanceId) : state.agentInstances,
      };
    }),

  // US-EZIM-G1-01 : le store est la source unique — addEdge génère un id client (uuid) et
  // marque l'edge "saving" ; la persistance V2 réconcilie ensuite via reconcileEdgeId.
  addEdge: (edgeData) => {
    const id =
      edgeData.id ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `edge-${crypto.randomUUID()}`
        : `edge-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    set((state) => ({
      edges: [...state.edges, { ...edgeData, id }],
      edgeSyncStatus: { ...state.edgeSyncStatus, [id]: 'saving' },
    }));
    return id;
  },

  deleteEdge: (id) =>
    set((state) => ({
      edges: state.edges.filter((edge) => edge.id !== id),
      edgeSyncStatus: omitEdgeSyncStatus(state.edgeSyncStatus, [id]),
    })),

  updateEdge: (id, updates) =>
    set((state) => ({
      edges: state.edges.map((edge) => (edge.id === id ? { ...edge, ...updates, id } : edge)),
    })),

  reconcileEdgeId: (tempId, serverEdge) =>
    set((state) => {
      const tempStatus = state.edgeSyncStatus[tempId];
      const edgeSyncStatus: Record<string, EdgeSyncStatus> = { ...state.edgeSyncStatus };
      delete edgeSyncStatus[tempId];
      if (tempStatus && tempStatus !== 'saved') {
        edgeSyncStatus[serverEdge.id] = tempStatus;
      }
      return {
        edges: state.edges.map((edge) =>
          edge.id === tempId ? { ...edge, id: serverEdge.id, source: serverEdge.source, target: serverEdge.target } : edge,
        ),
        edgeSyncStatus,
      };
    }),

  setEdgeSyncStatus: (id, status) =>
    set((state) => ({
      edgeSyncStatus: { ...state.edgeSyncStatus, [id]: status },
    })),

  // Utility functions
  getAgentsByRobot: (_robotId) => {
    const state = get();
    // TODO: Implement robot-specific filtering logic
    return state.agents;
  },

  clearWorkflow: () =>
    set({
      nodes: [],
      edges: [],
      edgeSyncStatus: {},
    }),

  // ⭐ PHASE 2: Multiple Workflows Actions
  setWorkflows: (workflows) => set({ workflows }),

  setCurrentWorkflowId: (id) => set({ currentWorkflowId: id }),

  markWorkflowViewportFit: (workflowId, signature) =>
    set((state) => ({
      viewportFitHistory: {
        ...state.viewportFitHistory,
        [workflowId]: signature,
      },
    })),

  clearWorkflowViewportFit: (workflowId) =>
    set((state) => {
      if (!state.viewportFitHistory[workflowId]) {
        return {};
      }

      const nextHistory = { ...state.viewportFitHistory };
      delete nextHistory[workflowId];
      return { viewportFitHistory: nextHistory };
    }),

  /**
   * Load all workflows for the current user
   * ⭐ V2: Utilise apiClient (auth + baseURL automatiques)
   */
  loadUserWorkflows: async () => {
    set({ isLoadingWorkflows: true, workflowLoadError: null });
    try {
      console.debug('[Workflows] Attempting GET /api/workflows via apiClient');

      const { data } = await apiClient.get<Workflow[] | { workflows?: Workflow[] }>('/api/workflows');
      const workflows: Workflow[] = Array.isArray(data) ? data : data.workflows || [];

      console.debug(`[Workflows] Primary endpoint returned ${workflows.length} workflows`);

      // Auto-select active workflow
      const activeWorkflow = workflows.find((w: Workflow) => w.isActive);

      set({
        workflows,
        currentWorkflowId: activeWorkflow?._id || (workflows.length > 0 ? workflows[0]._id : null),
        isLoadingWorkflows: false,
        workflowLoadError: null,
      });

      console.debug('[Workflows] State updated successfully');
    } catch {
      // ⭐ ROBUST FALLBACK: Try workspace endpoint if primary fails
      console.warn('[Workflows] Primary endpoint failed, attempting fallback to /api/user/workspace');
      try {
        const { data: workspaceData } = await apiClient.get<{
          workflow?: Partial<Workflow> & { id?: string };
          metadata?: { userId?: string };
        }>('/api/user/workspace');
        const currentWorkflow = workspaceData.workflow;
        if (!currentWorkflow) {
          throw new Error('No workflow in workspace response');
        }

        const workflows: Workflow[] = [
          {
            _id: currentWorkflow._id || currentWorkflow.id,
            userId: workspaceData.metadata?.userId || '',
            name: currentWorkflow.name,
            description: currentWorkflow.description || '',
            isActive: currentWorkflow.isActive,
            isDefault: currentWorkflow.isDefault || false,
            createdAt: currentWorkflow.createdAt,
            updatedAt: currentWorkflow.updatedAt,
          },
        ];

        set({
          workflows,
          currentWorkflowId: workflows[0]._id,
          isLoadingWorkflows: false,
          workflowLoadError: null,
        });
        console.debug('[Workflows] Successfully loaded 1 workflow via fallback endpoint');
      } catch (fallbackError) {
        const errorMsg = fallbackError instanceof Error ? fallbackError.message : 'Unknown error loading workflows';
        console.error('[Workflows] Fatal error:', errorMsg);
        set({ workflowLoadError: errorMsg, isLoadingWorkflows: false });
        throw fallbackError;
      }
    }
  },

  /**
   * Create new workflow
   * ⭐ V2: Utilise apiClient
   */
  createWorkflow: async (name: string, description?: string): Promise<Workflow> => {
    set({ isLoadingWorkflows: true, workflowLoadError: null });
    try {
      const { data: newWorkflow } = await apiClient.post<Workflow>('/api/workflows', { name, description });

      set((state) => ({
        workflows: [...state.workflows, newWorkflow],
        isLoadingWorkflows: false,
      }));

      return newWorkflow;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      set({ workflowLoadError: msg, isLoadingWorkflows: false });
      throw error;
    }
  },

  /**
   * Update workflow (name/description/isDefault)
   * ⭐ V4: Accepte isDefault optionnel pour changer le workflow par défaut
   */
  updateWorkflow: async (id: string, name: string, description?: string, isDefault?: boolean) => {
    set({ isLoadingWorkflows: true, workflowLoadError: null });
    try {
      const body: Record<string, unknown> = { name, description };
      if (isDefault !== undefined) {
        body.isDefault = isDefault;
      }
      const { data: updatedWorkflow } = await apiClient.put<Workflow>(`/api/workflows/${id}`, body);

      set((state) => {
        let updatedWorkflows = state.workflows.map((w) => (w._id === id ? updatedWorkflow : w));

        // ⭐ V4: Si isDefault=true, retirer isDefault des autres workflows localement
        if (isDefault === true) {
          updatedWorkflows = updatedWorkflows.map((w) =>
            w._id === id ? { ...w, ...updatedWorkflow, isDefault: true } : { ...w, isDefault: false },
          );
        }

        return {
          workflows: updatedWorkflows,
          isLoadingWorkflows: false,
        };
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      set({ workflowLoadError: msg, isLoadingWorkflows: false });
      throw error;
    }
  },

  /**
   * Delete workflow - with cascade handling
   * ⭐ V2: Utilise apiClient
   */
  deleteWorkflow: async (id: string) => {
    set({ isLoadingWorkflows: true, workflowLoadError: null });
    try {
      await apiClient.delete(`/api/workflows/${id}`);

      set((state) => {
        const remaining = state.workflows.filter((w) => w._id !== id);

        // If current workflow was deleted, auto-select another
        let nextWorkflowId = state.currentWorkflowId;
        if (state.currentWorkflowId === id && remaining.length > 0) {
          nextWorkflowId = remaining[0]._id;
        }

        return {
          workflows: remaining,
          currentWorkflowId: nextWorkflowId,
          isLoadingWorkflows: false,
        };
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      set({ workflowLoadError: msg, isLoadingWorkflows: false });
      throw error;
    }
  },

  /**
   * Get currently active workflow
   */
  getActiveWorkflow: () => {
    const state = get();
    if (!state.currentWorkflowId) return undefined;
    return state.workflows.find((w) => w._id === state.currentWorkflowId);
  },

  /**
   * Get workflow statistics (agent/node counts)
   * ⭐ V2: Utilise apiClient
   */
  getWorkflowStats: async (id: string) => {
    try {
      const { data } = await apiClient.get<{ agentInstanceCount: number; nodeCount: number }>(`/api/workflows/${id}/stats`);
      return data;
    } catch (error) {
      console.error('Failed to fetch workflow stats:', error);
      return null;
    }
  },

  /**
   * ⭐ ÉTAPE 2.2: Reset complet du store pour wipe à la connexion
   * Appelé lors du login/logout pour éviter la fuite de données guest → auth
   */
  resetAll: () =>
    set({
      currentRobotId: RobotId.Archi,
      agents: [],
      selectedAgentId: null,
      agentInstances: [],
      nodes: [],
      edges: [],
      edgeSyncStatus: {},
      workflows: [],
      currentWorkflowId: null,
      viewportFitHistory: {},
      isLoadingWorkflows: false,
      workflowLoadError: null,
    }),

  /**
   * ⭐ ÉTAPE 2.3: Hydratation du store depuis les données serveur
   * Appelé après fetch /api/user/workspace
   */
  hydrateFromServer: (data: { agents?: Agent[]; agentInstances?: AgentInstance[]; nodes?: V2WorkflowNode[]; edges?: V2WorkflowEdge[] }) =>
    set({
      agents: data.agents || [],
      agentInstances: data.agentInstances || [],
      nodes: data.nodes || [],
      edges: data.edges || [],
      // US-EZIM-G1-01 : edges hydratées depuis le serveur = acquittées.
      edgeSyncStatus: Object.fromEntries((data.edges || []).map((edge) => [edge.id, 'saved' as EdgeSyncStatus])),
    }),

  /**
   * ⭐ Direct setters for testing and hydration
   */
  setAgents: (agents) => set({ agents }),
  setAgentInstances: (instances) => set({ agentInstances: instances }),
  setNodes: (nodes) => set({ nodes }),
  setEdges: (edges) =>
    set({
      edges,
      edgeSyncStatus: Object.fromEntries(edges.map((edge) => [edge.id, 'saved' as EdgeSyncStatus])),
    }),
}));

// PHASE 1B: Development debugging exposure
if (typeof window !== 'undefined') {
  (window as unknown as { __DESIGN_STORE__?: typeof useDesignStore }).__DESIGN_STORE__ = useDesignStore;
}
