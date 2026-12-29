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
 * UX corrections (2026-12-29, backlog C2/C3/C4) :
 * - **C2** : triplet **Atelier | Publication | Historique** — le trigger
 *   `J10PublishMenu` affiche un titre Fixe « Publication » (pas le libellé
 *   d'état, qui prête à confusion avec « Atelier ») ;
 * - **C3** : Atelier = **pas de sous-menu**. Diode discrète **verte si
 *   `mode === 'atelier'`, grise sinon** (basée sur le mode affiché, pas sur
 *   le cycle de vie). Les contrôles de run sont réaffectés ailleurs ;
 * - **C4** : Publication = sous-menu avec bloc de statut en première position.
 *
 * `resolveCanvasDisplayMode` reste exporté pour le panneau Historique
 * (J10AtelierRunControls).
 */

import React, { useRef } from 'react';

import { useCanvasViewStore, type CanvasViewMode } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { useLocalization } from '../../hooks/useLocalization';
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
  const viewMode = useCanvasViewStore((state) => state.viewMode);
  const setViewMode = useCanvasViewStore((state) => state.setViewMode);
  const historyRequested = useCanvasViewStore((state) => state.historyRequested);
  const setHistoryRequested = useCanvasViewStore((state) => state.setHistoryRequested);
  const activeRunId = useJ10RunOverlayStore((state) => state.activeRunId);

  const mode = resolveCanvasDisplayMode(viewMode, activeRunId, historyRequested);
  const tone = MODE_TONE[mode];

  const rootRef = useRef<HTMLDivElement>(null);

  // C3 : diode Atelier basée sur le MODE affiché (verte si atelier, grise sinon).
  const atelierDiode = mode === 'atelier' ? 'bg-emerald-400' : 'bg-gray-500';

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
