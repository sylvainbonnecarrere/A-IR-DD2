import { z } from 'zod';

import { computeReleaseContentHash, stableStringify } from './releaseHash';
import { CompatibleArtifactRefSchema, type CompatibleArtifactRef } from './artifactRef.contract';
import { IanaTimezoneSchema } from './workflowTimezone.contract';

/**
 * Contrat domaine pur (US-J10-01, Phase 1) : `WorkflowRelease` — snapshot
 * IMMUABLE et executable d'un brouillon (terminologie.md §1, RAPPORT-ARC-1 §4.4).
 *
 * Regles encodees ici :
 * - immuabilite : `contentHash` = hash du snapshot ; toute mutation du snapshot
 *   sans nouvelle release est rejetee par le schema (superRefine) ;
 * - `version` monotone par workflow ; toute mutation = NOUVELLE release
 *   (`assertReleaseImmutable`) ;
 * - les secrets ne sont jamais embarques, seules des references (`secretRefs`) ;
 * - les modeles locaux (loopback) sont detectables (`releaseUsesLocalModel`) pour
 *   etre refuses en publication autonome (ARC-1 #9, applique dans
 *   `workflowDeployment.contract.ts`).
 *
 * Package pur : uniquement `zod` + hash pur local, aucune dependance DOM/Node.
 */

export const RELEASE_COMPATIBILITY_SCHEMA_VERSION = 1;

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const CONTENT_HASH_RE = /^[a-f\d]{64}$/i;

export const ReleaseObjectIdSchema = z.string().regex(OBJECT_ID_RE, 'must be a valid MongoDB ObjectId');
export const ReleaseContentHashSchema = z.string().regex(CONTENT_HASH_RE, 'contentHash must be a sha256 hex digest');

/** Providers consideres comme locaux (loopback) — jamais publies en autonome (ARC-1 #9). */
export const LOCAL_LLM_PROVIDER_IDS: readonly string[] = ['llm local (on premise)', 'lmstudio', 'ollama', 'loopback'];

export const ReleaseValidationStatusSchema = z.enum(['valid', 'invalid']);

export const ReleaseValidationSchema = z
  .object({
    status: ReleaseValidationStatusSchema,
    issues: z.array(z.string().trim().min(1).max(500)).default([]),
    // Warnings non bloquants (ex. nœuds isolés en politique 'warn') — alimentés par le superRefine de release.
    warnings: z.array(z.string().trim().min(1).max(500)).optional(),
  })
  .strict();

export const ReleaseSnapshotLlmSchema = z
  .object({
    provider: z.string().trim().min(1).max(120),
    model: z.string().trim().min(1).max(200),
    modelDescriptorHash: ReleaseContentHashSchema.optional(),
    // Renseigne UNIQUEMENT pour un modele local (loopback) : signal ARC-1 #9.
    localLLMProfileId: z.string().trim().min(1).max(160).nullish(),
  })
  .strict();

export const ReleaseSnapshotToolSchema = z
  .object({
    toolId: ReleaseObjectIdSchema,
    versionTag: z.string().trim().min(1).max(120),
    contentHash: ReleaseContentHashSchema,
  })
  .strict();

/* ------------------------------------------------------------------------ */
/* US-J10-22 C1 — `ArtifactRef` (défini ici, avant le snapshot, car les champs  */
/* optionnels `inputs` du snapshot le référencent). Référence d'artefact      */
/* RELATIVE au RunWorkspace d'un run (jamais de chemin absolu).               */
/* ------------------------------------------------------------------------ */

export const ArtifactRefSchema = CompatibleArtifactRefSchema;
export type ArtifactRef = CompatibleArtifactRef;

export const RELEASE_SNAPSHOT_NODE_KIND_VALUES = ['agent', 'trigger', 'event', 'action'] as const;

export const ReleaseSnapshotNodeKindSchema = z.enum(RELEASE_SNAPSHOT_NODE_KIND_VALUES);

export type ReleaseSnapshotNodeKind = z.infer<typeof ReleaseSnapshotNodeKindSchema>;

/* ------------------------------------------------------------------------ */
/* US-J10-16 — Sémantique d'exécution du graphe (extension ADDITIVE du contrat). */
/* Tout champ ajouté ici est OPTIONNEL SANS défaut zod : les snapshots existants */
/* (sans ces champs) sont re-parsés à l'identique et leur contentHash est inchangé. */
/* ------------------------------------------------------------------------ */

/** Prédicat d'une arête conditionnelle, évalué sur l'output du nœud amont. */
export const RELEASE_EDGE_CONDITION_OP_VALUES = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'exists'] as const;

export const ReleaseEdgeConditionSchema = z
  .object({
    /** Chemin pointillé dans l'output amont (ex. `status`, `data.score`). */
    field: z.string().trim().min(1).max(200),
    op: z.enum(RELEASE_EDGE_CONDITION_OP_VALUES),
    /** Valeur de comparaison (absente pour `exists`). */
    value: z.unknown().optional(),
  })
  .strict();

export type ReleaseEdgeCondition = z.infer<typeof ReleaseEdgeConditionSchema>;

/** Stratégie d'échec d'un nœud : `fail-fast` (défaut sémantique) / `continue` / `retry` borné. */
export const RELEASE_NODE_FAILURE_STRATEGY_VALUES = ['fail-fast', 'continue', 'retry'] as const;

export const ReleaseNodeFailureStrategySchema = z.enum(RELEASE_NODE_FAILURE_STRATEGY_VALUES);

export type ReleaseNodeFailureStrategy = z.infer<typeof ReleaseNodeFailureStrategySchema>;

/** Stratégie effective d'un nœud de snapshot (défaut `fail-fast`, sans défaut zod). */
export function resolveNodeFailureStrategy(node: Pick<ReleaseSnapshotNode, 'onFailure'>): ReleaseNodeFailureStrategy {
  return node.onFailure ?? 'fail-fast';
}

/** Nombre maximal de tentatives d'un nœud en stratégie `retry` (défaut 2, borné). */
export const DEFAULT_NODE_MAX_RETRIES = 2;
export const MAX_NODE_MAX_RETRIES = 20;

export function resolveNodeMaxRetries(node: Pick<ReleaseSnapshotNode, 'maxRetries'>): number {
  return node.maxRetries ?? DEFAULT_NODE_MAX_RETRIES;
}

/** Référence vault obligatoire pour un secret de webhook — jamais la valeur du secret. */
const VAULT_REF_RE = /^vault:\/\/[A-Za-z0-9._/-]{1,199}$/;

/**
 * Nœud d'un snapshot de release, discriminé par `kind` (US-J10-14) :
 * - `kind: 'agent'` (ou absent — rétrocompatibilité, hash inchangé) : `prototypeId` +
 *   `prototypeVersion` + `llm` requis ;
 * - `kind: 'trigger'` : `triggerKey` requis, `schedule` (cron) / `webhookSecretRef`
 *   (référence `vault://`, jamais la valeur) optionnels ; pas de prototype/llm ;
 * - `kind: 'event'` : `eventKey` requis ; `kind: 'action'` : `actionKey` requis.
 *
 * `kind` reste optionnel SANS défaut : les snapshots existants (sans `kind`) sont
 * re lus tels quels, leur hash de release est inchangé, et l'absence vaut 'agent'.
 */
export const ReleaseSnapshotNodeSchema = z
  .object({
    nodeId: z.string().trim().min(1).max(160),
    kind: ReleaseSnapshotNodeKindSchema.optional(),
    prototypeId: ReleaseObjectIdSchema.optional(),
    prototypeVersion: z.string().trim().min(1).max(120).optional(),
    llm: ReleaseSnapshotLlmSchema.optional(),
    capabilities: z.array(z.string().trim().min(1).max(120)).default([]),
    tools: z.array(ReleaseSnapshotToolSchema).default([]),
    config: z.record(z.string(), z.unknown()).default({}),
    triggerKey: z.string().trim().min(1).max(300).optional(),
    name: z.string().trim().min(1).max(100).optional(),
    schedule: z.string().trim().min(1).max(120).optional(),
    timezone: IanaTimezoneSchema.optional(),
    missedRuns: z.enum(['skip', 'runOnce']).optional(),
    webhookSecretRef: z
      .string()
      .trim()
      .regex(VAULT_REF_RE, 'webhookSecretRef must be a vault:// reference, never the secret value')
      .optional(),
    eventKey: z.string().trim().min(1).max(200).optional(),
    actionKey: z.string().trim().min(1).max(200).optional(),
    // US-J10-16 (additif, optionnel sans défaut) : stratégie d'échec par nœud.
    onFailure: ReleaseNodeFailureStrategySchema.optional(),
    maxRetries: z.number().int().min(0).max(MAX_NODE_MAX_RETRIES).optional(),
    // US-J10-22 C1 (additif, optionnel sans défaut) : `enabled: false` = nœud
    // désactivé en CONCEPTION (présent dans la release) → passe-plat à
    // l'exécution. Ne pas confondre avec `armed` (exécution, par
    // déploiement/trigger — US-J10-08) ni `breakpoint` (réservé Atelier, exclu
    // de la release et du hash).
    enabled: z.boolean().optional(),
  })
  .strict()
  .superRefine((node, ctx) => {
    const kind = node.kind ?? 'agent';
    if (kind === 'agent') {
      if (node.prototypeId === undefined) {
        ctx.addIssue({ code: 'custom', path: ['prototypeId'], message: "kind 'agent' requires prototypeId" });
      }
      if (node.prototypeVersion === undefined) {
        ctx.addIssue({ code: 'custom', path: ['prototypeVersion'], message: "kind 'agent' requires prototypeVersion" });
      }
      if (node.llm === undefined) {
        ctx.addIssue({ code: 'custom', path: ['llm'], message: "kind 'agent' requires llm" });
      }
      return;
    }
    if (node.prototypeId !== undefined || node.prototypeVersion !== undefined || node.llm !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['kind'],
        message: `kind '${kind}' must not carry prototypeId/prototypeVersion/llm (réservés aux nœuds 'agent')`,
      });
    }
    if (kind === 'trigger' && node.triggerKey === undefined) {
      ctx.addIssue({ code: 'custom', path: ['triggerKey'], message: "kind 'trigger' requires triggerKey" });
    }
    if (kind === 'event' && node.eventKey === undefined) {
      ctx.addIssue({ code: 'custom', path: ['eventKey'], message: "kind 'event' requires eventKey" });
    }
    if (kind === 'action' && node.actionKey === undefined) {
      ctx.addIssue({ code: 'custom', path: ['actionKey'], message: "kind 'action' requires actionKey" });
    }
  });

export const ReleaseSnapshotEdgeSchema = z
  .object({
    edgeId: z.string().trim().min(1).max(160),
    sourceNodeId: z.string().trim().min(1).max(160),
    targetNodeId: z.string().trim().min(1).max(160),
    edgeType: z.string().trim().min(1).max(80).default('default'),
    label: z.string().trim().max(300).optional(),
    // US-J10-16 (additif, optionnel sans défaut) : arête conditionnelle —
    // active seulement si le prédicat est vrai sur l'output du nœud source.
    condition: ReleaseEdgeConditionSchema.optional(),
  })
  .strict();

/** Politique reseau figee, incl. garde-fous web_fetch (allowlist). */
export const ReleaseNetworkPolicySchema = z
  .object({
    mode: z.enum(['none', 'restricted']),
    webFetchAllowlist: z.array(z.string().trim().min(1).max(500)).default([]),
  })
  .strict();

export const ReleaseTimeoutsSchema = z
  .object({
    stepTimeoutMs: z.number().int().min(1).optional(),
    runTimeoutMs: z.number().int().min(1).optional(),
  })
  .strict();

/**
 * Budgets figes dans la release (RAPPORT-ARC-1 §8). `maxCostUsdPerRun` reste
 * optionnel : si le pricing est inconnu, aucun cout USD n'est invente.
 */
export const ReleaseBudgetSchema = z
  .object({
    maxStepsPerRun: z.number().int().min(1),
    maxLlmTurnsPerRun: z.number().int().min(1),
    maxToolCallsPerRun: z.number().int().min(1),
    maxWallTimeMs: z.number().int().min(1),
    maxTokensIn: z.number().int().min(0).optional(),
    maxTokensOut: z.number().int().min(0).optional(),
    maxCostUsdPerRun: z.number().min(0).optional(),
  })
  .strict();

export const RELEASE_SNAPSHOT_ISOLATED_NODES_POLICY_VALUES = ['warn', 'strict'] as const;

export const ReleaseSnapshotIsolatedNodesPolicySchema = z.enum(RELEASE_SNAPSHOT_ISOLATED_NODES_POLICY_VALUES);

export type ReleaseSnapshotIsolatedNodesPolicy = z.infer<typeof ReleaseSnapshotIsolatedNodesPolicySchema>;

export interface ReleaseSnapshotGraphValidation {
  errors: string[];
  warnings: string[];
  isolatedNodeIds: string[];
}

/**
 * Validation référentielle pure du graphe (US-J10-14) : toute arête doit cibler des
 * nœuds existants (erreur, rejetée par le schéma) ; les nœuds isolés sont des warnings
 * (sauf politique 'strict' où ils sont rejetés).
 */
export function validateReleaseSnapshotGraph(snapshot: Pick<ReleaseSnapshot, 'nodes' | 'edges'>): ReleaseSnapshotGraphValidation {
  const nodeIds = new Set(snapshot.nodes.map((node) => node.nodeId));
  const errors: string[] = [];
  const touched = new Set<string>();
  snapshot.edges.forEach((edge, index) => {
    if (!nodeIds.has(edge.sourceNodeId)) {
      errors.push(`edges[${index}] (${edge.edgeId}): sourceNodeId '${edge.sourceNodeId}' does not exist in nodes`);
    }
    if (!nodeIds.has(edge.targetNodeId)) {
      errors.push(`edges[${index}] (${edge.edgeId}): targetNodeId '${edge.targetNodeId}' does not exist in nodes`);
    }
    touched.add(edge.sourceNodeId);
    touched.add(edge.targetNodeId);
  });
  const isolatedNodeIds = snapshot.nodes.map((node) => node.nodeId).filter((nodeId) => !touched.has(nodeId));
  const warnings = isolatedNodeIds.map((nodeId) => `node '${nodeId}' is isolated (no edge references it)`);
  return { errors, warnings, isolatedNodeIds };
}

/**
 * Snapshot immuable fige par la release (RAPPORT-ARC-1 §4.4). Le superRefine vérifie
 * l'intégrité référentielle edges→nodes (US-J10-14) : `isolatedNodesPolicy` reste
 * optionnel sans défaut pour ne pas changer le hash des snapshots existants.
 */
export const ReleaseSnapshotSchema = z
  .object({
    nodes: z.array(ReleaseSnapshotNodeSchema),
    edges: z.array(ReleaseSnapshotEdgeSchema),
    capabilities: z.array(z.string().trim().min(1).max(120)).default([]),
    networkPolicy: ReleaseNetworkPolicySchema,
    timeouts: ReleaseTimeoutsSchema,
    budgets: ReleaseBudgetSchema,
    // References de secrets (vault), JAMAIS les secrets eux-memes.
    secretRefs: z.array(z.string().trim().min(1).max(200)).default([]),
    isolatedNodesPolicy: ReleaseSnapshotIsolatedNodesPolicySchema.optional(),
    // US-J10-22 C1 (additif, optionnel SANS défaut zod — hash stable) : champs
    // de test d'un run. `startNodeId` = « exécuter ce nœud » seul (sous-graphe
    // d'un seul nœud). `inputs` + `inputSource` = données de test ('live' =
    // dernière sortie réelle, 'pinned' = épinglée, 'injected' = fournie au run).
    startNodeId: ReleaseObjectIdSchema.optional(),
    inputs: z.array(ArtifactRefSchema).optional(),
    inputSource: z.enum(['live', 'pinned', 'injected']).optional(),
  })
  .strict()
  .superRefine((snapshot, ctx) => {
    const graph = validateReleaseSnapshotGraph(snapshot);
    for (const message of graph.errors) {
      ctx.addIssue({ code: 'custom', path: ['edges'], message });
    }
    if ((snapshot.isolatedNodesPolicy ?? 'warn') === 'strict') {
      for (const nodeId of graph.isolatedNodeIds) {
        ctx.addIssue({ code: 'custom', path: ['nodes'], message: `node '${nodeId}' is isolated and isolatedNodesPolicy is 'strict'` });
      }
    }
    // US-J10-22 C1 : `startNodeId` doit référencer un nœud existant du snapshot.
    if (snapshot.startNodeId !== undefined && !snapshot.nodes.some((node) => node.nodeId === snapshot.startNodeId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['startNodeId'],
        message: `startNodeId '${snapshot.startNodeId}' does not exist in snapshot nodes`,
      });
    }
  });

/** US-J10-E06 (Jalon 3, audit v3 §5/§7) : origines unifiées des snapshots.
 *  `run` = snapshot technique de run (masqué de l'Historique) ;
 *  `published` = auto à la transition published/published_partial ;
 *  `manual` = « Marquer une version » ; `pre_restore` = auto avant restauration. */
export const SNAPSHOT_ORIGIN_VALUES = ['published', 'manual', 'pre_restore', 'run'] as const;

export const SnapshotOriginSchema = z.enum(SNAPSHOT_ORIGIN_VALUES);

export type SnapshotOrigin = z.infer<typeof SnapshotOriginSchema>;

/** Valeur par défaut sémantique (JAMAIS un défaut zod — les releases existantes
 *  sans `origin` sont re-parsées à l'identique, leur contentHash est inchangé). */
export function resolveSnapshotOrigin(release: Pick<WorkflowRelease, 'origin'>): SnapshotOrigin {
  return release.origin ?? 'manual';
}

export const WorkflowReleaseSchema = z
  .object({
    releaseId: ReleaseObjectIdSchema,
    workflowId: ReleaseObjectIdSchema,
    version: z.number().int().min(1),
    contentHash: ReleaseContentHashSchema,
    compatibilitySchemaVersion: z.literal(RELEASE_COMPATIBILITY_SCHEMA_VERSION),
    createdAt: z.string().datetime(),
    authorUserId: ReleaseObjectIdSchema,
    validation: ReleaseValidationSchema,
    snapshot: ReleaseSnapshotSchema,
    // US-J10-E06 (additif, optionnel SANS défaut zod — hash stable, releases
    // existantes re-parsées à l'identique) :
    origin: SnapshotOriginSchema.optional(),
    label: z.string().trim().min(1).max(120).optional(),
    hiddenFromHistory: z.boolean().optional(),
    isActivePublished: z.boolean().optional(),
    referencedByActiveRun: z.boolean().optional(),
  })
  .strict()
  .superRefine((release, ctx) => {
    const expected = computeReleaseContentHash(release.snapshot);
    if (release.contentHash.toLowerCase() !== expected) {
      ctx.addIssue({
        code: 'custom',
        path: ['contentHash'],
        message: 'contentHash ne correspond pas au snapshot : une release est immuable, toute mutation exige une nouvelle release',
      });
    }
    // Politique nœuds isolés (US-J10-14) : warning dans `validation`, jamais un rejet
    // hors politique 'strict' (déjà rejeté par le superRefine du snapshot).
    release.validation.warnings = validateReleaseSnapshotGraph(release.snapshot).warnings;
  });

export type ReleaseValidation = z.infer<typeof ReleaseValidationSchema>;
export type ReleaseSnapshotLlm = z.infer<typeof ReleaseSnapshotLlmSchema>;
export type ReleaseSnapshotTool = z.infer<typeof ReleaseSnapshotToolSchema>;
export type ReleaseSnapshotNode = z.infer<typeof ReleaseSnapshotNodeSchema>;
export type ReleaseSnapshotEdge = z.infer<typeof ReleaseSnapshotEdgeSchema>;
export type ReleaseNetworkPolicy = z.infer<typeof ReleaseNetworkPolicySchema>;
export type ReleaseTimeouts = z.infer<typeof ReleaseTimeoutsSchema>;
export type ReleaseBudget = z.infer<typeof ReleaseBudgetSchema>;
export type ReleaseSnapshot = z.infer<typeof ReleaseSnapshotSchema>;
export type WorkflowRelease = z.infer<typeof WorkflowReleaseSchema>;

export interface BuildWorkflowReleaseInput {
  releaseId: string;
  workflowId: string;
  version: number;
  authorUserId: string;
  validation: ReleaseValidation;
  snapshot: ReleaseSnapshot;
  createdAt?: string | Date;
  // US-J10-E06 (additif) : métadonnées de snapshot unifié.
  origin?: SnapshotOrigin;
  label?: string;
  hiddenFromHistory?: boolean;
  isActivePublished?: boolean;
  referencedByActiveRun?: boolean;
}

/** Construit une release en calculant son `contentHash` (snapshot fige). */
export function buildWorkflowRelease(input: BuildWorkflowReleaseInput): WorkflowRelease {
  const release = {
    releaseId: input.releaseId,
    workflowId: input.workflowId,
    version: input.version,
    contentHash: computeReleaseContentHash(input.snapshot),
    compatibilitySchemaVersion: RELEASE_COMPATIBILITY_SCHEMA_VERSION as typeof RELEASE_COMPATIBILITY_SCHEMA_VERSION,
    createdAt: input.createdAt instanceof Date ? input.createdAt.toISOString() : (input.createdAt ?? new Date().toISOString()),
    authorUserId: input.authorUserId,
    validation: input.validation,
    snapshot: input.snapshot,
    ...(input.origin !== undefined ? { origin: input.origin } : {}),
    ...(input.label !== undefined ? { label: input.label } : {}),
    ...(input.hiddenFromHistory !== undefined ? { hiddenFromHistory: input.hiddenFromHistory } : {}),
    ...(input.isActivePublished !== undefined ? { isActivePublished: input.isActivePublished } : {}),
    ...(input.referencedByActiveRun !== undefined ? { referencedByActiveRun: input.referencedByActiveRun } : {}),
  };
  const parsed = WorkflowReleaseSchema.safeParse(release);
  if (!parsed.success) {
    throw new Error(`Invalid WorkflowRelease: ${parsed.error.message}`);
  }
  return parsed.data;
}

/**
 * Immuabilite (terminologie.md §1) : toute mutation d'une release = une NOUVELLE
 * release — meme `releaseId` interdit, `version` strictement +1 par workflow.
 */
export function assertReleaseImmutable(previous: WorkflowRelease, next: WorkflowRelease): void {
  if (next.releaseId === previous.releaseId) {
    throw new Error(`Immutable release violation: releaseId ${next.releaseId} reused — any mutation requires a new release`);
  }
  if (next.workflowId !== previous.workflowId) {
    throw new Error(`Immutable release violation: workflowId changed (${previous.workflowId} -> ${next.workflowId})`);
  }
  if (next.version !== previous.version + 1) {
    throw new Error(`Immutable release violation: version must be strictly +1 per workflow (${previous.version} -> ${next.version})`);
  }
}

/* ------------------------------------------------------------------------ */
/* US-J10-16 — Chaînage typé entre nœuds + sémantique de parcours (pur).       */
/* ------------------------------------------------------------------------ */

// `ArtifactRefSchema` / `ArtifactRef` sont définis plus haut (section US-J10-22 C1),
// avant `ReleaseSnapshotSchema` qui les référence via le champ optionnel `inputs`.

export const RELEASE_NODE_OUTPUT_STATUS_VALUES = ['completed', 'failed', 'skipped'] as const;

/**
 * Output typé produit par chaque nœud exécuté, consommé par les nœuds suivants
 * (chaînage). Persisté comme artefact `output/nodes/<nodeId>/result.json` dans le
 * RunWorkspace du run — les nœuds aval ne lisent que des `ArtifactRef` relatives
 * (hash sha256 vérifié à la lecture par le RunWorkspace).
 */
export const ReleaseNodeOutputSchema = z
  .object({
    nodeId: z.string().trim().min(1).max(160),
    kind: ReleaseSnapshotNodeKindSchema.optional(),
    status: z.enum(RELEASE_NODE_OUTPUT_STATUS_VALUES),
    /** Artefacts produits par le nœud (références relatives + hash). */
    artifacts: z.array(ArtifactRefSchema).default([]),
    /** Données structurées transmises aux nœuds aval (ex. résultat de l'agent). */
    data: z.record(z.string(), z.unknown()).default({}),
    errorClass: z.string().trim().min(1).max(80).optional(),
    message: z.string().trim().max(2000).optional(),
  })
  .strict();

export type ReleaseNodeOutput = z.infer<typeof ReleaseNodeOutputSchema>;

/** Forme minimale du graphe pour les fonctions de sémantique (nœuds + arêtes). */
export interface GraphLike {
  nodes: readonly Pick<ReleaseSnapshotNode, 'nodeId' | 'kind'>[];
  edges: readonly Pick<ReleaseSnapshotEdge, 'sourceNodeId' | 'targetNodeId'>[];
}

/**
 * Détection de boucles (US-J10-16) : DFS tricolore déterministe (nœuds visités
 * par nodeId croissant). Retourne la liste des cycles trouvés, chacun sous forme
 * de chemin de nodeId refermé sur lui-même (ex. `['a','b','a']`), triée pour
 * être déterministe. Vide = graphe acyclique (DAG).
 */
export function detectGraphCycles(graph: GraphLike): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes) adjacency.set(node.nodeId, []);
  for (const edge of graph.edges) {
    if (!adjacency.has(edge.sourceNodeId)) adjacency.set(edge.sourceNodeId, []);
    adjacency.get(edge.sourceNodeId)!.push(edge.targetNodeId);
  }
  for (const targets of adjacency.values()) targets.sort();

  const state = new Map<string, 'white' | 'gray' | 'black'>();
  for (const nodeId of adjacency.keys()) state.set(nodeId, 'white');
  const cycles: string[][] = [];
  const stack: string[] = [];

  const visit = (nodeId: string): void => {
    state.set(nodeId, 'gray');
    stack.push(nodeId);
    for (const next of adjacency.get(nodeId) ?? []) {
      const nextState = state.get(next) ?? 'white';
      if (nextState === 'gray') {
        const start = stack.indexOf(next);
        if (start >= 0) cycles.push([...stack.slice(start), next]);
      } else if (nextState === 'white') {
        visit(next);
      }
    }
    stack.pop();
    state.set(nodeId, 'black');
  };

  for (const nodeId of [...adjacency.keys()].sort()) {
    if (state.get(nodeId) === 'white') visit(nodeId);
  }
  cycles.sort((a, b) => a.join('>').localeCompare(b.join('>')));
  return cycles;
}

export interface GraphExecutionPlan {
  /** Nœuds d'entrée (kind `trigger`/`event`, sinon nœuds sans prédécesseur). */
  roots: string[];
  /** Ordre topologique aplati, déterministe (tri stable par nodeId). */
  order: string[];
  /** Niveaux topologiques successifs (fan-out = branches d'un même niveau). */
  layers: string[][];
}

export type GraphExecutionPlanResult = { kind: 'ok'; plan: GraphExecutionPlan } | { kind: 'cycle'; cycles: string[][] };

/**
 * Plan d'exécution déterministe d'un graphe de release (US-J10-16) : tri
 * topologique depuis les nœuds `trigger`/`event` (à défaut, tous les nœuds sans
 * arête entrante), en suivant les edges — Kahn par niveaux, nœuds prêts triés par
 * `nodeId` (tri stable). Retourne `kind: 'cycle'` si le graphe contient une boucle.
 */
export function planGraphExecution(graph: GraphLike): GraphExecutionPlanResult {
  const cycles = detectGraphCycles(graph);
  if (cycles.length > 0) return { kind: 'cycle', cycles };

  const nodeIds = graph.nodes.map((node) => node.nodeId);
  const kindById = new Map(graph.nodes.map((node) => [node.nodeId, node.kind ?? 'agent']));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const nodeId of nodeIds) {
    inDegree.set(nodeId, 0);
    outgoing.set(nodeId, []);
  }
  for (const edge of graph.edges) {
    if (!inDegree.has(edge.sourceNodeId) || !inDegree.has(edge.targetNodeId)) continue;
    inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1);
    outgoing.get(edge.sourceNodeId)!.push(edge.targetNodeId);
  }

  const triggerRoots = nodeIds.filter((nodeId) => kindById.get(nodeId) === 'trigger' || kindById.get(nodeId) === 'event');
  const roots = (triggerRoots.length > 0 ? triggerRoots : nodeIds.filter((nodeId) => (inDegree.get(nodeId) ?? 0) === 0)).sort();

  const layers: string[][] = [];
  const order: string[] = [];
  const remaining = new Map(inDegree);
  let frontier = roots;
  while (frontier.length > 0) {
    const sorted = [...frontier].sort();
    layers.push(sorted);
    order.push(...sorted);
    const next: string[] = [];
    for (const nodeId of sorted) {
      for (const target of outgoing.get(nodeId) ?? []) {
        const degree = (remaining.get(target) ?? 0) - 1;
        remaining.set(target, degree);
        if (degree === 0) next.push(target);
      }
    }
    frontier = next;
  }

  if (order.length !== nodeIds.length) {
    // Inatteignable après detectGraphCycles (défense en profondeur) : nœuds
    // non ordonnés = reste de boucle.
    const leftover = nodeIds.filter((nodeId) => !order.includes(nodeId)).sort();
    return { kind: 'cycle', cycles: [leftover.length > 0 ? [...leftover, leftover[0]] : []] };
  }
  return { kind: 'ok', plan: { roots, order, layers } };
}

/** Résout un chemin pointillé (`a.b.0.c`) dans un objet. */
function resolveFieldPath(source: unknown, field: string): { found: boolean; value: unknown } {
  let current: unknown = source;
  for (const segment of field.split('.')) {
    if (current === null || typeof current !== 'object') return { found: false, value: undefined };
    if (!(segment in current)) return { found: false, value: undefined };
    current = (current as Record<string, unknown>)[segment];
  }
  return { found: true, value: current };
}

function deepEquals(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

/**
 * Évalue le prédicat d'une arête conditionnelle sur l'output du nœud amont
 * (US-J10-16). Toute erreur d'évaluation vaut `false` (branche non prise),
 * jamais de throw : un prédicat mal formé ne casse pas le run.
 */
export function evaluateEdgeCondition(condition: ReleaseEdgeCondition, upstreamOutput: ReleaseNodeOutput): boolean {
  try {
    const { found, value } = resolveFieldPath(upstreamOutput, condition.field);
    switch (condition.op) {
      case 'exists':
        return found && value !== null && value !== undefined;
      case 'eq':
        return found && deepEquals(value, condition.value);
      case 'ne':
        return !found || !deepEquals(value, condition.value);
      case 'gt':
        return found && typeof value === 'number' && typeof condition.value === 'number' && value > condition.value;
      case 'gte':
        return found && typeof value === 'number' && typeof condition.value === 'number' && value >= condition.value;
      case 'lt':
        return found && typeof value === 'number' && typeof condition.value === 'number' && value < condition.value;
      case 'lte':
        return found && typeof value === 'number' && typeof condition.value === 'number' && value <= condition.value;
      case 'contains':
        if (!found) return false;
        if (typeof value === 'string') return typeof condition.value === 'string' && value.includes(condition.value);
        if (Array.isArray(value)) return value.some((item) => deepEquals(item, condition.value));
        return false;
      default:
        return false;
    }
  } catch {
    return false;
  }
}

/** Vrai si un noeud du snapshot depend d'un modele local (loopback). */
export function releaseUsesLocalModel(release: WorkflowRelease): boolean {
  return release.snapshot.nodes.some((node) => {
    if (node.llm == null) return false;
    const provider = node.llm.provider.toLowerCase();
    return LOCAL_LLM_PROVIDER_IDS.includes(provider) || (node.llm.localLLMProfileId != null && node.llm.localLLMProfileId !== '');
  });
}

/**
 * Publication autonome (ARC-1 #9) : une release dependant d'un modele local
 * (browser-loopback) ne peut JAMAIS etre activee pour des triggers autonomes,
 * et une release invalide ne peut pas etre publiee.
 */
export function assertReleasePublishableAutonomously(release: WorkflowRelease): void {
  if (release.validation.status !== 'valid') {
    throw new Error(`Release ${release.releaseId} is not valid (${release.validation.issues.join('; ')}) and cannot be deployed`);
  }
  if (releaseUsesLocalModel(release)) {
    throw new Error(
      `Release ${release.releaseId} uses a local (loopback) model: local models run in the browser only and are never published as autonomous (ARC-1 #9)`,
    );
  }
}
