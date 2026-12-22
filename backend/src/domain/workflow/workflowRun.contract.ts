import { z } from 'zod';

import type { AgentHumanInput } from '../agentTurn/agentTurnStateMachine';

import { ReleaseBudgetSchema, ReleaseObjectIdSchema, type ReleaseBudget } from './workflowRelease.contract';
import { sha256Hex } from './releaseHash';

/**
 * Contrat domaine pur (US-J10-01, Phase 1) : `WorkflowRun` + `WorkflowRunEvent`
 * (terminologie.md §1, RAPPORT-ARC-1 §4.3/§4.5/§8/§9).
 *
 * Regles encodees ici :
 * - run autonome = toujours une release (`releaseId`), jamais le brouillon ;
 *   run interactif/test = brouillon (`draftRevision`) ; `triggerKey` obligatoire
 *   pour cron/webhook/event ;
 * - creation atomique idempotente : `idempotencyKey` (unique par workflow,
 *   index Mongo unique cote persistance) — `resolveRunCreation` rejoue le run
 *   existant au lieu d'en creer un second ;
 * - un retry = un NOUVEAU `runId` ; un run terminal n'est jamais remis en
 *   `queued` (transitions figees + `buildWorkflowRunRetry`) ;
 * - `executionLocus: 'server' | 'browser-loopback'` : les modeles locaux ne
 *   tournent qu'en browser-loopback, JAMAIS en autonome (ARC-1 #9) — un run
 *   avec `releaseId` (autonome) exige `executionLocus: 'server'` ;
 * - budget fige porte par le run, controle avant lancement/tour LLM/tool call
 *   (`checkRunBudget`, RAPPORT-ARC-1 §8) ;
 * - evenements `WorkflowRunEvent` a `seq` strictement monotone par run (§9) ;
 * - `worker_lost` RESTE terminal (choix de design, insight-02 §4 / ARC-1 #13) : la
 *   reprise ne se fait PAS en rouvrant le run mais par REPLAY de la trace `seq` dans
 *   un nouveau run (retry), avec effets idempotents — `planReplayFromTrace`.
 *
 * Package pur : uniquement `zod` + contrats domaine locaux.
 */

export const WORKFLOW_RUN_STATUS_VALUES = [
  'queued',
  'running',
  'waiting_human',
  'blocked',
  'completed',
  'failed',
  'cancelled',
  'timed_out',
  'worker_lost',
  'quarantined',
] as const;

export const WORKFLOW_RUN_TERMINAL_STATUS_VALUES = ['completed', 'failed', 'cancelled', 'timed_out', 'worker_lost', 'quarantined'] as const;

export const WORKFLOW_RUN_ORIGIN_VALUES = [
  'manual',
  'interactive_test',
  'manual_test',
  'cron',
  'webhook',
  'event',
  'agent_delegation',
] as const;

export const WORKFLOW_RUN_MODE_VALUES = ['production', 'interactive'] as const;

export const EXECUTION_LOCUS_VALUES = ['server', 'browser-loopback'] as const;

/** Origines qui exigent un `triggerKey` (RAPPORT-ARC-1 §4.5). */
export const TRIGGER_KEY_REQUIRED_ORIGINS: readonly WorkflowRunOrigin[] = ['manual_test', 'cron', 'webhook', 'event'];

export const WorkflowRunStatusSchema = z.enum(WORKFLOW_RUN_STATUS_VALUES);
export const WorkflowRunOriginSchema = z.enum(WORKFLOW_RUN_ORIGIN_VALUES);
export const WorkflowRunModeSchema = z.enum(WORKFLOW_RUN_MODE_VALUES);
export const ExecutionLocusSchema = z.enum(EXECUTION_LOCUS_VALUES);

export type WorkflowRunStatus = z.infer<typeof WorkflowRunStatusSchema>;
export type WorkflowRunOrigin = z.infer<typeof WorkflowRunOriginSchema>;
export type WorkflowRunMode = z.infer<typeof WorkflowRunModeSchema>;
export type ExecutionLocus = z.infer<typeof ExecutionLocusSchema>;

export const RunBudgetSchema = ReleaseBudgetSchema;
export type RunBudget = ReleaseBudget;

export const WorkflowRunSchema = z
  .object({
    runId: ReleaseObjectIdSchema,
    workflowId: ReleaseObjectIdSchema,
    ownerUserId: ReleaseObjectIdSchema,
    // Runs autonomes : releaseId renseigne, draftRevision null. Tests interactifs : l'inverse.
    releaseId: ReleaseObjectIdSchema.nullable(),
    draftRevision: z.string().trim().min(1).max(120).nullable(),
    // US-J10-21 (C4) : snapshot de brouillon FIGÉ à la création du run (même
    // constructeur/hash que les releases) + son hash sha256 — le run s'exécute
    // UNIQUEMENT depuis ce snapshot. Additif, optionnel, SANS défaut zod.
    draftSnapshot: z.unknown().optional(),
    draftSnapshotHash: z.string().trim().min(64).max(64).optional(),
    origin: WorkflowRunOriginSchema,
    triggerKey: z.string().trim().min(1).max(300).nullable(),
    idempotencyKey: z.string().trim().min(1).max(300),
    mode: WorkflowRunModeSchema,
    executionLocus: ExecutionLocusSchema,
    status: WorkflowRunStatusSchema,
    budget: RunBudgetSchema,
    // Dernier seq d'evenement emis pour ce run (0 = aucun evenement).
    seq: z.number().int().min(0),
    queuedAt: z.string().datetime(),
    startedAt: z.string().datetime().optional(),
    finishedAt: z.string().datetime().optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict()
  .superRefine((run, ctx) => {
    if (TRIGGER_KEY_REQUIRED_ORIGINS.includes(run.origin) && run.triggerKey === null) {
      ctx.addIssue({ code: 'custom', path: ['triggerKey'], message: `triggerKey is required for origin '${run.origin}'` });
    }
    // US-J10-14 : les origines autonomes ne tournent jamais en interactif.
    if (TRIGGER_KEY_REQUIRED_ORIGINS.includes(run.origin) && run.mode !== 'production') {
      ctx.addIssue({ code: 'custom', path: ['mode'], message: `origin '${run.origin}' is autonomous and requires mode 'production'` });
    }
    if (run.mode === 'production' && run.releaseId === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['releaseId'],
        message: "mode 'production' (autonomous) requires a releaseId, never the draft",
      });
    }
    if (run.mode === 'interactive' && run.draftRevision === null) {
      ctx.addIssue({ code: 'custom', path: ['draftRevision'], message: "mode 'interactive' requires a draftRevision" });
    }
    // ARC-1 #9 : un run autonome (releaseId) s'execute toujours cote serveur ;
    // browser-loopback = modeles locaux = navigateur uniquement, jamais publie en autonome.
    if (run.releaseId !== null && run.executionLocus !== 'server') {
      ctx.addIssue({ code: 'custom', path: ['executionLocus'], message: 'autonomous run (releaseId) must use executionLocus server' });
    }
    if (['completed', 'failed', 'cancelled', 'timed_out'].includes(run.status) && run.finishedAt === undefined) {
      ctx.addIssue({ code: 'custom', path: ['finishedAt'], message: `terminal status '${run.status}' requires finishedAt` });
    }
  });

export type WorkflowRun = z.infer<typeof WorkflowRunSchema>;

/** Machine a etats d'un run (RAPPORT-ARC-1 §4.3) : terminaux sans aucune sortie. */
export const WORKFLOW_RUN_ALLOWED_TRANSITIONS: Readonly<Record<WorkflowRunStatus, readonly WorkflowRunStatus[]>> = {
  queued: ['running', 'cancelled', 'failed', 'timed_out'],
  running: ['waiting_human', 'blocked', 'completed', 'failed', 'cancelled', 'timed_out', 'worker_lost', 'quarantined'],
  waiting_human: ['running', 'blocked', 'cancelled', 'timed_out'],
  blocked: ['running', 'cancelled', 'failed', 'timed_out'],
  completed: [],
  failed: [],
  cancelled: [],
  timed_out: [],
  worker_lost: [],
  quarantined: [],
};

export function isWorkflowRunTerminalStatus(status: WorkflowRunStatus): boolean {
  return (WORKFLOW_RUN_TERMINAL_STATUS_VALUES as readonly string[]).includes(status);
}

export function canTransitionWorkflowRun(current: WorkflowRunStatus, next: WorkflowRunStatus): boolean {
  return WORKFLOW_RUN_ALLOWED_TRANSITIONS[current].includes(next);
}

export function assertWorkflowRunTransition(current: WorkflowRunStatus, next: WorkflowRunStatus, runId: string): void {
  if (!canTransitionWorkflowRun(current, next)) {
    throw new Error(`Invalid WorkflowRun transition for ${runId}: ${current} -> ${next}`);
  }
}

export interface BuildWorkflowRunInput {
  runId: string;
  workflowId: string;
  ownerUserId: string;
  origin: WorkflowRunOrigin;
  mode: WorkflowRunMode;
  executionLocus: ExecutionLocus;
  idempotencyKey: string;
  budget: RunBudget;
  releaseId?: string | null;
  draftRevision?: string | null;
  triggerKey?: string | null;
  draftSnapshot?: unknown;
  draftSnapshotHash?: string;
  now?: string | Date;
}

/** Construit un run neuf (status `queued`, seq 0) et le valide par le schema. */
export function buildWorkflowRun(input: BuildWorkflowRunInput): WorkflowRun {
  const now = input.now instanceof Date ? input.now.toISOString() : (input.now ?? new Date().toISOString());
  const run = {
    runId: input.runId,
    workflowId: input.workflowId,
    ownerUserId: input.ownerUserId,
    releaseId: input.releaseId ?? null,
    draftRevision: input.draftRevision ?? null,
    ...(input.draftSnapshot !== undefined ? { draftSnapshot: input.draftSnapshot } : {}),
    ...(input.draftSnapshotHash !== undefined ? { draftSnapshotHash: input.draftSnapshotHash } : {}),
    origin: input.origin,
    triggerKey: input.triggerKey ?? null,
    idempotencyKey: input.idempotencyKey,
    mode: input.mode,
    executionLocus: input.executionLocus,
    status: 'queued' as const,
    budget: input.budget,
    seq: 0,
    queuedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  const parsed = WorkflowRunSchema.safeParse(run);
  if (!parsed.success) {
    throw new Error(`Invalid WorkflowRun: ${parsed.error.message}`);
  }
  return parsed.data;
}

export type RunCreationResolution = { kind: 'replayed'; run: WorkflowRun } | { kind: 'created'; run: WorkflowRun };

/**
 * Creation atomique idempotente d'un run (RAPPORT-ARC-1 §4.5/§7.1) : si un run
 * existe deja avec la meme `idempotencyKey` pour ce workflow, il est rejoue
 * tel quel (jamais de second run) ; sinon un nouveau run est construit.
 * Cote persistance : index unique (workflowId, idempotencyKey) + insertion
 * atomique.
 */
export function resolveRunCreation(existing: WorkflowRun | null, request: BuildWorkflowRunInput): RunCreationResolution {
  if (existing !== null && existing.workflowId === request.workflowId && existing.idempotencyKey === request.idempotencyKey) {
    return { kind: 'replayed', run: existing };
  }
  return { kind: 'created', run: buildWorkflowRun(request) };
}

/**
 * Un retry cree un NOUVEAU run (`runId`, `idempotencyKey` neufs, status
 * `queued`, seq remis a 0) a partir d'un run TERMINAL — un run terminal n'est
 * jamais remis en `queued`.
 */
export function buildWorkflowRunRetry(
  terminalRun: WorkflowRun,
  input: { runId: string; idempotencyKey: string; now?: string | Date },
): WorkflowRun {
  if (!isWorkflowRunTerminalStatus(terminalRun.status)) {
    throw new Error(`Retry requires a terminal run, got '${terminalRun.status}' (${terminalRun.runId})`);
  }
  return buildWorkflowRun({
    runId: input.runId,
    workflowId: terminalRun.workflowId,
    ownerUserId: terminalRun.ownerUserId,
    origin: terminalRun.origin,
    mode: terminalRun.mode,
    executionLocus: terminalRun.executionLocus,
    idempotencyKey: input.idempotencyKey,
    budget: terminalRun.budget,
    releaseId: terminalRun.releaseId,
    draftRevision: terminalRun.draftRevision,
    triggerKey: terminalRun.triggerKey,
    // US-J10-21 (C4) : le retry rejoue le MÊME snapshot figé.
    ...(terminalRun.draftSnapshot !== undefined ? { draftSnapshot: terminalRun.draftSnapshot } : {}),
    ...(terminalRun.draftSnapshotHash !== undefined ? { draftSnapshotHash: terminalRun.draftSnapshotHash } : {}),
    now: input.now,
  });
}

/** Compteurs d'usage d'un run pour le controle de budget (RAPPORT-ARC-1 §8). */
export interface WorkflowRunBudgetUsage {
  steps?: number;
  llmTurns?: number;
  toolCalls?: number;
  wallTimeMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
}

/**
 * Controle le budget AVANT lancement / tour LLM / tool call / chunk d'usage :
 * renvoie les limites depassees (vide = OK). Si le pricing est inconnu,
 * `maxCostUsdPerRun` est absent et aucun cout n'est exige.
 */
export function checkRunBudget(budget: RunBudget, usage: WorkflowRunBudgetUsage): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  if (usage.steps !== undefined && usage.steps > budget.maxStepsPerRun)
    violations.push(`maxStepsPerRun exceeded (${usage.steps} > ${budget.maxStepsPerRun})`);
  if (usage.llmTurns !== undefined && usage.llmTurns > budget.maxLlmTurnsPerRun) violations.push(`maxLlmTurnsPerRun exceeded`);
  if (usage.toolCalls !== undefined && usage.toolCalls > budget.maxToolCallsPerRun) violations.push(`maxToolCallsPerRun exceeded`);
  if (usage.wallTimeMs !== undefined && usage.wallTimeMs > budget.maxWallTimeMs) violations.push(`maxWallTimeMs exceeded`);
  if (usage.tokensIn !== undefined && budget.maxTokensIn !== undefined && usage.tokensIn > budget.maxTokensIn)
    violations.push(`maxTokensIn exceeded`);
  if (usage.tokensOut !== undefined && budget.maxTokensOut !== undefined && usage.tokensOut > budget.maxTokensOut)
    violations.push(`maxTokensOut exceeded`);
  if (usage.costUsd !== undefined && budget.maxCostUsdPerRun !== undefined && usage.costUsd > budget.maxCostUsdPerRun)
    violations.push(`maxCostUsdPerRun exceeded`);
  return { ok: violations.length === 0, violations };
}

export const WORKFLOW_RUN_EVENT_TYPE_VALUES = [
  'run:queued',
  'run:started',
  'run:progressed',
  'run:waiting_human',
  'run:blocked',
  'run:human_input',
  'run:completed',
  'run:failed',
  'run:cancelled',
  'run:timed_out',
  'run:worker_lost',
  'run:quarantined',
  'step:started',
  'step:completed',
  'step:failed',
  'tool:called',
  'tool:completed',
  'llm:turn',
] as const;

export const WorkflowRunEventTypeSchema = z.enum(WORKFLOW_RUN_EVENT_TYPE_VALUES);
export type WorkflowRunEventType = z.infer<typeof WorkflowRunEventTypeSchema>;

/**
 * Allowlist explicite des clés métriques autorisées dans les payloads (US-J10-14) :
 * `tokensIn`/`tokensOut`/`costUsd` sont des métriques LÉGITIMES (l'ancienne blacklist
 * de clés en sous-chaîne les rejetait à tort). Les payloads sont désormais typés par
 * type d'événement (union discriminée) — voir `WorkflowRunEventSchema`.
 */
export const RUN_EVENT_METRIC_KEYS = [
  'tokensIn',
  'tokensOut',
  'costUsd',
  'durationMs',
  'wallTimeMs',
  'progress',
  'steps',
  'llmTurns',
  'toolCalls',
] as const;

/**
 * Patterns de secrets scannés dans les VALEURS string des payloads (US-J10-14) :
 * l'ancienne blacklist ne scannait que les clés — `Bearer sk-…` dans un `message`
 * passait. Rejet « sensitive data » uniquement sur vrai positif.
 */
export const RUN_EVENT_SENSITIVE_VALUE_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
];

const HIGH_ENTROPY_MIN_LENGTH = 32;
const HIGH_ENTROPY_MIN_BITS_PER_CHAR = 4.5;

function shannonEntropyBitsPerChar(value: string): number {
  const frequencies = new Map<string, number>();
  for (const char of value) frequencies.set(char, (frequencies.get(char) ?? 0) + 1);
  let entropy = 0;
  for (const count of frequencies.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/** Haute entropie conservative : long, classes mixtes (minuscule+majuscule+chiffre), entropie ≥ 4.5 bits/car. */
export function looksLikeHighEntropySecret(value: string): boolean {
  if (value.length < HIGH_ENTROPY_MIN_LENGTH) return false;
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value)) return false;
  return shannonEntropyBitsPerChar(value) >= HIGH_ENTROPY_MIN_BITS_PER_CHAR;
}

/** Scan récursif des VALEURS string d'un payload (tableaux et objets inclus). */
export function containsSensitiveRunEventValue(value: unknown): boolean {
  if (typeof value === 'string') {
    return RUN_EVENT_SENSITIVE_VALUE_PATTERNS.some((pattern) => pattern.test(value)) || looksLikeHighEntropySecret(value);
  }
  if (Array.isArray(value)) return value.some((item) => containsSensitiveRunEventValue(item));
  if (value !== null && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some((nested) => containsSensitiveRunEventValue(nested));
  }
  return false;
}

const RUN_EVENT_SYSTEM_MESSAGE_MAX_LENGTH = 2000;

/**
 * US-J10-29 (insight-39 anomalies) : assainit un MESSAGE SYSTÈME runtime avant
 * persistence dans un event de run. Garantit qu'il passera le scan « sensitive data »
 * des DEUX niveaux (zod du contrat + validateur Mongoose) sans jamais rejeter la
 * transition du run :
 *   1. rédaction des VRAIS patterns secrets (`RUN_EVENT_SENSITIVE_VALUE_PATTERNS`) sur la
 *      chaîne COMPLÈTE — un secret ne doit jamais être persisté, même tronqué en partie ;
 *   2. troncature à 2000 caractères (borne du contrat `runEventMessageField`) ;
 *   3. si l'heuristique haute entropie déclenche encore un FAUX POSITIF (stack trace
 *      longue, JSON provider), le message est MASQUÉ avec une empreinte sha256
 *      (traçabilité : le worker log le hash de l'original) — l'original n'est jamais
 *      persisté. Le placeholder ne contient pas de majuscule → ne peut pas ré-trigger
 *      l'heuristique.
 * Fonction PURE (package domaine) : logs/hash complet fait par l'appelant.
 */
export function sanitizeRuntimeSystemMessage(value: unknown): { message: string; masked: boolean } {
  const raw = typeof value === 'string' ? value : String(value ?? '');
  let message = raw;
  for (const pattern of RUN_EVENT_SENSITIVE_VALUE_PATTERNS) {
    const globalPattern = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    message = message.replace(globalPattern, '[redacted]');
  }
  message = message.slice(0, RUN_EVENT_SYSTEM_MESSAGE_MAX_LENGTH);
  if (message.trim().length === 0) {
    return { message: 'erreur runtime sans message', masked: false };
  }
  if (looksLikeHighEntropySecret(message)) {
    return { message: `[message runtime masqué — haute entropie — sha256:${sha256Hex(raw).slice(0, 12)}]`, masked: true };
  }
  return { message, masked: false };
}

const runEventMessageField = z.string().trim().min(1).max(2000).optional();

/**
 * US-J10-29 (insight-39) : valeurs de l'enum contrat des classes d'erreur d'event,
 * exportées pour le mapping UNIQUE turn error -> event du worker (GenericWorkflowWorker)
 * — `errorClass` est TOUJOURS dans cet enum à la persistence (step:failed comme run:failed).
 * Valeurs identiques à `WORKFLOW_QUEUE_JOB_ERROR_CLASS_VALUES` (queue job).
 */
export const RUN_EVENT_ERROR_CLASS_VALUES = ['protocol', 'budget', 'timeout', 'worker_lost', 'security', 'unknown'] as const;
export type RunEventErrorClass = (typeof RUN_EVENT_ERROR_CLASS_VALUES)[number];
export const runEventErrorClassSchema = z.enum(RUN_EVENT_ERROR_CLASS_VALUES).optional();

const RunLifecycleEventPayloadSchema = z
  .object({
    message: runEventMessageField,
    reason: runEventMessageField,
    errorClass: runEventErrorClassSchema,
    progress: z.number().min(0).max(1).optional(),
    stage: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

/**
 * US-J10-10 : schéma Zod du contrat domaine `AgentHumanInput` (US-J10-13,
 * `domain/agentTurn/agentTurnStateMachine.ts`) — la route human-input valide
 * UNIQUEMENT via ce schéma (contrat unique, additif). `toolCallId` : ObjectId
 * 24-hex OU UUID v4-like. `input` (texte libre humain) borné à 4000 caractères.
 */
export const AGENT_HUMAN_TOOL_CALL_ID_RE = /^([a-f\d]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

// US-EZIM-G2-03 : stepId — caractères sûrs uniquement (alphanumériques, tirets,
// underscores, points, deux-points) pour éviter toute injection NoSQL dans les
// requêtes Mongo (CodeQL : database query built from user-controlled sources).
export const AGENT_HUMAN_STEP_ID_RE = /^[a-zA-Z0-9_.:-]{1,160}$/;

export const AgentHumanInputSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    toolCallId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(AGENT_HUMAN_TOOL_CALL_ID_RE, 'toolCallId doit être un ObjectId 24-hex ou un UUID')
      .optional(),
    // US-EZIM-G2-03 : stepId additif (optionnel, sans default zod) pour tracer la
    // décision sur la bonne étape `run:waiting_human`. Si fourni, doit correspondre
    // à une attente en cours (409 sinon — vérifié dans la route).
    stepId: z.string().trim().min(1).max(160).regex(AGENT_HUMAN_STEP_ID_RE, 'stepId contient des caractères invalides').optional(),
    input: z.string().max(4000, 'input trop long (max 4000 caractères)').optional(),
  })
  .strict();

export type AgentHumanInputParsed = z.infer<typeof AgentHumanInputSchema>;

/** Valide un `AgentHumanInput` du domaine ; lève sinon (contrat unique US-J10-10). */
export function parseAgentHumanInput(value: unknown): AgentHumanInput {
  return AgentHumanInputSchema.parse(value) as AgentHumanInput;
}

/**
 * US-J10-10 : payload whitelisté de l'event `run:human_input` — JAMAIS le
 * texte libre `input` (peut contenir un secret ; le scan sensitive-data
 * s'applique de toute façon, fail-closed). Seuls `decision` + `toolCallId`
 * sont persistés ; le texte libre part uniquement dans le payload du job
 * re-dispatché au worker (serveur uniquement, jamais exposé au front).
 */
const HumanInputEventPayloadSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    toolCallId: z.string().trim().min(1).max(64).optional(),
    message: runEventMessageField,
  })
  .strict();

const StepEventPayloadSchema = z
  .object({
    message: runEventMessageField,
    errorClass: runEventErrorClassSchema,
    progress: z.number().min(0).max(1).optional(),
    durationMs: z.number().int().min(0).optional(),
  })
  .strict();

const ToolEventPayloadSchema = z
  .object({
    toolName: z.string().trim().min(1).max(200).optional(),
    message: runEventMessageField,
    errorClass: runEventErrorClassSchema,
    durationMs: z.number().int().min(0).optional(),
  })
  .strict();

/** Payload `llm:turn` : les clés métriques y sont explicitement allowlistées. */
const LlmTurnEventPayloadSchema = z
  .object({
    provider: z.string().trim().min(1).max(120).optional(),
    model: z.string().trim().min(1).max(200).optional(),
    message: runEventMessageField,
    tokensIn: z.number().int().min(0).optional(),
    tokensOut: z.number().int().min(0).optional(),
    costUsd: z.number().min(0).optional(),
    durationMs: z.number().int().min(0).optional(),
  })
  .strict();

function buildRunEventVariant<T extends WorkflowRunEventType, P extends z.ZodTypeAny>(type: T, payload: P) {
  return z
    .object({
      eventId: z.string().trim().min(1).max(120),
      runId: ReleaseObjectIdSchema,
      workflowId: ReleaseObjectIdSchema,
      seq: z.number().int().min(1),
      type: z.literal(type),
      stepId: z.string().trim().min(1).max(160).regex(AGENT_HUMAN_STEP_ID_RE, 'stepId contient des caractères invalides').optional(),
      nodeId: z.string().trim().min(1).max(160).optional(),
      occurredAt: z.string().datetime(),
      payload,
    })
    .strict();
}

const RUN_EVENT_VARIANTS = [
  buildRunEventVariant('run:queued', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:started', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:progressed', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:waiting_human', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:blocked', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:human_input', HumanInputEventPayloadSchema),
  buildRunEventVariant('run:completed', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:failed', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:cancelled', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:timed_out', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:worker_lost', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('run:quarantined', RunLifecycleEventPayloadSchema),
  buildRunEventVariant('step:started', StepEventPayloadSchema),
  buildRunEventVariant('step:completed', StepEventPayloadSchema),
  buildRunEventVariant('step:failed', StepEventPayloadSchema),
  buildRunEventVariant('tool:called', ToolEventPayloadSchema),
  buildRunEventVariant('tool:completed', ToolEventPayloadSchema),
  buildRunEventVariant('llm:turn', LlmTurnEventPayloadSchema),
] as const;

/**
 * Evenement de run ordonne et rejouable (RAPPORT-ARC-1 §9) : `seq` monotone par run.
 * US-J10-14 : payload TYPÉ par type d'événement (union discriminée sur `type`,
 * schémas stricts avec allowlist des clés métriques) + scan des VALEURS string
 * (patterns secrets + haute entropie) — rejet « sensitive data » sur vrai positif.
 */
export const WorkflowRunEventSchema = z.discriminatedUnion('type', RUN_EVENT_VARIANTS).superRefine((event, ctx) => {
  if (containsSensitiveRunEventValue(event.payload)) {
    ctx.addIssue({ code: 'custom', path: ['payload'], message: 'run event payload contains sensitive data' });
  }
});

export type WorkflowRunEvent = z.infer<typeof WorkflowRunEventSchema>;

/** Prochain `seq` d'un run : strictement superieur au dernier emis. */
export function nextRunEventSeq(run: Pick<WorkflowRun, 'seq'>): number {
  return run.seq + 1;
}

/** Verifie qu'une suite d'evenements est strictement monotone depuis seq = 1. */
export function assertMonotoneRunEventSeq(events: readonly Pick<WorkflowRunEvent, 'seq'>[]): void {
  events.forEach((event, index) => {
    if (event.seq !== index + 1) {
      throw new Error(`Non-monotone run event seq: expected ${index + 1}, got ${event.seq}`);
    }
  });
}

export function buildWorkflowRunEvent(
  run: Pick<WorkflowRun, 'runId' | 'workflowId' | 'seq'>,
  input: {
    type: WorkflowRunEventType;
    payload?: Record<string, unknown>;
    stepId?: string;
    nodeId?: string;
    eventId?: string;
    occurredAt?: string | Date;
  },
): WorkflowRunEvent {
  const event = {
    eventId: input.eventId ?? `evt-${run.runId}-${run.seq + 1}`,
    runId: run.runId,
    workflowId: run.workflowId,
    seq: nextRunEventSeq(run),
    type: input.type,
    stepId: input.stepId,
    nodeId: input.nodeId,
    occurredAt: input.occurredAt instanceof Date ? input.occurredAt.toISOString() : (input.occurredAt ?? new Date().toISOString()),
    payload: input.payload ?? {},
  };
  const parsed = WorkflowRunEventSchema.safeParse(event);
  if (!parsed.success) {
    throw new Error(`Invalid WorkflowRunEvent: ${parsed.error.message}`);
  }
  return parsed.data;
}

/**
 * Clé d'idempotence d'un effet de run (US-J10-14, ARC-1 #13) : dérivée du run, du
 * `seq` de l'événement et de la clé d'effet — rejouer la trace ne réexécute pas un
 * effet dont la clé est déjà persistée.
 */
export function runEffectIdempotencyKey(runId: string, seq: number, effectKey: string): string {
  return `${runId}#${seq}#${effectKey}`;
}

export interface RunReplayEffectPlan {
  seq: number;
  type: WorkflowRunEventType;
  effectKey: string;
  idempotencyKey: string;
}

/**
 * Replay d'un run depuis sa trace `seq` (US-J10-14) : `worker_lost` reste terminal,
 * la reprise passe par un retry (nouveau run) qui rejoue la trace — seuls les effets
 * dont la clé d'idempotence N'EST PAS déjà persistée sont (re)exécutés ; les autres
 * sont sautés (jamais de duplication d'effet externe après replay).
 */
export function planReplayFromTrace(input: {
  runId: string;
  trace: readonly Pick<WorkflowRunEvent, 'seq' | 'type'>[];
  persistedIdempotencyKeys?: readonly string[];
  effectKeysForEvent?: (event: Pick<WorkflowRunEvent, 'seq' | 'type'>) => readonly string[];
}): { execute: RunReplayEffectPlan[]; skipped: RunReplayEffectPlan[] } {
  const persisted = new Set(input.persistedIdempotencyKeys ?? []);
  const execute: RunReplayEffectPlan[] = [];
  const skipped: RunReplayEffectPlan[] = [];
  const sorted = [...input.trace].sort((a, b) => a.seq - b.seq);
  for (const event of sorted) {
    const effectKeys = input.effectKeysForEvent ? input.effectKeysForEvent(event) : [event.type];
    for (const effectKey of effectKeys) {
      const plan: RunReplayEffectPlan = {
        seq: event.seq,
        type: event.type,
        effectKey,
        idempotencyKey: runEffectIdempotencyKey(input.runId, event.seq, effectKey),
      };
      if (persisted.has(plan.idempotencyKey)) {
        skipped.push(plan);
      } else {
        execute.push(plan);
      }
    }
  }
  return { execute, skipped };
}
