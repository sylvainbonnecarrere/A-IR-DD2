/**
 * @file components/workflow/WorkflowPilotageControls.tsx
 * @description US-EZIM-G2-04 + US-J10-E11 — poste de pilotage par workflow dans la page Gestion.
 *
 * Distingue deux états INDÉPENDANTS (sélection ≠ activation, règle EZIM) :
 *   - « sélectionné » : géré par le bouton de la card (WorkflowCard) ;
 *   - « automatisation » : deployment.status + release active + cycle de vie.
 *
 * US-J10-E11 (Jalon 2, audit v3 §3, arbitrages §9) :
 *   - Badge `vN` (version publiée active) en vue principale — le hash 8 car.
 *     reste en détail technique (arbitrage I acté) ;
 *   - Carte `Désactivé` : actions `Activer l'atelier` (route
 *     `/deployments/atelier` → workshop SANS réactiver les triggers) et
 *     `Publier` (transition `publishing` serveur) ;
 *   - Mode invité : ligne « Connectez-vous pour publier ou piloter ce workflow »
 *     au lieu d'un vide silencieux (P6b) — aucune requête j10 en invité.
 *
 * Actions depuis la card (sans aller sur l'atelier) : activer/désactiver
 * l'automatisation, activer l'atelier, publier — appels `j10RuntimeService`.
 * Jamais de kill switch implicite : la désactivation n'active JAMAIS
 * l'arrêt d'urgence. L'Arrêt d'urgence reste confiné à Monitoring Live (P7).
 *
 * Testids stables : `j10-pilotage-<workflowId>-badge`, `-activate`, `-deactivate`,
 * `-activate-atelier`, `-publish`, `-kill-on`, `-kill-clear`,
 * `workflow-version-<workflowId>`, `j10-guest-note-<workflowId>`.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { j10RuntimeService, isValidJ10WorkflowId, type J10DeploymentState, type J10ReleaseSummary } from '../../services/j10RuntimeService';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import { isBackendDown, subscribeBackendReachability } from '../../utils/backendReachability';
import { readStoredAuthDataForSession } from '../../utils/authSessionService';
import type { WorkflowLifecycleState } from '../../types/workflow/lifecycle.contract';
import { LIFECYCLE_UI, isLifecycleInactive } from '../../types/workflow/lifecycle.contract';

interface WorkflowPilotageControlsProps {
  workflowId: string;
}

interface Message {
  kind: 'ok' | 'error';
  text: string;
}

const WorkflowPilotageControls: React.FC<WorkflowPilotageControlsProps> = ({ workflowId }) => {
  const { t } = useLocalization();
  const notifications = useNotificationsOptional();
  const [state, setState] = useState<J10DeploymentState | null>(null);
  const [activeRelease, setActiveRelease] = useState<J10ReleaseSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const validId = isValidJ10WorkflowId(workflowId);
  const isGuest = !readStoredAuthDataForSession()?.accessToken;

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
    // Gating backend-down / invité : zéro requête j10 (règle commune aux badges j10).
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

  const toast = useCallback(
    (tone: 'green' | 'orange' | 'red', text: string) => {
      // Title court + message détaillé — éviter le doublon visuel.
      const title =
        tone === 'green'
          ? t('j10_toast_success', 'Succès')
          : tone === 'orange'
            ? t('j10_toast_warning', 'Attention')
            : t('j10_toast_error', 'Erreur');
      notifications?.addNotification({
        id: `j10-pilotage-${workflowId}`,
        tone,
        title,
        message: text,
        duration: tone === 'red' ? 0 : 5000,
      });
    },
    [notifications, workflowId, t],
  );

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
        if (result.ok) toast('green', result.message ?? t('j10_deploy_action_ok'));
        else toast('red', result.message ?? t('j10_deploy_error'));
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, t, validId, toast],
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

  // US-J10-E11 : « Activer l'atelier » — disabled → workshop SANS réactiver les triggers.
  const activateAtelier = useCallback(() => {
    void run(async () => {
      const result = await j10RuntimeService.activateAtelier(workflowId);
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        return {
          ok: false,
          message: failure.code === 'LIFECYCLE_NOT_DISABLED' ? t('j10_atelier_not_disabled') : failure.message || t('j10_deploy_error'),
        };
      }
      return { ok: true, message: t('j10_atelier_activated', 'Atelier activé — workflow en mode workshop') };
    });
  }, [run, t, workflowId]);

  // US-J10-E11 : « Publier » depuis une carte — transition publishing serveur.
  const publish = useCallback(() => {
    void run(async () => {
      const result = await j10RuntimeService.createRelease(workflowId, {});
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        return { ok: false, message: failure.message || t('j10_deploy_error') };
      }
      const version = result.data.release?.version;
      return {
        ok: true,
        message: t('j10_deploy_published_toast', {
          version: String(version ?? '?'),
          hash: String(result.data.release?.contentHash ?? '').slice(0, 12),
        }),
      };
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
  const lifecycleState: WorkflowLifecycleState | null = deployment?.lifecycleState ?? null;
  const isActive = deployment?.status === 'active';
  const isPaused = deployment?.status === 'paused_error';
  const killSwitchOn = deployment?.killSwitch === true;
  const notWired = state?.runtimeWired === false;
  const disabled = isLifecycleInactive(lifecycleState);

  // Badge : diode + libellé d'état de cycle de vie (§3) ou badge automatisation legacy.
  // En mode legacy (pas de lifecycleState), le hash court est conservé dans le libellé
  // (non-régression des tests US-EZIM-G2-04).
  const badge =
    state === null
      ? null
      : lifecycleState
        ? {
            label: t(LIFECYCLE_UI[lifecycleState].labelKey, LIFECYCLE_UI[lifecycleState].labelFallback),
            diode: LIFECYCLE_UI[lifecycleState].diode,
            testId: lifecycleState,
          }
        : !deployment || deployment.status === 'not_configured' || deployment.status === 'inactive'
          ? { label: t('j10_pilotage_inactive', 'Automatisation inactive'), diode: 'gray', testId: 'inactive' }
          : isPaused
            ? { label: t('j10_deploy_status_pause_erreur', 'En pause/erreur'), diode: 'orange', testId: 'paused' }
            : killSwitchOn
              ? { label: t('j10_pilotage_emergency_stop', "Arrêt d'urgence actif"), diode: 'red', testId: 'kill-switch' }
              : isActive
                ? {
                    label: t('j10_pilotage_active', 'Automatisation active ({hash})', {
                      hash: activeRelease?.contentHash.slice(0, 8) ?? '',
                    }),
                    diode: 'green',
                    testId: 'active',
                  }
                : null;

  const DIODE_CLASS: Record<string, string> = {
    green: 'bg-emerald-400',
    orange: 'bg-amber-400',
    red: 'bg-red-400',
    gray: 'bg-gray-400',
  };

  return (
    <div className="mt-2 space-y-1.5" data-testid={`j10-pilotage-${workflowId}`}>
      {/* Mode invité (P6b) : note exacte au lieu d'un vide silencieux. */}
      {isGuest && (
        <div className="text-center" data-testid={`j10-guest-note-${workflowId}`}>
          <span className="text-[10px] text-gray-500">{t('j10_guest_note', 'Connectez-vous pour publier ou piloter ce workflow')}</span>
        </div>
      )}

      {badge && !isGuest && (
        <div className="flex justify-center items-center gap-1.5">
          <span
            data-testid={`j10-pilotage-${workflowId}-badge-${badge.testId}`}
            className="inline-flex items-center gap-1 rounded-full border border-gray-600 bg-gray-800 px-2 py-0.5 text-[10px] font-semibold text-gray-300"
          >
            <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${DIODE_CLASS[badge.diode]}`} />
            {badge.label}
          </span>
          {/* US-J10-E11 (arbitrage I) : vN en vue principale — hash en détail technique. */}
          {activeRelease && (
            <span
              data-testid={`workflow-version-${workflowId}`}
              className="text-[10px] text-emerald-300 font-mono"
              title={`hash ${activeRelease.contentHash}`}
            >
              v{activeRelease.version}
            </span>
          )}
        </div>
      )}

      {notWired && !isGuest && (
        <div className="text-center">
          <span className="text-[10px] text-orange-300">{t('j10_deploy_runtime_not_wired')}</span>
        </div>
      )}

      {!isGuest && (
        <div className="flex flex-wrap items-center justify-center gap-1">
          {/* Carte Désactivé : Activer l'atelier + Publier (US-J10-E11, WF-05). */}
          {disabled ? (
            <>
              <button
                type="button"
                onClick={activateAtelier}
                disabled={busy}
                data-testid={`j10-activate-atelier-${workflowId}`}
                className="px-2 py-1 rounded text-[10px] bg-blue-700/70 text-blue-100 hover:bg-blue-600/70 transition-colors disabled:opacity-50"
              >
                {t('j10_activate_atelier', 'Activer l’atelier')}
              </button>
              <button
                type="button"
                onClick={publish}
                disabled={busy}
                data-testid={`j10-publish-${workflowId}`}
                className="px-2 py-1 rounded text-[10px] bg-indigo-700/70 text-indigo-100 hover:bg-indigo-600/70 transition-colors disabled:opacity-50"
              >
                {t('j10_deploy_publish')}
              </button>
            </>
          ) : isActive || isPaused ? (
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
            !disabled &&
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
      )}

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
