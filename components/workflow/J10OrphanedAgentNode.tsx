import React, { useState } from 'react';
import type { Agent } from '../../types';
import { useLocalization } from '../../hooks/useLocalization';

/**
 * US-J10-27 (insight-30 A4) : surfaçage explicite d'une instance agent ORPHELINE
 * (legacy sans prototypeId valide, marquée `snapshotStatus: 'orphaned'` par la
 * migration 015).
 *
 * Règle : le nœud s'affiche CASSÉ (badge + bordure), JAMAIS supprimé
 * silencieusement à l'hydratation. Le CTA « rattacher un prototype » ouvre un
 * picker qui crée une NOUVELLE instance via le flow from-prototype existant
 * (`useAgentInstanceCreation.addAgentToWorkflow`) ; le nœud orphelin reste en
 * place jusqu'à suppression explicite par l'utilisateur.
 */
export interface J10OrphanedAgentNodeProps {
  nodeId: string;
  prototypes: Agent[];
  onReattach: (prototype: Agent) => void | Promise<void>;
  /** US-J10-28 : état du reattach-in-place (spinner + erreur). */
  reattaching?: boolean;
  reattachError?: string | null;
}

export function J10OrphanedAgentNode({ nodeId, prototypes, onReattach, reattaching, reattachError }: J10OrphanedAgentNodeProps) {
  const { t } = useLocalization();
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pendingPrototypeId, setPendingPrototypeId] = useState<string | null>(null);

  const handleSelectPrototype = async (prototype: Agent) => {
    setPendingPrototypeId(prototype.id);
    try {
      await onReattach(prototype);
      setIsPickerOpen(false);
    } finally {
      setPendingPrototypeId(null);
    }
  };

  return (
    <div
      data-testid={`j10-agent-node-orphaned-${nodeId}`}
      role="alert"
      className="mx-3 my-2 rounded-md border border-dashed border-red-500/70 bg-red-500/10 p-2"
    >
      <div className="flex items-center gap-2">
        <span aria-hidden="true">⚠️</span>
        <span data-testid={`j10-agent-node-orphaned-badge-${nodeId}`} className="text-xs font-semibold text-red-300">
          {t('j10_agent_orphaned_badge', 'Instance orpheline')}
        </span>
      </div>
      <p className="mt-1 text-xs text-red-200/80">
        {t('j10_agent_orphaned_description', 'Prototype manquant — runs et releases bloqués.')}
      </p>
      <button
        type="button"
        data-testid={`j10-agent-node-orphaned-cta-${nodeId}`}
        disabled={reattaching}
        className="mt-2 rounded-md border border-red-400/60 px-2 py-1 text-xs font-medium text-red-100 transition-colors hover:bg-red-500/20 disabled:opacity-50"
        onClick={() => setIsPickerOpen(true)}
      >
        {reattaching ? t('j10_agent_orphaned_reattaching', 'Rattachement…') : t('j10_agent_orphaned_cta', 'Rattacher un prototype')}
      </button>
      {reattachError && (
        <p data-testid={`j10-agent-node-orphaned-error-${nodeId}`} className="mt-1 text-xs text-red-300">
          {reattachError}
        </p>
      )}

      {isPickerOpen && (
        <div
          role="dialog"
          aria-label={t('j10_agent_orphaned_picker_title', 'Choisir le prototype à instancier')}
          data-testid={`j10-agent-node-orphaned-picker-${nodeId}`}
          className="mt-2 rounded-md border border-gray-600 bg-gray-900 p-2"
        >
          <p className="text-xs font-semibold text-gray-200">{t('j10_agent_orphaned_picker_title', 'Choisir le prototype à instancier')}</p>
          {prototypes.length === 0 ? (
            <p className="mt-1 text-xs text-gray-400">
              {t('j10_agent_orphaned_picker_empty', 'Aucun prototype disponible — crées-en un d’abord.')}
            </p>
          ) : (
            <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
              {prototypes.map((prototype) => (
                <li key={prototype.id}>
                  <button
                    type="button"
                    data-testid={`j10-agent-node-orphaned-prototype-${prototype.id}`}
                    disabled={pendingPrototypeId !== null}
                    className="w-full rounded px-2 py-1 text-left text-xs text-gray-100 transition-colors hover:bg-gray-700 disabled:opacity-50"
                    onClick={() => void handleSelectPrototype(prototype)}
                  >
                    {prototype.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            data-testid={`j10-agent-node-orphaned-picker-cancel-${nodeId}`}
            className="mt-2 text-xs text-gray-400 underline hover:text-gray-200"
            onClick={() => setIsPickerOpen(false)}
          >
            {t('j10_agent_orphaned_picker_cancel', 'Annuler')}
          </button>
        </div>
      )}
    </div>
  );
}
