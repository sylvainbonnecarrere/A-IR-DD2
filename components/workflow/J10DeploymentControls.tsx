/**
 * @file components/workflow/J10DeploymentControls.tsx
 * @description US-EZIM-G1-02 — contrôles du cycle release → activation →
 * désactivation exposés dans la barre workflow :
 *   - « Activer l'automatisation » (use case unique : sans releaseId, le serveur
 *     crée la release depuis le brouillon puis active atomiquement) ;
 *   - « Arrêter l'automatisation » (désactivation normale `active→inactive`,
 *     distincte du kill switch — les runs en cours continuent) ;
 *   - « Changer de release » (swap `active→active`) avec liste des releases ;
 *   - kill switch (urgence, rouge) + clear avec raison obligatoire ;
 *   - badge d'état projeté : Manuel | À compléter | Prêt | Actif | En pause/erreur.
 *
 * Règles : gating backend-down/guest hérité du client j10 (zéro requête) ;
 * erreurs métier typées affichées (jamais de succès sur 4xx/5xx) ; testids
 * `j10-activate-button`, `j10-deactivate-button`, `j10-swap-button`,
 * `j10-kill-switch-toggle`, `j10-deployment-status`, `j10-releases-panel`.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { useDesignStore } from '../../stores/useDesignStore';
import {
  j10RuntimeService,
  type J10DeploymentState,
  type J10ReleaseSummary,
  type J10WebFetchGuardrailIssue,
} from '../../services/j10RuntimeService';
import { isValidJ10WorkflowId } from '../../services/j10RuntimeService';
import { useLocalization } from '../../hooks/useLocalization';
import { J10WebFetchGuardrailsError, WEB_FETCH_GUARDRAILS_MISSING_CODE } from './J10WebFetchGuardrailsError';

/** Projection UI (pas un contrat de stockage) : Manuel | À compléter | Prêt | Actif | En pause/erreur. */
export type DeploymentUiState = 'manuel' | 'a_completer' | 'pret' | 'actif' | 'pause_erreur';

export function projectDeploymentUiState(state: J10DeploymentState | null, releaseCount: number): DeploymentUiState {
  const deployment = state?.deployment ?? null;
  if (!deployment || deployment.status === 'not_configured') {
    return releaseCount > 0 ? 'pret' : 'a_completer';
  }
  if (deployment.status === 'active') return 'actif';
  if (deployment.status === 'paused_error') return 'pause_erreur';
  return releaseCount > 0 ? 'pret' : 'a_completer';
}

interface Message {
  kind: 'ok' | 'error';
  text: string;
}

export const J10DeploymentControls: React.FC = () => {
  const { t } = useLocalization();
  const workflowId = useDesignStore((state) => state.currentWorkflowId);
  const [state, setState] = useState<J10DeploymentState | null>(null);
  const [releases, setReleases] = useState<J10ReleaseSummary[]>([]);
  const [selectedReleaseId, setSelectedReleaseId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  // H6(b) : échec 422 WEB_FETCH_GUARDRAILS_MISSING typé — rendu actionnable (explication + lien config).
  const [guardrailFailure, setGuardrailFailure] = useState<{
    code?: string;
    message?: string;
    issues?: J10WebFetchGuardrailIssue[];
  } | null>(null);

  const validId = isValidJ10WorkflowId(workflowId);

  const refresh = useCallback(async () => {
    if (!validId) return;
    const [deploymentResult, releasesResult] = await Promise.all([
      j10RuntimeService.getDeployment(workflowId),
      j10RuntimeService.listReleases(workflowId),
    ]);
    if (deploymentResult.ok) setState(deploymentResult.data);
    if (releasesResult.ok) {
      const list = Array.isArray(releasesResult.data?.releases) ? releasesResult.data.releases : [];
      setReleases(list);
      setSelectedReleaseId((current) => current || list[0]?.releaseId || '');
    }
  }, [validId, workflowId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = useCallback(
    async (action: () => Promise<{ ok: boolean; message?: string; code?: string; issues?: J10WebFetchGuardrailIssue[] }>) => {
      if (!validId || busy) return;
      setBusy(true);
      setMessage(null);
      setGuardrailFailure(null);
      try {
        const result = await action();
        if (!result.ok && result.code === WEB_FETCH_GUARDRAILS_MISSING_CODE) {
          // H6(b) : 422 garde-fous web_fetch — rendu actionnable dédié (pas de message générique).
          setGuardrailFailure({ code: result.code, message: result.message, issues: result.issues });
        } else {
          setMessage(
            result.ok
              ? { kind: 'ok', text: result.message || t('j10_deploy_action_ok') }
              : { kind: 'error', text: result.message || t('j10_deploy_error') },
          );
        }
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
          code: failure.code,
          issues: failure.issues,
        };
      }
      const version = result.data.release?.version;
      return { ok: true, message: t('j10_deploy_activated_toast', { version: version ? `v${version}` : '' }) };
    });
  }, [run, t, workflowId]);

  const deactivate = useCallback(() => {
    const runningNote = t('j10_deploy_confirm_deactivate');
    if (typeof window !== 'undefined' && !window.confirm(runningNote)) return;
    void run(async () => {
      const result = await j10RuntimeService.deactivateDeployment(workflowId, { reason: 'arrêt demandé depuis l’UI' });
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        return { ok: false, message: failure.message || t('j10_deploy_error'), code: failure.code };
      }
      return { ok: true, message: t('j10_deploy_deactivated_toast', { n: String(result.data.runningRuns) }) };
    });
  }, [run, t, workflowId]);

  const swap = useCallback(() => {
    if (!selectedReleaseId) return;
    void run(async () => {
      const result = await j10RuntimeService.swapDeployment(workflowId, { releaseId: selectedReleaseId });
      if (result.ok) return { ok: true };
      const failure = result as Extract<typeof result, { ok: false }>;
      return { ok: false, message: failure.message || t('j10_deploy_error'), code: failure.code };
    });
  }, [run, selectedReleaseId, t, workflowId]);

  const toggleKillSwitch = useCallback(() => {
    const killOn = state?.deployment?.killSwitch !== true; // QA 2026-12-18 : killSwitch est un boolean côté contrat/API
    if (!killOn && typeof window !== 'undefined') {
      // Clear du kill switch : raison obligatoire (audit) — annulation si vide.
      const reason = window.prompt(t('j10_deploy_reason_prompt'));
      if (!reason || reason.trim().length === 0) return;
      void run(async () => {
        const result = await j10RuntimeService.clearKillSwitch(workflowId, { reason: reason.trim() });
        if (result.ok) return { ok: true };
        const failure = result as Extract<typeof result, { ok: false }>;
        return { ok: false, message: failure.message || t('j10_deploy_error'), code: failure.code };
      });
      return;
    }
    void run(async () => {
      const result = await j10RuntimeService.enableKillSwitch(workflowId);
      if (result.ok) return { ok: true };
      const failure = result as Extract<typeof result, { ok: false }>;
      return { ok: false, message: failure.message || t('j10_deploy_error'), code: failure.code };
    });
  }, [run, state?.deployment?.killSwitch, t, workflowId]);

  const uiState = useMemo(() => projectDeploymentUiState(state, releases.length), [state, releases.length]);
  const deployment = state?.deployment ?? null;
  const isActive = deployment?.status === 'active';

  if (!validId) {
    return null;
  }

  return (
    <div className="flex items-center gap-2" data-testid="j10-deployment-controls">
      <span
        data-testid="j10-deployment-status"
        data-state={uiState}
        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
          uiState === 'actif'
            ? 'border-emerald-400/50 bg-emerald-950/70 text-emerald-300'
            : uiState === 'pause_erreur'
              ? 'border-amber-400/50 bg-amber-950/70 text-amber-300'
              : 'border-gray-600 bg-gray-800 text-gray-300'
        }`}
      >
        {t(`j10_deploy_status_${uiState}`)}
      </span>

      {isActive ? (
        <button
          type="button"
          onClick={deactivate}
          disabled={busy}
          data-testid="j10-deactivate-button"
          className="px-2 py-1.5 rounded-md text-sm bg-amber-700/70 text-amber-100 hover:bg-amber-600/70 transition-colors disabled:opacity-50"
        >
          {t('j10_deploy_deactivate')}
        </button>
      ) : (
        <button
          type="button"
          onClick={activate}
          disabled={busy || state?.runtimeWired === false}
          data-testid="j10-activate-button"
          title={state?.runtimeWired === false ? t('j10_deploy_runtime_not_wired') : undefined}
          className="px-2 py-1.5 rounded-md text-sm bg-emerald-700/70 text-emerald-100 hover:bg-emerald-600/70 transition-colors disabled:opacity-50"
        >
          {t('j10_deploy_activate')}
        </button>
      )}

      {isActive && releases.length > 1 && (
        <span className="flex items-center gap-1" data-testid="j10-releases-panel">
          <select
            aria-label={t('j10_deploy_swap')}
            value={selectedReleaseId}
            onChange={(event) => setSelectedReleaseId(event.target.value)}
            className="bg-gray-800 text-gray-200 text-xs rounded px-1 py-1 max-w-[10rem]"
          >
            {releases.map((release) => (
              <option key={release.releaseId} value={release.releaseId}>
                v{release.version} · {release.contentHash.slice(0, 8)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={swap}
            disabled={busy || !selectedReleaseId || selectedReleaseId === deployment?.activeReleaseId}
            data-testid="j10-swap-button"
            className="px-2 py-1.5 rounded-md text-sm bg-gray-700 text-gray-100 hover:bg-gray-600 transition-colors disabled:opacity-50"
          >
            {t('j10_deploy_swap')}
          </button>
        </span>
      )}

      <button
        type="button"
        onClick={toggleKillSwitch}
        disabled={busy}
        data-testid="j10-kill-switch-toggle"
        title={t('j10_deploy_kill_hint')}
        data-on={deployment?.killSwitch === true ? 'true' : 'false'}
        className={`px-2 py-1.5 rounded-md text-sm transition-colors disabled:opacity-50 ${
          deployment?.killSwitch === true
            ? 'bg-red-800/80 text-red-100 hover:bg-red-700/80'
            : 'bg-red-950/60 text-red-300 border border-red-800/60 hover:bg-red-900/60'
        }`}
      >
        {deployment?.killSwitch === true ? t('j10_deploy_kill_clear') : t('j10_deploy_kill_on')}
      </button>

      {message && (
        <span
          role="status"
          aria-live="polite"
          data-testid="j10-deployment-message"
          className={`text-xs ${message.kind === 'ok' ? 'text-emerald-300' : 'text-red-300'}`}
        >
          {message.text}
        </span>
      )}
      {guardrailFailure && (
        <J10WebFetchGuardrailsError
          code={guardrailFailure.code}
          message={guardrailFailure.message}
          issues={guardrailFailure.issues}
          testId="j10-deployment-guardrails-error"
        />
      )}
    </div>
  );
};

export default J10DeploymentControls;
