/**
 * US-J10-24 — test composant : après hydratation du store avec un nœud trigger
 * + son edge (graphe V2 canonique fusionné au snapshot), WorkflowCanvas projette
 * le nœud trigger en `customTrigger` (J10TriggerNode) avec son triggerKey, et
 * l'edge avec les ids React Flow résolus — la topologie survit au reload.
 */
import React from 'react';
import { render } from '@testing-library/react';
import WorkflowCanvas from '../../components/WorkflowCanvas';
import { RobotId, type AgentInstance, type V2WorkflowNode } from '../../types';
import { createDesignStoreTestState, createWorkflowStoreTestState } from '../builders/storeStateBuilders';
import { resetWorkflowCanvasHarness } from '../harnesses/workflowCanvasHarness';

let workflowCanvasHarness = resetWorkflowCanvasHarness();

interface CapturedReactFlowProps {
  nodes?: Array<{ id: string; type?: string; data?: Record<string, unknown> }>;
  edges?: Array<Record<string, unknown>>;
}

let capturedReactFlowProps: CapturedReactFlowProps = {};

const reactFlowMock = {
  getZoom: jest.fn(() => 1),
  getViewport: jest.fn(() => ({ x: 0, y: 0, zoom: 1 })),
  getNode: jest.fn((_id?: string): unknown => null),
  getNodes: jest.fn(() => []),
  getNodesBounds: jest.fn(() => ({ x: 0, y: 0, width: 0, height: 0 })),
  setCenter: jest.fn(),
  setViewport: jest.fn(),
  fitView: jest.fn(),
};

jest.mock('reactflow', () => {
  const React = require('react');

  const Controls = () => <div data-testid="workflow-controls" />;
  const MiniMap = () => <div data-testid="workflow-minimap" />;

  return {
    __esModule: true,
    default: (props: CapturedReactFlowProps & { children?: React.ReactNode }) => {
      const { children, ...rest } = props;
      capturedReactFlowProps = rest;
      return <div data-testid="workflow-canvas-root">{children}</div>;
    },
    Background: () => null,
    Controls,
    MiniMap,
    ReactFlowProvider: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    ConnectionMode: { Strict: 'strict' },
    Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
    useNodesState: jest.fn((initialNodes: unknown[]) => React.useState(initialNodes)),
    useReactFlow: jest.fn(() => reactFlowMock),
  };
});

jest.mock('../../hooks/useDayNightTheme', () => ({
  useDayNightTheme: () => ({
    backgroundGradient: 'linear-gradient(#000, #111)',
    particleColors: ['#00ffff'],
    primaryColor: '#00ffff',
    timeOfDay: 'night',
  }),
}));

jest.mock('../../hooks/useAutoSave', () => ({
  useAutoSave: () => ({ status: 'idle', lastSavedAt: null, error: null, isEnabled: false }),
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false, accessToken: null }),
}));

jest.mock('../../hooks/useEdgePersistenceActions', () => ({
  useEdgePersistenceActions: () => ({ handleConnect: jest.fn(() => 'edge-temp-1'), handleDeleteEdge: jest.fn(() => Promise.resolve()) }),
}));

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: Object.assign(
    (selector?: (state: Record<string, unknown>) => unknown) => {
      const state = require('../harnesses/workflowCanvasHarness').getWorkflowCanvasHarness().designStore;
      return selector ? selector(state) : state;
    },
    {
      getState: () => require('../harnesses/workflowCanvasHarness').getWorkflowCanvasHarness().designStore,
    },
  ),
}));

jest.mock('../../stores/useWorkflowStore', () => ({
  useWorkflowStore: Object.assign(
    (selector?: (state: Record<string, unknown>) => unknown) => {
      const state = require('../harnesses/workflowCanvasHarness').getWorkflowCanvasHarness().workflowStore;
      return selector ? selector(state) : state;
    },
    {
      getState: () => require('../harnesses/workflowCanvasHarness').getWorkflowCanvasHarness().workflowStore,
    },
  ),
}));

jest.mock('../../components/OptimizedWorkflowBackground', () => ({ OptimizedWorkflowBackground: () => null }));
jest.mock('../../components/modals/PrototypeEditConfirmationModal', () => ({ PrototypeEditConfirmationModal: () => null }));
jest.mock('../../components/modals/AgentFormModal', () => ({ AgentFormModal: () => null }));
jest.mock('../../components/SavePrototypeButton', () => ({ SavePrototypeButton: () => null }));
jest.mock('../../components/AutoSaveIndicator', () => ({ AutoSaveIndicator: () => null }));
jest.mock('../../components/V2AgentNode', () => ({ V2AgentNode: () => null }));

const agentInstance = { id: 'inst-1', name: 'Agent E2E', workflowId: 'wf-1' } as unknown as AgentInstance;

const agentSnapshotNode: V2WorkflowNode = {
  id: 'node-inst-1',
  type: 'agent',
  position: { x: 640, y: 320 },
  data: { robotId: RobotId.Bos, label: 'Agent E2E', agentInstance },
};

const triggerGraphNode: V2WorkflowNode = {
  id: 'nodeV2-trigger-1',
  type: 'trigger',
  position: { x: 240, y: 80 },
  data: {
    robotId: RobotId.Tim,
    label: 'Scheduler E2E',
    triggerKey: 'trig-1',
    triggerKind: 'cron',
    schedule: '*/15 * * * *',
    name: 'Scheduler E2E',
  },
};

describe('WorkflowCanvas — hydratation du nœud trigger au reload (US-J10-24)', () => {
  beforeEach(() => {
    workflowCanvasHarness = resetWorkflowCanvasHarness();
    capturedReactFlowProps = {};
    reactFlowMock.getNode.mockReset().mockReturnValue(null);
    reactFlowMock.getNodes.mockReset().mockReturnValue([]);
    reactFlowMock.getNodesBounds.mockReset().mockReturnValue({ x: 0, y: 0, width: 0, height: 0 });
    workflowCanvasHarness.designStore = createDesignStoreTestState({
      // État du store APRÈS hydrateFromServer (snapshot + graphe V2 fusionnés).
      nodes: [agentSnapshotNode, triggerGraphNode],
      edges: [
        {
          id: 'edge-1',
          source: 'nodeV2-trigger-1',
          target: 'node-inst-1',
          sourceHandle: 'trigger-output',
          targetHandle: 'target-top-left',
        },
      ],
      edgeSyncStatus: { 'edge-1': 'saved' },
      agentInstances: [agentInstance],
      getResolvedInstance: jest.fn(() => null),
    });
    workflowCanvasHarness.workflowStore = createWorkflowStoreTestState({ getCurrentWorkflowId: jest.fn(() => 'wf-1') });
  });

  it('projette le nœud trigger hydraté en customTrigger avec son triggerKey', () => {
    render(<WorkflowCanvas workflowName="QA" />);

    const trigger = capturedReactFlowProps.nodes?.find((node) => node.id === 'nodeV2-trigger-1');
    expect(trigger).toBeDefined();
    expect(trigger?.type).toBe('customTrigger');
    expect(trigger?.data?.triggerKey).toBe('trig-1');
    expect(trigger?.data?.schedule).toBe('*/15 * * * *');
  });

  it('projette le nœud agent snapshot en customAgent (identité conservée)', () => {
    render(<WorkflowCanvas workflowName="QA" />);

    const agent = capturedReactFlowProps.nodes?.find((node) => node.id === 'node-inst-1');
    expect(agent).toBeDefined();
    expect(agent?.type).toBe('customAgent');
  });

  it('projette l’edge trigger → agent avec les ids React Flow résolus', () => {
    render(<WorkflowCanvas workflowName="QA" />);

    expect(capturedReactFlowProps.edges).toHaveLength(1);
    expect(capturedReactFlowProps.edges?.[0]).toMatchObject({
      id: 'edge-1',
      source: 'nodeV2-trigger-1',
      target: 'node-inst-1',
      sourceHandle: 'trigger-output',
      targetHandle: 'target-top-left',
    });
  });
});
