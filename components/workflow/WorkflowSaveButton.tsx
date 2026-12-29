/**
 * @file components/workflow/WorkflowSaveButton.tsx
 * @description US-J10-E05 — Bouton flottant `S` unifié (audit v3 §4.2).
 *
 * Remplace `SavePrototypeButton` + `AutoSaveIndicator` par un composant unique
 * avec 3 rendus à l'emplacement du bouton flottant (bas droite) :
 *
 * | Mode / État | Rendu | Couleur & toast |
 * |---|---|---|
 * | Manuel + modifiable (`workshop`, `publish_failed`) | Bouton `S` cliquable | Rouge si `isDirty` (« Modifications non enregistrées — cliquer pour sauvegarder ») ; au clic : toast vert « Workflow enregistré » ou rouge en échec (WF-02) |
 * | Auto (1–5 s) + modifiable | Loader discret non cliquable | Orange (anneau animé) + toast orange « Enregistrement automatique… » → vert « Modifications enregistrées automatiquement » · rouge en erreur (`data-state="error"`, `isDirty` maintenu — WF-03/WF-04) |
 * | `disabled` ou lecture seule (`published`, `published_partial`, `publishing`) | Pastille neutre verrouillée grise | Gris « Modification désactivée dans cet état » ; aucun toast (WF-05, WF-07) |
 *
 * Testids : `workflow-save-button`, `workflow-save-indicator`, `data-state="error"` (WF-04).
 */

import React from 'react';

import { useWorkflowSaveStore } from '../../stores/useWorkflowSaveStore';
import { useLocalization } from '../../hooks/useLocalization';
import type { WorkflowLifecycleState } from '../../types/workflow/lifecycle.contract';
import { isLifecycleEditable, isLifecycleInactive, isLifecycleLocked, isLifecycleReadOnly } from '../../types/workflow/lifecycle.contract';

interface WorkflowSaveButtonProps {
  /** État de cycle de vie courant. */
  lifecycleState: WorkflowLifecycleState | null;
  /** Callback au clic (mode manuel). */
  onSaveManual: () => void;
  className?: string;
}

export const WorkflowSaveButton: React.FC<WorkflowSaveButtonProps> = ({ lifecycleState, onSaveManual, className = '' }) => {
  const { t } = useLocalization();
  const { saveMode, indicator, isDirty, isSaving } = useWorkflowSaveStore();

  // État indéterminé → pastille grise verrouillée (pas de diode inventée).
  const editable = isLifecycleEditable(lifecycleState);
  const locked =
    !editable || isLifecycleLocked(lifecycleState) || isLifecycleReadOnly(lifecycleState) || isLifecycleInactive(lifecycleState);

  // pastille grise verrouillée : disabled ou lecture seule (WF-05, WF-07).
  if (locked || !lifecycleState) {
    return (
      <div
        data-testid="workflow-save-indicator"
        data-state="locked"
        title={t('j10_save_locked', 'Modification désactivée dans cet état')}
        className={`flex h-10 w-10 items-center justify-center rounded-full border-2 border-gray-600 bg-gray-800/80 text-gray-500 cursor-not-allowed ${className}`}
        aria-label={t('j10_save_locked', 'Modification désactivée dans cet état')}
      >
        <span className="text-sm font-bold">S</span>
      </div>
    );
  }

  // Mode auto + modifiable → loader discret non cliquable (WF-03).
  if (saveMode === 'auto') {
    const stateClass =
      indicator === 'error'
        ? 'border-red-400 text-red-300'
        : indicator === 'saving'
          ? 'border-amber-400 text-amber-300'
          : 'border-emerald-400 text-emerald-300';
    return (
      <div
        data-testid="workflow-save-indicator"
        data-state={indicator === 'error' ? 'error' : indicator}
        title={
          indicator === 'error'
            ? t('j10_save_error', 'Échec de la sauvegarde — cliquer pour relancer')
            : indicator === 'saving'
              ? t('j10_save_auto_in_progress', 'Enregistrement automatique…')
              : t('j10_save_auto_done', 'Modifications enregistrées automatiquement')
        }
        className={`flex h-10 w-10 items-center justify-center rounded-full border-2 bg-slate-950/80 ${stateClass} ${
          indicator === 'saving' ? 'animate-pulse' : ''
        } ${className}`}
        aria-live="polite"
      >
        <span className={`text-sm font-bold ${indicator === 'saving' ? 'animate-spin' : ''}`}>
          {indicator === 'error' ? '✗' : indicator === 'saving' ? '◐' : '✓'}
        </span>
      </div>
    );
  }

  // Mode manuel + modifiable → bouton `S` cliquable (WF-02).
  const dirty = isDirty;
  const btnClass = isSaving
    ? 'border-amber-400 bg-amber-600/40 text-amber-100 animate-pulse'
    : dirty
      ? 'border-red-400 bg-gradient-to-br from-red-600 to-red-800 text-white shadow-[0_0_12px_rgba(239,68,68,0.6)]'
      : 'border-cyan-400 bg-gradient-to-br from-red-600 to-red-900 text-white shadow-[0_0_8px_rgba(0,255,255,0.4)]';

  return (
    <button
      type="button"
      data-testid="workflow-save-button"
      data-dirty={dirty ? 'true' : 'false'}
      onClick={onSaveManual}
      disabled={isSaving}
      title={
        dirty
          ? t('j10_save_dirty', 'Modifications non enregistrées — cliquer pour sauvegarder')
          : t('j10_save_manual_title', 'Sauvegarder le workflow (Ctrl+S)')
      }
      aria-label={t('j10_save_manual_title', 'Sauvegarder le workflow')}
      className={`flex h-10 w-10 items-center justify-center rounded-full border-2 font-bold text-sm transition-all duration-200 hover:scale-105 ${btnClass} ${className}`}
    >
      {isSaving ? '…' : 'S'}
    </button>
  );
};

export default WorkflowSaveButton;
