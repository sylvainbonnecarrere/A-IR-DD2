/**
 * @file components/workflow/CanvasModeSelector.tsx
 * @description Sélecteur de mode de la barre d'outils (US-J10-22, point B2).
 *
 *   Mode affiché dérivé de `useCanvasViewStore` (`viewMode`) et de
 *   `useJ10RunOverlayStore` (`activeRunId`) :
 *   - `atelier`   : viewMode 'atelier' (brouillon mutable) — bleu ;
 *   - `live`      : viewMode 'supervision' sans run sélectionné (release active) — vert ;
 *   - `history`   : viewMode 'supervision' AVEC un run sélectionné ou la liste
 *                   demandée — gris.
 *
 * UX corrections (2026-12-29, backlog C2/C3/C4/C5) :
 * - **C2** : triplet **Atelier | Publication | Historique** — le trigger
 *   `J10PublishMenu` affiche un titre Fixe « Publication » ;
 * - **C3** : Atelier = **pas de sous-menu**. Diode discrète **verte si
 *   `mode === 'atelier'`, grise sinon** ;
 * - **C4** : Publication = sous-menu avec bloc de statut en première position ;
 * - **C5** : Historique = **menu déroulant** (`historyMenuOpen`) avec un
 *   **bouton Snapshot** en haut qui crée un snapshot (release immuable)
 *   en mode Atelier. Le passage en Supervision n'a lieu qu'à la sélection
 *   d'un run dans le dropdown.
 *
 * `resolveCanvasDisplayMode` reste exporté pour le panneau Historique
 * (J10AtelierRunControls).
 */

import React, { useEffect, useRef, useState } from 'react';

import { useCanvasViewStore, type CanvasViewMode } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { useDesignStore } from '../../stores/useDesignStore';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import { resolveActiveWorkflowId } from '../../services/workflowIdResolver';
import { J10PublishMenu } from './J10PublishMenu';

export type CanvasDisplayMode = 'atelier' | 'live' | 'history';

/**
 * Résolveur pur : mode affiché = f(viewMode, activeRunId, historyRequested).
 * `historyRequested` (clic sur le segment « Historique ») ouvre le mode
 * Historique même sans run sélectionné — il porte la liste des runs.
 */
export function resolveCanvasDisplayMode(
  viewMode: CanvasViewMode,
  activeRunId: string | null,
  historyRequested = false,
): CanvasDisplayMode {
  if (viewMode === 'atelier') return 'atelier';
  return activeRunId || historyRequested ? 'history' : 'live';
}

const MODE_TONE: Record<CanvasDisplayMode, { bandeau: string; actif: string; inactif: string; pastille: string }> = {
  atelier: {
    bandeau: 'border-blue-500',
    actif: 'bg-blue-600/40 text-blue-100 border-blue-400',
    inactif: 'text-blue-300/70 hover:bg-blue-600/20 border-transparent',
    pastille: 'bg-blue-400',
  },
  live: {
    bandeau: 'border-green-500',
    actif: 'bg-green-600/40 text-green-100 border-green-400',
    inactif: 'text-green-300/70 hover:bg-green-600/20 border-transparent',
    pastille: 'bg-green-400',
  },
  history: {
    bandeau: 'border-gray-500',
    actif: 'bg-gray-600/50 text-gray-100 border-gray-400',
    inactif: 'text-gray-400 hover:bg-gray-600/30 border-transparent',
    pastille: 'bg-gray-400',
  },
};

interface CanvasModeSelectorProps {
  className?: string;
}

const SEGMENT_BASE = 'flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border transition-colors duration-200 shrink-0';

export const CanvasModeSelector: React.FC<CanvasModeSelectorProps> = ({ className = '' }) => {
  const { t } = useLocalization();
  const notifications = useNotificationsOptional();
  const viewMode = useCanvasViewStore((state) => state.viewMode);
  const setViewMode = useCanvasViewStore((state) => state.setViewMode);
  const historyRequested = useCanvasViewStore((state) => state.historyRequested);
  const setHistoryRequested = useCanvasViewStore((state) => state.setHistoryRequested);
  const activeRunId = useJ10RunOverlayStore((state) => state.activeRunId);
  const currentWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflows = useDesignStore((state) => state.workflows);
  const workflowId = resolveActiveWorkflowId({ designWorkflowId: currentWorkflowId, designWorkflows: workflows });

  const mode = resolveCanvasDisplayMode(viewMode, activeRunId, historyRequested);
  const tone = MODE_TONE[mode];

  // C5 : dropdown Historique distinct.
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!historyMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setHistoryMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHistoryMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [historyMenuOpen]);

  // C3 : diode Atelier basée sur le MODE affiché (verte si atelier, grise sinon).
  const atelierDiode = mode === 'atelier' ? 'bg-emerald-400' : 'bg-gray-500';

  // C5 : création d'un snapshot (release immuable) en mode Atelier.
  const createSnapshot = async () => {
    if (!workflowId || snapshotBusy) return;
    setSnapshotBusy(true);
    setHistoryMenuOpen(false);
    try {
      // Basculer en Atelier pour créer le snapshot sur le brouillon courant.
      setViewMode('atelier');
      const result = await j10RuntimeService.createRelease(workflowId, {});
      if (result.ok) {
        notifications?.addNotification({
          id: 'workflow-snapshot',
          tone: 'green',
          title: t('j10_toast_success', 'Succès'),
          message: t('j10_snapshot_created', 'Snapshot créé : v{version}', {
            version: String(result.data.release?.version ?? '?'),
          }),
          duration: 5000,
        });
      } else {
        const failure = result as Extract<typeof result, { ok: false }>;
        notifications?.addNotification({
          id: 'workflow-snapshot',
          tone: 'red',
          title: t('j10_toast_error', 'Erreur'),
          message: failure.message || t('j10_deploy_error'),
          duration: 0,
        });
      }
    } finally {
      setSnapshotBusy(false);
    }
  };

  return (
    <div
      ref={rootRef}
      className={`relative flex flex-nowrap items-center gap-1 rounded-md border border-gray-700 border-t-2 px-1 py-0.5 ${tone.bandeau} ${className}`}
      data-testid="canvas-mode-selector"
      data-mode={mode}
      role="group"
      aria-label={t('workflow.viewMode.label')}
    >
      {/* C3 : Atelier = PAS de sous-menu. Diode verte si mode atelier, grise sinon. */}
      <button
        type="button"
        data-testid="canvas-mode-atelier"
        data-active={mode === 'atelier'}
        data-diode={mode === 'atelier' ? 'green' : 'gray'}
        aria-current={mode === 'atelier' ? 'true' : undefined}
        onClick={() => {
          setViewMode('atelier');
        }}
        className={`${SEGMENT_BASE} ${mode === 'atelier' ? MODE_TONE.atelier.actif : MODE_TONE.atelier.inactif}`}
      >
        <span data-testid="j10-atelier-diode" aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${atelierDiode}`} />
        {t('workflow.viewMode.atelier')}
      </button>

      {/* C2/C4 : menu de publication avec titre fixe « Publication ». */}
      <J10PublishMenu />

      {/* C5 : Historique = menu déroulant avec bouton Snapshot en haut. */}
      <div className="relative">
        <button
          type="button"
          data-testid="canvas-mode-history"
          data-active={mode === 'history'}
          aria-current={mode === 'history' ? 'true' : undefined}
          aria-expanded={historyMenuOpen}
          onClick={() => {
            setHistoryMenuOpen(true);
          }}
          className={`${SEGMENT_BASE} ${mode === 'history' ? MODE_TONE.history.actif : MODE_TONE.history.inactif}`}
        >
          <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-gray-400" />
          {t('workflow.viewMode.history')}
          {' ▾'}
        </button>
        {historyMenuOpen && (
          <div
            data-testid="canvas-history-dropdown"
            className="absolute right-0 top-full z-40 mt-1 min-w-56 rounded-lg border border-slate-700 bg-slate-950/95 p-2 shadow-lg space-y-1"
          >
            {/* C5 : bouton Snapshot en haut du dropdown. */}
            <button
              type="button"
              data-testid="j10-snapshot-button"
              disabled={snapshotBusy || !workflowId}
              onClick={() => void createSnapshot()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-cyan-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {snapshotBusy ? '…' : `📸 ${t('j10_snapshot_create', 'Snapshot')}`}
            </button>
            <div className="border-t border-slate-700 pt-1">
              <button
                type="button"
                data-testid="j10-history-open-panel"
                onClick={() => {
                  setViewMode('supervision');
                  setHistoryRequested(true);
                  setHistoryMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-300 hover:bg-slate-800 transition-colors"
              >
                {t('j10_history_open_panel', 'Ouvrir le panneau Historique')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CanvasModeSelector;
