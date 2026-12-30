/**
 * @file components/workflow/J10AtelierRunControls.tsx
 * @description Contrôles de run J10 de l'ATELIER uniquement (US-J10-11 — ARC-1) :
 *   - bouton « Tester » (US-J10-22 B3, ex-« Lancer ») → `j10RuntimeService.createRun(workflowId, { idempotencyKey })`
 *     (201 à la création, 200 + même runId en rejeu idempotent — la clé est réutilisée
 *     tant que le lancement n'a pas abouti, ce qui rend le double-clic/retry sûr) ;
 *     à succès, l'overlay bascule sur le run actif (`useJ10RunOverlayStore.setActiveRunId`)
 *     et suit les badges live (socket `runtime:event` + fallback REST de useJ10RuntimeEvents),
 *     y compris `waiting_human` décidable via le panneau US-J10-10 ;
 *   - actions sur le run actif : « Annuler » → POST cancel (200 / 409 RUN_ALREADY_TERMINAL /
 *     403 / 404 affichés), « Reprendre depuis l'échec » / « Rejouer à l'identique » → POST
 *     replay (201 nouveau runId / 409 RUN_NOT_TERMINAL) — même snapshot figé + mêmes
 *     entrées, garanti par #128 C4 ;
 *   - historique (US-J10-23) : AUCUN bouton dédié (`j10-runs-history-toggle` supprimé) —
 *     la liste des runs s'affiche quand le mode affiché est **Historique**
 *     (`resolveCanvasDisplayMode(viewMode, activeRunId, historyRequested)` — le segment
 *     « Historique » du `CanvasModeSelector` est l'unique point d'entrée) ; liste à
 *     taille fixe avec scroller (`h-64 overflow-y-auto`) et bouton de suppression 🗑 par
 *     ligne (`j10-run-delete-<runId>`, confirmation → `DELETE .../runs/:runId`, 409 si
 *     run non terminal, toast de confirmation, retour Atelier si le run supprimé était
 *     le run sélectionné en Supervision).
 *
 * Règles :
 * - visible UNIQUEMENT en Atelier (`useCanvasViewStore` + `isCanvasReadOnly`) — jamais
 *   en Supervision read-only ;
 * - tout payload affiché passe par le wrapper DOMPurify `sanitizeHtml` (texte sans balise) ;
 * - gating backend-down / invité hérité du client j10 (`gate()` : zéro requête, résultat
 *   discriminé) — jamais de throw, erreurs mappées lisiblement.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

import { PlayIcon, StopIcon, RefreshCwIcon } from '../Icons';

import { useCanvasViewStore, isCanvasReadOnly } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { useDesignStore } from '../../stores/useDesignStore';
import { j10RuntimeService, type J10RunSummary, type J10ErrorKind, type J10RunArtifact } from '../../services/j10RuntimeService';
import { getArtifactMimeType, getArtifactPath, getArtifactSize } from '../../types/workflow/artifactRef.contract';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { useLocalization } from '../../hooks/useLocalization';
import { resolveCanvasDisplayMode } from './CanvasModeSelector';
import { J10AuditPanel } from './J10AuditPanel';
import { J10GraphIssuesError } from './J10GraphIssuesError';
import { J10RunSupervisionPanel } from './J10RunSupervisionPanel';
import { J10SnapshotsPanel } from './J10SnapshotsPanel';
import { useNotificationsOptional } from '../../contexts/NotificationContext';

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'timed_out', 'quarantined']);
const ACTIVE_STATUSES = new Set(['queued', 'running', 'waiting_human', 'blocked']);

const STATUS_LABELS: Record<string, string> = {
  queued: 'En file',
  running: 'En cours',
  waiting_human: 'Attente humaine',
  blocked: 'Bloqué',
  completed: 'Terminé',
  failed: 'Échoué',
  cancelled: 'Annulé',
  timed_out: 'Délai dépassé',
  quarantined: 'Quarantaine',
};

const STATUS_TONE: Record<string, string> = {
  queued: 'text-slate-300',
  running: 'text-cyan-300',
  waiting_human: 'text-amber-300',
  blocked: 'text-orange-300',
  completed: 'text-emerald-300',
  failed: 'text-red-300',
  cancelled: 'text-slate-400',
  timed_out: 'text-red-300',
  quarantined: 'text-fuchsia-300',
};

/** Tout payload affiché passe par le wrapper DOMPurify (texte sans balise). */
function cleanText(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = sanitizeHtml(value).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function formatError(kind: J10ErrorKind, code?: string, message?: string): string {
  return cleanText(`${kind}${code ? ` (${code})` : ''}${message ? `: ${message}` : ''}`) ?? 'Erreur';
}

// US-J10-26 : codes d'erreur graphe invalide → affichage via J10GraphIssuesError.
const GRAPH_ERROR_CODES: ReadonlySet<string> = new Set(['GRAPH_CYCLE', 'RUN_GRAPH_INVALID', 'RELEASE_GRAPH_INVALID']);

function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `j10-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

interface J10AtelierRunControlsProps {
  className?: string;
  // US-J10-E09 (audit v3 §4.1) : variantes pour le header épuré —
  // 'runControls' = uniquement les boutons/statut de run (dropdown Atelier) ;
  // 'historyPanel' = uniquement le panneau Historique (monté hors dropdown) ;
  // 'full' (défaut) = comportement historique inchangé (tests existants).
  variant?: 'full' | 'runControls' | 'historyPanel';
}

export const J10AtelierRunControls: React.FC<J10AtelierRunControlsProps> = ({ className = '', variant = 'full' }) => {
  // US-J10-E09 : variantes d'affichage (voir props variant) — calculées en tête
  // pour piloter aussi le chargement des runs et les testids uniques.
  const showRunControls = variant !== 'historyPanel';
  const showHistoryPanel = variant !== 'runControls';
  const { t } = useLocalization();
  const notify = useNotificationsOptional();
  const viewMode = useCanvasViewStore((state) => state.viewMode);
  const historyRequested = useCanvasViewStore((state) => state.historyRequested);
  const workflowId = useDesignStore((state) => state.currentWorkflowId);
  const activeRunId = useJ10RunOverlayStore((state) => state.activeRunId);
  const runStatus = useJ10RunOverlayStore((state) => (state.activeRunId ? (state.runs[state.activeRunId]?.runStatus ?? null) : null));

  const [launching, setLaunching] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // US-J10-26 : erreur graphe invalide avec issues détaillées (422).
  const [actionGraphError, setActionGraphError] = useState<{ code?: string; message?: string; details?: string[] } | null>(null);
  const [runs, setRuns] = useState<J10RunSummary[]>([]);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [runsLoading, setRunsLoading] = useState(false);
  const [selectedArtifacts, setSelectedArtifacts] = useState<J10RunArtifact[] | null>(null);
  const [selectedRun, setSelectedRun] = useState<{ runId: string; workflowId: string } | null>(null);

  // US-J10-23 : le panneau Historique est piloté par le MODE affiché (segment
  // « Historique » du sélecteur), plus par un état local `historyOpen`.
  const displayMode = resolveCanvasDisplayMode(viewMode, activeRunId, historyRequested);
  const historyVisible = displayMode === 'history';

  // Clé d'idempotence conservée tant que le lancement n'a pas abouti : un retry
  // (double-clic, réseau) réutilise la même clé → 200 + même runId côté serveur.
  const launchKeyRef = useRef<string | null>(null);

  // US-J10-26 : route une failure J10Result vers l'état d'erreur approprié —
  // graphe invalide (422 avec issues) → J10GraphIssuesError, sinon message formaté.
  const handleActionFailure = useCallback((failure: { kind: J10ErrorKind; code?: string; message?: string; details?: string[] }) => {
    if (failure.code && GRAPH_ERROR_CODES.has(failure.code)) {
      setActionError(null);
      setActionGraphError({ code: failure.code, message: failure.message, details: failure.details });
    } else {
      setActionGraphError(null);
      setActionError(formatError(failure.kind, failure.code, failure.message));
    }
  }, []);

  const clearActionError = useCallback(() => {
    setActionError(null);
    setActionGraphError(null);
  }, []);

  const refreshRunOverlay = useCallback(async (runId: string) => {
    const refreshed = await j10RuntimeService.getRun(runId);
    if (refreshed.ok && Array.isArray(refreshed.data.events)) {
      useJ10RunOverlayStore.getState().hydrateRun(runId, refreshed.data.events);
    }
  }, []);

  const loadRuns = useCallback(async () => {
    if (!workflowId) return;
    setRunsLoading(true);
    setRunsError(null);
    const result = await j10RuntimeService.listWorkflowRuns(workflowId, { limit: 20 });
    if (result.ok) {
      setRuns(result.data.runs);
    } else {
      setRuns([]);
      const failure = result as Extract<typeof result, { ok: false }>;
      setRunsError(formatError(failure.kind, failure.code, failure.message));
    }
    setRunsLoading(false);
  }, [workflowId]);

  useEffect(() => {
    // US-J10-E09 : seule l'instance « historyPanel » charge la liste des runs.
    if (historyVisible && showHistoryPanel) {
      void loadRuns();
    }
  }, [historyVisible, loadRuns, showHistoryPanel]);

  const handleLaunch = useCallback(async () => {
    if (!workflowId || launching) return;
    setLaunching(true);
    clearActionError();
    const idempotencyKey = launchKeyRef.current ?? newIdempotencyKey();
    launchKeyRef.current = idempotencyKey;
    const result = await j10RuntimeService.createRun(workflowId, { idempotencyKey });
    if (result.ok) {
      launchKeyRef.current = null; // lancement abouti : prochaine clé neuve
      useJ10RunOverlayStore.getState().setActiveRunId(result.data.runId);
      await refreshRunOverlay(result.data.runId);
      await loadRuns();
    } else {
      const failure = result as Extract<typeof result, { ok: false }>;
      handleActionFailure(failure);
    }
    setLaunching(false);
  }, [workflowId, launching, refreshRunOverlay, loadRuns, handleActionFailure, clearActionError]);

  const handleCancel = useCallback(async () => {
    if (!activeRunId) return;
    clearActionError();
    const result = await j10RuntimeService.cancelRun(activeRunId);
    if (result.ok) {
      await refreshRunOverlay(activeRunId);
      await loadRuns();
    } else {
      // 409 RUN_ALREADY_TERMINAL / 403 / 404 — affichés tels quels (whitelistés serveur).
      const failure = result as Extract<typeof result, { ok: false }>;
      handleActionFailure(failure);
    }
  }, [activeRunId, refreshRunOverlay, loadRuns, handleActionFailure, clearActionError]);

  const handleReplay = useCallback(async () => {
    if (!activeRunId) return;
    clearActionError();
    const result = await j10RuntimeService.replayRun(activeRunId);
    if (result.ok) {
      useJ10RunOverlayStore.getState().setActiveRunId(result.data.runId);
      await refreshRunOverlay(result.data.runId);
      await loadRuns();
    } else {
      // 409 RUN_NOT_TERMINAL / 403 / 404 — affichés tels quels.
      const failure = result as Extract<typeof result, { ok: false }>;
      handleActionFailure(failure);
    }
  }, [activeRunId, refreshRunOverlay, loadRuns, handleActionFailure, clearActionError]);

  const handleSelectRun = useCallback(
    async (run: J10RunSummary) => {
      // Clic historique → vue Supervision de CE run (release portée par le run, #26)
      // + badges du run en lecture seule.
      useJ10RunOverlayStore.getState().setActiveRunId(run.runId);
      useCanvasViewStore.getState().openForWorkflow({ hasTriggers: true, deploymentStatus: 'active' }, run.releaseId);
      await refreshRunOverlay(run.runId);
      setSelectedRun({ runId: run.runId, workflowId: run.workflowId });
      const [runArtifacts, workspaceArtifacts, catalogArtifacts] = await Promise.all([
        j10RuntimeService.listRunArtifacts(run.runId),
        j10RuntimeService.listWorkspaceArtifacts(run.workflowId, 'workspace'),
        j10RuntimeService.listWorkspaceArtifacts(run.workflowId, 'catalog'),
      ]);
      setSelectedArtifacts([
        ...(runArtifacts.ok ? runArtifacts.data.artifacts : []),
        ...(workspaceArtifacts.ok ? workspaceArtifacts.data.artifacts : []),
        ...(catalogArtifacts.ok ? catalogArtifacts.data.artifacts : []),
      ]);
      for (const result of [runArtifacts, workspaceArtifacts, catalogArtifacts]) {
        if (!result.ok) {
          const failure = result as Extract<typeof result, { ok: false }>;
          handleActionFailure(failure);
          break;
        }
      }
    },
    [refreshRunOverlay, handleActionFailure],
  );

  // US-J10-23 : suppression d'un run terminal depuis l'historique.
  // 409 RUN_NOT_TERMINAL / 404 RUN_NOT_FOUND mappés en messages i18n.
  const handleDeleteRun = useCallback(
    async (run: J10RunSummary) => {
      if (!workflowId) return;
      clearActionError();
      const confirmed = window.confirm(t('workflow.j10.deleteRunConfirm', `Supprimer le run ${run.runId} ?`));
      if (!confirmed) return;
      const result = await j10RuntimeService.deleteRun(workflowId, run.runId);
      if (result.ok) {
        setRuns((current) => current.filter((candidate) => candidate.runId !== run.runId));
        if (selectedRun?.runId === run.runId) {
          setSelectedRun(null);
          setSelectedArtifacts(null);
        }
        // Le run supprimé était le run sélectionné en Supervision → retour Atelier.
        if (activeRunId === run.runId) {
          useJ10RunOverlayStore.getState().setActiveRunId(null);
          useCanvasViewStore.getState().setViewMode('atelier');
        }
        notify?.addNotification({
          type: 'success',
          title: t('workflow.j10.deleteRunDone', 'Run supprimé'),
          message: t('workflow.j10.deleteRunDoneMessage', `Le run ${run.runId} a été supprimé de l’historique.`),
          duration: 3000,
        });
      } else {
        const failure = result as Extract<typeof result, { ok: false }>;
        if (failure.code === 'RUN_NOT_TERMINAL') {
          setActionGraphError(null);
          setActionError(t('workflow.j10.deleteRunNotTerminal', 'Run non terminal — annulez-le d’abord (409).'));
        } else if (failure.code === 'RUN_NOT_FOUND') {
          setActionGraphError(null);
          setActionError(t('workflow.j10.deleteRunNotFound', 'Run introuvable — déjà supprimé (404).'));
          await loadRuns();
        } else {
          handleActionFailure(failure);
        }
      }
    },
    [workflowId, t, notify, selectedRun, activeRunId, loadRuns, handleActionFailure, clearActionError],
  );

  const handleDownloadArtifact = useCallback(
    async (artifact: J10RunArtifact) => {
      if (!selectedRun) return;
      clearActionError();
      const result =
        artifact.destination === 'workspace' || artifact.destination === 'catalog'
          ? await j10RuntimeService.downloadWorkspaceArtifact(selectedRun.workflowId, artifact)
          : await j10RuntimeService.downloadRunArtifact(selectedRun.runId, artifact);
      if (!result.ok) {
        const failure = result as Extract<typeof result, { ok: false }>;
        handleActionFailure(failure);
        return;
      }
      const objectUrl = URL.createObjectURL(result.data);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = getArtifactPath(artifact).split('/').pop() ?? 'artifact';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    },
    [selectedRun, handleActionFailure, clearActionError],
  );

  // Supervision read-only (#20) : JAMAIS de bouton Lancer/Annuler/Rejouer —
  // seul l'historique (lecture seule) reste disponible.
  const readOnly = isCanvasReadOnly(viewMode);

  const isActive = activeRunId !== null && runStatus !== null && ACTIVE_STATUSES.has(runStatus);
  const isTerminal = activeRunId !== null && runStatus !== null && TERMINAL_STATUSES.has(runStatus);

  // US-J10-22 (B3) : vocabulaire unique — « Tester » (nouveau run avec données
  // choisies), « Reprendre depuis l'échec » (run failed/timed_out) et
  // « Rejouer à l'identique » (même snapshot figé + mêmes entrées, garanti #128 C4).
  const isFailureTerminal = runStatus === 'failed' || runStatus === 'timed_out';
  const replayLabel = isFailureTerminal ? t('workflow.j10.resumeFromFailure') : t('workflow.j10.replayIdentical');
  const replayTitle = isFailureTerminal ? t('workflow.j10.resumeFromFailureTitle') : t('workflow.j10.replayIdenticalTitle');

  // US-J10-E09 : variantes d'affichage (voir props variant).

  return (
    <div
      className={`flex ${variant === 'historyPanel' ? 'items-start' : 'items-center'} gap-2 flex-shrink-0 ${className}`}
      data-testid={variant === 'full' ? 'j10-atelier-run-controls' : `j10-atelier-run-controls-${variant}`}
      data-variant={variant}
    >
      {showRunControls && (
        <>
          {!readOnly && (
            <button
              type="button"
              data-testid="j10-launch-button"
              onClick={() => void handleLaunch()}
              disabled={!workflowId || launching}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors duration-200 disabled:cursor-not-allowed disabled:bg-gray-600"
              title={t('workflow.j10.testerTitle')}
            >
              <PlayIcon className="w-4 h-4" />
              {launching ? t('workflow.j10.testing') : t('workflow.j10.tester')}
            </button>
          )}

          {!readOnly && isActive && (
            <button
              type="button"
              data-testid="j10-cancel-button"
              onClick={() => void handleCancel()}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium bg-red-600 hover:bg-red-700 text-white transition-colors duration-200"
              title={t('workflow.j10.cancelTitle')}
            >
              <StopIcon className="w-4 h-4" />
              {t('workflow.j10.cancel')}
            </button>
          )}

          {!readOnly && isTerminal && (
            <button
              type="button"
              data-testid="j10-replay-button"
              onClick={() => void handleReplay()}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white transition-colors duration-200"
              title={replayTitle}
            >
              <RefreshCwIcon className="w-4 h-4" />
              {replayLabel}
            </button>
          )}

          {activeRunId && runStatus && (
            <span
              data-testid="j10-active-run-status"
              data-status={runStatus}
              className={`text-xs font-medium ${STATUS_TONE[runStatus] ?? 'text-gray-400'}`}
            >
              {STATUS_LABELS[runStatus] ?? runStatus}
            </span>
          )}

          {actionGraphError ? (
            <J10GraphIssuesError
              code={actionGraphError.code}
              message={actionGraphError.message}
              details={actionGraphError.details}
              testId="j10-run-action-error"
              className="max-w-64"
            />
          ) : actionError ? (
            <span data-testid="j10-run-action-error" className="text-xs text-red-300 max-w-64 truncate" title={actionError}>
              {actionError}
            </span>
          ) : null}
        </>
      )}

      {/* US-J10-23 : la liste des runs s'affiche UNIQUEMENT en mode Historique
          (segment « Historique » du sélecteur de mode — point d'entrée unique).
          US-J10-E12 (P10) : panneau DANS LE FLUX — plus de `absolute right-4
          top-12`, la colonne latérale flex (RobotPageRouter) le positionne à
          droite du canevas sans recouvrir le bouton `S`, la minimap ni les toasts. */}
      {showHistoryPanel && historyVisible && (
        <div
          data-testid="j10-runs-history-panel"
          className="w-96 max-h-full overflow-y-auto flex-shrink-0 rounded-lg border border-slate-700 bg-slate-950/95 p-2 shadow-[0_0_16px_rgba(34,211,238,0.25)]"
        >
          {/* US-J10-E06 : snapshots unifiés (vN, origines, Marquer une version)
              en haut du panneau Historique, au-dessus des runs. */}
          <J10SnapshotsPanel />
          <div className="my-2 border-t border-slate-700" />
          <p className="mb-1 px-1 text-[10px] font-semibold text-cyan-200">{t('workflow.j10.historyTitle', 'Historique des runs')}</p>
          {runsLoading && <p className="px-1 text-xs text-slate-400">{t('workflow.j10.historyLoading', 'Chargement…')}</p>}
          {runsError && (
            <p data-testid="j10-runs-history-error" className="px-1 text-xs text-red-300">
              {runsError}
            </p>
          )}
          {!runsLoading && !runsError && runs.length === 0 && (
            <p className="px-1 text-xs text-slate-400">{t('workflow.j10.historyEmpty', 'Aucun run.')}</p>
          )}
          {/* Taille fixe + scroller (US-J10-23 point 2). */}
          <ul className="h-64 overflow-y-auto">
            {runs.map((run) => (
              <li key={run.runId} className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid={`j10-run-history-item-${run.runId}`}
                  onClick={() => void handleSelectRun(run)}
                  className={`flex-1 min-w-0 rounded px-2 py-1 text-left text-xs hover:bg-slate-800 ${run.runId === activeRunId ? 'bg-slate-600 ring-1 ring-cyan-400/50' : ''}`}
                >
                  <span className={`font-medium ${STATUS_TONE[run.status] ?? 'text-gray-300'}`}>
                    {STATUS_LABELS[run.status] ?? run.status}
                  </span>
                  <span className="ml-2 text-slate-400">{cleanText(run.origin) ?? run.origin}</span>
                  {/* US-EZIM-G2-05 : correctif UX mineur — identifier LE trigger du run
                      (triggerKey) dans l'historique, pas seulement l'origin. */}
                  {run.triggerKey && (
                    <span data-testid={`j10-run-history-trigger-${run.runId}`} className="ml-2 text-slate-500">
                      {cleanText(run.triggerKey) ?? run.triggerKey}
                    </span>
                  )}
                  <span className="ml-2 text-slate-500">{cleanText(run.createdAt) ?? ''}</span>
                </button>
                <button
                  type="button"
                  data-testid={`j10-run-delete-${run.runId}`}
                  onClick={() => void handleDeleteRun(run)}
                  className="shrink-0 rounded px-1.5 py-1 text-xs text-slate-400 hover:bg-red-950/60 hover:text-red-300 transition-colors duration-200"
                  title={t('workflow.j10.deleteRun', 'Supprimer ce run')}
                  aria-label={t('workflow.j10.deleteRun', 'Supprimer ce run')}
                >
                  🗑
                </button>
              </li>
            ))}
          </ul>
          {/* US-EZIM-G2-01 : supervision fidèle du run sélectionné — badge release
              exacte (active vs historique) + détail par nœud repliable dans le flux. */}
          {selectedRun && <J10RunSupervisionPanel runId={selectedRun.runId} workflowId={selectedRun.workflowId} />}
          {selectedArtifacts && selectedArtifacts.length > 0 && (
            <div data-testid="j10-run-artifacts" className="mt-1 border-t border-slate-800 px-1 pt-1">
              <p className="text-[10px] font-semibold text-slate-300">
                {t('workflow.j10.artifactsTitle', 'Artefacts (chemins relatifs uniquement)')}
              </p>
              <ul>
                {selectedArtifacts.map((artifact) => {
                  const artifactPath = getArtifactPath(artifact);
                  const destination = artifact.destination ?? 'run';
                  const destinationLabelKey = `workflow.j10.artifactDestination${destination.charAt(0).toUpperCase()}${destination.slice(1)}`;
                  const size = getArtifactSize(artifact);
                  return (
                    <li
                      key={`${destination}:${artifact.sha256}:${artifactPath}`}
                      data-testid={`j10-artifact-${artifact.sha256.slice(0, 8)}`}
                      data-destination={destination}
                      className="py-1 font-mono text-[10px] text-slate-400"
                      title={t('workflow.j10.artifactsRelativeOnly', 'Chemin relatif uniquement')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate">{cleanText(artifactPath)}</span>
                        <button
                          type="button"
                          className="shrink-0 text-cyan-300 hover:text-cyan-200"
                          onClick={() => void handleDownloadArtifact(artifact)}
                          aria-label={t('workflow.j10.downloadArtifact', 'Télécharger l’artefact')}
                        >
                          ↓
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2 text-slate-500">
                        <span>{t(destinationLabelKey, destination)}</span>
                        <span>{getArtifactMimeType(artifact) ?? artifact.kind ?? 'file'}</span>
                        <span>{size !== undefined ? `${size} B` : '—'}</span>
                        <span>{artifact.sha256.slice(0, 8)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {/* US-J10-25 : section « Audit » repliable, DANS LE FLUX du panneau
              historique (jamais d'overlay absolu — interception pointer events
              confirmée par les E2E Gate 1 Parcours et US-J10-19). */}
          <J10AuditPanel />
        </div>
      )}
    </div>
  );
};

export default J10AtelierRunControls;
