/**
 * US-EZIM-G1-01 — tests du hook `useEdgePersistenceActions` : onConnect → store +
 * persistance V2 (debounce), réconciliation d'id, 409 → resync serveur, erreur →
 * edge reste dirty (jamais "saved"), mode guest → localStorage, suppression d'edge.
 */
import { act, renderHook } from '@testing-library/react';
import { useEdgePersistenceActions } from '../../hooks/useEdgePersistenceActions';
import { useDesignStore } from '../../stores/useDesignStore';
import { WorkflowEdgeService, WorkflowNodeService } from '../../services/workflowService';
import type { V2WorkflowEdge } from '../../types';

jest.mock('../../services/workflowService', () => ({
  WorkflowEdgeService: {
    createEdge: jest.fn(),
    deleteEdge: jest.fn(),
    getEdgesByWorkflow: jest.fn(),
  },
  WorkflowNodeService: {
    getNodesByWorkflow: jest.fn(),
  },
  getWorkflowApiErrorCode: jest.fn((error: unknown) =>
    typeof error === 'object' && error !== null && 'code' in error ? (error as { code?: string }).code : undefined,
  ),
  getWorkflowApiErrorStatus: jest.fn((error: unknown) =>
    typeof error === 'object' && error !== null && 'status' in error ? (error as { status?: number }).status : undefined,
  ),
}));

const mockedService = WorkflowEdgeService as jest.Mocked<typeof WorkflowEdgeService>;
const mockedNodeService = WorkflowNodeService as jest.Mocked<typeof WorkflowNodeService>;

const serverEdge = (overrides: Partial<V2WorkflowEdge> = {}): V2WorkflowEdge => ({
  id: '507f1f77bcf86cd799439011',
  source: '507f1f77bcf86cd799439012',
  target: '507f1f77bcf86cd799439013',
  ...overrides,
});

const makeError = (status: number, code?: string) => Object.assign(new Error('api'), { status, code });

const renderActions = (params?: Partial<Parameters<typeof useEdgePersistenceActions>[0]>) =>
  renderHook(() =>
    useEdgePersistenceActions({
      isAuthenticated: true,
      accessToken: 'token-1',
      resolveCurrentWorkflowId: () => 'wf-1',
      ...params,
    }),
  );

const flushDebounce = async () => {
  await act(async () => {
    jest.advanceTimersByTime(600);
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('useEdgePersistenceActions (US-EZIM-G1-01)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useDesignStore.getState().resetAll();
    jest.clearAllMocks();
    mockedNodeService.getNodesByWorkflow.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("handleConnect ajoute l'edge au store (saving) puis persiste en V2 après debounce et réconcilie l'id", async () => {
    mockedService.createEdge.mockResolvedValue(serverEdge());
    const { result } = renderActions();

    let tempId = '';
    act(() => {
      tempId = result.current.handleConnect({ source: 'node-aaa', target: 'node-bbb', sourceHandle: 'out', targetHandle: null });
    });

    const stateAfterConnect = useDesignStore.getState();
    expect(stateAfterConnect.edges).toHaveLength(1);
    expect(stateAfterConnect.edges[0]).toMatchObject({ id: tempId, source: 'node-aaa', target: 'node-bbb', sourceHandle: 'out' });
    expect(stateAfterConnect.edgeSyncStatus[tempId]).toBe('saving');
    expect(mockedService.createEdge).not.toHaveBeenCalled();

    await flushDebounce();

    expect(mockedService.createEdge).toHaveBeenCalledTimes(1);
    const [edgeInput, options, workflowId] = mockedService.createEdge.mock.calls[0];
    expect(edgeInput).toMatchObject({ source: 'aaa', target: 'bbb', sourceHandle: 'out' });
    expect(typeof edgeInput.clientEdgeId).toBe('string');
    expect(options).toEqual({ isAuthenticated: true, token: 'token-1' });
    expect(workflowId).toBe('wf-1');

    const state = useDesignStore.getState();
    expect(state.edges[0].id).toBe(serverEdge().id);
    expect(state.edgeSyncStatus[serverEdge().id]).toBe('saved');
    expect(state.edgeSyncStatus[tempId]).toBeUndefined();
  });

  it('409 EDGE_ALREADY_EXISTS → resync depuis le serveur et réconciliation sans doublon', async () => {
    mockedService.createEdge.mockRejectedValue(makeError(409, 'EDGE_ALREADY_EXISTS'));
    const existing = serverEdge({ id: 'edge-existante', source: 'aaa', target: 'bbb' });
    mockedService.getEdgesByWorkflow.mockResolvedValue([existing]);
    const { result } = renderActions();

    act(() => {
      result.current.handleConnect({ source: 'node-aaa', target: 'node-bbb', sourceHandle: null, targetHandle: null });
    });
    await flushDebounce();

    const state = useDesignStore.getState();
    expect(state.edges).toHaveLength(1);
    expect(state.edges[0].id).toBe('edge-existante');
    expect(state.edgeSyncStatus['edge-existante']).toBe('saved');
    expect(mockedService.getEdgesByWorkflow).toHaveBeenCalledWith('wf-1', { isAuthenticated: true, token: 'token-1' });
  });

  it("erreur serveur (500) → l'edge reste dans le store avec le statut error (jamais saved)", async () => {
    mockedService.createEdge.mockRejectedValue(makeError(500));
    const { result } = renderActions();

    let tempId = '';
    act(() => {
      tempId = result.current.handleConnect({ source: 'node-aaa', target: 'node-bbb', sourceHandle: null, targetHandle: null });
    });
    await flushDebounce();

    const state = useDesignStore.getState();
    expect(state.edges).toHaveLength(1);
    expect(state.edges[0].id).toBe(tempId);
    expect(state.edgeSyncStatus[tempId]).toBe('error');
  });

  it('mode guest → persistance localStorage via le service, statut saved', async () => {
    mockedService.createEdge.mockResolvedValue(serverEdge({ id: 'edge-guest' }));
    const { result } = renderActions({ isAuthenticated: false, accessToken: null });

    let tempId = '';
    await act(async () => {
      tempId = result.current.handleConnect({ source: 'node-a', target: 'node-b', sourceHandle: null, targetHandle: null });
      await Promise.resolve();
    });

    expect(mockedService.createEdge).toHaveBeenCalledTimes(1);
    const [edgeInput, options] = mockedService.createEdge.mock.calls[0];
    expect(edgeInput).toMatchObject({ id: tempId, source: 'node-a', target: 'node-b' });
    expect(options).toEqual({ isAuthenticated: false, token: null });
    expect(useDesignStore.getState().edgeSyncStatus[tempId]).toBe('saved');
  });

  it('handleDeleteEdge supprime du store et appelle le service (auth)', async () => {
    useDesignStore.getState().hydrateFromServer({ edges: [serverEdge()] });
    mockedService.deleteEdge.mockResolvedValue(undefined);
    const { result } = renderActions();

    await act(async () => {
      await result.current.handleDeleteEdge(serverEdge().id);
    });

    expect(useDesignStore.getState().edges).toHaveLength(0);
    expect(mockedService.deleteEdge).toHaveBeenCalledWith(serverEdge().id, { isAuthenticated: true, token: 'token-1' }, 'wf-1');
  });

  it('handleDeleteEdge : 404 serveur toléré (idempotent)', async () => {
    useDesignStore.getState().hydrateFromServer({ edges: [serverEdge()] });
    mockedService.deleteEdge.mockRejectedValue(makeError(404, 'EDGE_NOT_FOUND'));
    const { result } = renderActions();

    await act(async () => {
      await result.current.handleDeleteEdge(serverEdge().id);
    });

    expect(useDesignStore.getState().edges).toHaveLength(0);
  });

  it('handleDeleteEdge annule une création encore debouncée', async () => {
    mockedService.createEdge.mockResolvedValue(serverEdge());
    const { result } = renderActions();

    let tempId = '';
    act(() => {
      tempId = result.current.handleConnect({ source: 'node-a', target: 'node-b', sourceHandle: null, targetHandle: null });
    });
    await act(async () => {
      await result.current.handleDeleteEdge(tempId);
    });
    await flushDebounce();

    expect(mockedService.createEdge).not.toHaveBeenCalled();
    expect(useDesignStore.getState().edges).toHaveLength(0);
  });

  it('US-EZIM-G1-05 : arête vers un nœud agent `node-<instanceId>` → résolue en id de nœud V2 serveur (plus de 422)', async () => {
    mockedNodeService.getNodesByWorkflow.mockResolvedValue([
      { id: 'v2-node-agent-1', type: 'agent', position: { x: 0, y: 0 }, data: { instanceId: 'instance-1' } } as never,
    ]);
    mockedService.createEdge.mockResolvedValue(serverEdge({ source: 'trigger-1', target: 'v2-node-agent-1' }));
    const { result } = renderActions();

    act(() => {
      result.current.handleConnect({
        source: 'trigger-1',
        target: 'node-instance-1',
        sourceHandle: 'trigger-output',
        targetHandle: 'target-top-left',
      });
    });
    await flushDebounce();

    const [edgeInput] = mockedService.createEdge.mock.calls[0];
    expect(edgeInput).toMatchObject({ source: 'trigger-1', target: 'v2-node-agent-1' });
    // Le store conserve les refs React Flow : les ids bare serveur ne résolvent
    // pas les nœuds agent du store (`node-<instanceId>`) — rérésolus au reload.
    const stateEdge = useDesignStore.getState().edges[0];
    expect(stateEdge.id).toBe(serverEdge().id);
    expect(stateEdge.source).toBe('trigger-1');
    expect(stateEdge.target).toBe('node-instance-1');
    expect(useDesignStore.getState().edgeSyncStatus[stateEdge.id]).toBe('saved');
  });
});
