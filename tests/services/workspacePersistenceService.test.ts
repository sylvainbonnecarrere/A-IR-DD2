import WorkspacePersistenceService from '../../services/workspacePersistenceService';
import { WorkflowEdgeService } from '../../services/workflowService';
import { API_BASE_URL } from '../../config/api.config';

describe('WorkspacePersistenceService V2 cutover', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  it('blocks legacy edge writes and never calls the deprecated workflow edges route in authenticated mode', async () => {
    global.fetch = jest.fn();
    const fetchSpy = jest.spyOn(global, 'fetch');

    await expect(
      WorkspacePersistenceService.saveEdges('workflow-123', [{ id: 'edge-1', sourceId: 'node-a', targetId: 'node-b' }], {
        isAuthenticated: true,
        accessToken: 'token-123',
      }),
    ).rejects.toThrow(/deprecated workflow V1 edge/i);

    expect(fetchSpy).not.toHaveBeenCalledWith(`${API_BASE_URL}/api/workflows/workflow-123/edges`, expect.anything());
  });

  it('updates node positions through the canonical V2 node route', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    const fetchSpy = jest.spyOn(global, 'fetch');

    await WorkspacePersistenceService.saveNodes('workflow-123', [{ id: 'node-1', agentId: 'agent-1', position: { x: 12, y: 34 } }], {
      isAuthenticated: true,
      accessToken: 'token-123',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      `${API_BASE_URL}/api/workflows/workflow-123/v2/nodes/node-1`,
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({
          Authorization: 'Bearer token-123',
        }),
      }),
    );
  });

  it('reads edge data from the canonical V2 graph endpoint instead of the legacy workflow edges route', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ edges: [{ id: 'edge-1', source: 'node-a', target: 'node-b' }] }),
    });
    const fetchSpy = jest.spyOn(global, 'fetch');

    const edges = await WorkflowEdgeService.getEdgesByWorkflow('workflow-123', {
      isAuthenticated: true,
      token: 'token-123',
    });

    expect(edges).toEqual([{ id: 'edge-1', source: 'node-a', target: 'node-b' }]);
    expect(fetchSpy).toHaveBeenCalledWith(
      `${API_BASE_URL}/api/workflows/workflow-123/v2/graph`,
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer token-123',
        }),
      }),
    );
    expect(fetchSpy).not.toHaveBeenCalledWith(`${API_BASE_URL}/api/workflows/workflow-123/edges`, expect.anything());
  });

  it('US-J10-15 — crée l’edge via la route V2 canonique en authentifié', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ success: true, edge: { id: 'edge-9', source: 'node-a', target: 'node-b', type: 'default' } }),
    });
    const fetchSpy = jest.spyOn(global, 'fetch');

    const edge = await WorkflowEdgeService.createEdge(
      { source: 'node-a', target: 'node-b' },
      { isAuthenticated: true, token: 'token-123' },
      'workflow-123',
    );

    expect(edge).toEqual({ id: 'edge-9', source: 'node-a', target: 'node-b', type: 'default', data: undefined });
    expect(fetchSpy).toHaveBeenCalledWith(
      `${API_BASE_URL}/api/workflows/workflow-123/v2/edges`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer token-123' }),
      }),
    );
  });

  it('US-J10-15 — supprime l’edge via la route V2 canonique en authentifié', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true }) });
    const fetchSpy = jest.spyOn(global, 'fetch');

    await WorkflowEdgeService.deleteEdge('edge-9', { isAuthenticated: true, token: 'token-123' }, 'workflow-123');

    expect(fetchSpy).toHaveBeenCalledWith(
      `${API_BASE_URL}/api/workflows/workflow-123/v2/edges/edge-9`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('US-J10-15 — exige un workflowId pour les mutations V2 en authentifié', async () => {
    global.fetch = jest.fn();

    await expect(
      WorkflowEdgeService.createEdge({ source: 'node-a', target: 'node-b' }, { isAuthenticated: true, token: 'token-123' }),
    ).rejects.toThrow(/workflowId is required/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('US-J10-15 — invité : createEdge/deleteEdge restent en localStorage (zéro régression)', async () => {
    global.fetch = jest.fn();

    const created = await WorkflowEdgeService.createEdge(
      { source: 'node-a', target: 'node-b' },
      { isAuthenticated: false, token: null },
      'guest-wf',
    );
    expect(created.id).toMatch(/^edge-/);
    expect(global.fetch).not.toHaveBeenCalled();

    const stored = JSON.parse(localStorage.getItem('guest_workflow_edges_v1') || '[]');
    expect(stored).toHaveLength(1);
    expect(stored[0]).toEqual(expect.objectContaining({ source: 'node-a', target: 'node-b' }));

    // Comportement invité inchangé : deleteEdge reste local, sans appel réseau.
    await WorkflowEdgeService.deleteEdge(created.id, { isAuthenticated: false, token: null }, 'guest-wf');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
