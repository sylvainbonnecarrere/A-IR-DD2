import React, { useEffect, useMemo, useRef, useState } from 'react';

import { DownloadIcon, CogIcon } from '../Icons';

import { useWorkflowStore } from '../../stores/useWorkflowStore';

import { useDesignStore } from '../../stores/useDesignStore';

import { useLocalization } from '../../hooks/useLocalization';

import { useWorkflowRunSync } from '../../hooks/useWorkflowRuntimeState';

import { resolveActiveWorkflowId } from '../../services/workflowIdResolver';

import { J10AtelierRunControls } from './J10AtelierRunControls';

import { CanvasModeSelector } from './CanvasModeSelector';

interface WorkflowToolbarProps {
  className?: string;
}

/**
 * ⭐ US-J10-E09 (audit v3 §4.1, Jalon 1) — Barre de commandes de la carte workflow,
 * ÉPURÉE :
 * - **Gauche** : `Workflow Actuel : <Nom>` (lecture seule) + kebab « menu de la
 *   carte » (export JSON + config, arbitrage gate Jalon 1 point B) ;
 * - **Droite** : triplet strict **Atelier | Publication | Historique**
 *   (`CanvasModeSelector`) — les badges techniques (diode WebSocket, statut du
 *   run, runtime J10), les commandes de run visibles, `Activer`/`Arrêter`,
 *   l'`Arrêt d'urgence` et `Publier` isolé quittent le header ;
 * - les contrôles de run restent accessibles dans le **dropdown Atelier** et le
 *   cycle de déploiement dans le **dropdown Publication** (testids préservés) ;
 * - le **panneau Historique** est monté hors dropdown (`J10AtelierRunControls
 *   variant="historyPanel"`), piloté par le mode affiché.
 *
 * Le graphe est lu dans `useDesignStore` (source unique), l'identité du workflow
 * est résolue via le résolveur canonique (même source que le bandeau global
 * US-J10-E03). Le polling de sync des runs est préservé.
 */
export const WorkflowToolbar: React.FC<WorkflowToolbarProps> = ({ className = '' }) => {
  const { t } = useLocalization();
  const { toggleConfigPanel, isConfigPanelOpen } = useWorkflowStore();
  const currentWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflows = useDesignStore((state) => state.workflows);
  const nodesRaw = useDesignStore((state) => state.nodes);
  const edgesRaw = useDesignStore((state) => state.edges);

  const nodes = useMemo(() => (Array.isArray(nodesRaw) ? nodesRaw : []), [nodesRaw]);
  const edges = useMemo(() => (Array.isArray(edgesRaw) ? edgesRaw : []), [edgesRaw]);
  const workflowsList = useMemo(() => (Array.isArray(workflows) ? workflows : []), [workflows]);

  // Identité du workflow : résolveur canonique (design store), même source que
  // le bandeau global « Workflow Actuel » (US-J10-E03).
  const workflowId = useMemo(
    () => resolveActiveWorkflowId({ designWorkflowId: currentWorkflowId, designWorkflows: workflowsList }),
    [currentWorkflowId, workflowsList],
  );
  const workflowName = useMemo(() => {
    if (!workflowId) return null;
    return workflowsList.find((workflow) => workflow._id === workflowId)?.name ?? null;
  }, [workflowId, workflowsList]);

  // Le hook de sync pilote le polling du statut (comportement préservé — aucune
  // zone visible ne dépend plus du statut de run dans cette barre, US-J10-E09).
  useWorkflowRunSync(workflowId);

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

  // US-J10-E09 / arbitrage gate Jalon 1 point B : kebab « menu de la carte »
  // (export JSON + config), fermé au clic extérieur.
  const [cardMenuOpen, setCardMenuOpen] = useState(false);
  const cardMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!cardMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (cardMenuRef.current && !cardMenuRef.current.contains(event.target as Node)) {
        setCardMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCardMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [cardMenuOpen]);

  return (
    <div
      className={`relative bg-gray-900 border-b border-gray-700 ${className}`}
      data-testid="workflow-toolbar"
      data-workflow-id={workflowId ?? undefined}
    >
      <div className="flex min-h-12 flex-nowrap items-center gap-4 px-4 py-2">
        {/* Gauche : Workflow Actuel + kebab « menu de la carte » (US-J10-E09).
            C1 : flex-nowrap pour verrouiller l'ordre visuel (actions à gauche,
            triplet à droite) — pas d'inversion perceptionnelle au flex-wrap. */}
        <div className="flex min-w-0 flex-nowrap items-center gap-3 shrink-0">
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
          <div className="relative" ref={cardMenuRef}>
            <button
              type="button"
              data-testid="workflow-card-menu"
              aria-expanded={cardMenuOpen}
              aria-label={t('workflow.cardMenu', 'Menu de la carte')}
              onClick={() => setCardMenuOpen((open) => !open)}
              className="flex items-center px-2 py-1 rounded-md text-sm text-gray-300 hover:bg-gray-800 transition-colors duration-200"
            >
              ⋮
            </button>
            {cardMenuOpen && (
              <div
                data-testid="workflow-card-menu-dropdown"
                className="absolute left-0 top-full z-40 mt-1 min-w-44 rounded-lg border border-slate-700 bg-slate-950/95 p-1 shadow-lg"
              >
                <button
                  type="button"
                  data-testid="workflow-export-button"
                  disabled={!workflowId}
                  onClick={() => {
                    exportWorkflow();
                    setCardMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-300 hover:bg-slate-800 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <DownloadIcon className="w-4 h-4" />
                  {t('workflow.export')}
                </button>
                <button
                  type="button"
                  data-testid="workflow-config-button"
                  onClick={() => {
                    toggleConfigPanel();
                    setCardMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm transition-colors ${
                    isConfigPanelOpen ? 'bg-slate-800 text-gray-100' : 'text-gray-300 hover:bg-slate-800'
                  }`}
                >
                  <CogIcon className="w-4 h-4" />
                  {t('workflow.config')}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Droite : contrôles de run (mode Atelier) + triplet Atelier | Publication | Historique (C2/C3).
            C3/CI : les contrôles de run (j10-launch-button etc.) sont réaffectés ici,
            visibles en mode Atelier uniquement (cachés en Supervision via readOnly
            interne de J10AtelierRunControls). */}
        <div className="ml-auto flex min-w-0 flex-nowrap items-center gap-2 shrink-0">
          <J10AtelierRunControls variant="runControls" />
          <CanvasModeSelector className="ml-1" />
        </div>
      </div>

      {/* US-J10-E09 : panneau Historique monté HORS dropdown — piloté par le mode
          affiché (clic « Historique » → supervision + historyRequested). */}
      <J10AtelierRunControls variant="historyPanel" />
    </div>
  );
};

export default WorkflowToolbar;
