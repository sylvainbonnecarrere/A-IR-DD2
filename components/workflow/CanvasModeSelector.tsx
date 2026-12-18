/**
 * @file components/workflow/CanvasModeSelector.tsx
 * @description Sélecteur de mode VISIBLE de la barre d'outils (US-J10-22, point B2) :
 *   le mode du canvas (Atelier / En direct / Historique) est enfin nommé, avec une
 *   couleur et un bandeau par mode.
 *
 *   Mode affiché dérivé de `useCanvasViewStore` (`viewMode` + `activeReleaseId`) et
 *   de `useJ10RunOverlayStore` (`activeRunId`) :
 *   - `atelier`   : viewMode 'atelier' (brouillon mutable) — bleu ;
 *   - `live`      : viewMode 'supervision' sans run sélectionné (release active) — vert ;
 *   - `history`   : viewMode 'supervision' AVEC un run sélectionné (clic historique) — gris.
 *
 *   Atelier et En direct sont commutables (setViewMode — passer en Atelier ne touche
 *   jamais à la release active, #19). US-J10-23 : le segment « Historique » est
 *   cliquable — il pose `historyRequested` sur le store de vue et porte la liste
 *   des runs (un seul point d'entrée par concept, plus de bouton dédié
 *   `j10-runs-history-toggle`) ; cliquer un run dans la liste reste le chemin
 *   vers la Supervision d'un run précis.
 */

import React from 'react';

import { useCanvasViewStore, type CanvasViewMode } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { useLocalization } from '../../hooks/useLocalization';

export type CanvasDisplayMode = 'atelier' | 'live' | 'history';

/**
 * Résolveur pur : mode affiché = f(viewMode, activeRunId, historyRequested).
 * US-J10-23 : `historyRequested` (clic sur le segment « Historique ») ouvre le
 * mode Historique même sans run sélectionné — il porte la liste des runs.
 * Les appels à 2 arguments conservent le comportement historique.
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

export const CanvasModeSelector: React.FC<CanvasModeSelectorProps> = ({ className = '' }) => {
  const { t } = useLocalization();
  const viewMode = useCanvasViewStore((state) => state.viewMode);
  const activeReleaseId = useCanvasViewStore((state) => state.activeReleaseId);
  const setViewMode = useCanvasViewStore((state) => state.setViewMode);
  const historyRequested = useCanvasViewStore((state) => state.historyRequested);
  const setHistoryRequested = useCanvasViewStore((state) => state.setHistoryRequested);
  const activeRunId = useJ10RunOverlayStore((state) => state.activeRunId);
  const setActiveRunId = useJ10RunOverlayStore((state) => state.setActiveRunId);

  const mode = resolveCanvasDisplayMode(viewMode, activeRunId, historyRequested);
  const tone = MODE_TONE[mode];

  const segments: { key: CanvasDisplayMode; label: string; onClick?: () => void; disabled?: boolean }[] = [
    { key: 'atelier', label: t('workflow.viewMode.atelier'), onClick: () => setViewMode('atelier') },
    {
      key: 'live',
      label: t('workflow.viewMode.live'),
      // « En direct » exige une release active à superviser.
      onClick: () => {
        setViewMode('supervision');
        setHistoryRequested(false);
        if (activeRunId) setActiveRunId(null);
      },
      disabled: !activeReleaseId,
    },
    {
      key: 'history',
      label: t('workflow.viewMode.history'),
      // US-J10-23 : le segment Historique est le point d'entrée unique de la
      // liste des runs (plus de bouton dédié). Il ouvre la vue Supervision
      // (read-only) avec la liste ; cliquer un run affine vers CE run.
      onClick: () => {
        setViewMode('supervision');
        setHistoryRequested(true);
      },
    },
  ];

  return (
    <div
      className={`flex items-center gap-1 rounded-md border border-gray-700 border-t-2 ${tone.bandeau} px-1 py-0.5 ${className}`}
      data-testid="canvas-mode-selector"
      data-mode={mode}
      role="group"
      aria-label={t('workflow.viewMode.label')}
    >
      {segments.map((segment) => {
        const isActive = segment.key === mode;
        const segmentTone = MODE_TONE[segment.key];
        if (segment.onClick) {
          return (
            <button
              key={segment.key}
              type="button"
              data-testid={`canvas-mode-${segment.key}`}
              data-active={isActive}
              aria-current={isActive ? 'true' : undefined}
              disabled={segment.disabled}
              onClick={segment.onClick}
              className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
                isActive ? segmentTone.actif : segmentTone.inactif
              }`}
            >
              <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${segmentTone.pastille}`} />
              {segment.label}
            </button>
          );
        }
        return (
          <span
            key={segment.key}
            data-testid={`canvas-mode-${segment.key}`}
            data-active={isActive}
            aria-current={isActive ? 'true' : undefined}
            className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border ${
              isActive ? segmentTone.actif : segmentTone.inactif
            }`}
          >
            <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${segmentTone.pastille}`} />
            {segment.label}
          </span>
        );
      })}
    </div>
  );
};

export default CanvasModeSelector;
