/**
 * @file components/workflow/J10TriggerNode.tsx
 * @description US-J10-23 (section 3 — décision @09 : node dédié) : node
 * trigger/CRON dédié, dominante ROUGE (charte TIM), avec handles de connexion
 * (source + target, sphères comme les nodes d'agent — liens vers d'autres nodes
 * possibles, persistés via les edges V2 #136 `sourceHandle`/`targetHandle`).
 *
 * Affiche : nom du trigger (repli triggerKey pour les graphes existants sans
 * nom), cron lisible + expression brute, badge armé/désarmé, prochain lancement.
 * Boutons (nodrag) : éditer → page TIM « Scheduling » pré-remplie
 * (`/tim/scheduling?edit=<triggerKey>`), armer/désarmer, tester.
 *
 * Testids : `j10-trigger-node-<key>` (stable), `j10-trigger-node-enabled-<key>`
 * (badge, stable), `j10-trigger-node-edit-<key>`, `j10-trigger-node-arm-<key>`,
 * `j10-trigger-node-test-<key>`.
 */

import React, { memo, useCallback, useEffect, useState } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import type { ReactFlowAgentNodeData } from '../../services/workflowNodeReactFlowAdapter';
import { useLocalization } from '../../hooks/useLocalization';
import { useDesignStore } from '../../stores/useDesignStore';
import { useAppShellStore } from '../../stores/useAppShellStore';
import { j10RuntimeService, type J10WorkflowTrigger } from '../../services/j10RuntimeService';
import { describeCronExpression } from '../../utils/j10CronPresets';
import NodeHandleSphere from './NodeHandleSphere';

/** Rouge TIM (charte TimSubMenu : #ef4444). */
const TIM_RED = '#ef4444';

const J10TriggerNode: React.FC<NodeProps<ReactFlowAgentNodeData>> = ({ data, selected }) => {
  const { t } = useLocalization();
  const triggerKey = data.triggerKey ?? data.label;
  const enabled = data.enabled ?? true;
  const workflowId = useDesignStore((state) => state.currentWorkflowId);
  const [trigger, setTrigger] = useState<J10WorkflowTrigger | null>(null);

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

  // « éditer » → page TIM « Scheduling » avec le formulaire pré-rempli.
  const handleEdit = useCallback(() => {
    useAppShellStore.getState().setCurrentPath(`/tim/scheduling?edit=${encodeURIComponent(triggerKey)}`);
  }, [triggerKey]);

  const handleArmToggle = useCallback(async () => {
    if (!workflowId) return;
    const result = armed
      ? await j10RuntimeService.disarmTrigger(workflowId, triggerKey)
      : await j10RuntimeService.armTrigger(workflowId, triggerKey);
    if (result.ok) setTrigger(result.data.trigger);
  }, [workflowId, triggerKey, armed]);

  const handleTest = useCallback(async () => {
    if (!workflowId) return;
    await j10RuntimeService.testTrigger(workflowId, triggerKey);
  }, [workflowId, triggerKey]);

  return (
    <div
      data-arc-agent-node="shell"
      data-testid={`j10-trigger-node-${triggerKey}`}
      className={`min-w-[220px] max-w-[280px] rounded-lg border-2 bg-red-950/30 p-4 text-gray-100 shadow-lg ${
        armed ? 'border-red-500' : 'border-red-900/60 opacity-80'
      } ${selected ? 'ring-2 ring-red-400' : ''}`}
    >
      {/* C6 : handles alignés sur les agents (top: -8, comme connectionContracts.ts).
          IDs trigger-input/trigger-output CONSERVÉS (edges persistés). */}
      <Handle type="target" position={Position.Left} id="trigger-input" className="node-handle" style={{ left: -6, top: -8 }}>
        <NodeHandleSphere color={TIM_RED} />
      </Handle>
      <Handle type="source" position={Position.Right} id="trigger-output" className="node-handle" style={{ right: -6, top: -8 }}>
        <NodeHandleSphere color={TIM_RED} />
      </Handle>

      {/* C7 : header complet — badge + actions (edit/supprimer) dans le header,
          comme V2AgentNode. Le bouton éditer ouvre une modale (pas de navigation). */}
      <div data-arc-agent-node="header-controls" className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-red-400">Tim · Scheduler</span>
        <div className="flex items-center gap-1">
          <span
            data-testid={`j10-trigger-node-enabled-${triggerKey}`}
            className={`rounded-full px-2 py-0.5 text-[10px] ${armed ? 'bg-emerald-950 text-emerald-300' : 'bg-gray-800 text-gray-400'}`}
          >
            {armed ? t('j10_trigger_node_enabled') : t('j10_trigger_node_disabled')}
          </span>
          <button
            type="button"
            data-testid={`j10-trigger-node-edit-${triggerKey}`}
            onClick={handleEdit}
            className="nodrag rounded p-1 text-[10px] text-red-300 hover:bg-red-950/60"
            title={t('j10_scheduler_edit', 'Modifier')}
            aria-label={t('j10_scheduler_edit', 'Modifier')}
          >
            ✏️
          </button>
        </div>
      </div>
      <div className="font-medium text-white">{displayName}</div>
      <div className="mt-1 break-all font-mono text-[10px] text-gray-500">{triggerKey}</div>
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
        <button
          type="button"
          data-testid={`j10-trigger-node-test-${triggerKey}`}
          onClick={() => void handleTest()}
          className="rounded bg-red-700 px-2 py-1 text-[10px] text-red-100 hover:bg-red-600"
        >
          {t('j10_trigger_test')}
        </button>
      </div>
    </div>
  );
};

export default memo(J10TriggerNode);
