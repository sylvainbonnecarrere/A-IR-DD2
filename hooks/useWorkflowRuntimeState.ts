import { useCallback, useEffect, useRef, useState } from 'react';

import WorkflowRunService from '../services/workflowRunService';

import {
  AUTH_SESSION_DEGRADED_EVENT,
  AUTH_SESSION_REFRESHED_EVENT,
  readStoredAuthDataForSession,
  type SessionDegradedReason,
} from '../utils/authSessionService';
import { isBackendDown, subscribeBackendReachability } from '../utils/backendReachability';

import { getWorkflowLatestRunId, useRuntimeStore, type InstanceRunStatus } from '../stores/useRuntimeStore';

import type { FunctionRunStatus } from '../types/function.types';

export type RunSyncState = 'loading' | 'ready' | 'error';

/**
 * ⛔ US-J9-18 — anti-spam post-échec refresh : workflowId dont le poll `GET /api/runs` est
 * suspendu après un échec définitif du refresh de session (`auth:session-degraded`). Le flag
 * est au niveau module : il survit aux remontages du hook (navigation) et n'est levé que
 * quand une reconnexion est signalée (`auth:session-refreshed` ou canal WS repassé à
 * `connected`), afin d'éviter la rafale de 401 toutes les 30 s.
 */
const runSyncSuspendedWorkflows = new Set<string>();

/** Vrai si le poll des runs de ce workflow est suspendu (session dégradée, en attente de reconnexion). */
export const isRunSyncSuspended = (workflowId: string): boolean => runSyncSuspendedWorkflows.has(workflowId);

/**
 * ⭐ US-J7-13 — Synchronise l'état d'observation des runs d'un workflow :
 * - lecture REST autoritaire (`GET /api/runs?workflowId=…`) au montage, au
 *   changement de workflow, après une reconnexion du canal et sur tout événement
 *   temps réel appartenant à ce workspace (`event.workspaceId === workflowId`) ;
 * - écrit le résultat dans `useRuntimeStore` (source unique d'observation).
 *
 * Le composant appelant n'a qu'à monter ce hook une fois (page carte) et à lire
 * l'état via `useWorkflowRunStatus(workflowId)` / `useInstanceRunStatus(instanceId)`.
 */
export const useWorkflowRunSync = (workflowId: string | null | undefined): { refresh: () => void } => {
  const setRunSnapshot = useRuntimeStore((state) => state.setRunSnapshot);
  const setRunSyncState = useRuntimeStore((state) => state.setRunSyncState);
  const connectionState = useRuntimeStore((state) => state.runtimeConnectionState);
  const latestRuntimeEvent = useRuntimeStore((state) => state.latestRuntimeEvent);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const inFlightRef = useRef(false);

  const refresh = useCallback(() => {
    setRefreshCounter((counter) => counter + 1);
  }, []);

  useEffect(() => {
    if (!workflowId) {
      return;
    }

    let cancelled = false;

    const load = async () => {
      if (inFlightRef.current) {
        return;
      }
      // US-J9-18 : session dégradée (échec définitif du refresh) — ne plus appeler
      // GET /api/runs pour ce workflow tant qu'aucune reconnexion n'est signalée.
      if (runSyncSuspendedWorkflows.has(workflowId)) {
        return;
      }
      // QA 2026-12-03 : ne JAMAIS appeler GET /api/runs sans session (guest ou hydratation
      // en cours) — la route est requireAuth et produisait des 401 en console à chaque
      // montage / poll 30 s. En guest, l'observation des runs passe par le canal WS.
      if (!readStoredAuthDataForSession()?.accessToken) {
        return;
      }
      // QA 2026-12-07 : backend down -> AUCUNE requête (le navigateur loguerait chaque XHR
      // en erreur console). La sonde reachability relance le poll au retour du backend.
      if (isBackendDown()) {
        return;
      }
      inFlightRef.current = true;
      setRunSyncState(workflowId, 'loading');
      try {
        const response = await WorkflowRunService.listWorkflowRuns(workflowId, {
          limit: 50,
          sortBy: 'createdAt',
          sortOrder: 'desc',
        });
        if (cancelled) {
          return;
        }
        if (!response || !Array.isArray(response.items)) {
          setRunSyncState(workflowId, 'error');
          return;
        }
        setRunSnapshot(workflowId, response.items);
      } catch (error) {
        if (!cancelled) {
          // QA 2026-12-07 : erreur réseau (pas de réponse HTTP) = backend down, déjà tracé par
          // apiClient/backendReachability — on ne warn PAS ici (évite la cascade console en
          // session longue). Warn uniquement pour une réponse HTTP en erreur.
          const hasHttpResponse = Boolean((error as { response?: unknown })?.response);
          if (hasHttpResponse) {
            console.warn('[useWorkflowRunSync] Unable to fetch workflow runs:', error);
          }
          setRunSyncState(workflowId, 'error');
        }
      } finally {
        inFlightRef.current = false;
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [workflowId, refreshCounter, connectionState, setRunSnapshot, setRunSyncState]);

  // Rafraîchit le snapshot REST quand un événement temps réel du même workspace arrive
  // (filtrage strict par workflowId : un événement d'un autre workflow est ignoré).
  useEffect(() => {
    if (!workflowId || !latestRuntimeEvent) {
      return;
    }
    if (latestRuntimeEvent.workspaceId !== workflowId) {
      return;
    }
    refresh();
  }, [latestRuntimeEvent, workflowId, refresh]);

  // Poll de fond léger : le REST reste autoritaire même sans événement (badge à jour).
  useEffect(() => {
    if (!workflowId) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      // US-J9-18 : tick ignoré tant que le poll est suspendu (session dégradée).
      if (runSyncSuspendedWorkflows.has(workflowId)) {
        return;
      }
      // QA 2026-12-07 : backend down -> tick ignoré (pas de requête, pas d'erreur console).
      if (isBackendDown()) {
        return;
      }
      setRefreshCounter((counter) => counter + 1);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [workflowId]);

  // QA 2026-12-07 : backend de retour (sonde reachability) -> relancer un poll immédiatement
  // au lieu d'attendre le prochain tick 30 s.
  useEffect(() => {
    if (!workflowId) {
      return undefined;
    }
    return subscribeBackendReachability((reachable) => {
      if (reachable && !runSyncSuspendedWorkflows.has(workflowId)) {
        setRefreshCounter((counter) => counter + 1);
      }
    });
  }, [workflowId]);

  // US-J9-18 : après un échec définitif du refresh (`auth:session-degraded`), poser le flag
  // `runSyncSuspended` pour ce workflow (warn unique) ; lever le flag et relancer un poll
  // dès qu'une reconnexion est signalée (`auth:session-refreshed`).
  useEffect(() => {
    if (!workflowId) {
      return;
    }
    const handleSessionDegraded = (event: Event) => {
      const reason = (event as CustomEvent<{ reason?: SessionDegradedReason }>).detail?.reason;
      if (runSyncSuspendedWorkflows.has(workflowId)) {
        return;
      }
      runSyncSuspendedWorkflows.add(workflowId);
      console.warn("[useWorkflowRunSync] session expirée, pollage des runs suspendu jusqu'à reconnexion", {
        workflowId,
        reason,
      });
    };
    const handleSessionRefreshed = () => {
      if (runSyncSuspendedWorkflows.delete(workflowId)) {
        setRefreshCounter((counter) => counter + 1);
      }
    };
    window.addEventListener(AUTH_SESSION_DEGRADED_EVENT, handleSessionDegraded);
    window.addEventListener(AUTH_SESSION_REFRESHED_EVENT, handleSessionRefreshed);
    return () => {
      window.removeEventListener(AUTH_SESSION_DEGRADED_EVENT, handleSessionDegraded);
      window.removeEventListener(AUTH_SESSION_REFRESHED_EVENT, handleSessionRefreshed);
    };
  }, [workflowId]);

  // US-J9-18 : reprendre le poll quand le canal WS repasse à `connected` (reconnexion).
  useEffect(() => {
    if (!workflowId || connectionState !== 'connected') {
      return;
    }
    if (runSyncSuspendedWorkflows.delete(workflowId)) {
      setRefreshCounter((counter) => counter + 1);
    }
  }, [workflowId, connectionState]);

  return { refresh };
};

export interface WorkflowRunStatus {
  runId: string | null;
  status: FunctionRunStatus | string | null;
  lockHeld: boolean;
  syncState: RunSyncState | null;
  connectionState: string;
}

/** Statut du dernier run du workflow, dérivé du store runtime (REST + événements). */
export const useWorkflowRunStatus = (workflowId: string | null | undefined): WorkflowRunStatus => {
  const runId = useRuntimeStore((state) => getWorkflowLatestRunId(state, workflowId));
  const status = useRuntimeStore((state) => (runId ? (state.runStatuses[runId] ?? null) : null));
  const lockHeld = useRuntimeStore((state) => (runId ? state.runLockHeld[runId] === true : false));
  const syncState = useRuntimeStore((state) => (workflowId ? (state.runSyncState[workflowId] ?? null) : null));
  const connectionState = useRuntimeStore((state) => state.runtimeConnectionState);

  return { runId, status, lockHeld, syncState, connectionState };
};

/** Statut du run affiché sur le badge d'un nœud (agentInstanceId).
 * Sélecteurs sur primitives stables (zustand v5 : un objet neuf à chaque appel bouclerait). */
export const useInstanceRunStatus = (instanceId?: string | null): InstanceRunStatus | null => {
  const runId = useRuntimeStore((state) => (instanceId ? (state.instanceRunIds[instanceId] ?? null) : null));
  const status = useRuntimeStore((state) => (runId ? (state.runStatuses[runId] ?? null) : null));
  const lockHeld = useRuntimeStore((state) => (runId ? state.runLockHeld[runId] === true : false));
  if (!runId) {
    return null;
  }
  return { runId, status: status ?? 'queued', lockHeld };
};
