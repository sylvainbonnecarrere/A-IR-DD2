/**
 * @file components/workflow/RuntimeWorkflowNodeRenderer.tsx
 * @description Wrapper du node custom du canvas (US-J10-09 — ARC-1 #15/#27) :
 *   rend `V2AgentNode` inchangé (0 ligne de logique runtime/métier ajoutée dedans)
 *   + superpose `RuntimeNodeOverlay` (store Zustand keyed par nodeId) pour les badges
 *   du run actif en Supervision.
 */

import React, { memo } from 'react';

import { type NodeProps } from 'reactflow';

import { V2AgentNode, type V2AgentNodeData } from '../V2AgentNode';

import RuntimeNodeOverlay from './RuntimeNodeOverlay';

const RuntimeWorkflowNodeRenderer: React.FC<NodeProps<V2AgentNodeData>> = (props) => {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <V2AgentNode {...props} />
      <RuntimeNodeOverlay nodeId={props.id} />
    </div>
  );
};

export default memo(RuntimeWorkflowNodeRenderer);
