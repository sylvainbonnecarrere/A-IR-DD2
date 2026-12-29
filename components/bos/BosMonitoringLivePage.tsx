/**
 * @file components/bos/BosMonitoringLivePage.tsx
 * @description US-J10-E07 (Jalon 4, audit v3 §6.1, P7/P8b) — page BOS →
 * Monitoring Live, 2 onglets :
 * - **Onglet 1 « Vue d'ensemble »** (`?tab=overview`, WF-11) :
 *   - bandeau d'état & exploitation : état du cycle de vie (6 états),
 *     version publiée active `vN`, date de dernière publication ;
 *   - santé runtime & prérequis (ex-badges header) : statut runtime,
 *     causes explicatives (ex. Mongo < 7.0), action « Préparer le runtime » ;
 *   - historique erreurs/logs du workflow : journal d'audit avec **auteur
 *     lisible (P8b)** — `authorDisplayName` résolu côté backend ;
 *   - indicateurs agrégés (fenêtre 1 h / 24 h / 7 j, arbitrage M — events/runs
 *     existants) : exécutions par statut, taux de succès ;
 *   - **Arrêt d'urgence** (P7, confiné ICI uniquement) : bouton destructif
 *     rouge, icône octogone, sous-titre permanent « Bloque immédiatement tout
 *     nouveau run » — distinct de `Désactiver` (arrêt normal, conservé sur
 *     menu de publication + cartes Gestion).
 * - **Onglet 2 « Par node »** (`?tab=nodes`, US-J10-E13) : tableau par node —
 *   la partie aperçu JSON I/O caviardé (P8) N'EST PAS implémentée (contrat
 *   zero-secret à figer avec @02 — voir proposition contrat P8).
 *
 * Route : `/bos/monitoring-live?tab=overview|nodes` — WF-12 : le toast rouge
 * runtime pointe vers `?tab=overview`.
 * Testids : `j10-monitoring-live`, `j10-monitoring-tab-overview`,
 * `j10-monitoring-tab-nodes`, `j10-kill-switch-toggle`,
 * `j10-monitoring-audit-author`.
 * Zero-secret : lecture seule, aucun payload sensible.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { useDesignStore } from '../../stores/useDesignStore';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import { useJ10RuntimeStatusStore } from '../../hooks/useJ10RuntimeStatus';
import {
  j10RuntimeService,
  isValidJ10WorkflowId,
  type J10AuditEntry,
  type J10DeploymentState,
  type J10ReleaseSummary,
  type J10RunSummary,
} from '../../services/j10RuntimeService';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { LIFECYCLE_UI, type WorkflowLifecycleState } from '../../types/workflow/lifecycle.contract';
import { RobotIndicator } from '../RobotPageChrome';
import { RobotId } from '../../types';
import { GlobalWorkflowBanner } from '../GlobalWorkflowBanner';

function cleanText(value: string | null | undefined): string {
  if (!value) return '';
  return sanitizeHtml(value).trim();
}

const WINDOWS = [
  { key: '1h', labelKey: 'j10_monitoring_window_1h', fallback: '1 h', ms: 3_600_000 },
  { key: '24h', labelKey: 'j10_monitoring_window_24h', fallback: '24 h', ms: 86_400_000 },
  { key: '7d', labelKey: 'j10_monitoring_window_7d', fallback: '7 j', ms: 604_800_000 },
] as const;

type WindowKey = (typeof WINDOWS)[number]['key'];

export const BosMonitoringLivePage: React.FC = () => {
  const { t } = useLocalization();
  const notify = useNotificationsOptional();
  const currentWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflows = useDesignStore((state) => state.workflows);
  const workflowId = currentWorkflowId ?? '';
  const validId = isValidJ10WorkflowId(workflowId);
  const currentWorkflow = workflows.find((w) => w._id === workflowId) ?? null;

  const runtimeStatus = useJ10RuntimeStatusStore((state) => state.status);

  const [activeTab, setActiveTab] = useState<'overview' | 'nodes'>('overview');
  const [windowKey, setWindowKey] = useState<WindowKey>('24h');
  const [deployment, setDeployment] = useState<J10DeploymentState | null>(null);
  const [activeRelease, setActiveRelease] = useState<J10ReleaseSummary | null>(null);
  const [runs, setRuns] = useState<J10RunSummary[]>([]);
  const [audits, setAudits] = useState<J10AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [killBusy, setKillBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!validId) return;
    setLoading(true);
    setError(null);
    try {
      const [deploymentResult, runsResult, auditResult] = await Promise.all([
        j10RuntimeService.getDeployment(workflowId),
        j10RuntimeService.listWorkflowRuns(workflowId, { limit: 100 }),
        j10RuntimeService.getDeploymentAudit(workflowId),
      ]);
      if (deploymentResult.ok) {
        setDeployment(deploymentResult.data);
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
      }
      if (runsResult.ok) setRuns(Array.isArray(runsResult.data?.runs) ? runsResult.data.runs : []);
      if (auditResult.ok) setAudits(Array.isArray(auditResult.data?.audits) ? auditResult.data.audits : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('j10_monitoring_load_error', 'Erreur de chargement.'));
    } finally {
      setLoading(false);
    }
  }, [validId, workflowId, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Indicateurs agrégés (arbitrage M — runs existants, fenêtre sélectionnable).
  const aggregates = useMemo(() => {
    const window = WINDOWS.find((w) => w.key === windowKey) ?? WINDOWS[1];
    const cutoff = Date.now() - window.ms;
    const inWindow = runs.filter((run) => new Date(run.createdAt).getTime() >= cutoff);
    const total = inWindow.length;
    const succeeded = inWindow.filter((run) => run.status === 'completed').length;
    const failed = inWindow.filter((run) => run.status === 'failed' || run.status === 'timed_out').length;
    const running = inWindow.filter((run) => ['queued', 'running', 'waiting_human', 'blocked'].includes(run.status)).length;
    const quarantined = inWindow.filter((run) => run.status === 'quarantined').length;
    const successRate = total > 0 ? Math.round((succeeded / total) * 100) : null;
    return { total, succeeded, failed, running, quarantined, successRate, windowLabel: t(window.labelKey, window.fallback) };
  }, [runs, windowKey, t]);

  const lifecycleState = deployment?.deployment?.lifecycleState ?? null;
  const lifecycleUi = lifecycleState && lifecycleState in LIFECYCLE_UI ? LIFECYCLE_UI[lifecycleState as WorkflowLifecycleState] : null;
  const killSwitchOn = deployment?.deployment?.killSwitch === true;

  // Arrêt d'urgence (P7) — CONFINÉ à cette page. reason obligatoire au lever.
  const toggleKillSwitch = async () => {
    if (!validId || killBusy) return;
    setKillBusy(true);
    try {
      if (killSwitchOn) {
        const reason = window.prompt(t('j10_deploy_reason_prompt', 'Raison du lever de l’arrêt d’urgence (obligatoire)'));
        if (!reason || reason.trim().length === 0) return;
        const result = await j10RuntimeService.clearKillSwitch(workflowId, { reason: reason.trim() });
        if (result.ok) {
          notify?.addNotification({
            id: 'j10-kill-switch',
            tone: 'green',
            title: t('j10_toast_success', 'Succès'),
            message: t('j10_kill_switch_cleared', 'Arrêt d’urgence levé.'),
            duration: 5000,
          });
          await refresh();
        } else {
          const failure = result as Extract<typeof result, { ok: false }>;
          notify?.addNotification({
            id: 'j10-kill-switch',
            tone: 'red',
            title: t('j10_toast_error', 'Erreur'),
            message: failure.message || t('j10_deploy_error'),
            duration: 0,
          });
        }
      } else {
        const result = await j10RuntimeService.enableKillSwitch(workflowId);
        if (result.ok) {
          notify?.addNotification({
            id: 'j10-kill-switch',
            tone: 'orange',
            title: t('j10_toast_warning', 'Attention'),
            message: t('j10_kill_switch_enabled', 'Arrêt d’urgence activé — tout nouveau run est bloqué.'),
            duration: 0,
          });
          await refresh();
        } else {
          const failure = result as Extract<typeof result, { ok: false }>;
          notify?.addNotification({
            id: 'j10-kill-switch',
            tone: 'red',
            title: t('j10_toast_error', 'Erreur'),
            message: failure.message || t('j10_deploy_error'),
            duration: 0,
          });
        }
      }
    } finally {
      setKillBusy(false);
    }
  };

  const runtimeBlocked = runtimeStatus?.status === 'blocked';
  const runtimeCauses = runtimeStatus && Array.isArray(runtimeStatus.causes) ? runtimeStatus.causes : [];

  return (
    <div className="h-full flex flex-col bg-gray-900 text-gray-100" data-testid="j10-monitoring-live">
      {/* Header — bandeau Workflow Actuel + Robot Indicator */}
      <div className="p-4 border-b border-gray-700 flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <GlobalWorkflowBanner />
          <h1 className="text-xl font-bold text-white mt-1">{t('j10_monitoring_live_title', 'Monitoring Live')}</h1>
          <p className="text-gray-400 text-sm">{t('j10_monitoring_live_desc', 'Supervision du workflow courant')}</p>
        </div>
        <RobotIndicator color="yellow" robotId={RobotId.Bos} subtitle={t('temporal_specialist', 'Superviseur')} />
      </div>

      {/* Onglets */}
      <div className="flex border-b border-gray-700 px-4">
        <button
          type="button"
          data-testid="j10-monitoring-tab-overview"
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'overview' ? 'border-yellow-400 text-yellow-300' : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          {t('j10_monitoring_tab_overview', 'Vue d’ensemble')}
        </button>
        <button
          type="button"
          data-testid="j10-monitoring-tab-nodes"
          onClick={() => setActiveTab('nodes')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'nodes' ? 'border-yellow-400 text-yellow-300' : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          {t('j10_monitoring_tab_nodes', 'Par node')}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {loading && <p className="text-sm text-gray-400">{t('loading', 'Chargement…')}</p>}
        {error && (
          <p data-testid="j10-monitoring-error" className="text-sm text-red-300">
            {error}
          </p>
        )}

        {activeTab === 'overview' && (
          <>
            {/* Bandeau d'état & exploitation */}
            <section data-testid="j10-monitoring-status-banner" className="rounded-lg border border-gray-700 bg-gray-950/50 p-4">
              <h2 className="text-sm font-semibold text-gray-200 mb-2">{t('j10_monitoring_status_title', 'État & exploitation')}</h2>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {lifecycleUi ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full ${
                        lifecycleUi.diode === 'green'
                          ? 'bg-emerald-400'
                          : lifecycleUi.diode === 'orange'
                            ? 'bg-amber-400'
                            : lifecycleUi.diode === 'red'
                              ? 'bg-red-400'
                              : 'bg-gray-500'
                      }`}
                    />
                    <span data-testid="j10-monitoring-lifecycle">{t(lifecycleUi.labelKey, lifecycleUi.labelFallback)}</span>
                  </span>
                ) : (
                  <span className="text-gray-500">{t('j10_monitoring_state_unknown', 'État inconnu — recharger')}</span>
                )}
                {activeRelease && (
                  <span data-testid="j10-monitoring-version" className="text-emerald-300 font-mono">
                    v{activeRelease.version}
                  </span>
                )}
                {activeRelease && <span className="text-gray-500 text-xs">{new Date(activeRelease.createdAt).toLocaleString()}</span>}
              </div>
              {currentWorkflow && (
                <p className="mt-1 text-xs text-gray-500">
                  {t('j10_monitoring_current_workflow', 'Workflow Actuel')} :{' '}
                  <span className="text-gray-300">{cleanText(currentWorkflow.name)}</span>
                </p>
              )}
            </section>

            {/* Santé runtime & prérequis (ex-badges header) */}
            <section data-testid="j10-monitoring-runtime-health" className="rounded-lg border border-gray-700 bg-gray-950/50 p-4">
              <h2 className="text-sm font-semibold text-gray-200 mb-2">{t('j10_monitoring_runtime_title', 'Santé runtime & prérequis')}</h2>
              {runtimeBlocked ? (
                <div className="rounded border border-red-800/60 bg-red-950/30 p-3">
                  <p className="text-sm text-red-300 font-medium">
                    {t('j10_runtime_badge_blocked', 'Runtime bloqué')}
                    {runtimeStatus?.mongoVersion ? ` — Mongo ${runtimeStatus.mongoVersion}` : ''}
                  </p>
                  {runtimeCauses.length > 0 && (
                    <ul className="mt-1 text-xs text-red-400 list-disc list-inside">
                      {runtimeCauses.map((cause) => (
                        <li key={cause}>{t(`j10_runtime_cause_${cause}`, cause)}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : runtimeStatus ? (
                <p className="text-sm text-emerald-300">{t('j10_runtime_badge_ready', 'Runtime prêt')}</p>
              ) : (
                <p className="text-sm text-gray-500">{t('j10_monitoring_state_unknown', 'État inconnu — recharger')}</p>
              )}
            </section>

            {/* Indicateurs agrégés (fenêtre 1h/24h/7j — arbitrage M) */}
            <section data-testid="j10-monitoring-aggregates" className="rounded-lg border border-gray-700 bg-gray-950/50 p-4">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-semibold text-gray-200">{t('j10_monitoring_aggregates_title', 'Indicateurs agrégés')}</h2>
                <div className="flex gap-1">
                  {WINDOWS.map((w) => (
                    <button
                      key={w.key}
                      type="button"
                      data-testid={`j10-monitoring-window-${w.key}`}
                      onClick={() => setWindowKey(w.key)}
                      className={`px-2 py-0.5 rounded text-xs ${
                        windowKey === w.key ? 'bg-yellow-700/60 text-yellow-100' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                      }`}
                    >
                      {t(w.labelKey, w.fallback)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-sm">
                <div className="rounded bg-gray-900 p-2">
                  <p className="text-xs text-gray-500">{t('j10_monitoring_runs_total', 'Exécutions')}</p>
                  <p data-testid="j10-monitoring-runs-total" className="text-lg font-semibold text-gray-100">
                    {aggregates.total}
                  </p>
                </div>
                <div className="rounded bg-gray-900 p-2">
                  <p className="text-xs text-gray-500">{t('j10_monitoring_runs_succeeded', 'Réussies')}</p>
                  <p className="text-lg font-semibold text-emerald-300">{aggregates.succeeded}</p>
                </div>
                <div className="rounded bg-gray-900 p-2">
                  <p className="text-xs text-gray-500">{t('j10_monitoring_runs_failed', 'Échouées')}</p>
                  <p className="text-lg font-semibold text-red-300">{aggregates.failed}</p>
                </div>
                <div className="rounded bg-gray-900 p-2">
                  <p className="text-xs text-gray-500">{t('j10_monitoring_runs_running', 'En cours')}</p>
                  <p className="text-lg font-semibold text-cyan-300">{aggregates.running}</p>
                </div>
                <div className="rounded bg-gray-900 p-2">
                  <p className="text-xs text-gray-500">{t('j10_monitoring_success_rate', 'Taux de succès')}</p>
                  <p data-testid="j10-monitoring-success-rate" className="text-lg font-semibold text-gray-100">
                    {aggregates.successRate !== null ? `${aggregates.successRate} %` : '—'}
                  </p>
                </div>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {t('j10_monitoring_window_label', 'Fenêtre')}
                <span data-testid="j10-monitoring-window-label">{aggregates.windowLabel}</span>
                {aggregates.quarantined > 0 && ` · ${aggregates.quarantined} en quarantaine`}
              </p>
            </section>

            {/* Historique erreurs/logs — auteur lisible (P8b) */}
            <section data-testid="j10-monitoring-audit" className="rounded-lg border border-gray-700 bg-gray-950/50 p-4">
              <h2 className="text-sm font-semibold text-gray-200 mb-2">{t('j10_monitoring_audit_title', 'Historique erreurs & logs')}</h2>
              {audits.length === 0 ? (
                <p className="text-sm text-gray-500">{t('j10_monitoring_audit_empty', 'Aucune entrée.')}</p>
              ) : (
                <ul className="max-h-64 overflow-y-auto space-y-1">
                  {audits.map((entry) => (
                    <li
                      key={entry.auditId}
                      data-testid={`j10-monitoring-audit-item-${entry.auditId}`}
                      className="rounded px-2 py-1 text-xs hover:bg-gray-800"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-gray-200">{cleanText(t(`j10_audit_action_${entry.action}`, entry.action))}</span>
                        <span className="text-gray-500">{new Date(entry.occurredAt).toLocaleString()}</span>
                      </div>
                      <div className="text-gray-500">
                        {t('j10_audit_author', 'Auteur')} :{' '}
                        <span data-testid="j10-monitoring-audit-author" className="text-gray-300">
                          {cleanText(entry.authorDisplayName) || cleanText(entry.authorUserId?.slice(0, 8)) || '—'}
                        </span>
                      </div>
                      {cleanText(entry.reason) && <div className="text-gray-400">{cleanText(entry.reason)}</div>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Arrêt d'urgence — CONFINÉ ici (P7, arbitrage O). distinct de Désactiver. */}
            <section data-testid="j10-monitoring-emergency" className="rounded-lg border border-red-800/60 bg-red-950/20 p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-red-300">{t('j10_monitoring_emergency_title', 'Arrêt d’urgence')}</h2>
                  <p className="text-xs text-red-400 mt-0.5">
                    {t('j10_monitoring_emergency_subtitle', 'Bloque immédiatement tout nouveau run')}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="j10-kill-switch-toggle"
                  data-on={killSwitchOn ? 'true' : 'false'}
                  onClick={() => void toggleKillSwitch()}
                  disabled={killBusy || !validId}
                  className={`px-4 py-2 rounded font-medium text-sm transition-colors disabled:opacity-50 ${
                    killSwitchOn
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-red-950/60 text-red-300 border border-red-800/60 hover:bg-red-900/60'
                  }`}
                >
                  {killSwitchOn ? t('j10_deploy_kill_clear', 'Lever l’arrêt d’urgence') : t('j10_deploy_kill_on', 'Arrêt d’urgence')}
                </button>
              </div>
              {killSwitchOn && (
                <p data-testid="j10-kill-switch-active" className="mt-2 text-xs text-red-300 font-medium">
                  {t('j10_pilotage_emergency_stop', 'Arrêt d’urgence actif')}
                </p>
              )}
            </section>
          </>
        )}

        {activeTab === 'nodes' && (
          /* Onglet 2 (US-J10-E13) : tableau par node. La partie aperçu JSON I/O
             caviardé (P8) N'EST PAS implémentée — contrat zero-secret à figer
             avec @02 (voir proposition contrat P8 dans Guides/). */
          <section data-testid="j10-monitoring-nodes" className="rounded-lg border border-gray-700 bg-gray-950/50 p-4">
            <h2 className="text-sm font-semibold text-gray-200 mb-2">{t('j10_monitoring_nodes_title', 'Détails par node')}</h2>
            <p className="text-sm text-gray-500">
              {t(
                'j10_monitoring_nodes_placeholder',
                'Tableau par node (exécutions, inférences, tokens/coût, latence, erreurs) — US-J10-E13.',
              )}
            </p>
          </section>
        )}
      </div>
    </div>
  );
};

export default BosMonitoringLivePage;
