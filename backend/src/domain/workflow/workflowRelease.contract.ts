import { z } from 'zod';

import { computeReleaseContentHash } from './releaseHash';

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

export const ReleaseSnapshotNodeSchema = z
  .object({
    nodeId: z.string().trim().min(1).max(160),
    prototypeId: ReleaseObjectIdSchema,
    prototypeVersion: z.string().trim().min(1).max(120),
    llm: ReleaseSnapshotLlmSchema,
    capabilities: z.array(z.string().trim().min(1).max(120)).default([]),
    tools: z.array(ReleaseSnapshotToolSchema).default([]),
    config: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

export const ReleaseSnapshotEdgeSchema = z
  .object({
    edgeId: z.string().trim().min(1).max(160),
    sourceNodeId: z.string().trim().min(1).max(160),
    targetNodeId: z.string().trim().min(1).max(160),
    edgeType: z.string().trim().min(1).max(80).default('default'),
    label: z.string().trim().max(300).optional(),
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

/** Snapshot immuable fige par la release (RAPPORT-ARC-1 §4.4). */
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
  })
  .strict();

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

/** Vrai si un noeud du snapshot depend d'un modele local (loopback). */
export function releaseUsesLocalModel(release: WorkflowRelease): boolean {
  return release.snapshot.nodes.some((node) => {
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
