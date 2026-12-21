/**
 * @file components/workflow/WorkflowPilotageControls.tsx
 * @description US-EZIM-G2-04 — poste de pilotage par workflow dans la page Gestion.
 * Distingue deux états INDÉPENDANTS (sélection ≠ activation, règle EZIM) :
 *   - « sélectionné » : géré par le bouton de la card (WorkflowCard) ;
 *   - « automatisation » : deployment.status + release active (hash court) +
 *     kill switch libellé « Arrêt d'urgence » (#150).
 * Actions depuis la card (sans aller sur l'atelier) : activer/désactiver
 * l'automatisation, déclencher/lever l'arrêt d'urgence — appels existants
 * `j10RuntimeService` (G1-02 #140 / #150). Jamais de kill switch implicite :
 * la désactivation n'active JAMAIS l'arrêt d'urgence.
 * Un workflow sans déploiement → « automatisation inactive » (pas d'erreur).
 *
 * Un seul chargement par card : `getDeployment` + `listReleases` (hash court
 * de la release active, si activeReleaseId présent). Pas de route summary —
 * N appels acceptés (pattern existant de WorkflowAutomationBadge).
 * Testids stables : `j10-pilotage-<workflowId>-badge`, `-activate`, `-deactivate`,
 * `-kill-on`, `-kill-clear`.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { j10RuntimeService, type J10DeploymentState, type J10ReleaseSummary } from '../../services/j10RuntimeService';
import { isValidJ10WorkflowId } from '../../services/j10RuntimeService';
import { useLocalization } from '../../hooks/useLocalization';
import { isBackendDown, subscribeBackendReachability } from '../../utils/backendReachability';
import { readStoredAuthDataForSession } from '../../utils/authSessionService';

interface WorkflowPilotageControlsProps {
  workflowId: string;
}

interface Message {
  kind: 'ok' | 'error';
  text: string;
}

const WorkflowPilotageControls: React.FC<WorkflowPilotageControlsProps> = ({ workflowId }) => {
  const { t } = useLocalization();
  const [state, setState] = useState<J10DeploymentState | null>(null);
  const [activeRelease, setActiveRelease] = useState<J10ReleaseSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const validId = isValidJ10WorkflowId(workflowId);

  const refresh = useCallback(async () => {
    if (!validId) return;
    const deploymentResult = await j10RuntimeService.getDeployment(workflowId);
    if (!deploymentResult.ok) return;
    setState(deploymentResult.data);
    const activeReleaseId = deploymentResult.data.deployment?.activeReleaseId;
    if (activeReleaseId) {
      const releasesResult = await j10RuntimeService.listReleases(workflowId);
      if (releasesResult.ok) {
        const releases = Array.isArray(releasesResult.data?.releases) ? releasesResult.data.releases : [];
        setActiveRelease(releases.find((r) => r.releaseId === activeReleaseId) ?? null);
      }
    } else {
      setActiveRelease(null);
    }
  }, [validId, workflowId]);

  useEffect(() => {
    // Gating backend-down / invité : zéro requête j10 (pattern WorkflowAutomationBadge).
    if (isBackendDown() || !readStoredAuthDataForSession()?.accessToken) {
      setState(null);
      return;
    }
    void refresh();
    const unsubscribe = subscribeBackendReachability((reachable) => {
      if (reachable) void refresh();
    });
    return unsubscribe;
  }, [refresh]);

  const run = useCallback(
    async (action: () => Promise<{ ok: boolean; message?: string }>) => {
      if (!validId || busy) return;
      setBusy(true);
      setMessage(null);
      try {
        const result = await action();
        setMessage(
          result.ok
            ? { kind: 'ok', text: result.message ?? t('j10_deploy_action_ok') }
            : { kind: 'error', text: result.message ?? t('j10_deploy_error') },
        );
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, t, validId],
  );

  const activate = useCallback(() => {
    void run(async () => {
      const result = await j10RuntimeService.activateDeployment(workflowId);
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        return {
          ok: false,
          message: failure.code === 'RUNTIME_NOT_WIRED' ? t('j10_deploy_runtime_not_wired') : failure.message || t('j10_deploy_error'),
        };
      }
      const version = result.data.release?.version;
      return { ok: true, message: t('j10_deploy_activated_toast', { version: version ? `v${version}` : '' }) };
    });
  }, [run, t, workflowId]);

  const deactivate = useCallback(() => {
    if (typeof window !== 'undefined' && !window.confirm(t('j10_deploy_confirm_deactivate'))) return;
    void run(async () => {
      const result = await j10RuntimeService.deactivateDeployment(workflowId, { reason: 'arrêt demandé depuis la page Gestion (G2-04)' });
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        return { ok: false, message: failure.message || t('j10_deploy_error') };
      }
      return { ok: true, message: t('j10_deploy_deactivated_toast', { n: String(result.data.runningRuns) }) };
    });
  }, [run, t, workflowId]);

  const killOn = useCallback(() => {
    void run(async () => {
      const result = await j10RuntimeService.enableKillSwitch(workflowId);
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        return { ok: false, message: failure.message || t('j10_deploy_error') };
      }
      return { ok: true };
    });
  }, [run, t, workflowId]);

  const killClear = useCallback(() => {
    const reason = typeof window !== 'undefined' ? window.prompt(t('j10_deploy_reason_prompt')) : null;
    if (!reason || reason.trim().length === 0) return;
    void run(async () => {
      const result = await j10RuntimeService.clearKillSwitch(workflowId, { reason: reason.trim() });
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        return { ok: false, message: failure.message || t('j10_deploy_error') };
      }
      return { ok: true };
    });
  }, [run, t, workflowId]);

  if (!validId) return null;

  const deployment = state?.deployment ?? null;
  const isActive = deployment?.status === 'active';
  const isPaused = deployment?.status === 'paused_error';
  const killSwitchOn = deployment?.killSwitch === true;
  const notWired = state?.runtimeWired === false;

  // Badge « automatisation » — deux états indépendants de la sélection.
  // state === null → invité / backend down / pas encore chargé : AUCUN badge.
  const badge =
    state === null
      ? null
      : !deployment || deployment.status === 'not_configured' || deployment.status === 'inactive'
        ? {
            label: t('j10_pilotage_inactive', 'Automatisation inactive'),
            className: 'border-gray-600 bg-gray-800 text-gray-400',
            testId: 'inactive',
          }
        : isPaused
          ? {
              label: t('j10_deploy_status_pause_erreur', 'En pause/erreur'),
              className: 'border-amber-400/50 bg-amber-950/70 text-amber-300',
              testId: 'paused',
            }
          : killSwitchOn
            ? {
                label: t('j10_pilotage_emergency_stop', "Arrêt d'urgence actif"),
                className: 'border-red-400/50 bg-red-950/70 text-red-300',
                testId: 'kill-switch',
              }
            : isActive
              ? {
                  label: t('j10_pilotage_active', 'Automatisation active ({hash})', { hash: activeRelease?.contentHash.slice(0, 8) ?? '' }),
                  className: 'border-emerald-400/50 bg-emerald-950/70 text-emerald-300',
                  testId: 'active',
                }
              : null;

  return (
    <div className="mt-2 space-y-1.5" data-testid={`j10-pilotage-${workflowId}`}>
      {badge && (
        <div className="flex justify-center">
          <span
            data-testid={`j10-pilotage-${workflowId}-badge-${badge.testId}`}
            className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
          >
            {badge.label}
          </span>
        </div>
      )}
      {notWired && (
        <div className="text-center">
          <span className="text-[10px] text-orange-300">{t('j10_deploy_runtime_not_wired')}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1">
        {isActive ? (
          <button
            type="button"
            onClick={deactivate}
            disabled={busy}
            data-testid={`j10-pilotage-${workflowId}-deactivate`}
            className="px-2 py-1 rounded text-[10px] bg-amber-700/70 text-amber-100 hover:bg-amber-600/70 transition-colors disabled:opacity-50"
          >
            {t('j10_deploy_deactivate')}
          </button>
        ) : (
          <button
            type="button"
            onClick={activate}
            disabled={busy || notWired}
            data-testid={`j10-pilotage-${workflowId}-activate`}
            title={notWired ? t('j10_deploy_runtime_not_wired') : undefined}
            className="px-2 py-1 rounded text-[10px] bg-emerald-700/70 text-emerald-100 hover:bg-emerald-600/70 transition-colors disabled:opacity-50"
          >
            {t('j10_deploy_activate')}
          </button>
        )}
        {deployment &&
          deployment.status !== 'not_configured' &&
          (killSwitchOn ? (
            <button
              type="button"
              onClick={killClear}
              disabled={busy}
              data-testid={`j10-pilotage-${workflowId}-kill-clear`}
              className="px-2 py-1 rounded text-[10px] bg-red-800/80 text-red-100 hover:bg-red-700/80 transition-colors disabled:opacity-50"
            >
              {t('j10_deploy_kill_clear')}
            </button>
          ) : (
            <button
              type="button"
              onClick={killOn}
              disabled={busy}
              data-testid={`j10-pilotage-${workflowId}-kill-on`}
              title={t('j10_deploy_kill_hint')}
              className="px-2 py-1 rounded text-[10px] bg-red-950/60 text-red-300 border border-red-800/60 hover:bg-red-900/60 transition-colors disabled:opacity-50"
            >
              {t('j10_deploy_kill_on')}
            </button>
          ))}
      </div>
      {message && (
        <div
          role="status"
          aria-live="polite"
          data-testid={`j10-pilotage-${workflowId}-message`}
          className={`text-center text-[10px] ${message.kind === 'ok' ? 'text-emerald-300' : 'text-red-300'}`}
        >
          {message.text}
        </div>
      )}
    </div>
  );
};

export default WorkflowPilotageControls;
