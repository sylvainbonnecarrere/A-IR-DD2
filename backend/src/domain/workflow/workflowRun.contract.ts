import { z } from 'zod';

import { ReleaseBudgetSchema, ReleaseObjectIdSchema, type ReleaseBudget } from './workflowRelease.contract';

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
 * - evenements `WorkflowRunEvent` a `seq` strictement monotone par run (§9).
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

export const WORKFLOW_RUN_ORIGIN_VALUES = ['manual', 'interactive_test', 'cron', 'webhook', 'event', 'agent_delegation'] as const;

export const WORKFLOW_RUN_MODE_VALUES = ['production', 'interactive'] as const;

export const EXECUTION_LOCUS_VALUES = ['server', 'browser-loopback'] as const;

/** Origines qui exigent un `triggerKey` (RAPPORT-ARC-1 §4.5). */
export const TRIGGER_KEY_REQUIRED_ORIGINS: readonly WorkflowRunOrigin[] = ['cron', 'webhook', 'event'];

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

const RUN_EVENT_SENSITIVE_KEYS = [
  'secret',
  'token',
  'password',
  'authorization',
  'apikey',
  'api_key',
  'cookie',
  'jwt',
  'credential',
  'privatekey',
];

function containsSensitiveRunEventData(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => containsSensitiveRunEventData(item));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(([key, nested]) => {
      const lowered = key.toLowerCase();
      return RUN_EVENT_SENSITIVE_KEYS.some((sensitive) => lowered.includes(sensitive)) || containsSensitiveRunEventData(nested);
    });
  }
  return false;
}

/** Evenement de run ordonne et rejouable (RAPPORT-ARC-1 §9) : `seq` monotone par run. */
export const WorkflowRunEventSchema = z
  .object({
    eventId: z.string().trim().min(1).max(120),
    runId: ReleaseObjectIdSchema,
    workflowId: ReleaseObjectIdSchema,
    seq: z.number().int().min(1),
    type: WorkflowRunEventTypeSchema,
    stepId: z.string().trim().min(1).max(160).optional(),
    nodeId: z.string().trim().min(1).max(160).optional(),
    occurredAt: z.string().datetime(),
    payload: z.record(z.string(), z.unknown()).refine((value) => !containsSensitiveRunEventData(value), {
      message: 'run event payload contains sensitive data',
    }),
  })
  .strict();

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
