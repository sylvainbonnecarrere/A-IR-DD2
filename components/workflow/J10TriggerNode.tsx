import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import type { ReactFlowAgentNodeData } from '../../services/workflowNodeReactFlowAdapter';
import { useLocalization } from '../../hooks/useLocalization';

const J10TriggerNode: React.FC<NodeProps<ReactFlowAgentNodeData>> = ({ data, selected }) => {
  const { t } = useLocalization();
  const triggerKey = data.triggerKey ?? data.label;
  const enabled = data.enabled ?? true;

  return (
    <div
      data-arc-agent-node="shell"
      data-testid={`j10-trigger-node-${triggerKey}`}
      className={`min-w-[220px] max-w-[280px] rounded-lg border-2 bg-gray-900/95 p-4 text-gray-100 shadow-lg ${
        enabled ? 'border-amber-400' : 'border-gray-600 opacity-70'
      } ${selected ? 'ring-2 ring-amber-300' : ''}`}
    >
      <div data-arc-agent-node="header-controls" className="mb-2 flex items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-amber-300">Tim · Trigger</span>
        <span
          data-testid={`j10-trigger-node-enabled-${triggerKey}`}
          className={`rounded-full px-2 py-0.5 text-[10px] ${enabled ? 'bg-emerald-950 text-emerald-300' : 'bg-gray-800 text-gray-400'}`}
        >
          {enabled ? t('j10_trigger_node_enabled') : t('j10_trigger_node_disabled')}
        </span>
      </div>
      <div className="font-medium text-white">{data.label}</div>
      <div className="mt-1 break-all font-mono text-[10px] text-gray-500">{triggerKey}</div>
      {data.schedule ? (
        <div className="mt-3 rounded bg-gray-800 px-2 py-1 font-mono text-xs text-amber-200">
          {data.schedule}
          <span className="ml-2 font-sans text-[10px] text-gray-400">{data.timezone ?? 'UTC'}</span>
        </div>
      ) : (
        <div className="mt-3 rounded bg-gray-800 px-2 py-1 text-xs text-gray-300">{t('j10_trigger_kind_webhook')}</div>
      )}
      <Handle type="source" position={Position.Right} id="trigger-output" className="h-3 w-3 border-2 border-white bg-amber-400" />
    </div>
  );
};

export default memo(J10TriggerNode);
