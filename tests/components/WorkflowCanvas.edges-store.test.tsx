/**
 * US-EZIM-G1-01 — test composant : WorkflowCanvas projette les edges du
 * `useDesignStore` (source unique, plus d'état local useEdgesState) et redirige
 * onConnect / onEdgesChange(remove) vers le hook de persistance V2.
 */
import React from 'react';
import { act, render } from '@testing-library/react';
import WorkflowCanvas from '../../components/WorkflowCanvas';
import { createDesignStoreTestState, createWorkflowStoreTestState } from '../builders/storeStateBuilders';
import { resetWorkflowCanvasHarness } from '../harnesses/workflowCanvasHarness';

let workflowCanvasHarness = resetWorkflowCanvasHarness();

interface CapturedReactFlowProps {
  edges?: Array<Record<string, unknown>>;
  onConnect?: (connection: unknown) => void;
  onEdgesChange?: (changes: unknown[]) => void;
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

const handleConnectMock = jest.fn(() => 'edge-temp-1');
const handleDeleteEdgeMock = jest.fn(() => Promise.resolve());

jest.mock('../../hooks/useEdgePersistenceActions', () => ({
  useEdgePersistenceActions: () => ({ handleConnect: handleConnectMock, handleDeleteEdge: handleDeleteEdgeMock }),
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

describe('WorkflowCanvas — edges projetées depuis le store (US-EZIM-G1-01)', () => {
  beforeEach(() => {
    workflowCanvasHarness = resetWorkflowCanvasHarness();
    capturedReactFlowProps = {};
    handleConnectMock.mockClear();
    handleDeleteEdgeMock.mockClear();
    reactFlowMock.getNode.mockReset().mockReturnValue(null);
    reactFlowMock.getNodes.mockReset().mockReturnValue([]);
    reactFlowMock.getNodesBounds.mockReset().mockReturnValue({ x: 0, y: 0, width: 0, height: 0 });
    workflowCanvasHarness.designStore = createDesignStoreTestState({
      nodes: [],
      edges: [],
      edgeSyncStatus: {},
      agentInstances: [],
      getResolvedInstance: jest.fn(() => null),
    });
    workflowCanvasHarness.workflowStore = createWorkflowStoreTestState({ getCurrentWorkflowId: jest.fn(() => null) });
  });

  it('rend les edges du store (projection contrôlée) avec handles', () => {
    workflowCanvasHarness.designStore = createDesignStoreTestState({
      nodes: [],
      edges: [{ id: 'edge-1', source: 'node-a', target: 'node-b', sourceHandle: 'out', targetHandle: 'in', type: 'default' }],
      edgeSyncStatus: { 'edge-1': 'saved' },
      agentInstances: [],
      getResolvedInstance: jest.fn(() => null),
    });

    render(<WorkflowCanvas workflowName="QA" />);

    expect(capturedReactFlowProps.edges).toHaveLength(1);
    expect(capturedReactFlowProps.edges?.[0]).toMatchObject({
      id: 'edge-1',
      source: 'node-a',
      target: 'node-b',
      sourceHandle: 'out',
      targetHandle: 'in',
    });
  });

  it('onConnect délègue au hook de persistance (store + V2), sans état local', () => {
    render(<WorkflowCanvas workflowName="QA" />);

    const connection = { source: 'node-a', target: 'node-b', sourceHandle: 'out', targetHandle: 'in' };
    act(() => {
      capturedReactFlowProps.onConnect?.(connection);
    });

    expect(handleConnectMock).toHaveBeenCalledTimes(1);
    expect(handleConnectMock).toHaveBeenCalledWith(connection);
  });

  it('onEdgesChange(remove) délègue la suppression au hook de persistance', () => {
    render(<WorkflowCanvas workflowName="QA" />);

    act(() => {
      capturedReactFlowProps.onEdgesChange?.([{ id: 'edge-1', type: 'remove' }]);
    });

    expect(handleDeleteEdgeMock).toHaveBeenCalledTimes(1);
    expect(handleDeleteEdgeMock).toHaveBeenCalledWith('edge-1');
  });
});
