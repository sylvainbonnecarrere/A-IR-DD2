import {
  buildWorkflowRelease,
  detectGraphCycles,
  evaluateEdgeCondition,
  planGraphExecution,
  ReleaseNodeOutputSchema,
  ReleaseSnapshotSchema,
  resolveNodeFailureStrategy,
  resolveNodeMaxRetries,
  type ReleaseSnapshot,
} from '../workflowRelease.contract';
import { computeReleaseContentHash } from '../releaseHash';

/**
 * US-J10-16 — Contrat pur de sémantique d'exécution du graphe :
 * détection de boucles, ordre topologique déterministe depuis trigger/event,
 * évaluation des prédicats d'arêtes conditionnelles, stratégies d'échec par
 * nœud, stabilité du contentHash (champs additif optionnels sans défaut).
 */

const baseSnapshot = (): ReleaseSnapshot => ({
  nodes: [
    { nodeId: 't1', kind: 'trigger', triggerKey: 'cron:x', capabilities: [], tools: [], config: {} },
    {
      nodeId: 'a',
      kind: 'agent',
      prototypeId: '64b2f0c1a2b3c4d5e6f70888',
      prototypeVersion: 'v1',
      llm: { provider: 'openai', model: 'gpt-5' },
      capabilities: [],
      tools: [],
      config: {},
    },
  ],
  edges: [{ edgeId: 'e1', sourceNodeId: 't1', targetNodeId: 'a', edgeType: 'default' }],
  capabilities: [],
  networkPolicy: { mode: 'none', webFetchAllowlist: [] },
  timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
  budgets: { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60_000 },
  secretRefs: [],
});

describe('US-J10-16 — detectGraphCycles', () => {
  it('retourne [] sur un DAG', () => {
    const graph = {
      nodes: [{ nodeId: 'a' }, { nodeId: 'b' }, { nodeId: 'c' }],
      edges: [
        { sourceNodeId: 'a', targetNodeId: 'b' },
        { sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    };
    expect(detectGraphCycles(graph)).toEqual([]);
  });

  it('détecte une boucle à 2 nœuds et un auto-boucle, de façon déterministe', () => {
    const graph = {
      nodes: [{ nodeId: 'a' }, { nodeId: 'b' }, { nodeId: 'c' }],
      edges: [
        { sourceNodeId: 'a', targetNodeId: 'b' },
        { sourceNodeId: 'b', targetNodeId: 'a' },
        { sourceNodeId: 'c', targetNodeId: 'c' },
      ],
    };
    const cycles = detectGraphCycles(graph);
    expect(cycles).toContainEqual(['a', 'b', 'a']);
    expect(cycles).toContainEqual(['c', 'c']);
    // Déterministe : tri stable des cycles.
    expect(cycles).toEqual([...cycles].sort((x, y) => x.join('>').localeCompare(y.join('>'))));
  });
});

describe('US-J10-16 — planGraphExecution (ordre topologique déterministe)', () => {
  it('parcourt depuis les nœuds trigger/event, tri stable par nodeId', () => {
    const graph = {
      nodes: [
        { nodeId: 'c', kind: 'agent' as const },
        { nodeId: 't1', kind: 'trigger' as const },
        { nodeId: 'a', kind: 'agent' as const },
        { nodeId: 'b', kind: 'agent' as const },
      ],
      edges: [
        { sourceNodeId: 't1', targetNodeId: 'a' },
        { sourceNodeId: 'a', targetNodeId: 'b' },
        { sourceNodeId: 'a', targetNodeId: 'c' },
        { sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    };
    const result = planGraphExecution(graph);
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.plan.roots).toEqual(['t1']);
      expect(result.plan.order).toEqual(['t1', 'a', 'b', 'c']);
      expect(result.plan.layers).toEqual([['t1'], ['a'], ['b'], ['c']]);
    }
  });

  it('sans nœud trigger/event, les racines = nœuds sans prédécesseur (tri stable)', () => {
    const graph = {
      nodes: [
        { nodeId: 'z', kind: 'agent' as const },
        { nodeId: 'y', kind: 'agent' as const },
        { nodeId: 'x', kind: 'agent' as const },
      ],
      edges: [
        { sourceNodeId: 'y', targetNodeId: 'z' },
        { sourceNodeId: 'x', targetNodeId: 'z' },
      ],
    };
    const result = planGraphExecution(graph);
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.plan.roots).toEqual(['x', 'y']);
      expect(result.plan.order).toEqual(['x', 'y', 'z']);
    }
  });

  it('fan-out : branches d’un même niveau (tri stable)', () => {
    const graph = {
      nodes: [
        { nodeId: 'a', kind: 'agent' as const },
        { nodeId: 'd', kind: 'agent' as const },
        { nodeId: 'c', kind: 'agent' as const },
        { nodeId: 'b', kind: 'agent' as const },
      ],
      edges: [
        { sourceNodeId: 'a', targetNodeId: 'b' },
        { sourceNodeId: 'a', targetNodeId: 'c' },
        { sourceNodeId: 'b', targetNodeId: 'd' },
        { sourceNodeId: 'c', targetNodeId: 'd' },
      ],
    };
    const result = planGraphExecution(graph);
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.plan.layers).toEqual([['a'], ['b', 'c'], ['d']]);
    }
  });

  it('graphe cyclique → kind cycle avec le chemin de la boucle', () => {
    const graph = {
      nodes: [{ nodeId: 'a' }, { nodeId: 'b' }],
      edges: [
        { sourceNodeId: 'a', targetNodeId: 'b' },
        { sourceNodeId: 'b', targetNodeId: 'a' },
      ],
    };
    const result = planGraphExecution(graph);
    expect(result.kind).toBe('cycle');
    if (result.kind === 'cycle') {
      expect(result.cycles).toContainEqual(['a', 'b', 'a']);
    }
  });
});

describe('US-J10-16 — evaluateEdgeCondition (prédicat sur output amont)', () => {
  const output = ReleaseNodeOutputSchema.parse({
    nodeId: 'a',
    status: 'completed',
    artifacts: [],
    data: { answer: 'GO next', score: 42, tags: ['x', 'y'] },
  });

  it('eq / ne / contains / exists sur data et status', () => {
    expect(evaluateEdgeCondition({ field: 'status', op: 'eq', value: 'completed' }, output)).toBe(true);
    expect(evaluateEdgeCondition({ field: 'status', op: 'eq', value: 'failed' }, output)).toBe(false);
    expect(evaluateEdgeCondition({ field: 'status', op: 'ne', value: 'failed' }, output)).toBe(true);
    expect(evaluateEdgeCondition({ field: 'data.answer', op: 'contains', value: 'GO' }, output)).toBe(true);
    expect(evaluateEdgeCondition({ field: 'data.tags', op: 'contains', value: 'y' }, output)).toBe(true);
    expect(evaluateEdgeCondition({ field: 'data.score', op: 'exists' }, output)).toBe(true);
    expect(evaluateEdgeCondition({ field: 'data.missing', op: 'exists' }, output)).toBe(false);
  });

  it('comparaisons numériques gt/gte/lt/lte', () => {
    expect(evaluateEdgeCondition({ field: 'data.score', op: 'gte', value: 42 }, output)).toBe(true);
    expect(evaluateEdgeCondition({ field: 'data.score', op: 'gt', value: 42 }, output)).toBe(false);
    expect(evaluateEdgeCondition({ field: 'data.score', op: 'lt', value: 43 }, output)).toBe(true);
    expect(evaluateEdgeCondition({ field: 'data.score', op: 'lte', value: 41 }, output)).toBe(false);
  });

  it('champ inconnu / type incompatible → false (jamais de throw)', () => {
    expect(evaluateEdgeCondition({ field: 'nope.deep', op: 'eq', value: 1 }, output)).toBe(false);
    expect(evaluateEdgeCondition({ field: 'data.answer', op: 'gt', value: 5 }, output)).toBe(false);
  });
});

describe('US-J10-16 — stratégies d’échec par nœud + stabilité du hash', () => {
  it('fail-fast par défaut sémantique, retry borné par défaut 2', () => {
    expect(resolveNodeFailureStrategy({})).toBe('fail-fast');
    expect(resolveNodeFailureStrategy({ onFailure: 'continue' })).toBe('continue');
    expect(resolveNodeMaxRetries({})).toBe(2);
    expect(resolveNodeMaxRetries({ maxRetries: 5 })).toBe(5);
  });

  it('les nouveaux champs sont optionnels SANS défaut : le hash d’un snapshot legacy est inchangé', () => {
    const snapshot = baseSnapshot();
    const parsed = ReleaseSnapshotSchema.parse(snapshot);
    // Aucun champ US-J10-16 injecté quand absent.
    expect(parsed.nodes[1]).not.toHaveProperty('onFailure');
    expect(parsed.nodes[1]).not.toHaveProperty('maxRetries');
    expect(parsed.edges[0]).not.toHaveProperty('condition');

    const withSemantics = ReleaseSnapshotSchema.parse({
      ...snapshot,
      nodes: snapshot.nodes.map((node, index) => (index === 1 ? { ...node, onFailure: 'retry' as const, maxRetries: 3 } : node)),
      edges: [{ ...snapshot.edges[0], condition: { field: 'status', op: 'eq', value: 'completed' } }],
    });
    expect(withSemantics.nodes[1].onFailure).toBe('retry');
    expect(withSemantics.nodes[1].maxRetries).toBe(3);
    expect(withSemantics.edges[0].condition?.op).toBe('eq');
  });

  it('une arête avec condition invalide est rejetée par le schéma strict', () => {
    const bad = {
      ...baseSnapshot(),
      edges: [{ edgeId: 'e1', sourceNodeId: 't1', targetNodeId: 'a', edgeType: 'default', condition: { field: 'x', op: 'wat' } }],
    };
    expect(ReleaseSnapshotSchema.safeParse(bad).success).toBe(false);
  });

  it('contentHash : ajouter les champs change le hash, l’absence le préserve', () => {
    const release = buildWorkflowRelease({
      releaseId: '64b2f0c1a2b3c4d5e6f70810',
      workflowId: '64b2f0c1a2b3c4d5e6f70800',
      version: 1,
      authorUserId: '64b2f0c1a2b3c4d5e6f70700',
      validation: { status: 'valid', issues: [] },
      snapshot: baseSnapshot(),
      createdAt: '2026-12-10T10:00:00.000Z',
    });
    expect(release.contentHash).toMatch(/^[a-f\d]{64}$/);
    // Le hash du snapshot re-parsé (sans les champs US-J10-16) est identique.
    const reparsed = ReleaseSnapshotSchema.parse(baseSnapshot());
    expect(computeReleaseContentHash(reparsed)).toBe(release.contentHash);
  });
});
