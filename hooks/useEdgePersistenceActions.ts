/**
 * @file useEdgePersistenceActions.ts
 * @description US-EZIM-G1-01 — persistance V2 des arêtes du canvas.
 *
 * `useDesignStore` est la source unique du graphe en édition ; React Flow n'est
 * qu'une projection. Toute connexion / suppression d'arête passe par ce hook :
 * - mode authentifié : POST/DELETE `/api/workflows/:id/v2/edges` (debounce 500 ms
 *   pour la création), réconciliation de l'id temporaire avec l'id serveur à
 *   l'acquittement, 409 → re-synchronisation depuis le serveur (jamais de doublon,
 *   jamais d'écrasement silencieux) ;
 * - mode guest : localStorage via `WorkflowEdgeService` (pas de persistance serveur).
 *
 * Aucun edge n'est marqué "saved" avant l'acquittement serveur en mode authentifié.
 */

import { useCallback, useRef } from 'react';
import type { Connection } from 'reactflow';
import { useDesignStore, type EdgeSyncStatus } from '../stores/useDesignStore';
import { WorkflowEdgeService, WorkflowNodeService, getWorkflowApiErrorCode, getWorkflowApiErrorStatus } from '../services/workflowService';
import type { V2WorkflowEdge } from '../types';

const CREATE_DEBOUNCE_MS = 500;

/** Retire le préfixe `node-` : repli legacy quand la résolution V2 est impossible. */
const toServerNodeId = (nodeId: string): string => (nodeId.startsWith('node-') ? nodeId.slice('node-'.length) : nodeId);

interface ServerNodeRefData {
  instanceId?: string;
  agentInstance?: { id?: string };
}

/**
 * US-EZIM-G1-05 : résout un id React Flow en id de nœud V2 serveur attendu par
 * `POST /v2/edges`, à partir des nœuds du graphe V2 canonique (lus UNE SEULE
 * fois par création). Les nœuds agent du store gardent l'identité d'hydratation
 * `node-<instanceId>` (US-J10-24) alors que l'API V2 attend le `_id` du
 * WorkflowNodeV2 — distinct de l'instanceId. Sans cette résolution, toute arête
 * dessinée vers un nœud agent était rejetée en 422 `INVALID_GRAPH_EDGE`.
 * Repli : `toServerNodeId` (comportement legacy) si le graphe n'a pas pu être lu.
 */
function resolveServerNodeId(reactFlowId: string, serverNodes: Awaited<ReturnType<typeof readServerGraphNodes>>): string {
  if (!reactFlowId.startsWith('node-')) return reactFlowId;
  if (!serverNodes) return toServerNodeId(reactFlowId);
  const instanceId = reactFlowId.slice('node-'.length);
  const match = serverNodes.find((node) => {
    const data = node.data as ServerNodeRefData | undefined;
    return data?.instanceId === instanceId || data?.agentInstance?.id === instanceId;
  });
  return match?.id ?? toServerNodeId(reactFlowId);
}

/** Lecture unique du graphe V2 canonique (null si indisponible → repli legacy). */
async function readServerGraphNodes(
  workflowId: string | null,
  options: { isAuthenticated: boolean; token: string | null },
): Promise<Awaited<ReturnType<typeof WorkflowNodeService.getNodesByWorkflow>> | null> {
  if (!workflowId || !options.isAuthenticated || !options.token) return null;
  try {
    return await WorkflowNodeService.getNodesByWorkflow(workflowId, {
      isAuthenticated: options.isAuthenticated,
      token: options.token,
    });
  } catch {
    return null;
  }
}

const newClientEdgeId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface UseEdgePersistenceActionsParams {
  isAuthenticated: boolean;
  accessToken: string | null;
  resolveCurrentWorkflowId: () => string | null;
}

export function useEdgePersistenceActions({ isAuthenticated, accessToken, resolveCurrentWorkflowId }: UseEdgePersistenceActionsParams) {
  const pendingCreateTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const persistCreate = useCallback(
    async (tempId: string, edgeInput: Omit<V2WorkflowEdge, 'id'>, clientEdgeId: string) => {
      const workflowId = resolveCurrentWorkflowId();
      const options = { isAuthenticated, token: accessToken };
      const { setEdgeSyncStatus, reconcileEdgeId } = useDesignStore.getState();

      // US-EZIM-G1-05 : refs React Flow → ids V2 serveur (nœuds agent
      // `node-<instanceId>`), avec UNE SEULE lecture du graphe V2.
      const serverNodes = await readServerGraphNodes(workflowId, options);
      const source = resolveServerNodeId(edgeInput.source, serverNodes);
      const target = resolveServerNodeId(edgeInput.target, serverNodes);

      try {
        const serverEdge = await WorkflowEdgeService.createEdge(
          {
            source,
            target,
            sourceHandle: edgeInput.sourceHandle,
            targetHandle: edgeInput.targetHandle,
            type: edgeInput.type,
            clientEdgeId,
            data: edgeInput.data,
          },
          options,
          workflowId ?? undefined,
        );
        // Conserver les refs React Flow locales dans le store : les ids serveur
        // (bare V2) ne résolvent pas les nœuds agent du store (`node-<instanceId>`)
        // — l'hydratation les re-résout au reload (US-J10-24).
        reconcileEdgeId(tempId, { ...serverEdge, source: edgeInput.source, target: edgeInput.target });
        setEdgeSyncStatus(serverEdge.id, 'saved');
        console.debug('[Edges] ✅ edge persistée V2:', { tempId, serverId: serverEdge.id });
      } catch (error) {
        const status = getWorkflowApiErrorStatus(error);
        const code = getWorkflowApiErrorCode(error);
        if (status === 409 || code === 'DUPLICATE_GRAPH_EDGE' || code === 'EDGE_ALREADY_EXISTS') {
          // US-EZIM-G1-01 : doublon → re-synchronise depuis le serveur, aucun doublon local.
          try {
            const workflowIdForFetch = resolveCurrentWorkflowId();
            if (workflowIdForFetch) {
              const serverEdges = await WorkflowEdgeService.getEdgesByWorkflow(workflowIdForFetch, options);
              const { edges, setEdges } = useDesignStore.getState();
              const stillPresent = edges.some((edge) => edge.id === tempId);
              if (stillPresent) {
                const match = serverEdges.find((serverEdge) => serverEdge.source === source && serverEdge.target === target);
                if (match) {
                  reconcileEdgeId(tempId, { ...match, source: edgeInput.source, target: edgeInput.target });
                  setEdgeSyncStatus(match.id, 'saved');
                } else {
                  setEdges(serverEdges);
                }
              } else {
                setEdgeSyncStatus(tempId, 'saved');
              }
            }
          } catch (syncError) {
            console.warn('[Edges] ⚠️ resync après 409 impossible:', syncError);
            setEdgeSyncStatus(tempId, 'conflict');
          }
          return;
        }
        // US-EZIM-G1-01 : backend down / session expirée → l'edge reste dirty, jamais "saved".
        console.warn('[Edges] ⚠️ persistance edge échouée (reste dirty):', { tempId, status, code });
        setEdgeSyncStatus(tempId, 'error');
      }
    },
    [accessToken, isAuthenticated, resolveCurrentWorkflowId],
  );

  /**
   * Connexion tracée sur le canvas : ajoute l'edge au store (source unique) puis
   * déclenche la persistance V2 debouncée (mode authentifié) ou localStorage (guest).
   * Retourne l'id temporaire de l'edge créée.
   */
  const handleConnect = useCallback(
    (connection: Connection): string => {
      const { addEdge } = useDesignStore.getState();
      const clientEdgeId = newClientEdgeId();
      const tempId = addEdge({
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle ?? undefined,
        targetHandle: connection.targetHandle ?? undefined,
        clientEdgeId,
      });

      if (!isAuthenticated || !accessToken) {
        // Mode guest : persistance locale immédiate (pas de serveur en guest).
        const workflowId = resolveCurrentWorkflowId() ?? undefined;
        void WorkflowEdgeService.createEdge(
          {
            id: tempId,
            source: connection.source,
            target: connection.target,
            sourceHandle: connection.sourceHandle ?? undefined,
            targetHandle: connection.targetHandle ?? undefined,
            clientEdgeId,
          },
          { isAuthenticated: false, token: null },
          workflowId,
        ).then(() => useDesignStore.getState().setEdgeSyncStatus(tempId, 'saved'));
        return tempId;
      }

      const timer = setTimeout(() => {
        pendingCreateTimersRef.current.delete(tempId);
        void persistCreate(tempId, connection, clientEdgeId);
      }, CREATE_DEBOUNCE_MS);
      pendingCreateTimersRef.current.set(tempId, timer);
      return tempId;
    },
    [accessToken, isAuthenticated, persistCreate, resolveCurrentWorkflowId],
  );

  /**
   * Suppression d'une edge (touche Delete / menu) : retire du store puis persiste
   * la suppression côté serveur en mode authentifié.
   */
  const handleDeleteEdge = useCallback(
    async (edgeId: string): Promise<void> => {
      const timer = pendingCreateTimersRef.current.get(edgeId);
      if (timer) {
        clearTimeout(timer);
        pendingCreateTimersRef.current.delete(edgeId);
      }

      useDesignStore.getState().deleteEdge(edgeId);

      if (!isAuthenticated || !accessToken) {
        const workflowId = resolveCurrentWorkflowId() ?? undefined;
        await WorkflowEdgeService.deleteEdge(edgeId, { isAuthenticated: false, token: null }, workflowId);
        return;
      }

      const workflowId = resolveCurrentWorkflowId();
      if (!workflowId) {
        return;
      }

      try {
        await WorkflowEdgeService.deleteEdge(edgeId, { isAuthenticated, token: accessToken }, workflowId);
      } catch (error) {
        const status = getWorkflowApiErrorStatus(error);
        const code = getWorkflowApiErrorCode(error);
        if (status === 404 || code === 'EDGE_NOT_FOUND') {
          // Déjà supprimée côté serveur : idempotent.
          return;
        }
        // US-EZIM-G1-01 : pas de broad catch silencieux — on logue sans payload.
        console.warn('[Edges] ⚠️ suppression edge non acquittée côté serveur:', { edgeId, status, code });
        useDesignStore.getState().setEdgeSyncStatus(edgeId, 'error' as EdgeSyncStatus);
      }
    },
    [accessToken, isAuthenticated, resolveCurrentWorkflowId],
  );

  return { handleConnect, handleDeleteEdge };
}
