/**
 * @file hooks/useCanvasViewResolution.ts
 * @description Aiguillage à l'ouverture du canvas (US-J10-09 — ARC-1 #16/#17/#18) :
 *   - workflow sans trigger → Atelier ;
 *   - triggers inactifs (pas de déploiement `active`) → Atelier, sans rien déclencher ;
 *   - déploiement `active` → Supervision sur la release active.
 *
 * Le déploiement est lu via `j10RuntimeService.getDeployment` (gating backend-down :
 * zéro requête tant que down ; mode invité : aucune route j10, vue Atelier par défaut).
 */

import { useEffect } from 'react';

import { isValidJ10WorkflowId, j10RuntimeService } from '../services/j10RuntimeService';
import { isBackendDown, subscribeBackendReachability } from '../utils/backendReachability';
import { useCanvasViewStore, type DeploymentStatus } from '../stores/useCanvasViewStore';
import { readStoredAuthDataForSession } from '../utils/authSessionService';

export function useCanvasViewResolution(workflowId: string | undefined, nodes: readonly unknown[]): void {
  useEffect(() => {
    const hasTriggers = nodes.some((node) => typeof node === 'object' && node !== null && (node as { type?: unknown }).type === 'trigger');

    const resolve = async () => {
      // Mode invité, backend down OU workflowId sentinelle ('default-workflow' avant chargement
      // d'un vrai workflow) : aucune route j10 — Atelier par défaut (#16/#17 + QA 2026-12-11,
      // j10-run-wf-errors.md : le 400 INVALID_PARAMS sur /deployments venait de là).
      if (!isValidJ10WorkflowId(workflowId) || isBackendDown() || !readStoredAuthDataForSession()?.accessToken) {
        useCanvasViewStore.getState().openForWorkflow({ hasTriggers, deploymentStatus: null }, null);
        return;
      }
      const result = await j10RuntimeService.getDeployment(workflowId);
      if (!result.ok) {
        // 401/403/404/409/backend-down : on reste en Atelier sans déclencher quoi que ce soit.
        useCanvasViewStore.getState().openForWorkflow({ hasTriggers, deploymentStatus: null }, null);
        return;
      }
      const deployment = result.data.deployment;
      const status = (deployment?.status ?? null) as DeploymentStatus | null;
      const activeReleaseId = status === 'active' ? (deployment?.activeReleaseId ?? null) : null;
      useCanvasViewStore.getState().openForWorkflow({ hasTriggers, deploymentStatus: status }, activeReleaseId);
    };

    void resolve();

    // Au recouvrement du backend, re-résoudre (la sonde reachability relance la résolution).
    const unsubscribe = subscribeBackendReachability((reachable) => {
      if (reachable) {
        void resolve();
      }
    });
    return unsubscribe;
  }, [workflowId, nodes]);
}

export default useCanvasViewResolution;
