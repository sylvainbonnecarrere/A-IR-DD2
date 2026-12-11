import React from 'react';
import { render, screen } from '@testing-library/react';

import RuntimeWorkflowNodeRenderer from '../../components/workflow/RuntimeWorkflowNodeRenderer';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';

// V2AgentNode est un monolithe lourd : on le stub — le test porte sur le WRAPPER
// (rendu de V2AgentNode inchangé + overlay), jamais sur la logique de V2AgentNode (ARC-1 #15/#27).
jest.mock('../../components/V2AgentNode', () => ({
  __esModule: true,
  V2AgentNode: (props: { id: string }) => <div data-testid={`v2-agent-node-${props.id}`} />,
}));

const WORKSPACE_ID = '507f1f77bcf86cd799439011';

const nodeProps = { id: 'node-1', data: {} } as unknown as React.ComponentProps<typeof RuntimeWorkflowNodeRenderer>;

const progressedEvent = (runId: string, seq: number, nodeId: string, status: string, stage: string) => ({
  id: `evt-${runId}-${seq}`,
  type: 'run:progressed' as const,
  version: 1 as const,
  aggregateType: 'run' as const,
  aggregateId: runId,
  workspaceId: WORKSPACE_ID,
  occurredAt: '2026-12-10T00:00:00.000Z',
  payload: { seq, nodeId, status, stage },
});

describe('RuntimeWorkflowNodeRenderer (US-J10-09 — wrapper + overlay, V2AgentNode inchangé)', () => {
  beforeEach(() => {
    useJ10RunOverlayStore.getState().resetAll();
  });

  it('rend V2AgentNode avec les props RF transmises (id) + aucun overlay sans run actif', () => {
    render(<RuntimeWorkflowNodeRenderer {...nodeProps} />);
    expect(screen.getByTestId('v2-agent-node-node-1')).toBeTruthy();
    expect(screen.queryByTestId('runtime-node-overlay-node-1')).toBeNull();
  });

  it('affiche le badge overlay du run actif pour le nodeId (status/stage du store)', () => {
    useJ10RunOverlayStore.getState().setActiveRunId('run-1');
    useJ10RunOverlayStore.getState().applyEvent(progressedEvent('run-1', 2, 'node-1', 'running', 'llm-turn'));
    render(<RuntimeWorkflowNodeRenderer {...nodeProps} />);
    expect(screen.getByTestId('runtime-node-overlay-node-1')).toBeTruthy();
    expect(screen.getByTestId('runtime-node-status-node-1').textContent).toBe('En cours');
  });

  it("n'affiche rien pour un nœud sans event (nodeId absent du store)", () => {
    useJ10RunOverlayStore.getState().setActiveRunId('run-1');
    useJ10RunOverlayStore.getState().applyEvent(progressedEvent('run-1', 2, 'node-9', 'running', 'llm-turn'));
    render(<RuntimeWorkflowNodeRenderer {...nodeProps} />);
    expect(screen.queryByTestId('runtime-node-overlay-node-1')).toBeNull();
  });
});
