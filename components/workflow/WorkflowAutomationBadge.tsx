/**
 * @file components/workflow/WorkflowAutomationBadge.tsx
 * @description Badge « Automatisation active » d'un workflow (US-J10-09 — ARC-1 #22) :
 *   distingue visuellement « Sélectionné » (bouton de la card) de « Automatisation active »
 *   (déploiement j10 `active`), avec `paused_error` et kill switch visibles.
 *
 * Source : `GET /api/j10/workflows/:id/deployments` via `j10RuntimeService` — gating
 * backend-down (zéro requête) ; mode invité : aucun badge (aucune route j10 en invité).
 */

import React, { memo, useEffect, useState } from 'react';

import { j10RuntimeService, type J10DeploymentState } from '../../services/j10RuntimeService';
import { isBackendDown, subscribeBackendReachability } from '../../utils/backendReachability';
import { readStoredAuthDataForSession } from '../../utils/authSessionService';
import { useJ10RuntimeStatusStore } from '../../stores/useJ10RuntimeStatusStore';

interface WorkflowAutomationBadgeProps {
  workflowId: string;
}

type BadgeKind = 'active' | 'kill-switch' | 'paused' | 'not-wired' | null;

function badgeKindFor(state: J10DeploymentState | null, storeWired: boolean | null): BadgeKind {
  // US-J10-21 (C1) : bandeau clair quand le runtime n'est PAS câblé — l'activation
  // est refusée côté serveur (422 RUNTIME_NOT_WIRED) et le scheduler ne tire pas.
  // US-EZIM-G1-04 : réconciliation avec l'indicateur global — quand le store de
  // statut runtime a une valeur FRAÎCHE, c'est lui la source du câblage (même
  // vérité backend que le bandeau global `j10-runtime-status-badge`) ; sinon
  // repli sur `runtimeWired` du déploiement (US-J10-21). Les deux lectures
  // portent le même flag process (`isJ10EffectHandlersWired`) : jamais de contradiction.
  const wired = storeWired ?? state?.runtimeWired;
  if (state && wired === false) return 'not-wired';
  const deployment = state?.deployment;
  if (!deployment) return null;
  if (deployment.status === 'paused_error') return 'paused';
  if (deployment.status === 'active') {
    if (!state?.acceptsNewTriggers || deployment.killSwitch?.enabled) return 'kill-switch';
    return 'active';
  }
  return null;
}

const BADGE_STYLES: Record<Exclude<BadgeKind, null>, { label: string; className: string; testId: string }> = {
  active: {
    label: 'Automatisation active',
    className: 'border-emerald-400/50 bg-emerald-950/70 text-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.35)]',
    testId: 'automation-badge-active',
  },
  'kill-switch': {
    label: 'Automatisation active — kill switch',
    className: 'border-red-400/50 bg-red-950/70 text-red-300 shadow-[0_0_10px_rgba(248,113,113,0.35)]',
    testId: 'automation-badge-kill-switch',
  },
  paused: {
    label: 'Automatisation en pause (erreur)',
    className: 'border-amber-400/50 bg-amber-950/70 text-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.35)]',
    testId: 'automation-badge-paused',
  },
  'not-wired': {
    // US-EZIM-G1-04 : vocabulaire aligné sur l'indicateur global (« Simulation »).
    label: 'Simulation — runtime stub, activation refusée (422 RUNTIME_NOT_WIRED)',
    className: 'border-orange-400/60 bg-orange-950/70 text-orange-300 shadow-[0_0_10px_rgba(251,146,60,0.35)]',
    testId: 'automation-badge-not-wired',
  },
};

const WorkflowAutomationBadge: React.FC<WorkflowAutomationBadgeProps> = ({ workflowId }) => {
  const [kind, setKind] = useState<BadgeKind>(null);
  const runtimeStatus = useJ10RuntimeStatusStore((state) => state.status);
  const runtimeFreshness = useJ10RuntimeStatusStore((state) => state.freshness);
  // US-EZIM-G1-04 : source de câblage partagée avec le bandeau global quand elle
  // est fraîche (null sinon → repli sur `runtimeWired` du déploiement).
  const storeWired = runtimeFreshness === 'fresh' && runtimeStatus ? runtimeStatus.effectHandlers === 'wired' : null;

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      // Mode invité ou backend down : aucun badge, zéro requête j10.
      if (isBackendDown() || !readStoredAuthDataForSession()?.accessToken) {
        if (!cancelled) setKind(null);
        return;
      }
      const result = await j10RuntimeService.getDeployment(workflowId);
      if (!cancelled) {
        setKind(result.ok ? badgeKindFor(result.data, storeWired) : null);
      }
    };

    void load();
    const unsubscribe = subscribeBackendReachability((reachable) => {
      if (reachable) void load();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [workflowId, storeWired]);

  if (!kind) {
    return null;
  }

  const style = BADGE_STYLES[kind];
  return (
    <span
      data-testid={style.testId}
      className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${style.className}`}
    >
      {style.label}
    </span>
  );
};

export default memo(WorkflowAutomationBadge);
