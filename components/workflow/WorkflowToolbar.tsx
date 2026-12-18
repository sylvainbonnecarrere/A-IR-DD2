import React, { useMemo, useState } from 'react';

import { DownloadIcon, CheckCircleIcon, ExclamationTriangleIcon, CogIcon } from '../Icons';

import { useWorkflowStore } from '../../stores/useWorkflowStore';

import { useDesignStore } from '../../stores/useDesignStore';

import { useLocalization } from '../../hooks/useLocalization';

import { useWorkflowRunStatus, useWorkflowRunSync } from '../../hooks/useWorkflowRuntimeState';

import { J10AtelierRunControls } from './J10AtelierRunControls';

import { J10RuntimeStatusBadge } from './J10RuntimeStatusBadge';
import { J10PublishReleaseControls } from './J10PublishReleaseControls';

import { J10DeploymentControls } from './J10DeploymentControls';
import { J10TriggersPanel } from './J10TriggersPanel';

import { CanvasModeSelector } from './CanvasModeSelector';

import type { FunctionRunStatus } from '../../types/function.types';

interface WorkflowToolbarProps {
  className?: string;
}

// ⭐ Retour graphique 2026-11-19 : la connexion n'est plus une ligne/bandeau sous le header
// mais une diode (LED) placée DEVANT « workflow actuel », avec bulle explicative au survol.
// La diode reflète le canal temps réel (WebSocket), pas l'état du serveur API.
const CONNECTION_LED_CLASSES: Record<string, string> = {
  connected: 'bg-green-500 shadow-[0_0_6px_rgba(34,197,94,0.8)]',
  reconnecting: 'bg-yellow-400 animate-pulse',
  degraded: 'bg-yellow-400 animate-pulse',
  offline: 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]',
};

const STATUS_ICON: Partial<Record<string, React.ReactNode>> = {
  completed: <CheckCircleIcon className="w-4 h-4" />,
  failed: <ExclamationTriangleIcon className="w-4 h-4" />,
  worker_lost: <ExclamationTriangleIcon className="w-4 h-4" />,
  quarantined: <ExclamationTriangleIcon className="w-4 h-4" />,
};

/**
 * ⭐ US-J7-13 + US-J10-22 — Barre de commandes de la carte workflow.
 * - montée uniquement sur les pages carte (bosDashboard / bosSupervision), en flux layout ;
 * - graphe lu dans `useDesignStore` (source unique), état run dans `useRuntimeStore`
 *   (REST autoritaire + événements temps réel filtrés par workflowId) ;
 * - US-J10-22 (B1) : UN SEUL jeu de commandes — `J10AtelierRunControls` (Tester /
 *   Annuler / Reprendre depuis l'échec / Rejouer à l'identique + historique J10).
 *   Les commandes V1 de cette barre (RunControls Play/Pause/Stop, « Annuler » cancel,
 *   « Relancer » retry, « Reset & Relancer » fence-and-retry, historique V1) sont
 *   RETIRÉES : elles coexistaient avec J10 (deux « Annuler », « Relancer » vs
 *   « Rejouer »). Les routes V1 (executeWorkflow / /retry) restent en place ailleurs ;
 *   seule l'UI de cette barre est nettoyée ;
 * - US-J10-22 (B2) : sélecteur de mode visible (Atelier / En direct / Historique) avec
 *   couleur + bandeau par mode (`CanvasModeSelector`) ;
 * - diode de connexion (vert/rouge/ambre) + bulle au survol, placée avant le nom du workflow ;
 * - les commandes J10 restent visibles UNIQUEMENT en Atelier (le composant rend null
 *   en Supervision read-only via `useCanvasViewStore` + `isCanvasReadOnly`).
 */
export const WorkflowToolbar: React.FC<WorkflowToolbarProps> = ({ className = '' }) => {
  const { t } = useLocalization();
  const [triggersOpen, setTriggersOpen] = useState(false);
  const { currentWorkflow, execution, toggleConfigPanel, isConfigPanelOpen } = useWorkflowStore();
  const nodesRaw = useDesignStore((state) => state.nodes);
  const edgesRaw = useDesignStore((state) => state.edges);
  const nodes = useMemo(() => (Array.isArray(nodesRaw) ? nodesRaw : []), [nodesRaw]);
  const edges = useMemo(() => (Array.isArray(edgesRaw) ? edgesRaw : []), [edgesRaw]);
  const currentWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflows = useDesignStore((state) => state.workflows);

  const workflowId = currentWorkflowId ?? currentWorkflow?.id ?? null;
  const workflowsList = useMemo(() => (Array.isArray(workflows) ? workflows : []), [workflows]);
  const workflowName = useMemo(() => {
    if (workflowId) {
      const match = workflowsList.find((workflow) => workflow._id === workflowId);
      if (match?.name) return match.name;
    }
    return currentWorkflow?.name ?? null;
  }, [currentWorkflow?.name, workflowId, workflowsList]);

  // Le hook de sync pilote le polling du statut (monté pour la durée de vie de la barre) ;
  // aucune commande V1 ne l'utilise plus depuis US-J10-22 (B1).
  useWorkflowRunSync(workflowId);
  const { status: runtimeStatus, lockHeld, syncState, connectionState } = useWorkflowRunStatus(workflowId);

  // Le statut REST/temps réel est autoritaire ; `execution` (store workflow) sert de repli local.
  // ('paused' legacy est ramené à 'stopped' : aucune sémantique de pause côté contrat V2.)
  const executionStatus = execution?.status === 'paused' ? ('stopped' as const) : (execution?.status as FunctionRunStatus | undefined);
  const effectiveRunStatus: FunctionRunStatus | null = (runtimeStatus as FunctionRunStatus | null) ?? executionStatus ?? null;

  const exportWorkflow = () => {
    if (!workflowId || !workflowName) return;

    const dataStr = JSON.stringify({ id: workflowId, name: workflowName, nodes, edges }, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `${workflowName.replace(/[^a-z0-9]/gi, '_')}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const statusLabel = effectiveRunStatus
    ? t(`workflow.status.${effectiveRunStatus}`, String(effectiveRunStatus))
    : syncState === 'loading'
      ? t('workflow.states.loading')
      : t('workflow.states.empty');

  const statusToneClass =
    effectiveRunStatus === 'running' || effectiveRunStatus === 'queued'
      ? 'text-blue-400'
      : effectiveRunStatus === 'completed'
        ? 'text-green-400'
        : effectiveRunStatus === 'failed'
          ? 'text-red-400'
          : effectiveRunStatus === 'worker_lost' || effectiveRunStatus === 'quarantined' || lockHeld
            ? 'text-orange-400'
            : 'text-gray-400';

  const ledClass = CONNECTION_LED_CLASSES[connectionState] ?? CONNECTION_LED_CLASSES.offline;
  const connectionLabel = t(`workflow.connection.${connectionState}`, connectionState);
  const connectionLedLabel = `${t('workflow.connectionLed.label')}: ${connectionLabel}`;

  return (
    <div
      className={`relative bg-gray-900 border-b border-gray-700 ${className}`}
      data-testid="workflow-toolbar"
      data-workflow-id={workflowId ?? undefined}
    >
      <div className="flex min-h-12 flex-wrap items-center gap-4 px-4 py-2">
        {/* Left Section - Info workflow + statut run (bloc fixe) */}
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {/* Diode de connexion temps réel + bulle explicative au survol (pas le serveur API) */}
          <span
            className="relative inline-flex items-center group flex-shrink-0"
            role="status"
            aria-live="polite"
            aria-label={connectionLedLabel}
            data-testid="workflow-connection-led"
            data-connection={connectionState}
          >
            <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-full ${ledClass}`} />
            <span className="info-bubble" data-testid="workflow-connection-bubble">
              <span className="font-semibold text-gray-100">{t('workflow.connectionLed.title')}</span> {connectionLabel}.{' '}
              {t('workflow.connectionLed.hint')}
            </span>
          </span>
          <div className="text-sm truncate w-56 shrink-0">
            <span className="text-gray-500">{t('workflow.current')}:</span>
            <span
              className="ml-2 font-medium text-yellow-400 truncate"
              title={workflowName ?? undefined}
              data-testid="workflow-current-name"
            >
              {workflowName || t('workflow.noWorkflow')}
            </span>
          </div>
          {/* ⭐ 2026-11-20 : bloc de statut AVANT les commandes — chargement / X run */}
          <div
            className="flex items-center gap-2 w-32 shrink-0"
            role="status"
            aria-live="polite"
            data-testid="workflow-run-status"
            data-status={effectiveRunStatus ?? 'empty'}
          >
            {effectiveRunStatus ? (
              <>
                <span aria-hidden="true" className={statusToneClass}>
                  {STATUS_ICON[effectiveRunStatus] ?? <span className="w-2 h-2 rounded-full bg-current inline-block animate-pulse" />}
                </span>
                <span className={`text-sm truncate ${statusToneClass}`}>{statusLabel}</span>
                {lockHeld ? <span className="text-xs text-orange-300 font-medium">🔒 {t('workflow.runs.lockHeld')}</span> : null}
              </>
            ) : (
              <span className="text-sm text-gray-500">{statusLabel}</span>
            )}
          </div>
          {/* US-J10-22 (B2) : le mode du canvas est nommé — Atelier / En direct / Historique,
              couleur + bandeau par mode. */}
          <CanvasModeSelector className="ml-1" />
          {/* US-EZIM-G1-04 (Gate 1) : indicateur global du runtime RÉEL (Simulation /
              Runtime prêt / Runtime bloqué) rattaché au statut backend + lien
              « Préparer le runtime ». */}
          <J10RuntimeStatusBadge />
        </div>

        {/* Center Section - UN SEUL jeu de commandes : contrôles J10 (US-J10-22 B1) */}
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="j10-triggers-toggle"
            aria-expanded={triggersOpen}
            onClick={() => setTriggersOpen((current) => !current)}
            className="rounded-md border border-amber-600/60 px-2 py-1.5 text-sm text-amber-300 hover:bg-amber-950/60"
          >
            {t('j10_trigger_title')}
          </button>
          {/* US-J10-11 : contrôles de run J10 — visibles UNIQUEMENT en Atelier (le composant
              rend null en Supervision read-only via useCanvasViewStore + isCanvasReadOnly). */}
          <J10AtelierRunControls />
          {/* US-EZIM-G1-02 : cycle release → activation → désactivation exposé dans la barre
              (Atelier : publier ; Atelier/Supervision : activer/arrêter/swap/kill switch). */}
          <J10PublishReleaseControls />
          <J10DeploymentControls />
        </div>

        {/* Right Section - opérations fichier (non-runtime) */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={exportWorkflow}
            disabled={!workflowId}
            className="flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-gray-300 hover:bg-gray-800 transition-colors duration-200 disabled:cursor-not-allowed disabled:text-gray-600"
            title={t('workflow.export')}
          >
            <DownloadIcon className="w-4 h-4" />
          </button>
          <div className="w-px h-6 bg-gray-700 mx-2"></div>
          <button
            type="button"
            onClick={toggleConfigPanel}
            className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors duration-200 ${
              isConfigPanelOpen ? 'bg-gray-700 text-gray-100' : 'text-gray-300 hover:bg-gray-800'
            }`}
            title={t('workflow.config')}
          >
            <CogIcon className="w-4 h-4" />
          </button>
        </div>
      </div>
      {triggersOpen && (
        <div className="absolute left-4 right-4 top-full z-50 mt-2 max-h-[75vh] overflow-auto rounded-lg shadow-2xl">
          <J10TriggersPanel workflowId={workflowId} />
        </div>
      )}
    </div>
  );
};

export default WorkflowToolbar;
