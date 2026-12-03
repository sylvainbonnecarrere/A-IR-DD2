/**
 * US-J9-09 — Prototype vs instance (detach-on-edit) : indicateur discret
 * « Profil Prototype » + action « Synchroniser avec le prototype ».
 *
 * Module neuf dans `components/llm/` (règle anti-god-component : aucune ligne
 * dans `V2AgentNode` ni `App.tsx`). Piloté par i18n (clés `prototypeSync_*`).
 */

import React from 'react';

import { useLocalization } from '../../hooks/useLocalization';

export interface PrototypeSyncPanelProps {
  /** Nom du prototype d'origine (affiché discrètement). */
  prototypeName?: string;
  /** Nombre de champs personnalisés sur l'instance. */
  customizedCount?: number;
  /** Action « Synchroniser avec le prototype » (copie tous les champs du prototype). */
  onSync: () => void;
  disabled?: boolean;
  className?: string;
}

export const PrototypeSyncPanel: React.FC<PrototypeSyncPanelProps> = ({
  prototypeName,
  customizedCount = 0,
  onSync,
  disabled = false,
  className = '',
}) => {
  const { t } = useLocalization();

  return (
    <div
      data-testid="prototype-sync-panel"
      className={`flex items-center gap-2 flex-wrap bg-gray-900/50 rounded-lg border border-gray-700 px-3 py-2 ${className}`}
    >
      <span
        data-testid="prototype-sync-indicator"
        className="inline-flex items-center gap-1 text-xs text-cyan-300/90 border border-cyan-500/30 rounded-full px-2 py-0.5"
        title={t('prototypeSync_indicatorTitle')}
      >
        {t('prototypeSync_indicator')}
        {prototypeName ? <span className="text-gray-400">: {prototypeName}</span> : null}
      </span>
      {customizedCount > 0 && (
        <span data-testid="prototype-sync-customized-count" className="text-xs text-amber-300/90">
          {t('prototypeSync_customizedCount', { count: customizedCount })}
        </span>
      )}
      <button
        type="button"
        data-testid="prototype-sync-button"
        onClick={onSync}
        disabled={disabled}
        className="ml-auto text-xs text-cyan-400 hover:text-cyan-300 underline disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {t('prototypeSync_syncButton')}
      </button>
    </div>
  );
};

export default PrototypeSyncPanel;
