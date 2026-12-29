/**
 * @file components/workflow/J10PublishMenu.tsx
 * @description US-J10-E02 — Menu de publication du header (audit v3 §3, §4.1).
 *
 * Remplace le segment « Publication » du triplet header par un menu contextuel :
 * - diode + libellé d'état (§3) : Atelier / Publication… / En ligne /
 *   Publié (à vérifier) / Échec / Désactivé ;
 * - actions contextuelles par état ET par statut de déploiement :
 *   - `workshop` : `Publier` (crée une release) + `Activer l'automatisation`
 *     (active le deployment — G1-02 : Publier ≠ Activer, deux étapes distinctes) ;
 *   - `publishing` : spinner désactivé ;
 *   - `published` : `Désactiver` ;
 *   - `published_partial` : `Voir le détail`, `Désactiver` ;
 *   - `publish_failed` : `Réessayer`, `Voir le détail` ;
 *   - `disabled` : `Publier` (action directe).
 *
 * Testids compatibles non-régression Gate 1 :
 *   - trigger : `workflow-header-publish-menu` (+ alias `workflow-publication-menu`) ;
 *   - actions : `j10-publish-button`, `j10-activate-button`, `j10-deactivate-button` ;
 *   - diode : `j10-publish-state-<state>`.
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

export const J10PublishMenu: React.FC<J10PublishMenuProps> = ({ className = '' }) => {
  const { t } = useLocalization();
  const notifications = useNotificationsOptional();
  // Résolution canonique du workflow courant — même source que le toolbar
  // (`resolveActiveWorkflowId`) pour éviter l'incohérence currentWorkflowId null
  // alors que des workflows existent.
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
      // Title court + message détaillé — éviter le doublon visuel (title affiché
      // en h4 + message en p dans NotificationDisplay).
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
    // US-J10-E05 §4.3 — flushBeforePublish : annule le debounce, sauvegarde
    // immédiate si dirty, BLOQUE la publication + toast rouge si échec (WF-06).
    if (flushSave && !(await flushSave())) {
      toast('red', t('j10_publish_blocked_save_error', 'Publication bloquée : la sauvegarde a échoué'));
      return;
    }
    setBusy(true);
    // Ne pas fermer le dropdown : l'utilisateur enchaîne Publier → Activer (G1-02).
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

  // G1-02 : « Activer l'automatisation » — étape DISTINCTE de Publier.
  // Disponible quand le deployment n'est pas actif (not_configured/inactive).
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
    // Onglet Historique du canvas (détail technique — Monitoring Live au Jalon 4).
    window.dispatchEvent(new CustomEvent('workflow:show-history'));
  }, []);

  // État indéterminé → affichage « inconnu — recharger », pas de diode inventée (US-J10-E02 §6).
  if (!lifecycleState) {
    return (
      <button
        type="button"
        disabled
        data-testid="workflow-header-publish-menu"
        data-state="unknown"
        className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border border-gray-700 text-gray-500 ${className}`}
        title={t('j10_lifecycle_unknown', 'État inconnu — recharger')}
      >
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-gray-600" />
        {t('j10_lifecycle_unknown', 'État inconnu')}
      </button>
    );
  }

  const ui = LIFECYCLE_UI[lifecycleState];
  const editable = isLifecycleEditable(lifecycleState);
  const locked = isLifecycleLocked(lifecycleState);
  const readOnly = isLifecycleReadOnly(lifecycleState);
  const inactive = isLifecycleInactive(lifecycleState);

  // Statut de déploiement : actif ou non (pour Activer/Désactiver — G1-02).
  const deployStatus = deployment?.deployment?.status ?? null;
  const isDeployActive = deployStatus === 'active' || deployStatus === 'paused_error';
  const canActivate = !isDeployActive && deployStatus !== null;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        data-testid="workflow-header-publish-menu"
        data-state={lifecycleState}
        aria-expanded={open}
        aria-label={t('j10_publish_menu_label', 'Menu de publication')}
        disabled={locked || busy}
        onClick={() => {
          setOpen(true);
          void refresh(); // refresh au ouverture pour état à jour (évite race Publier→Activer)
        }}
        className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border transition-colors duration-200 ${
          locked ? 'border-gray-700 text-gray-500 cursor-wait' : 'border-gray-700 hover:bg-gray-800 text-gray-200'
        }`}
      >
        <span
          data-testid={`j10-publish-state-${lifecycleState}`}
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full ${DIODE_CLASS[ui.diode]} ${locked ? 'animate-pulse' : ''}`}
        />
        {t(ui.labelKey, ui.labelFallback)}
        {locked ? ' …' : ' ▾'}
      </button>

      {open && (
        <div
          data-testid="workflow-publish-dropdown"
          className="absolute left-0 top-full z-40 mt-1 min-w-56 rounded-lg border border-slate-700 bg-slate-950/95 p-2 shadow-lg space-y-1"
        >
          {editable && (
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
          {/* G1-02 : Activer l'automatisation — étape distincte de Publier. */}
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
