/**
 * @file components/workflow/J10PublishMenu.tsx
 * @description Menu de publication du header (US-J10-E02, UX corrections C2/C4).
 *
 * UX corrections (2026-12-29, backlog C2/C4) :
 * - **C2** : titre Fixe **« Publication »** sur le trigger (pas le libellé
 *   d'état, qui prête à confusion avec « Atelier »). La diode + l'état sont
 *   affichés dans le sous-menu (bloc de statut, C4).
 * - **C4** : le dropdown a un **bloc de statut en première position** :
 *   workshop → À publier ; publishing → Publication en cours ;
 *   published → Publié ; published_partial → Publié/partiel à vérifier ;
 *   publish_failed → En erreur ; disabled → Inactif.
 *   Le menu peut être OUVERT en `publishing` (actions désactivées seulement).
 *
 * Actions contextuelles par état ET par statut de déploiement :
 *   - `workshop` : `Publier` (crée une release) + `Activer l'automatisation`
 *     (active le deployment — G1-02 : Publier ≠ Activer, deux étapes distinctes) ;
 *   - `publishing` : actions désactivées, hint « Publication en cours » ;
 *   - `published` : `Désactiver` ;
 *   - `published_partial` : `Voir le détail`, `Désactiver` ;
 *   - `publish_failed` : `Réessayer`, `Voir le détail` ;
 *   - `disabled` : `Publier` (action directe).
 *
 * Testids : `workflow-header-publish-menu`, `j10-publish-state-<state>`,
 * `j10-publish-status-block`, actions `j10-publish-button`,
 * `j10-activate-button`, `j10-deactivate-button`.
 *
 * `flushBeforePublish` (US-J10-E05) est branché sur Publier/Réessayer.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

import { useDesignStore } from '../../stores/useDesignStore';
import { useWorkflowSaveStore } from '../../stores/useWorkflowSaveStore';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import { resolveActiveWorkflowId } from '../../services/workflowIdResolver';
import { useWorkflowLifecycle } from '../../hooks/useWorkflowLifecycle';
import {
  LIFECYCLE_UI,
  isLifecycleEditable,
  isLifecycleInactive,
  isLifecycleLocked,
  isLifecycleReadOnly,
  type WorkflowLifecycleState,
} from '../../types/workflow/lifecycle.contract';

interface J10PublishMenuProps {
  className?: string;
}

const DIODE_CLASS: Record<string, string> = {
  green: 'bg-emerald-400',
  orange: 'bg-amber-400',
  red: 'bg-red-400',
  gray: 'bg-gray-400',
};

/** C4 : libellé du bloc de statut par état de cycle de vie. */
const STATUS_BLOCK_LABEL: Record<WorkflowLifecycleState, { key: string; fallback: string }> = {
  workshop: { key: 'j10_status_to_publish', fallback: 'À publier' },
  publishing: { key: 'j10_status_publishing', fallback: 'Publication en cours' },
  published: { key: 'j10_status_published', fallback: 'Publié' },
  published_partial: { key: 'j10_status_published_partial', fallback: 'Publié/partiel à vérifier' },
  publish_failed: { key: 'j10_status_publish_failed', fallback: 'En erreur' },
  disabled: { key: 'j10_status_inactive', fallback: 'Inactif' },
};

export const J10PublishMenu: React.FC<J10PublishMenuProps> = ({ className = '' }) => {
  const { t } = useLocalization();
  const notifications = useNotificationsOptional();
  const currentWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflows = useDesignStore((state) => state.workflows);
  const workflowId = resolveActiveWorkflowId({ designWorkflowId: currentWorkflowId, designWorkflows: workflows });
  const { lifecycleState, deployment, refresh } = useWorkflowLifecycle({ workflowId, pollMs: 5000 });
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

  const activate = useCallback(async () => {
    if (!workflowId || busy) return;
    setBusy(true);
    try {
      const result = await j10RuntimeService.activateDeployment(workflowId);
      if (result.ok) {
        const version = result.data.release?.version;
        toast('green', t('j10_deploy_activated_toast', { version: version ? `v${version}` : '' }));
        await refresh();
      } else {
        const failure = result as Extract<typeof result, { ok: false }>;
        toast('red', failure.code === 'RUNTIME_NOT_WIRED' ? t('j10_deploy_runtime_not_wired') : failure.message || t('j10_deploy_error'));
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }, [workflowId, busy, t, toast, refresh]);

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

  const seeDetail = useCallback(() => {
    window.dispatchEvent(new CustomEvent('workflow:show-history'));
  }, []);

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
  const editable = isLifecycleEditable(lifecycleState);
  const locked = isLifecycleLocked(lifecycleState);
  const readOnly = isLifecycleReadOnly(lifecycleState);
  const inactive = isLifecycleInactive(lifecycleState);

  const deployStatus = deployment?.deployment?.status ?? null;
  const isDeployActive = deployStatus === 'active' || deployStatus === 'paused_error';
  const canActivate = !isDeployActive && deployStatus !== null;

  const statusLabel = STATUS_BLOCK_LABEL[lifecycleState];

  return (
    <div ref={rootRef} className={`relative shrink-0 ${className}`}>
      {/* C2 : titre Fixe « Publication » + diode d'état (pas le libellé d'état). */}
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
          {/* C4 : bloc de statut en première position. */}
          <div
            data-testid="j10-publish-status-block"
            data-status={lifecycleState}
            className="flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900/60 px-3 py-2 mb-1"
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full ${DIODE_CLASS[ui.diode]} ${locked ? 'animate-pulse' : ''}`}
            />
            <span className="text-sm font-medium text-gray-200">{t(statusLabel.key, statusLabel.fallback)}</span>
          </div>

          {editable && (
            <button
              type="button"
              data-testid="j10-publish-button"
              disabled={busy || locked}
              onClick={() => void publish()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-indigo-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {busy ? t('j10_deploy_publishing') : t('j10_deploy_publish')}
            </button>
          )}
          {canActivate && !locked && (
            <button
              type="button"
              data-testid="j10-activate-button"
              disabled={busy || deployment?.runtimeWired === false}
              title={deployment?.runtimeWired === false ? t('j10_deploy_runtime_not_wired') : undefined}
              onClick={() => void activate()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-emerald-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {t('j10_deploy_activate')}
            </button>
          )}
          {(readOnly || isDeployActive) && !locked && (
            <button
              type="button"
              data-testid="j10-deactivate-button"
              disabled={busy}
              onClick={() => void deactivate()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-amber-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {t('j10_lifecycle_desactiver', 'Désactiver')}
            </button>
          )}
          {lifecycleState === 'published_partial' && (
            <button
              type="button"
              data-testid="j10-publish-action-detail"
              onClick={seeDetail}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-300 hover:bg-slate-800 transition-colors"
            >
              {t('j10_lifecycle_voir_detail', 'Voir le détail')}
            </button>
          )}
          {lifecycleState === 'publish_failed' && (
            <>
              <button
                type="button"
                data-testid="j10-publish-action-reessayer"
                disabled={busy}
                onClick={() => void publish()}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-red-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {t('j10_lifecycle_reessayer', 'Réessayer')}
              </button>
              <button
                type="button"
                data-testid="j10-publish-action-detail"
                onClick={seeDetail}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-300 hover:bg-slate-800 transition-colors"
              >
                {t('j10_lifecycle_voir_detail', 'Voir le détail')}
              </button>
            </>
          )}
          {inactive && (
            <button
              type="button"
              data-testid="j10-publish-button"
              disabled={busy}
              onClick={() => void publish()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-indigo-300 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {t('j10_deploy_publish')}
            </button>
          )}
          {locked && (
            <div className="px-2 py-1.5 text-xs text-gray-500" data-testid="j10-publish-locked-hint">
              {t('j10_lifecycle_publication_en_cours', 'Publication en cours…')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default J10PublishMenu;
