/**
 * @file components/workflow/TriggerEditModal.tsx
 * @description US-J10-E11 / UX C7 — Modale d'édition d'un trigger J10.
 *
 * Réutilise `AccessibleModal` (WCAG + clavier) et `j10RuntimeService.updateTrigger`.
 * Formulaire simplifié : nom + timezone (l'édition CRON complète reste sur
 * TimSchedulingPage pour l'instant — C7 cible le header complet du node).
 */

import React, { useEffect, useRef, useState } from 'react';

import { AccessibleModal, ModalCloseButton } from '../modals/AccessibleModal';
import { useLocalization } from '../../hooks/useLocalization';
import { j10RuntimeService, type J10WorkflowTrigger } from '../../services/j10RuntimeService';

interface TriggerEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  workflowId: string;
  trigger: J10WorkflowTrigger | null;
  onSaved?: (trigger: J10WorkflowTrigger) => void;
}

export const TriggerEditModal: React.FC<TriggerEditModalProps> = ({ isOpen, onClose, workflowId, trigger, onSaved }) => {
  const { t } = useLocalization();
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && trigger) {
      setName(trigger.name ?? trigger.triggerKey);
      setTimezone(trigger.timezone ?? 'UTC');
      setError(null);
    }
  }, [isOpen, trigger]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trigger || busy) return;
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError(t('j10_scheduler_name_required', 'Le nom est obligatoire (120 caractères maximum).'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await j10RuntimeService.updateTrigger(workflowId, trigger.triggerKey, {
        name: trimmed,
        timezone: timezone.trim() || 'UTC',
      });
      if (result.ok) {
        onSaved?.(result.data.trigger);
        onClose();
      } else {
        const failure = result as Extract<typeof result, { ok: false }>;
        setError(failure.message || t('j10_deploy_error'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} labelledBy="trigger-edit-modal-title" initialFocusRef={nameInputRef}>
      <div className="flex items-center justify-between mb-4">
        <h2 id="trigger-edit-modal-title" className="text-lg font-semibold text-gray-100">
          {t('j10_trigger_edit_modal_title', 'Modifier le trigger')}
        </h2>
        <ModalCloseButton onClick={onClose} label={t('cancel', 'Annuler')} />
      </div>

      {trigger && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="trigger-edit-name" className="block text-sm text-gray-400 mb-1">
              {t('j10_trigger_name', 'Nom')}
            </label>
            <input
              ref={nameInputRef}
              id="trigger-edit-name"
              data-testid="j10-trigger-edit-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              className="w-full rounded border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-gray-100 focus:border-red-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="trigger-edit-timezone" className="block text-sm text-gray-400 mb-1">
              {t('j10_trigger_timezone', 'Timezone')}
            </label>
            <input
              id="trigger-edit-timezone"
              data-testid="j10-trigger-edit-timezone-input"
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-gray-100 focus:border-red-500 focus:outline-none"
            />
          </div>

          <div className="text-xs text-gray-500 font-mono break-all">
            {t('j10_trigger_key', 'Clé')}: {trigger.triggerKey}
          </div>

          {error && (
            <div role="alert" data-testid="j10-trigger-edit-error" className="text-sm text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded px-4 py-2 text-sm text-gray-300 hover:bg-gray-800 transition-colors">
              {t('cancel', 'Annuler')}
            </button>
            <button
              type="submit"
              data-testid="j10-trigger-edit-save"
              disabled={busy}
              className="rounded bg-red-700 px-4 py-2 text-sm text-red-100 hover:bg-red-600 transition-colors disabled:opacity-50"
            >
              {busy ? t('j10_deploy_publishing', 'Publication…') : t('save', 'Sauvegarder')}
            </button>
          </div>
        </form>
      )}
    </AccessibleModal>
  );
};

export default TriggerEditModal;
