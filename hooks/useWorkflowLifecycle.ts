/**
 * @file hooks/useWorkflowLifecycle.ts
 * @description Hook de cycle de vie UX (US-J10-E02/E05/E11 — Jalon 2).
 *
 * Poll `GET /api/j10/workflows/:id/deployments` pour exposer l'état de cycle
 * de vie résolu (`lifecycleState`, toujours présent côté serveur — US-J10-E01)
 * et les actions de transition. Gating hérité du client j10 : zéro requête en
 * mode invité / backend down / workflowId sentinelle.
 *
 * Polling léger (défaut 5 s) pour refléter les transitions serveur (ex.
 * `publishing` persisté — WF-06 survit au refresh).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { j10RuntimeService, isValidJ10WorkflowId, type J10DeploymentState } from '../services/j10RuntimeService';
import { isBackendDown, subscribeBackendReachability } from '../utils/backendReachability';
import { readStoredAuthDataForSession } from '../utils/authSessionService';
import type { WorkflowLifecycleState } from '../types/workflow/lifecycle.contract';

const DEFAULT_POLL_MS = 5000;

interface UseWorkflowLifecycleOptions {
  workflowId: string | null | undefined;
  /** Intervalle de polling en ms (0 = pas de polling, refresh manuel seulement). */
  pollMs?: number;
}

interface UseWorkflowLifecycleReturn {
  /** État de cycle de vie résolu (null si indéterminé — invité/backend down/sentinelle). */
  lifecycleState: WorkflowLifecycleState | null;
  /** État complet du déploiement (null si indisponible). */
  deployment: J10DeploymentState | null;
  /** Vrai pendant un refresh en cours. */
  loading: boolean;
  /** Force un refresh immédiat. */
  refresh: () => Promise<void>;
  /** Met à jour l'état local après une transition (évite un refresh imméat). */
  setLifecycleState: (state: WorkflowLifecycleState) => void;
}

export function useWorkflowLifecycle({ workflowId, pollMs = DEFAULT_POLL_MS }: UseWorkflowLifecycleOptions): UseWorkflowLifecycleReturn {
  const [deployment, setDeployment] = useState<J10DeploymentState | null>(null);
  const [loading, setLoading] = useState(false);
  const validId = isValidJ10WorkflowId(workflowId);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    if (!validId || isBackendDown() || !readStoredAuthDataForSession()?.accessToken) {
      setDeployment(null);
      return;
    }
    setLoading(true);
    try {
      const result = await j10RuntimeService.getDeployment(workflowId as string);
      if (result.ok) {
        setDeployment(result.data);
      } else {
        // Log l'échec pour debug (état « inconnu » persistant en E2E).
        const failure = result as Extract<typeof result, { ok: false }>;
        console.warn('[useWorkflowLifecycle] getDeployment failed', {
          workflowId,
          kind: failure.kind,
          status: failure.status,
          code: failure.code,
          message: failure.message,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [validId, workflowId]);

  useEffect(() => {
    if (!validId) {
      setDeployment(null);
      return;
    }
    if (isBackendDown() || !readStoredAuthDataForSession()?.accessToken) {
      setDeployment(null);
      return;
    }
    void refresh();
    const unsubscribe = subscribeBackendReachability((reachable) => {
      if (reachable) void refresh();
    });
    if (pollMs > 0) {
      pollRef.current = setInterval(() => void refresh(), pollMs);
    }
    return () => {
      unsubscribe();
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [validId, refresh, pollMs]);

  const setLifecycleState = useCallback((state: WorkflowLifecycleState) => {
    setDeployment((prev) => (prev?.deployment ? { ...prev, deployment: { ...prev.deployment, lifecycleState: state } } : prev));
  }, []);

  // US-J10-E01 (audit v3 §3) : une réponse OK SANS déploiement (`deployment: null`,
  // route GET /deployments) = workflow jamais publié → état dérivé `not_configured`
  // → **workshop** (Atelier modifiable), PAS « inconnu ». `null` ci-dessous ne
  // signifie « indéterminé » que pour invité / backend down / erreur réseau.
  const lifecycleState = deployment === null ? null : (deployment.deployment?.lifecycleState ?? 'workshop');

  return { lifecycleState, deployment, loading, refresh, setLifecycleState };
}

export default useWorkflowLifecycle;
