import { computeReleaseContentHash } from '../../../domain/workflow/releaseHash';
import { buildWorkflowRelease, type ReleaseSnapshot } from '../../../domain/workflow/workflowRelease.contract';
import { buildWorkflowRun } from '../../../domain/workflow/workflowRun.contract';
import {
  buildWorkflowTrigger,
  isTriggerArmed,
  nextCronFire,
  type BuildWorkflowTriggerInput,
} from '../../../domain/workflow/workflowTrigger.contract';

const IDS = {
  triggerId: '64b2f0c1a2b3c4d5e6f70850',
  workflowId: '64b2f0c1a2b3c4d5e6f70800',
  deploymentId: '64b2f0c1a2b3c4d5e6f70840',
  releaseId: '64b2f0c1a2b3c4d5e6f70899',
};

function triggerInput(overrides: Partial<BuildWorkflowTriggerInput> = {}): BuildWorkflowTriggerInput {
  return {
    ...IDS,
    nodeId: 'node-trigger-1',
    triggerKey: 'cron:test',
    kind: 'cron',
    schedule: '* * * * *',
    now: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

function snapshot(): ReleaseSnapshot {
  return {
    nodes: [
      {
        nodeId: 'node-trigger-1',
        kind: 'trigger',
        triggerKey: 'cron:test',
        name: 'Toutes les minutes',
        schedule: '* * * * *',
        timezone: 'Europe/Paris',
        missedRuns: 'skip',
        enabled: true,
        capabilities: [],
        tools: [],
        config: {},
      },
    ],
    edges: [],
    capabilities: [],
    networkPolicy: { mode: 'none', webFetchAllowlist: [] },
    timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
    budgets: { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60_000 },
    secretRefs: [],
  };
}

describe('US-EZIM-G1-03 — contrat des triggers configurables', () => {
  it('armed est optionnel sans défaut et son défaut effectif est true', () => {
    const legacy = buildWorkflowTrigger(triggerInput());
    expect(legacy.armed).toBeUndefined();
    expect(isTriggerArmed(legacy)).toBe(true);
    expect(isTriggerArmed(buildWorkflowTrigger(triggerInput({ armed: true })))).toBe(true);
    expect(isTriggerArmed(buildWorkflowTrigger(triggerInput({ armed: false })))).toBe(false);
  });

  it('armed reste hors du snapshot et ne change jamais le contentHash', () => {
    const releaseSnapshot = snapshot();
    const hash = computeReleaseContentHash(releaseSnapshot);
    const before = JSON.stringify(releaseSnapshot);
    buildWorkflowTrigger(triggerInput({ armed: false }));
    buildWorkflowTrigger(triggerInput({ armed: true }));
    expect(JSON.stringify(releaseSnapshot)).toBe(before);
    expect(computeReleaseContentHash(releaseSnapshot)).toBe(hash);
    const release = buildWorkflowRelease({
      releaseId: IDS.releaseId,
      workflowId: IDS.workflowId,
      version: 1,
      authorUserId: IDS.workflowId,
      validation: { status: 'valid', issues: [] },
      snapshot: releaseSnapshot,
    });
    expect(release.contentHash).toBe(hash);
  });

  it('calcule nextRunAt dans une timezone IANA et rejette une timezone inconnue', () => {
    expect(nextCronFire('0 9 * * *', '2026-12-08T10:00:00.000Z', 'Europe/Paris')).toBe('2026-12-09T08:00:00.000Z');
    expect(nextCronFire('0 9 * * *', '2026-07-01T10:00:00.000Z', 'Europe/Paris')).toBe('2026-07-02T07:00:00.000Z');
    expect(() => buildWorkflowTrigger(triggerInput({ timezone: 'Mars/Olympus' }))).toThrow(/timezone/);
  });

  it('accepte un run manual_test autonome avec triggerKey et release figée', () => {
    const run = buildWorkflowRun({
      runId: '64b2f0c1a2b3c4d5e6f70851',
      workflowId: IDS.workflowId,
      ownerUserId: IDS.workflowId,
      origin: 'manual_test',
      mode: 'production',
      executionLocus: 'server',
      idempotencyKey: 'cron:cron:test:test:uuid',
      triggerKey: 'cron:test',
      releaseId: IDS.releaseId,
      budget: snapshot().budgets,
      now: '2026-12-08T10:00:00.000Z',
    });
    expect(run.origin).toBe('manual_test');
    expect(run.releaseId).toBe(IDS.releaseId);
    expect(() =>
      buildWorkflowRun({
        runId: '64b2f0c1a2b3c4d5e6f70852',
        workflowId: IDS.workflowId,
        ownerUserId: IDS.workflowId,
        origin: 'manual_test',
        mode: 'production',
        executionLocus: 'server',
        idempotencyKey: 'manual-test-without-trigger',
        releaseId: IDS.releaseId,
        budget: snapshot().budgets,
      }),
    ).toThrow(/triggerKey/);
  });
});
