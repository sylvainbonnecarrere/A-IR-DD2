/**
 * @file components/workflow/J10PublishMenu.tsx
 * @description Menu de publication du header (US-J10-E02, UX corrections C2/C4,
 * REPRISE 2026-12-29 — modèle utilisateur confirmé).
 *
 * **Principe directeur : repartir du modèle utilisateur, pas de la machine
 * backend.** L'« Activer l'automatisation » a été INVENTÉ par transposition
 * backend — SUPPRIMÉ de toute l'UI.
 *
 * Modèle confirmé pour la carte workflow — Publication :
 * - **Ligne 1** = état du workflow (diode + libellé = état de publication) ;
 * - **Ligne 2** = **UNE SEULE action** : **Publier** si non publié,
 *   **Désactiver** (rendre inactif) si publié.
 * - Diode Publication : workshop → grise (À publier) ; publishing → orange ;
 *   published → verte ; published_partial → orange ; publish_failed → rouge ;
 *   disabled → grise (inactif).
 *
 * Le dropdown contient donc : bloc de statut (ligne 1) + une seule action
 * contextuelle (ligne 2), ou un hint « Publication en cours » en publishing.
 * Plus de « Activer », « Réessayer », « Voir le détail ».
 *
 * Testids : `workflow-header-publish-menu`, `j10-publish-state-<state>`,
 * `j10-publish-status-block`, actions `j10-publish-button`,
 * `j10-deactivate-button`.
 *
 * `flushBeforePublish` (US-J10-E05) est branché sur Publier.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

import { useDesignStore } from '../../stores/useDesignStore';
import { useWorkflowSaveStore } from '../../stores/useWorkflowSaveStore';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import { resolveActiveWorkflowId } from '../../services/workflowIdResolver';
import { useWorkflowLifecycle } from '../../hooks/useWorkflowLifecycle';
import { LIFECYCLE_UI, isLifecycleLocked, type WorkflowLifecycleState } from '../../types/workflow/lifecycle.contract';

interface J10PublishMenuProps {
  className?: string;
}

const DIODE_CLASS: Record<string, string> = {
  green: 'bg-emerald-400',
  orange: 'bg-amber-400',
  red: 'bg-red-400',
  gray: 'bg-gray-400',
};

/** États « publiés » (lecture seule observable) → action Désactiver. */
const PUBLISHED_STATES: ReadonlySet<WorkflowLifecycleState> = new Set(['published', 'published_partial']);

export const J10PublishMenu: React.FC<J10PublishMenuProps> = ({ className = '' }) => {
  const { t } = useLocalization();
  const notifications = useNotificationsOptional();
  const currentWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflows = useDesignStore((state) => state.workflows);
  const workflowId = resolveActiveWorkflowId({ designWorkflowId: currentWorkflowId, designWorkflows: workflows });
  const { lifecycleState, refresh } = useWorkflowLifecycle({ workflowId, pollMs: 5000 });
  const flushSave = useWorkflowSaveStore((state) => state.flushSave);

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toast = useCallback(
    (tone: 'green' | 'orange' | 'red', message: string) => {
      const title =
        tone === 'green'
          ? t('j10_toast_success', 'Succès')
          : tone === 'orange'
            ? t('j10_toast_warning', 'Attention')
            : t('j10_toast_error', 'Erreur');
      notifications?.addNotification({
        id: 'workflow-lifecycle',
        tone,
        title,
        message,
        duration: tone === 'red' ? 0 : 5000,
      });
    },
    [notifications, t],
  );

  // Ligne 2 — action unique : Publier (si non publié).
  const publish = useCallback(async () => {
    if (!workflowId || busy) return;
    if (flushSave && !(await flushSave())) {
      toast('red', t('j10_publish_blocked_save_error', 'Publication bloquée : la sauvegarde a échoué'));
      return;
    }
    setBusy(true);
    try {
      const result = await j10RuntimeService.createRelease(workflowId, {});
      if (result.ok) {
        toast(
          'green',
          t('j10_deploy_published_toast', {
            version: String(result.data.release?.version ?? '?'),
            hash: String(result.data.release?.contentHash ?? '').slice(0, 12),
          }),
        );
        await refresh();
      } else {
        const failure = result as Extract<typeof result, { ok: false }>;
        toast('red', failure.message || t('j10_deploy_error'));
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }, [workflowId, busy, flushSave, toast, t, refresh]);

  // Ligne 2 — action unique : Désactiver / rendre inactif (si publié).
  const deactivate = useCallback(async () => {
    if (!workflowId || busy) return;
    if (typeof window !== 'undefined' && !window.confirm(t('j10_deploy_confirm_deactivate'))) return;
    setBusy(true);
    try {
      const result = await j10RuntimeService.deactivateDeployment(workflowId, { reason: 'désactivation depuis le menu de publication' });
      if (result.ok) {
        toast('green', t('j10_deploy_deactivated_toast', { n: String(result.data.runningRuns) }));
        await refresh();
      } else {
        const failure = result as Extract<typeof result, { ok: false }>;
        toast('red', failure.message || t('j10_deploy_error'));
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }, [workflowId, busy, t, toast, refresh]);

  // État indéterminé → affichage « inconnu — recharger », pas de diode inventée.
  if (!lifecycleState) {
    return (
      <button
        type="button"
        disabled
        data-testid="workflow-header-publish-menu"
        data-state="unknown"
        className={`flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border border-gray-700 text-gray-500 ${className}`}
        title={t('j10_lifecycle_unknown', 'État inconnu — recharger')}
      >
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-gray-600" />
        {t('workflow.publicationMenu', 'Publication')}
      </button>
    );
  }

  const ui = LIFECYCLE_UI[lifecycleState];
  const locked = isLifecycleLocked(lifecycleState);
  const isPublished = PUBLISHED_STATES.has(lifecycleState);

  return (
    <div ref={rootRef} className={`relative shrink-0 ${className}`}>
      {/* Trigger : titre Fixe « Publication » + diode d'état de publication. */}
      <button
        type="button"
        data-testid="workflow-header-publish-menu"
        data-state={lifecycleState}
        aria-expanded={open}
        aria-label={t('j10_publish_menu_label', 'Menu de publication')}
        onClick={() => {
          setOpen(true);
          void refresh();
        }}
        className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border transition-colors duration-200 border-gray-700 hover:bg-gray-800 text-gray-200 ${
          busy ? 'opacity-50 cursor-wait' : ''
        }`}
      >
        <span
          data-testid={`j10-publish-state-${lifecycleState}`}
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full ${DIODE_CLASS[ui.diode]} ${locked ? 'animate-pulse' : ''}`}
        />
        {t('workflow.publicationMenu', 'Publication')}
        {' ▾'}
      </button>

      {open && (
        <div
          data-testid="workflow-publish-dropdown"
          className="absolute left-0 top-full z-40 mt-1 min-w-64 rounded-lg border border-slate-700 bg-slate-950/95 p-2 shadow-lg space-y-1"
        >
          {/* Ligne 1 : état du workflow (diode + libellé d'état de publication). */}
          <div
            data-testid="j10-publish-status-block"
            data-status={lifecycleState}
            className="flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900/60 px-3 py-2 mb-1"
          >
            <span aria-hidden="true" className={`w-2 h-2 rounded-full ${DIODE_CLASS[ui.diode]} ${locked ? 'animate-pulse' : ''}`} />
            <span className="text-sm font-medium text-gray-200">{t(ui.labelKey, ui.labelFallback)}</span>
          </div>

          {/* Ligne 2 : UNE SEULE action selon l'état. */}
          {locked ? (
            <div className="px-2 py-1.5 text-xs text-gray-500" data-testid="j10-publish-locked-hint">
              {t('j10_status_publishing', 'Publication en cours')}
            </div>
          ) : isPublished ? (
            <button
              type="button"
              data-testid="j10-deactivate-button"
              disabled={busy}
              onClick={() => void deactivate()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-amber-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {t('j10_lifecycle_desactiver', 'Désactiver')}
            </button>
          ) : (
            <button
              type="button"
              data-testid="j10-publish-button"
              disabled={busy}
              onClick={() => void publish()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-indigo-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {busy ? t('j10_deploy_publishing') : t('j10_deploy_publish')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default J10PublishMenu;
