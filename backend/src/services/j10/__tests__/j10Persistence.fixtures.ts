import { buildWorkflowRelease, type ReleaseSnapshot, type WorkflowRelease } from '../../../domain/workflow/workflowRelease.contract';
import { buildWorkflowRun, buildWorkflowRunEvent, type RunBudget, type WorkflowRun } from '../../../domain/workflow/workflowRun.contract';
import { buildDeployment } from '../../../domain/workflow/workflowDeployment.contract';

export const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
export const OWNER_ID = '64b2f0c1a2b3c4d5e6f70700';
export const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70810';
export const RUN_ID = '64b2f0c1a2b3c4d5e6f70830';
export const DEPLOYMENT_ID = '64b2f0c1a2b3c4d5e6f70840';

export const BUDGET: RunBudget = {
  maxStepsPerRun: 10,
  maxLlmTurnsPerRun: 5,
  maxToolCallsPerRun: 5,
  maxWallTimeMs: 60_000,
  maxCostUsdPerRun: 2,
};

export const GOLDEN_SNAPSHOT: ReleaseSnapshot = {
  nodes: [
    {
      nodeId: 'node-1',
      kind: 'agent',
      prototypeId: '64b2f0c1a2b3c4d5e6f70888',
      prototypeVersion: 'v1',
      llm: { provider: 'openai', model: 'gpt-5' },
      capabilities: ['web_search'],
      tools: [{ toolId: '64b2f0c1a2b3c4d5e6f70899', versionTag: 'v2', contentHash: 'b'.repeat(64) }],
      config: { temperature: 0.2 },
    },
    {
      nodeId: 'node-2',
      kind: 'trigger',
      triggerKey: 'cron:daily-report',
      schedule: '0 8 * * *',
      webhookSecretRef: 'vault://credentials/webhook-main',
      capabilities: [],
      tools: [],
      config: {},
    },
  ],
  edges: [{ edgeId: 'edge-1', sourceNodeId: 'node-1', targetNodeId: 'node-2', edgeType: 'default' }],
  capabilities: ['web_search'],
  networkPolicy: { mode: 'restricted', webFetchAllowlist: ['https://example.com'] },
  timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
  budgets: BUDGET,
  secretRefs: ['vault://credentials/openai-main'],
};

export function goldenRelease(overrides: Partial<Parameters<typeof buildWorkflowRelease>[0]> = {}): WorkflowRelease {
  return buildWorkflowRelease({
    releaseId: RELEASE_ID,
    workflowId: WORKFLOW_ID,
    version: 1,
    authorUserId: OWNER_ID,
    validation: { status: 'valid', issues: [] },
    snapshot: GOLDEN_SNAPSHOT,
    createdAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  });
}

export function goldenRun(overrides: Partial<Parameters<typeof buildWorkflowRun>[0]> = {}): WorkflowRun {
  return buildWorkflowRun({
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: OWNER_ID,
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey: 'cron:schedule-1:2026-12-08T10:00:00.000Z',
    triggerKey: 'schedule-1@2026-12-08T10:00:00.000Z',
    releaseId: RELEASE_ID,
    budget: BUDGET,
    now: '2026-12-08T10:00:00.000Z',
    ...overrides,
  });
}

export function goldenDeployment() {
  return buildDeployment({
    deploymentId: DEPLOYMENT_ID,
    workflowId: WORKFLOW_ID,
    status: 'not_configured',
    updatedAt: '2026-12-08T10:00:00.000Z',
  });
}

/**
 * Helper de test — construit un event de run via le builder du contrat
 * (remplit eventId/workflowId/occurredAt requis, valide via zod).
 * À persister avec `WorkflowRunEvent.fromContract(event).save()`.
 *
 * Règle (insight-37) : ne JAMAIS appeler `WorkflowRunEvent.create()` direct
 * dans les tests — toujours passer par ce builder.
 */
export function buildRunEventForTest(
  run: { runId: string; workflowId: string; seq: number },
  input: {
    type: Parameters<typeof buildWorkflowRunEvent>[1]['type'];
    stepId?: string;
    nodeId?: string;
    payload?: Record<string, unknown>;
  },
) {
  return buildWorkflowRunEvent(run, input);
}
