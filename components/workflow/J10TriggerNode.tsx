/**
 * @file components/workflow/J10TriggerNode.tsx
 * @description US-J10-23 (section 3 — décision @09 : node dédié) : node
 * trigger/CRON dédié, dominante ROUGE (charte TIM), avec handles de connexion
 * (source + target, sphères comme les nodes d'agent — liens vers d'autres nodes
 * possibles, persistés via les edges V2 #136 `sourceHandle`/`targetHandle`).
 *
 * Affiche : nom du trigger (repli triggerKey pour les graphes existants sans
 * nom), cron lisible + expression brute, badge armé/désarmé, prochain lancement.
 * Header complet (C7) : diode + actions (plein écran US-QA-TIM n°5,
 * minimize/restore, éditer → modale, retirer du workflow) comme V2AgentNode.
 * Boutons (nodrag) : armer/désarmer, tester (webhook uniquement, point 6).
 *
 * US-QA-TIM : la suppression depuis la carte retire UNIQUEMENT le node du
 * graphe V2 (jamais deleteTrigger — le prototype reste sur les pages TIM) ;
 * le nom affiché = nom d'instance (data.name, point 2) puis nom du trigger.
 *
 * Testids : `j10-trigger-node-<key>` (stable), `j10-trigger-node-enabled-<key>`
 * (badge, stable), `j10-trigger-node-edit-<key>`, `j10-trigger-node-arm-<key>`,
 * `j10-trigger-node-test-<key>` (webhook only), `j10-trigger-node-delete-<key>`,
 * `j10-trigger-node-minimize-<key>`, `j10-trigger-node-fullscreen-<key>`.
 */

import React, { memo, useCallback, useEffect, useState } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import type { ReactFlowAgentNodeData } from '../../services/workflowNodeReactFlowAdapter';
import { useLocalization } from '../../hooks/useLocalization';
import { useDesignStore } from '../../stores/useDesignStore';
import { useRuntimeStore } from '../../stores/useRuntimeStore';
import { j10RuntimeService, type J10WorkflowTrigger } from '../../services/j10RuntimeService';
import { WorkflowNodeService } from '../../services/workflowService';
import { readStoredAuthDataForSession } from '../../utils/authSessionService';
import { useNotificationsOptional } from '../../contexts/NotificationContext';
import { describeCronExpression } from '../../utils/j10CronPresets';
import { ConfirmationModal } from '../modals/ConfirmationModal';
import NodeHandleSphere from './NodeHandleSphere';
import { TriggerEditModal } from './TriggerEditModal';

/** Rouge TIM (charte TimSubMenu : #ef4444). */
const TIM_RED = '#ef4444';

const MinimizeIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
    <path d="M5 12h14" />
  </svg>
);

const MaximizeIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
    <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
  </svg>
);

const CloseIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

const ExpandIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
    <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
  </svg>
);

const EditIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
);

const J10TriggerNode: React.FC<NodeProps<ReactFlowAgentNodeData>> = ({ data, selected, id }) => {
  const { t } = useLocalization();
  const triggerKey = data.triggerKey ?? data.label;
  const enabled = data.enabled ?? true;
  const workflowId = useDesignStore((state) => state.currentWorkflowId);
  const isMinimized = useRuntimeStore((state) => state.getIsNodeMinimized(id));
  const toggleNodeMinimized = useRuntimeStore((state) => state.toggleNodeMinimized);
  // US-QA-TIM point 5 : icône « Ouvrir en plein écran » (pattern V2AgentNode).
  const setFullscreenChatNodeId = useRuntimeStore((state) => state.setFullscreenChatNodeId);
  const notify = useNotificationsOptional();
  const [trigger, setTrigger] = useState<J10WorkflowTrigger | null>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  // État runtime du trigger (armé/désarmé, prochain lancement) — la donnée du
  // graphe ne porte que la config ; l'état vit dans `WorkflowTrigger`.
  useEffect(() => {
    let cancelled = false;
    if (!workflowId || !data.triggerKey) return;
    void j10RuntimeService.listTriggers(workflowId).then((result) => {
      if (cancelled || !result.ok) return;
      setTrigger(result.data.triggers.find((candidate) => candidate.triggerKey === data.triggerKey) ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [workflowId, data.triggerKey]);

  const armed = trigger ? trigger.armed : enabled;
  // Non-régression : trigger sans nom → nom affiché = triggerKey.
  const displayName = data.name ?? trigger?.name ?? triggerKey;
  const schedule = data.schedule ?? trigger?.schedule;
  const timezone = data.timezone ?? trigger?.timezone;
  const nextRunAt = trigger?.nextRunAt;
  // H4 : spécialité affichée à côté du nom utilisateur (scheduler/webhook),
  // pas « TIM + spécialité ».
  const triggerKind = data.triggerKind ?? trigger?.kind ?? 'cron';
  const specialtyLabel = triggerKind === 'webhook' ? t('j10_trigger_kind_webhook', 'Webhook') : t('j10_scheduler_specialty', 'Scheduler');

  // C7 : « éditer » → modale TriggerEditModal (pas de navigation).
  const handleEdit = useCallback(() => {
    setEditModalOpen(true);
  }, []);

  // C7 : minimize/restore du node (comme V2AgentNode).
  const handleToggleMinimize = useCallback(() => {
    toggleNodeMinimized(id);
  }, [id, toggleNodeMinimized]);

  // US-QA-TIM point 5 : plein écran (pattern V2AgentNode.handleFullscreen).
  const handleFullscreen = useCallback(() => {
    setFullscreenChatNodeId?.(id);
  }, [id, setFullscreenChatNodeId]);

  // C7 : suppression du node (avec confirmation).
  const handleDeleteClick = useCallback(() => {
    setDeleteConfirmOpen(true);
  }, []);

  // US-QA-TIM point 1 (CRITIQUE) : la suppression DEPUIS LA CARTE ne retire que
  // le node du graphe V2 persisté (DELETE /api/workflows/:id/v2/nodes/:nodeId,
  // pattern useNodePersistenceActions.handleDeleteNode) — JAMAIS deleteTrigger :
  // le trigger/prototype reste géré sur les pages TIM et ré-ajoutable.
  const handleConfirmDelete = useCallback(async () => {
    if (!workflowId) return;
    const auth = readStoredAuthDataForSession();
    if (!auth?.accessToken) return;
    try {
      await WorkflowNodeService.deleteNode(id, { isAuthenticated: true, token: auth.accessToken }, workflowId);
      setDeleteConfirmOpen(false);
      // Supprimer le node du graphe via le design store
      const { deleteNode } = useDesignStore.getState();
      deleteNode(id);
    } catch {
      notify?.addNotification({
        type: 'error',
        tone: 'red',
        title: t('j10_trigger_node_delete_error', 'Retrait impossible'),
        message: t('j10_trigger_node_delete_error_message', 'Le node n’a pas pu être retiré du workflow. Réessayez.'),
        duration: 5000,
      });
    }
  }, [workflowId, id, notify, t]);

  // US-QA-TIM point 6 (b) : toute erreur arm/test → toast explicite actionnable,
  // jamais d'erreur console nue. DEPLOYMENT_NOT_ACTIVE (422) → inviter à
  // publier/activer le workflow avant d'armer ce trigger.
  const notifyRuntimeError = useCallback(
    (failure: { code?: string; message?: string }) => {
      if (!notify) return;
      const deploymentInactive = failure.code === 'DEPLOYMENT_NOT_ACTIVE';
      notify.addNotification({
        type: 'error',
        tone: 'red',
        title: deploymentInactive
          ? t('j10_trigger_error_deployment_title', 'Workflow non publié')
          : t('j10_trigger_error_runtime_title', 'Action impossible'),
        message: deploymentInactive
          ? t('j10_trigger_error_deployment_message', 'Publiez/activez le workflow avant d’armer ce trigger.')
          : t('j10_trigger_error_runtime_message', 'Réessayez ou vérifiez l’état du workflow.'),
        duration: 6000,
      });
    },
    [notify, t],
  );

  const handleArmToggle = useCallback(async () => {
    if (!workflowId) return;
    const result = armed
      ? await j10RuntimeService.disarmTrigger(workflowId, triggerKey)
      : await j10RuntimeService.armTrigger(workflowId, triggerKey);
    if (result.ok) {
      setTrigger(result.data.trigger);
    } else {
      notifyRuntimeError(result as Extract<typeof result, { ok: false }>);
    }
  }, [workflowId, triggerKey, armed, notifyRuntimeError]);

  const handleTest = useCallback(async () => {
    if (!workflowId) return;
    const result = await j10RuntimeService.testTrigger(workflowId, triggerKey);
    if (!result.ok) notifyRuntimeError(result as Extract<typeof result, { ok: false }>);
  }, [workflowId, triggerKey, notifyRuntimeError]);

  return (
    <div
      data-arc-agent-node="shell"
      data-testid={`j10-trigger-node-${triggerKey}`}
      className={`min-w-80 rounded-lg border-2 bg-red-950/30 p-3 text-gray-100 shadow-lg ${
        armed ? 'border-red-500' : 'border-red-900/60 opacity-80'
      } ${selected ? 'ring-2 ring-red-400' : ''} ${isMinimized ? 'max-h-12 overflow-hidden' : ''}`}
    >
      {/* C6 : handles alignés sur les agents (top: -8, comme connectionContracts.ts).
          IDs trigger-input/trigger-output CONSERVÉS (edges persistés). */}
      <Handle type="target" position={Position.Left} id="trigger-input" className="node-handle" style={{ left: -6, top: -8 }}>
        <NodeHandleSphere color={TIM_RED} />
      </Handle>
      <Handle type="source" position={Position.Right} id="trigger-output" className="node-handle" style={{ right: -6, top: -8 }}>
        <NodeHandleSphere color={TIM_RED} />
      </Handle>

      {/* H4 : header = nom utilisateur + spécialité + diode armé/désarmé
          (rouge/verte) + actions (plein écran/minimize/edit/supprimer).
          US-QA-TIM point 5 : fond noir PLEIN LARGEUR full-bleed (coins hauts
          arrondis uniquement, plus de boîte en retrait) — le root est en p-3,
          le header déborde donc de -mx-3 -mt-3. */}
      <div
        data-arc-agent-node="header-controls"
        className="-mx-3 -mt-3 mb-2 flex items-center justify-between gap-2 rounded-t-lg bg-black px-3 py-1.5"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            data-testid={`j10-trigger-node-diode-${triggerKey}`}
            aria-hidden="true"
            className={`w-2 h-2 rounded-full flex-shrink-0 ${armed ? 'bg-emerald-400' : 'bg-red-500'}`}
          />
          <span className="text-xs font-semibold text-white truncate">{specialtyLabel}</span>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            data-testid={`j10-trigger-node-fullscreen-${triggerKey}`}
            onClick={handleFullscreen}
            className="nodrag rounded p-1 text-[10px] text-red-300 hover:bg-red-950/60"
            title={t('open_fullscreen', 'Ouvrir en plein écran')}
            aria-label={t('open_fullscreen', 'Ouvrir en plein écran')}
          >
            <ExpandIcon />
          </button>
          <button
            type="button"
            data-testid={`j10-trigger-node-minimize-${triggerKey}`}
            onClick={handleToggleMinimize}
            className="nodrag rounded p-1 text-[10px] text-red-300 hover:bg-red-950/60"
            title={isMinimized ? t('restore_size', 'Restaurer') : t('minimize', 'Réduire')}
            aria-label={isMinimized ? t('restore_size', 'Restaurer') : t('minimize', 'Réduire')}
          >
            {isMinimized ? <MaximizeIcon /> : <MinimizeIcon />}
          </button>
          <button
            type="button"
            data-testid={`j10-trigger-node-edit-${triggerKey}`}
            onClick={handleEdit}
            className="nodrag rounded p-1 text-[10px] text-red-300 hover:bg-red-950/60"
            title={t('j10_scheduler_edit', 'Modifier')}
            aria-label={t('j10_scheduler_edit', 'Modifier')}
          >
            <EditIcon />
          </button>
          <button
            type="button"
            data-testid={`j10-trigger-node-delete-${triggerKey}`}
            onClick={handleDeleteClick}
            className="nodrag rounded p-1 text-[10px] text-red-300 hover:bg-red-950/60"
            title={t('confirm_delete', 'Supprimer')}
            aria-label={t('confirm_delete', 'Supprimer')}
          >
            <CloseIcon />
          </button>
        </div>
      </div>
      <div className="font-semibold text-white">{displayName}</div>
      <div className="mt-1 break-all font-mono text-[10px] text-gray-500">{triggerKey}</div>
      {!isMinimized && (
        <>
          {schedule ? (
            <div className="mt-3 rounded bg-red-950/40 px-2 py-1">
              <div className="text-xs text-red-300">{describeCronExpression(schedule)}</div>
              <div className="font-mono text-[10px] text-gray-500">
                {schedule}
                <span className="ml-2 font-sans">{timezone ?? 'UTC'}</span>
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded bg-red-950/40 px-2 py-1 text-xs text-red-200">{t('j10_trigger_kind_webhook')}</div>
          )}
          {nextRunAt && (
            <div data-testid={`j10-trigger-node-next-run-${triggerKey}`} className="mt-2 text-[10px] text-gray-400">
              {t('j10_trigger_next_run')}: {new Date(nextRunAt).toLocaleString()}
            </div>
          )}
          <div className="nodrag mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid={`j10-trigger-node-arm-${triggerKey}`}
              aria-pressed={armed}
              onClick={() => void handleArmToggle()}
              className={`rounded px-2 py-1 text-[10px] ${
                armed ? 'bg-emerald-800 text-emerald-100' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
              }`}
            >
              {armed ? t('j10_trigger_disarm') : t('j10_trigger_arm')}
            </button>
            {/* US-QA-TIM point 6 (a) : « Tester » = WEBHOOK UNIQUEMENT (le test
                d'un scheduler cron renvoie 422 DEPLOYMENT_NOT_ACTIVE) — masqué
                sur les nodes cron. */}
            {triggerKind === 'webhook' && (
              <button
                type="button"
                data-testid={`j10-trigger-node-test-${triggerKey}`}
                onClick={() => void handleTest()}
                className="rounded bg-red-700 px-2 py-1 text-[10px] text-red-100 hover:bg-red-600"
              >
                {t('j10_trigger_test')}
              </button>
            )}
          </div>
        </>
      )}

      {/* C7 : modale d'édition du trigger. */}
      {workflowId && (
        <TriggerEditModal
          isOpen={editModalOpen}
          onClose={() => setEditModalOpen(false)}
          workflowId={workflowId}
          trigger={trigger}
          onSaved={(updated) => setTrigger(updated)}
        />
      )}

      {/* US-QA-TIM point 1 : confirmation = retrait DU NODE du workflow (le
          trigger/prototype reste sur les pages TIM, ré-ajoutable). */}
      <ConfirmationModal
        isOpen={deleteConfirmOpen}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('j10_trigger_node_delete_title', 'Retirer du workflow')}
        message={t(
          'j10_trigger_node_delete_confirm',
          `Retirer « ${displayName} » du workflow ? Le trigger reste disponible sur les pages TIM.`,
        )}
        confirmText={t('j10_trigger_node_delete_confirm_action', 'Retirer du workflow')}
        cancelText={t('cancel', 'Annuler')}
        variant="danger"
      />
    </div>
  );
};

export default memo(J10TriggerNode);
