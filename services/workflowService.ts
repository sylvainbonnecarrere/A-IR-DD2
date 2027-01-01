/**
 * @file workflowService.ts
 * @description Service de gestion des workflows avec basculement intelligent API/localStorage
 * @domain Design Domain - Data Persistence
 *
 * Ce service implémente une couche d'abstraction pour:
 * - Workflows authentifiés → API backend (MongoDB)
 * - Workflows invités → localStorage
 *
 * PATTERN: Service Layer (Orchestration)
 * - Encapsule la logique de persistance
 * - Permet basculement transparent API/localStorage
 * - Prêt pour l'architecture V2 des robots
 */

import type { V2WorkflowNode, V2WorkflowEdge, Workflow, RobotId } from '../types';
import { API_BASE_URL } from '../config/api.config';
const GUEST_WORKFLOW_KEY = 'guest_workflow_v1';
const GUEST_NODES_KEY = 'guest_workflow_nodes_v1';
const GUEST_EDGES_KEY = 'guest_workflow_edges_v1';

export interface PersistenceOptions {
  token?: string | null;
  isAuthenticated?: boolean;
}

/** Enregistrement de nœud tel que persisté en localStorage (champs legacy _id/workflowId). */
interface StoredWorkflowNode extends V2WorkflowNode {
  _id?: string;
  workflowId?: string;
  updatedAt?: Date;
}

/** Enregistrement d'edge tel que persisté en localStorage (champs legacy _id/workflowId). */
interface StoredWorkflowEdge extends V2WorkflowEdge {
  _id?: string;
  workflowId?: string;
}

/** Données d'entrée de createNode (legacy : robotId/label aussi acceptés en top-level). */
type NodeCreationInput = Partial<V2WorkflowNode> & {
  robotId?: string;
  label?: string;
};

/** Nœud tel que retourné par les routes V2 (`GET /:id/v2/graph`, `POST/PUT /:id/v2/nodes`). */
interface V2GraphNodePayload {
  id: string;
  type: string;
  position: { x: number; y: number };
  data?: Record<string, unknown> & { label?: string; robotId?: string };
}

/** Arête telle que retournée par les routes V2 (`GET /:id/v2/graph`, `POST/PUT /:id/v2/edges`). */
interface V2GraphEdgePayload {
  id: string;
  source: string;
  target: string;
  type?: V2WorkflowEdge['type'];
  animated?: boolean;
  label?: string;
  sourceHandle?: string;
  targetHandle?: string;
  clientEdgeId?: string;
}

/** Erreur HTTP structurée (statut + code métier + issues) levée par `_fetchFromAPI`. */
export interface WorkflowApiError extends Error {
  status?: number;
  code?: string;
  /** H6(b)/R2 : issues métier du 422 (ex. WEB_FETCH_GUARDRAILS_MISSING) — propagées pour un message actionnable. */
  issues?: unknown[];
}

/** Extrait le code métier (`code`) d'une erreur levée par `_fetchFromAPI`. */
export const getWorkflowApiErrorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error ? ((error as { code?: unknown }).code as string | undefined) : undefined;

/** Extrait le statut HTTP d'une erreur levée par `_fetchFromAPI`. */
export const getWorkflowApiErrorStatus = (error: unknown): number | undefined =>
  typeof error === 'object' && error !== null && 'status' in error
    ? ((error as { status?: unknown }).status as number | undefined)
    : undefined;

/** Extrait les issues métier (422) d'une erreur levée par `_fetchFromAPI` — H6(b)/R2 : 422 actionnable partout. */
export const getWorkflowApiErrorIssues = (error: unknown): unknown[] | undefined =>
  typeof error === 'object' && error !== null && 'issues' in error && Array.isArray((error as { issues?: unknown }).issues)
    ? ((error as { issues: unknown[] }).issues)
    : undefined;

/** Convertit le payload graphe V2 (serveur) en V2WorkflowNode (React Flow). */
const toV2Node = (raw: V2GraphNodePayload): V2WorkflowNode => ({
  id: String(raw.id),
  type: (raw.type || 'agent') as V2WorkflowNode['type'],
  position: raw.position || { x: 0, y: 0 },
  data: {
    robotId: (raw.data?.robotId || 'Archi') as RobotId,
    label: raw.data?.label || 'Node',
    ...(raw.data ?? {}),
  } as V2WorkflowNode['data'],
});

/** Convertit le payload arête V2 (serveur) en V2WorkflowEdge (React Flow). */
const toV2Edge = (raw: V2GraphEdgePayload): V2WorkflowEdge => ({
  id: String(raw.id),
  source: String(raw.source),
  target: String(raw.target),
  type: raw.type,
  sourceHandle: raw.sourceHandle,
  targetHandle: raw.targetHandle,
  clientEdgeId: raw.clientEdgeId,
  data: raw.label ? { label: raw.label } : undefined,
});

/** Exige un workflowId pour les mutations V2 en mode authentifié. */
const requireWorkflowId = (workflowId?: string): string => {
  if (!workflowId) {
    throw new Error('workflowId is required for authenticated V2 graph mutations');
  }
  return workflowId;
};

/**
 * Service: Workflows
 * Encapsule l'accès aux workflows avec basculement API/localStorage
 */
export const WorkflowService = {
  /**
   * Lister tous les workflows
   * - Mode authentifié: API GET /api/workflows
   * - Mode invité: localStorage
   */
  async getAllWorkflows(options: PersistenceOptions): Promise<Workflow[]> {
    if (options.isAuthenticated && options.token) {
      return this._fetchFromAPI('/api/workflows', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${options.token}`,
        },
      });
    } else {
      return WorkflowService._loadFromStorage<Workflow[]>(GUEST_WORKFLOW_KEY, []);
    }
  },

  /**
   * Récupérer un workflow spécifique
   */
  async getWorkflow(workflowId: string, options: PersistenceOptions): Promise<Workflow | null> {
    if (options.isAuthenticated && options.token) {
      return this._fetchFromAPI(`/api/workflows/${workflowId}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${options.token}`,
        },
      });
    } else {
      const workflows = WorkflowService._loadFromStorage<Workflow[]>(GUEST_WORKFLOW_KEY, []);
      return workflows.find((w: Workflow) => w._id === workflowId) || null;
    }
  },

  /**
   * Créer un nouveau workflow
   */
  async createWorkflow(workflowData: Partial<Workflow>, options: PersistenceOptions): Promise<Workflow> {
    if (options.isAuthenticated && options.token) {
      return this._fetchFromAPI('/api/workflows', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${options.token}`,
        },
        body: JSON.stringify(workflowData),
      });
    } else {
      // Mode invité: générer un ID local
      const workflow: Workflow = {
        _id: `guest-workflow-${Date.now()}`,
        name: workflowData.name || 'New Workflow',
        description: workflowData.description,
        nodes: [],
        edges: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this._saveToStorage(GUEST_WORKFLOW_KEY, [workflow]);
      return workflow;
    }
  },

  /**
   * Mettre à jour un workflow
   */
  async updateWorkflow(workflowId: string, updates: Partial<Workflow>, options: PersistenceOptions): Promise<Workflow> {
    if (options.isAuthenticated && options.token) {
      return this._fetchFromAPI(`/api/workflows/${workflowId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${options.token}`,
        },
        body: JSON.stringify(updates),
      });
    } else {
      // Mode invité: mettre à jour dans localStorage
      const workflows = WorkflowService._loadFromStorage<Workflow[]>(GUEST_WORKFLOW_KEY, []);
      const index = workflows.findIndex((w: Workflow) => w._id === workflowId);

      if (index === -1) {
        throw new Error('Workflow not found');
      }

      const updated = {
        ...workflows[index],
        ...updates,
        updatedAt: new Date(),
      };

      workflows[index] = updated;
      this._saveToStorage(GUEST_WORKFLOW_KEY, workflows);
      return updated;
    }
  },

  /**
   * Supprimer un workflow
   */
  async deleteWorkflow(workflowId: string, options: PersistenceOptions): Promise<void> {
    if (options.isAuthenticated && options.token) {
      await this._fetchFromAPI(`/api/workflows/${workflowId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${options.token}`,
        },
      });
    } else {
      // Mode invité: supprimer de localStorage
      const workflows = WorkflowService._loadFromStorage<Workflow[]>(GUEST_WORKFLOW_KEY, []);
      const filtered = workflows.filter((w: Workflow) => w._id !== workflowId);
      this._saveToStorage(GUEST_WORKFLOW_KEY, filtered);
    }
  },

  /**
   * Activer/Désactiver un workflow
   */
  async setActiveWorkflow(workflowId: string, isActive: boolean, options: PersistenceOptions): Promise<Workflow> {
    return this.updateWorkflow(workflowId, { isActive }, options);
  },

  /**
   * Privé: Requête API générique
   */
  async _fetchFromAPI<T = unknown>(endpoint: string, init: RequestInit): Promise<T> {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({ error: 'Request failed' }));
      // US-EZIM-G1-01 : propage statut + code métier (409 EDGE_ALREADY_EXISTS /
      // DUPLICATE_GRAPH_EDGE, 422 INVALID_GRAPH_EDGE...) pour la réconciliation client.
      const error = new Error(errorBody.error || `API request failed: ${response.status}`) as WorkflowApiError;
      error.status = response.status;
      error.code = typeof errorBody.code === 'string' ? errorBody.code : undefined;
      // H6(b)/R2 (PR #213) : propage les issues du 422 (ex. WEB_FETCH_GUARDRAILS_MISSING
      // avec instanceName) — la réserve H6(b) « issues perdues » est corrigée.
      if (Array.isArray(errorBody.issues)) {
        error.issues = errorBody.issues;
      }
      throw error;
    }

    // Certains endpoints retournent vide (DELETE)
    if (response.status === 204) {
      return null;
    }

    return response.json();
  },

  /**
   * Privé: Charger depuis localStorage
   */
  _loadFromStorage<T>(key: string, defaultValue: T): T {
    try {
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) : defaultValue;
    } catch (err) {
      console.error(`Failed to load from localStorage: ${key}`, err);
      return defaultValue;
    }
  },

  /**
   * Privé: Sauvegarder en localStorage
   */
  _saveToStorage(key: string, data: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (err) {
      console.error(`Failed to save to localStorage: ${key}`, err);
    }
  },
};

/**
 * Service: Nodes de workflow
 * Gestion des nœuds avec persistence transparente
 */
export const WorkflowNodeService = {
  async getNodesByWorkflow(workflowId: string, options: PersistenceOptions): Promise<V2WorkflowNode[]> {
    if (options.isAuthenticated && options.token) {
      // US-J10-15 : graphe complet depuis le serveur (lecture V2 canonique).
      const response = await WorkflowService._fetchFromAPI<{ nodes?: V2GraphNodePayload[] }>(`/api/workflows/${workflowId}/v2/graph`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${options.token}`,
        },
      });
      return Array.isArray(response?.nodes) ? response.nodes.map(toV2Node) : [];
    } else {
      const nodes = WorkflowService._loadFromStorage<StoredWorkflowNode[]>(GUEST_NODES_KEY, []);
      return nodes.filter((n: StoredWorkflowNode) => n.workflowId === workflowId);
    }
  },

  async createNode(node: Partial<V2WorkflowNode>, options: PersistenceOptions, workflowId?: string): Promise<V2WorkflowNode> {
    if (options.isAuthenticated && options.token) {
      // US-J10-15 : création V2 canonique (transactionnelle côté serveur).
      const response = await WorkflowService._fetchFromAPI<{ node: V2GraphNodePayload }>(
        `/api/workflows/${requireWorkflowId(workflowId)}/v2/nodes`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${options.token}`,
          },
          body: JSON.stringify({
            nodeType: node.type || 'agent',
            position: node.position || { x: 0, y: 0 },
            uiConfig: node.data ? { label: node.data.label } : undefined,
            nodeData: node.data ? { ...node.data } : undefined,
          }),
        },
      );
      return toV2Node(response.node);
    } else {
      const nodes = WorkflowService._loadFromStorage<StoredWorkflowNode[]>(GUEST_NODES_KEY, []) as V2WorkflowNode[];
      // Construire un V2WorkflowNode valid avec les données fournies
      const newNode: V2WorkflowNode = {
        id: `node-${Date.now()}`,
        type: node.type || 'agent',
        position: node.position || { x: 0, y: 0 },
        data: {
          robotId: ((node as NodeCreationInput).robotId || node.data?.robotId || 'Archi') as RobotId,
          label: (node as NodeCreationInput).label || node.data?.label || 'New Node',
          isMinimized: node.data?.isMinimized,
          isMaximized: node.data?.isMaximized,
        },
      };
      nodes.push(newNode);
      WorkflowService._saveToStorage(GUEST_NODES_KEY, nodes);
      return newNode;
    }
  },

  async updateNode(
    nodeId: string,
    updates: Partial<V2WorkflowNode>,
    options: PersistenceOptions,
    workflowId?: string,
  ): Promise<V2WorkflowNode> {
    if (options.isAuthenticated && options.token) {
      // US-J10-15 : mise à jour V2 canonique (PUT /v2/nodes/:nodeId).
      const response = await WorkflowService._fetchFromAPI<{ node: V2GraphNodePayload }>(
        `/api/workflows/${requireWorkflowId(workflowId)}/v2/nodes/${nodeId}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${options.token}`,
          },
          body: JSON.stringify({
            position: updates.position || { x: 0, y: 0 },
            uiConfig: updates.data ? { label: updates.data.label } : undefined,
            nodeData: updates.data ? { ...updates.data } : undefined,
          }),
        },
      );
      return toV2Node(response.node);
    } else {
      const nodes = WorkflowService._loadFromStorage<StoredWorkflowNode[]>(GUEST_NODES_KEY, []);
      const index = nodes.findIndex((n: StoredWorkflowNode) => n._id === nodeId);
      if (index === -1) throw new Error('Node not found');

      const updated = { ...nodes[index], ...updates, updatedAt: new Date() };
      nodes[index] = updated;
      WorkflowService._saveToStorage(GUEST_NODES_KEY, nodes);
      return updated;
    }
  },

  async deleteNode(nodeId: string, options: PersistenceOptions, workflowId?: string): Promise<void> {
    if (options.isAuthenticated && options.token) {
      // US-J10-15 : suppression V2 canonique (cascade edges côté serveur).
      await WorkflowService._fetchFromAPI(`/api/workflows/${requireWorkflowId(workflowId)}/v2/nodes/${nodeId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${options.token}`,
        },
      });
    } else {
      const nodes = WorkflowService._loadFromStorage<StoredWorkflowNode[]>(GUEST_NODES_KEY, []);
      const filtered = nodes.filter((n: StoredWorkflowNode) => n._id !== nodeId);
      WorkflowService._saveToStorage(GUEST_NODES_KEY, filtered);
    }
  },
};

/**
 * Service: Edges (Connexions entre nœuds)
 */
export const WorkflowEdgeService = {
  async getEdgesByWorkflow(workflowId: string, options: PersistenceOptions): Promise<V2WorkflowEdge[]> {
    if (options.isAuthenticated && options.token) {
      const response = await WorkflowService._fetchFromAPI<{ edges?: V2GraphEdgePayload[] }>(`/api/workflows/${workflowId}/v2/graph`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${options.token}`,
        },
      });
      return Array.isArray(response?.edges) ? response.edges.map(toV2Edge) : [];
    } else {
      const edges = WorkflowService._loadFromStorage<StoredWorkflowEdge[]>(GUEST_EDGES_KEY, []);
      return edges.filter((e: StoredWorkflowEdge) => !e.workflowId || e.workflowId === workflowId);
    }
  },

  async createEdge(edge: Partial<V2WorkflowEdge>, options: PersistenceOptions, workflowId?: string): Promise<V2WorkflowEdge> {
    if (options.isAuthenticated && options.token) {
      // US-J10-15 : création V2 canonique (validation serveur : nœuds existants, pas de boucle → 422).
      const response = await WorkflowService._fetchFromAPI<{ edge: V2GraphEdgePayload }>(
        `/api/workflows/${requireWorkflowId(workflowId)}/v2/edges`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${options.token}`,
          },
          body: JSON.stringify({
            source: edge.source,
            target: edge.target,
            sourceHandle: edge.sourceHandle,
            targetHandle: edge.targetHandle,
            type: edge.type,
            label: edge.data?.label,
            // US-EZIM-G1-01 : idempotence — le serveur répond 409 EDGE_ALREADY_EXISTS
            // avec l'arête existante si cette clé a déjà été persistée.
            clientEdgeId: edge.clientEdgeId,
          }),
        },
      );
      return toV2Edge(response.edge);
    }

    const edges = WorkflowService._loadFromStorage<StoredWorkflowEdge[]>(GUEST_EDGES_KEY, []) as StoredWorkflowEdge[];
    const newEdge: StoredWorkflowEdge = {
      id: edge.id || `edge-${Date.now()}`,
      workflowId: workflowId,
      source: edge.source || '',
      target: edge.target || '',
      type: edge.type || 'default',
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
      clientEdgeId: edge.clientEdgeId,
      data: edge.data,
    };
    edges.push(newEdge);
    WorkflowService._saveToStorage(GUEST_EDGES_KEY, edges);
    return newEdge;
  },

  async deleteEdge(edgeId: string, options: PersistenceOptions, workflowId?: string): Promise<void> {
    if (options.isAuthenticated && options.token) {
      // US-J10-15 : suppression V2 canonique.
      await WorkflowService._fetchFromAPI(`/api/workflows/${requireWorkflowId(workflowId)}/v2/edges/${edgeId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${options.token}`,
        },
      });
      return;
    }

    const edges = WorkflowService._loadFromStorage<StoredWorkflowEdge[]>(GUEST_EDGES_KEY, []);
    const filtered = edges.filter((e: StoredWorkflowEdge) => e._id !== edgeId && e.id !== edgeId);
    WorkflowService._saveToStorage(GUEST_EDGES_KEY, filtered);
  },
};

export default {
  WorkflowService,
  WorkflowNodeService,
  WorkflowEdgeService,
};
