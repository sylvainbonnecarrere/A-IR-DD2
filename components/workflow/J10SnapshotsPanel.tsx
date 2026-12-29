/**
 * @file components/workflow/J10SnapshotsPanel.tsx
 * @description US-J10-E06 (Jalon 3, audit v3 §5/§7, WF-10) — Panneau des
 * snapshots unifiés dans l'Historique :
 * - 3 origines visibles : `published` (auto à la publication),
 *   `manual` (« Marquer une version »), `pre_restore` (auto avant restauration) ;
 * - snapshots `run` masqués (`hiddenFromHistory`, exclus de la liste par défaut) ;
 * - `vN` immuable (version monotone, jamais renumérotée après suppression) ;
 * - suppressions protégées : version active `isActivePublished` non supprimable
 *   (bouton désactivé + explication) ; snapshot référencé par un run actif →
 *   masquage uniquement (purge différée, arbitrage L) ;
 * - « Marquer une version » INLINE en haut du panneau (arbitrage K), séparé
 *   du bouton `S` — crée un snapshot `manual` avec libellé court optionnel ;
 * - Restauration : crée un snapshot `pre_restore` avant écrasement (réversibilité).
 *
 * Testids : `j10-history-item-<releaseId>`, `j10-mark-version`,
 * `j10-restore-<releaseId>`, `j10-delete-snapshot-<releaseId>`.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { useDesignStore } from '../../stores/useDesignStore';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import {
  j10RuntimeService,
  type J10ReleaseSummary,
  type J10SnapshotOrigin,
} from '../../services/j10RuntimeService';
import { sanitizeHtml } from '../../utils/sanitizeHtml';

const ORIGIN_LABELS: Record<J10SnapshotOrigin, string> = {
  published: 'Publié',
  manual: 'Manuel',
  pre_restore: 'Pré-restauration',
  run: 'Run',
};

function cleanText(value: string | null | undefined): string {
  if (!value) return '';
  return sanitizeHtml(value).trim();
}

export const J10SnapshotsPanel: React.FC = () => {
  const { t } = useLocalization();
  const notify = useNotificationsOptional();
  const workflowId = useDesignStore((state) => state.currentWorkflowId);

  const [releases, setReleases] = useState<J10ReleaseSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Arbitrage K : « Marquer une version » inline (pas de modale).
  const [markOpen, setMarkOpen] = useState(false);
  const [markLabel, setMarkLabel] = useState('');
  const [markBusy, setMarkBusy] = useState(false);

  const loadReleases = useCallback(async () => {
    if (!workflowId) return;
    setLoading(true);
    setError(null);
    const result = await j10RuntimeService.listReleases(workflowId);
    if (result.ok) {
      setReleases(result.data.releases);
    } else {
      const failure = result as Extract<typeof result, { ok: false }>;
      setError(failure.message || t('j10_history_load_error', 'Erreur de chargement des snapshots.'));
      setReleases([]);
    }
    setLoading(false);
  }, [workflowId, t]);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  // Arbitrage K : « Marquer une version » inline — crée un snapshot `manual`.
  const markVersion = async () => {
    if (!workflowId || markBusy) return;
    setMarkBusy(true);
    const result = await j10RuntimeService.createRelease(workflowId, {
      origin: 'manual',
      ...(markLabel.trim() ? { label: markLabel.trim() } : {}),
    });
    if (result.ok) {
      notify?.addNotification({
        id: 'j10-mark-version',
        tone: 'green',
        title: t('j10_toast_success', 'Succès'),
        message: t('j10_snapshot_marked', 'Version v{version} marquée.', {
          version: String(result.data.release?.version ?? '?'),
        }),
        duration: 5000,
      });
      setMarkOpen(false);
      setMarkLabel('');
      await loadReleases();
    } else {
      const failure = result as Extract<typeof result, { ok: false }>;
      notify?.addNotification({
        id: 'j10-mark-version',
        tone: 'red',
        title: t('j10_toast_error', 'Erreur'),
        message: failure.message || t('j10_deploy_error'),
        duration: 0,
      });
    }
    setMarkBusy(false);
  };

  const restore = async (release: J10ReleaseSummary) => {
    if (!workflowId || busyId) return;
    setBusyId(release.releaseId);
    setError(null);
    const result = await j10RuntimeService.restoreRelease(workflowId, release.releaseId);
    if (result.ok) {
      notify?.addNotification({
        id: 'j10-restore',
        tone: 'green',
        title: t('j10_toast_success', 'Succès'),
        message: t('j10_snapshot_restored', 'Snapshot v{version} restauré (pre_restore créé).', {
          version: String(release.version),
        }),
        duration: 5000,
      });
      await loadReleases();
    } else {
      const failure = result as Extract<typeof result, { ok: false }>;
      setError(failure.message || t('j10_restore_error', 'Échec de la restauration.'));
    }
    setBusyId(null);
  };

  const deleteSnapshot = async (release: J10ReleaseSummary) => {
    if (!workflowId || busyId) return;
    if (release.isActivePublished) return; // protégé — bouton désactivé
    const confirmed = window.confirm(
      t('j10_snapshot_delete_confirm', 'Supprimer la version v{version} ?', { version: String(release.version) }),
    );
    if (!confirmed) return;
    setBusyId(release.releaseId);
    setError(null);
    const result = await j10RuntimeService.deleteRelease(workflowId, release.releaseId);
    if (result.ok) {
      if (result.data.hidden) {
        notify?.addNotification({
          id: 'j10-delete-snapshot',
          tone: 'orange',
          title: t('j10_toast_success', 'Succès'),
          message: t('j10_snapshot_hidden', 'Snapshot masqué (purge différée après clôture du run).'),
          duration: 5000,
        });
      } else {
        notify?.addNotification({
          id: 'j10-delete-snapshot',
          tone: 'green',
          title: t('j10_toast_success', 'Succès'),
          message: t('j10_snapshot_deleted', 'Version v{version} supprimée (numérotation immuable).', {
            version: String(release.version),
          }),
          duration: 5000,
        });
      }
      await loadReleases();
    } else {
      const failure = result as Extract<typeof result, { ok: false }>;
      if (failure.code === 'RELEASE_ACTIVE_PUBLISHED') {
        setError(t('j10_snapshot_active_protected', 'Version active — suppression interdite.'));
      } else {
        setError(failure.message || t('j10_delete_error', 'Échec de la suppression.'));
      }
    }
    setBusyId(null);
  };

  return (
    <div data-testid="j10-snapshots-panel" className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="px-1 text-[10px] font-semibold text-cyan-200">
          {t('workflow.j10.snapshotsTitle', 'Snapshots (versions)')}
        </p>
        <button
          type="button"
          data-testid="j10-mark-version"
          onClick={() => setMarkOpen((open) => !open)}
          disabled={!workflowId}
          className="rounded border border-cyan-700 px-2 py-1 text-xs text-cyan-300 hover:bg-cyan-950/60 disabled:opacity-50"
        >
          {t('j10_mark_version', 'Marquer une version')}
        </button>
      </div>

      {markOpen && (
        <div data-testid="j10-mark-version-form" className="flex items-center gap-2 px-1">
          <input
            type="text"
            data-testid="j10-mark-version-label"
            value={markLabel}
            onChange={(event) => setMarkLabel(event.target.value)}
            maxLength={120}
            placeholder={t('j10_mark_version_placeholder', 'Libellé court (optionnel)')}
            className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white placeholder-slate-500"
          />
          <button
            type="button"
            data-testid="j10-mark-version-confirm"
            onClick={() => void markVersion()}
            disabled={markBusy || !workflowId}
            className="rounded bg-cyan-800 px-2 py-1 text-xs text-cyan-100 hover:bg-cyan-700 disabled:opacity-50"
          >
            {t('j10_mark_version_confirm', 'Marquer')}
          </button>
        </div>
      )}

      {loading && <p className="px-1 text-xs text-slate-400">{t('loading', 'Chargement…')}</p>}
      {error && (
        <p data-testid="j10-snapshots-error" className="px-1 text-xs text-red-300">
          {error}
        </p>
      )}
      {!loading && !error && releases.length === 0 && (
        <p className="px-1 text-xs text-slate-400">{t('j10_snapshots_empty', 'Aucun snapshot.')}</p>
      )}

      <ul className="max-h-48 overflow-y-auto space-y-1">
        {releases.map((release) => {
          const origin = release.origin ?? 'manual';
          const protectedActive = release.isActivePublished === true;
          return (
            <li
              key={release.releaseId}
              data-testid={`j10-history-item-${release.releaseId}`}
              data-origin={origin}
              data-active={protectedActive ? 'true' : undefined}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-slate-800"
            >
              <span className="font-medium text-slate-200">v{release.version}</span>
              <span className="text-slate-400">{t(`j10_snapshot_origin_${origin}`, ORIGIN_LABELS[origin])}</span>
              {protectedActive && (
                <span
                  data-testid={`j10-snapshot-active-${release.releaseId}`}
                  className="rounded bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-300"
                >
                  {t('j10_snapshot_active', 'active')}
                </span>
              )}
              {release.label && <span className="truncate text-slate-500">{cleanText(release.label)}</span>}
              <span className="ml-auto text-slate-500">{cleanText(release.createdAt)}</span>
              <button
                type="button"
                data-testid={`j10-restore-${release.releaseId}`}
                onClick={() => void restore(release)}
                disabled={Boolean(busyId)}
                className="shrink-0 rounded px-1.5 py-0.5 text-cyan-300 hover:bg-cyan-950/60 disabled:opacity-50"
                title={t('j10_restore_snapshot', 'Restaurer cette version')}
              >
                ↺
              </button>
              <button
                type="button"
                data-testid={`j10-delete-snapshot-${release.releaseId}`}
                onClick={() => void deleteSnapshot(release)}
                disabled={Boolean(busyId) || protectedActive}
                className="shrink-0 rounded px-1.5 py-0.5 text-slate-400 hover:bg-red-950/60 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
                title={
                  protectedActive
                    ? t('j10_snapshot_active_protected', 'Version active — suppression interdite')
                    : t('j10_delete_snapshot', 'Supprimer ce snapshot')
                }
              >
                🗑
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default J10SnapshotsPanel;
