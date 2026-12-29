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
 * US-J10-E09 (audit v3 §4.1, Jalon 1) : le sélecteur devient le TRIPLET du
 * header épuré — **Atelier | Publication | Historique** :
 * - le segment « En direct » (`live`) est RETIRÉ du header au Jalon 1 (son
 *   remplacement par le menu de publication 6 états est au Jalon 2) ;
 * - **Atelier** bascule le mode et ouvre le dropdown des contrôles de run
 *   (`atelierMenu`) — les essais restent accessibles sans polluer le header ;
 * - **Publication** ouvre le dropdown `publicationMenu` (Publier + cycle de
 *   déploiement) ;
 * - **Historique** ouvre la vue Supervision + la liste des runs.
 *
 * `resolveCanvasDisplayMode` reste exporté pour le panneau Historique
 * (J10AtelierRunControls).
 */

import React, { useEffect, useRef, useState } from 'react';

import { useCanvasViewStore, type CanvasViewMode } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { useLocalization } from '../../hooks/useLocalization';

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
  /** US-J10-E09 : dropdown Atelier (contrôles de run J10). */
  atelierMenu?: React.ReactNode;
  /** US-J10-E09 : dropdown Publication (Publier + déploiement). */
  publicationMenu?: React.ReactNode;
}

const SEGMENT_BASE =
  'flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border transition-colors duration-200';

export const CanvasModeSelector: React.FC<CanvasModeSelectorProps> = ({ className = '', atelierMenu, publicationMenu }) => {
  const { t } = useLocalization();
  const viewMode = useCanvasViewStore((state) => state.viewMode);
  const setViewMode = useCanvasViewStore((state) => state.setViewMode);
  const historyRequested = useCanvasViewStore((state) => state.historyRequested);
  const setHistoryRequested = useCanvasViewStore((state) => state.setHistoryRequested);
  const activeRunId = useJ10RunOverlayStore((state) => state.activeRunId);

  const mode = resolveCanvasDisplayMode(viewMode, activeRunId, historyRequested);
  const tone = MODE_TONE[mode];

  // US-J10-E09 : dropdowns du triplet — ouverts au clic sur leur trigger,
  // fermés au clic extérieur ou Échap (jamais en toggle : un clic répétée sur
  // le trigger ne referme pas le menu, ce qui préserve les parcours E2E).
  const [atelierOpen, setAtelierOpen] = useState(false);
  const [publicationOpen, setPublicationOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!atelierOpen && !publicationOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setAtelierOpen(false);
        setPublicationOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAtelierOpen(false);
        setPublicationOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [atelierOpen, publicationOpen]);

  return (
    <div
      ref={rootRef}
      className={`relative flex items-center gap-1 rounded-md border border-gray-700 border-t-2 px-1 py-0.5 ${tone.bandeau} ${className}`}
      data-testid="canvas-mode-selector"
      data-mode={mode}
      role="group"
      aria-label={t('workflow.viewMode.label')}
    >
      {/* Atelier : mode + dropdown des contrôles de run (US-J10-E09). */}
      <div className="relative">
        <button
          type="button"
          data-testid="canvas-mode-atelier"
          data-active={mode === 'atelier'}
          aria-current={mode === 'atelier' ? 'true' : undefined}
          aria-expanded={atelierOpen}
          onClick={() => {
            setViewMode('atelier');
            setAtelierOpen(true);
            setPublicationOpen(false);
          }}
          className={`${SEGMENT_BASE} ${mode === 'atelier' ? MODE_TONE.atelier.actif : MODE_TONE.atelier.inactif}`}
        >
          <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-blue-400" />
          {t('workflow.viewMode.atelier')}
        </button>
        {atelierOpen && atelierMenu && (
          <div
            data-testid="canvas-atelier-menu"
            className="absolute left-0 top-full z-40 mt-1 rounded-lg border border-slate-700 bg-slate-950/95 p-2 shadow-lg"
          >
            {atelierMenu}
          </div>
        )}
      </div>

      {/* Publication : dropdown Publier + cycle de déploiement (US-J10-E09). */}
      <div className="relative">
        <button
          type="button"
          data-testid="workflow-publication-menu"
          aria-expanded={publicationOpen}
          onClick={() => {
            setPublicationOpen(true);
            setAtelierOpen(false);
          }}
          className={`${SEGMENT_BASE} text-indigo-300/80 hover:bg-indigo-600/20 border-transparent`}
        >
          {t('workflow.publicationMenu', 'Publication')} ▾
        </button>
        {publicationOpen && publicationMenu && (
          <div
            data-testid="workflow-publication-dropdown"
            className="absolute left-0 top-full z-40 mt-1 min-w-64 rounded-lg border border-slate-700 bg-slate-950/95 p-2 shadow-lg space-y-2"
          >
            {publicationMenu}
          </div>
        )}
      </div>

      {/* Historique : vue Supervision + liste des runs. ORDRE IMPORTANT :
          setViewMode réinitialise historyRequested — toujours setViewMode
          AVANT setHistoryRequested(true). */}
      <button
        type="button"
        data-testid="canvas-mode-history"
        data-active={mode === 'history'}
        aria-current={mode === 'history' ? 'true' : undefined}
        onClick={() => {
          setViewMode('supervision');
          setHistoryRequested(true);
          setAtelierOpen(false);
          setPublicationOpen(false);
        }}
        className={`${SEGMENT_BASE} ${mode === 'history' ? MODE_TONE.history.actif : MODE_TONE.history.inactif}`}
      >
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-gray-400" />
        {t('workflow.viewMode.history')}
      </button>
    </div>
  );
};

export default CanvasModeSelector;
