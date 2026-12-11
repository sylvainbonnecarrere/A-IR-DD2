import {
  evaluateEdgeCondition,
  planGraphExecution,
  resolveNodeFailureStrategy,
  resolveNodeMaxRetries,
  ReleaseNodeOutputSchema,
  type ArtifactRef,
  type ReleaseEdgeCondition,
  type ReleaseNodeOutput,
  type ReleaseSnapshot,
  type ReleaseSnapshotEdge,
  type ReleaseSnapshotNode,
  type ReleaseSnapshotNodeKind,
} from '../../domain/workflow/workflowRelease.contract';

/**
 * Orchestrateur de run multi-nœuds (US-J10-16) — cœur de la sémantique de graphe :
 *
 * - ordre de parcours : tri topologique déterministe depuis les nœuds
 *   `trigger`/`event` (`planGraphExecution`, domaine pur) ;
 * - données entre nœuds : chaque nœud produit un output typé `ReleaseNodeOutput`
 *   persisté comme artefact `output/nodes/<nodeId>/result.json` (référence relative
 *   + sha256) ; les nœuds aval reçoivent les `ArtifactRef` des nœuds amont actifs ;
 * - branches : arête conditionnelle (`edge.condition`, prédicat sur l'output
 *   amont) ; fan-out = plusieurs arêtes actives sortantes (parallèle borné par
 *   `maxConcurrentRuns`) ; join = un nœud attend que TOUS ses prédécesseurs soient
 *   terminaux avant de tourner ;
 * - échecs : stratégie par nœud (`fail-fast` défaut / `continue` / `retry` borné
 *   par `maxRetries`) ; un nœud en échec n'isole que SON run, jamais la boucle
 *   worker (l'appelant isole le job).
 *
 * Ce module est volontairement sans I/O : persistance (RunWorkspace) et exécution
 * d'un tour agentique sont injectées par le worker J10 (callbacks), ce qui garde la
 * sémantique testable isolément.
 */

export interface GraphNodeDef {
  nodeId: string;
  kind?: string;
  onFailure?: 'fail-fast' | 'continue' | 'retry';
  maxRetries?: number;
  /** US-J10-22 C1 : `enabled: false` = nœud désactivé en conception → passe-plat. */
  enabled?: boolean;
}

export interface GraphEdgeDef {
  edgeId: string;
  sourceNodeId: string;
  targetNodeId: string;
  condition?: ReleaseEdgeCondition;
}

export interface GraphDef {
  nodes: readonly GraphNodeDef[];
  edges: readonly GraphEdgeDef[];
  /** US-J10-22 C1 : « exécuter ce nœud » seul — tronque le plan au sous-graphe d'un seul nœud. */
  startNodeId?: string;
}

/** Résultat brut de l'exécution d'un tour de nœud (fourni par le worker). */
export interface NodeTurnResult {
  status: 'completed' | 'failed';
  data: Record<string, unknown>;
  artifacts: ArtifactRef[];
  errorClass?: string;
  message?: string;
}

/** Exécute UN nœud avec les artefacts des nœuds amont actifs (chaînage). */
export type NodeTurnExecutor = (node: GraphNodeDef, inputs: ArtifactRef[]) => Promise<NodeTurnResult>;

/** Persiste l'output typé d'un nœud et retourne sa référence d'artefact. */
export type WriteNodeOutput = (output: ReleaseNodeOutput) => Promise<ArtifactRef>;

/** Relit l'output d'un nœud déjà exécuté (reprise après crash) — hash vérifié. */
export type ReadNodeOutput = (nodeId: string) => Promise<ReleaseNodeOutput | null>;

export interface NodeExecutionResult {
  nodeId: string;
  status: 'completed' | 'failed' | 'skipped';
  output: ReleaseNodeOutput;
  attempts: number;
  errorClass?: string;
}

export interface GraphRunOutcome {
  status: 'completed' | 'failed';
  errorClass?: string;
  message: string;
  nodeResults: NodeExecutionResult[];
}

export interface OrchestrateGraphRunOptions {
  maxConcurrentRuns?: number;
  executeNode: NodeTurnExecutor;
  writeNodeOutput: WriteNodeOutput;
  readNodeOutput?: ReadNodeOutput;
}

const EXECUTABLE_KINDS = new Set(['agent', 'action']);

function toNodeDef(node: ReleaseSnapshotNode): GraphNodeDef {
  return {
    nodeId: node.nodeId,
    kind: node.kind ?? 'agent',
    onFailure: node.onFailure,
    maxRetries: node.maxRetries,
    ...(node.enabled !== undefined ? { enabled: node.enabled } : {}),
  };
}

function toEdgeDef(edge: ReleaseSnapshotEdge): GraphEdgeDef {
  return {
    edgeId: edge.edgeId,
    sourceNodeId: edge.sourceNodeId,
    targetNodeId: edge.targetNodeId,
    ...(edge.condition !== undefined ? { condition: edge.condition } : {}),
  };
}

export function graphDefFromSnapshot(
  snapshot: Pick<ReleaseSnapshot, 'nodes' | 'edges' | 'startNodeId'>,
): GraphDef {
  return {
    nodes: snapshot.nodes.map(toNodeDef),
    edges: snapshot.edges.map(toEdgeDef),
    ...(snapshot.startNodeId !== undefined ? { startNodeId: snapshot.startNodeId } : {}),
  };
}

/**
 * US-J10-22 C1 : tronque le graphe au sous-graphe d'un seul nœud quand
 * `startNodeId` est renseigné (« exécuter ce nœud »). Retourne `kind: 'missing'`
 * si le nœud n'existe pas dans le graphe (rejet protocol, jamais de throw).
 */
export function truncateGraphToStartNode(graph: GraphDef): { kind: 'ok'; graph: GraphDef } | { kind: 'missing'; startNodeId: string } {
  const startNodeId = graph.startNodeId;
  if (startNodeId === undefined) return { kind: 'ok', graph };
  const node = graph.nodes.find((candidate) => candidate.nodeId === startNodeId);
  if (!node) return { kind: 'missing', startNodeId };
  return { kind: 'ok', graph: { nodes: [node], edges: [], startNodeId } };
}

interface NodeState {
  def: GraphNodeDef;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  attempts: number;
  output?: ReleaseNodeOutput;
  errorClass?: string;
}

/**
 * Boucle d'orchestration : exécute les nœuds prêts par lots bornés
 * (`maxConcurrentRuns`, défaut 1), dans l'ordre topologique déterministe.
 * Un nœud est prêt quand tous ses prédécesseurs sont terminaux ET qu'au moins
 * une arête entrante est active (source `completed` + condition vraie), ou
 * quand c'est une racine exécutable. Les nœuds sans arête entrante active sont
 * `skipped` (branche conditionnelle fausse / amont en échec `continue`).
 */
export async function orchestrateGraphRun(graph: GraphDef, options: OrchestrateGraphRunOptions): Promise<GraphRunOutcome> {
  const maxConcurrent = Math.max(1, options.maxConcurrentRuns ?? 1);
  // US-J10-22 C1 : `startNodeId` tronque le plan au sous-graphe d'un seul nœud.
  const truncated = truncateGraphToStartNode(graph);
  if (truncated.kind === 'missing') {
    return {
      status: 'failed',
      errorClass: 'protocol',
      message: `START_NODE_NOT_FOUND: '${truncated.startNodeId}' n'existe pas dans le graphe du snapshot`,
      nodeResults: [],
    };
  }
  const effectiveGraph = truncated.graph;
  const planResult = planGraphExecution({
    nodes: effectiveGraph.nodes.map((node) => ({ nodeId: node.nodeId, kind: node.kind as never })),
    edges: effectiveGraph.edges.map((edge) => ({ sourceNodeId: edge.sourceNodeId, targetNodeId: edge.targetNodeId })),
  });
  if (planResult.kind === 'cycle') {
    return {
      status: 'failed',
      errorClass: 'protocol',
      message: `GRAPH_CYCLE: ${planResult.cycles.map((cycle) => cycle.join(' -> ')).join('; ')}`,
      nodeResults: [],
    };
  }
  const plan = planResult.plan;

  const states = new Map<string, NodeState>();
  for (const node of effectiveGraph.nodes) {
    states.set(node.nodeId, { def: node, status: 'pending', attempts: 0 });
  }
  const incoming = new Map<string, GraphEdgeDef[]>();
  for (const node of effectiveGraph.nodes) incoming.set(node.nodeId, []);
  for (const edge of effectiveGraph.edges) {
    if (incoming.has(edge.targetNodeId)) incoming.get(edge.targetNodeId)!.push(edge);
  }
  const rootIds = new Set(plan.roots);

  const results: NodeExecutionResult[] = [];
  const recordResult = (state: NodeState): void => {
    if (results.some((r) => r.nodeId === state.def.nodeId)) return;
    const terminalStatus = state.status as 'completed' | 'failed' | 'skipped';
    results.push({
      nodeId: state.def.nodeId,
      status: terminalStatus,
      output: state.output ?? ReleaseNodeOutputSchema.parse({ nodeId: state.def.nodeId, status: terminalStatus }),
      attempts: state.attempts,
      ...(state.errorClass !== undefined ? { errorClass: state.errorClass } : {}),
    });
  };

  // Nœuds d'entrée (trigger/event) : leurs arêtes sortantes sont toujours actives.
  const entryRootIds = new Set(
    plan.roots.filter((id) => {
      const state = states.get(id);
      return state !== undefined && state.def.kind !== undefined && !EXECUTABLE_KINDS.has(state.def.kind);
    }),
  );

  /** Arêtes entrantes actives : source `completed` + condition vraie, ou source = nœud d'entrée. */
  const activeIncoming = (nodeId: string): { edge: GraphEdgeDef; source: NodeState }[] => {
    const active: { edge: GraphEdgeDef; source: NodeState }[] = [];
    for (const edge of incoming.get(nodeId) ?? []) {
      const source = states.get(edge.sourceNodeId);
      if (!source) continue;
      if (entryRootIds.has(edge.sourceNodeId)) {
        active.push({ edge, source });
        continue;
      }
      if (source.status !== 'completed' || !source.output) continue;
      if (edge.condition && !evaluateEdgeCondition(edge.condition, source.output)) continue;
      active.push({ edge, source });
    }
    return active;
  };

  const isReady = (state: NodeState): boolean => {
    if (state.status !== 'pending') return false;
    const edges = incoming.get(state.def.nodeId) ?? [];
    const predecessors = edges.map((edge) => states.get(edge.sourceNodeId)).filter((s): s is NodeState => s !== undefined);
    if (predecessors.some((p) => p.status === 'pending' || p.status === 'running')) return false;
    if (rootIds.has(state.def.nodeId)) return true;
    if (edges.length === 0) return true;
    return activeIncoming(state.def.nodeId).length > 0;
  };

  const kindOf = (state: NodeState): ReleaseSnapshotNodeKind | undefined =>
    state.def.kind !== undefined ? (state.def.kind as ReleaseSnapshotNodeKind) : undefined;

  const skipNode = (state: NodeState, message: string): void => {
    state.status = 'skipped';
    state.output = ReleaseNodeOutputSchema.parse({
      nodeId: state.def.nodeId,
      ...(kindOf(state) !== undefined ? { kind: kindOf(state) } : {}),
      status: 'skipped',
      message,
    });
    recordResult(state);
  };

  // Boîte pour defeat le narrowing TS (affectation dans un closure Promise.all).
  const failureBox: { state: NodeState | null } = { state: null };

  // Racines non exécutables (trigger/event) : points d'entrée, jamais exécutées.
  for (const rootId of plan.roots) {
    const state = states.get(rootId);
    if (state && state.def.kind && !EXECUTABLE_KINDS.has(state.def.kind)) {
      skipNode(state, "nœud d'entrée (trigger/event) — non exécuté");
    }
  }

  // US-J10-22 C1 : nœuds désactivés en conception (`enabled: false`) → passe-plat,
  // jamais exécutés ; les branches aval non activées par ailleurs seront skipped.
  for (const state of states.values()) {
    if (state.status === 'pending' && state.def.enabled === false) {
      skipNode(state, 'nœud désactivé (enabled=false) — passe-plat');
    }
  }

  // Reprise après crash : nœuds dont l'output est déjà persisté (hash vérifié à la
  // lecture) sont terminaux SANS ré-exécution — jamais de double effet.
  if (options.readNodeOutput) {
    for (const state of states.values()) {
      if (state.status !== 'pending') continue;
      const persisted = await options.readNodeOutput(state.def.nodeId);
      if (persisted) {
        state.status = persisted.status;
        state.output = persisted;
        recordResult(state);
      }
    }
  }

  while (failureBox.state === null) {
    const ready = plan.order.map((id) => states.get(id)).filter((s): s is NodeState => s !== undefined && isReady(s));
    if (ready.length === 0) {
      const pending = [...states.values()].filter((s) => s.status === 'pending');
      if (pending.length === 0) break;
      // Tous les nœuds pendants ont des arêtes entrantes inactives → skipped.
      for (const state of pending) skipNode(state, 'aucune arête entrante active — branche non prise');
      break;
    }

    // Fan-out borné : exécute jusqu'à maxConcurrentRuns nœuds prêts en parallèle.
    const batch = ready.slice(0, maxConcurrent);
    for (const state of batch) state.status = 'running';

    await Promise.all(
      batch.map(async (state) => {
        const strategy = resolveNodeFailureStrategy(state.def);
        const maxRetries = resolveNodeMaxRetries(state.def);
        // US-J10-17 : isolation d'erreur par nœud en fan-out — TOUT le corps
        // du nœud (exécution + persistance de l'output) est isolé : un throw
        // inattendu d'un nœud ne rejette jamais le `Promise.all` du batch et ne
        // casse ni les autres nœuds du run, ni la boucle worker appelante.
        try {
          const inputs: ArtifactRef[] = activeIncoming(state.def.nodeId).flatMap(({ source }) => [...(source.output?.artifacts ?? [])]);
          let turn: NodeTurnResult | null = null;
          while (true) {
            state.attempts += 1;
            try {
              turn = await options.executeNode(state.def, inputs);
            } catch (error) {
              turn = {
                status: 'failed',
                data: {},
                artifacts: [],
                errorClass: 'unknown',
                message: error instanceof Error ? error.message : String(error),
              };
            }
            if (turn.status === 'completed') break;
            if (strategy === 'retry' && state.attempts <= maxRetries) continue;
            break;
          }

          if (turn !== null && turn.status === 'completed') {
            state.status = 'completed';
            state.output = ReleaseNodeOutputSchema.parse({
              nodeId: state.def.nodeId,
              ...(kindOf(state) !== undefined ? { kind: kindOf(state) } : {}),
              status: 'completed',
              artifacts: turn.artifacts,
              data: turn.data,
            });
            const artifactRef = await options.writeNodeOutput(state.output);
            state.output = ReleaseNodeOutputSchema.parse({ ...state.output, artifacts: [...state.output.artifacts, artifactRef] });
          } else {
            state.status = 'failed';
            state.errorClass = turn?.errorClass ?? 'unknown';
            state.output = ReleaseNodeOutputSchema.parse({
              nodeId: state.def.nodeId,
              ...(kindOf(state) !== undefined ? { kind: kindOf(state) } : {}),
              status: 'failed',
              artifacts: turn?.artifacts ?? [],
              errorClass: state.errorClass,
              message: turn?.message ?? 'échec du nœud',
            });
            try {
              await options.writeNodeOutput(state.output);
            } catch {
              // La persistance de l'output d'échec ne doit jamais casser l'orchestration.
            }
          }
          recordResult(state);
        } catch (error) {
          state.status = 'failed';
          state.errorClass = 'unknown';
          state.output = ReleaseNodeOutputSchema.parse({
            nodeId: state.def.nodeId,
            ...(kindOf(state) !== undefined ? { kind: kindOf(state) } : {}),
            status: 'failed',
            errorClass: 'unknown',
            message: error instanceof Error ? error.message : String(error),
          });
          recordResult(state);
        }

        if (state.status === 'failed') {
          // `retry` borné épuisé retombe en fail-fast : le run échoue avec l'errorClass du nœud.
          if (strategy === 'fail-fast' || (strategy === 'retry' && state.attempts > maxRetries)) failureBox.state = state;
        }
      }),
    );
  }

  const nodeResults = plan.order.map((id) => results.find((r) => r.nodeId === id)).filter((r): r is NodeExecutionResult => r !== undefined);

  const failedFast = failureBox.state;
  if (failedFast !== null) {
    return {
      status: 'failed',
      errorClass: failedFast.errorClass ?? 'unknown',
      message: `nœud '${failedFast.def.nodeId}' en échec (fail-fast) : ${failedFast.output?.message ?? 'erreur'}`,
      nodeResults,
    };
  }
  const hasFailure = nodeResults.some((r) => r.status === 'failed');
  return {
    status: 'completed',
    ...(hasFailure
      ? { message: `run terminé avec ${nodeResults.filter((r) => r.status === 'failed').length} nœud(s) en échec (stratégie continue)` }
      : { message: 'run multi-nœuds terminé' }),
    nodeResults,
  };
}
