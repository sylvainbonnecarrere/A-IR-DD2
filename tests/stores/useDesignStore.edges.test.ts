/**
 * US-EZIM-G1-01 — tests du store `useDesignStore` comme source unique du graphe :
 * addEdge (id retourné + statut saving), deleteEdge, updateEdge, reconcileEdgeId
 * (id temporaire → id serveur), hydrateFromServer (edges + statuts saved), cascades
 * de suppression de nœuds (edges + statuts nettoyés).
 */
import { useDesignStore } from '../../stores/useDesignStore';
import type { V2WorkflowEdge, V2WorkflowNode } from '../../types';

const makeNode = (id: string): V2WorkflowNode => ({
  id,
  type: 'agent',
  position: { x: 0, y: 0 },
  data: { robotId: 'Archi' as never, label: id },
});

const makeEdge = (id: string, source = 'node-a', target = 'node-b'): V2WorkflowEdge => ({ id, source, target });

describe('useDesignStore — edges source unique (US-EZIM-G1-01)', () => {
  beforeEach(() => {
    useDesignStore.getState().resetAll();
  });

  it('addEdge ajoute au store, retourne un id et marque saving', () => {
    const id = useDesignStore.getState().addEdge({ source: 'node-a', target: 'node-b' });

    expect(id).toMatch(/^edge-/);
    const { edges, edgeSyncStatus } = useDesignStore.getState();
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ id, source: 'node-a', target: 'node-b' });
    expect(edgeSyncStatus[id]).toBe('saving');
  });

  it('addEdge accepte un id fourni (id temporaire du hook de persistance)', () => {
    const id = useDesignStore.getState().addEdge({ id: 'edge-temp-1', source: 'node-a', target: 'node-b', clientEdgeId: 'uuid-1' });

    expect(id).toBe('edge-temp-1');
    expect(useDesignStore.getState().edges[0].clientEdgeId).toBe('uuid-1');
    expect(useDesignStore.getState().edgeSyncStatus['edge-temp-1']).toBe('saving');
  });

  it("reconcileEdgeId remplace l'id temporaire par l'id serveur et conserve le statut", () => {
    const tempId = useDesignStore.getState().addEdge({ source: 'node-a', target: 'node-b' });
    const serverEdge = makeEdge('507f1f77bcf86cd799439011', 'node-a', 'node-b');

    useDesignStore.getState().reconcileEdgeId(tempId, serverEdge);

    const { edges, edgeSyncStatus } = useDesignStore.getState();
    expect(edges[0].id).toBe(serverEdge.id);
    expect(edgeSyncStatus[tempId]).toBeUndefined();
    expect(edgeSyncStatus[serverEdge.id]).toBe('saving');

    useDesignStore.getState().setEdgeSyncStatus(serverEdge.id, 'saved');
    expect(useDesignStore.getState().edgeSyncStatus[serverEdge.id]).toBe('saved');
  });

  it("deleteEdge retire l'edge et son statut de synchro", () => {
    const id = useDesignStore.getState().addEdge({ source: 'node-a', target: 'node-b' });
    useDesignStore.getState().deleteEdge(id);

    expect(useDesignStore.getState().edges).toHaveLength(0);
    expect(useDesignStore.getState().edgeSyncStatus[id]).toBeUndefined();
  });

  it('updateEdge patch une edge sans changer son id', () => {
    const id = useDesignStore.getState().addEdge({ source: 'node-a', target: 'node-b' });
    useDesignStore.getState().updateEdge(id, { sourceHandle: 'out', targetHandle: 'in' });

    expect(useDesignStore.getState().edges[0]).toMatchObject({ id, sourceHandle: 'out', targetHandle: 'in' });
  });

  it('hydrateFromServer peuple edges + marque toutes les edges saved (reload = graphe identique)', () => {
    useDesignStore.getState().hydrateFromServer({
      nodes: [makeNode('node-a'), makeNode('node-b')],
      edges: [makeEdge('edge-1'), makeEdge('edge-2', 'node-b', 'node-a')],
    });

    const { edges, edgeSyncStatus } = useDesignStore.getState();
    expect(edges.map((e) => e.id)).toEqual(['edge-1', 'edge-2']);
    expect(edgeSyncStatus).toEqual({ 'edge-1': 'saved', 'edge-2': 'saved' });
  });

  it('deleteNode cascade : edges connectés supprimés + statuts nettoyés', () => {
    useDesignStore.getState().hydrateFromServer({
      nodes: [makeNode('node-a'), makeNode('node-b'), makeNode('node-c')],
      edges: [makeEdge('edge-1', 'node-a', 'node-b'), makeEdge('edge-2', 'node-b', 'node-c')],
    });

    useDesignStore.getState().deleteNode('node-b');

    const { edges, edgeSyncStatus } = useDesignStore.getState();
    expect(edges).toHaveLength(0);
    expect(edgeSyncStatus).toEqual({});
  });

  it('setEdges marque les edges fournies comme saved', () => {
    useDesignStore.getState().setEdges([makeEdge('edge-x')]);
    expect(useDesignStore.getState().edgeSyncStatus['edge-x']).toBe('saved');
  });

  it('resetAll remet à zéro edges et statuts', () => {
    useDesignStore.getState().addEdge({ source: 'node-a', target: 'node-b' });
    useDesignStore.getState().resetAll();
    expect(useDesignStore.getState().edges).toHaveLength(0);
    expect(useDesignStore.getState().edgeSyncStatus).toEqual({});
  });
});
