import {
  assertMonotoneRunEventSeq,
  assertWorkflowRunTransition,
  buildWorkflowRun,
  buildWorkflowRunEvent,
  buildWorkflowRunRetry,
  canTransitionWorkflowRun,
  checkRunBudget,
  containsSensitiveRunEventValue,
  isWorkflowRunTerminalStatus,
  nextRunEventSeq,
  planReplayFromTrace,
  resolveRunCreation,
  runEffectIdempotencyKey,
  WorkflowRunEventSchema,
  WorkflowRunSchema,
  type RunBudget,
  type WorkflowRun,
  type WorkflowRunEvent,
} from '../workflowRun.contract';

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const RUN_ID = '64b2f0c1a2b3c4d5e6f70830';
const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70810';

const BUDGET: RunBudget = { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60000, maxCostUsdPerRun: 2 };

function goldenRun(overrides: Partial<Parameters<typeof buildWorkflowRun>[0]> = {}): WorkflowRun {
  return buildWorkflowRun({
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: '64b2f0c1a2b3c4d5e6f70700',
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

describe('workflowRun.contract (US-J10-01)', () => {
  it('golden : valide le run golden et round-trip JSON stable', () => {
    const run = goldenRun();
    const parsed = WorkflowRunSchema.parse(JSON.parse(JSON.stringify(run)));
    expect(parsed).toEqual(run);
    expect(parsed.status).toBe('queued');
    expect(parsed.seq).toBe(0);
  });

  it('triggerKey obligatoire pour cron/webhook/event, facultatif pour manual', () => {
    expect(() => goldenRun({ triggerKey: null })).toThrow(/triggerKey is required/);
    expect(() => goldenRun({ origin: 'webhook', triggerKey: null })).toThrow(/triggerKey is required/);
    expect(() =>
      goldenRun({
        origin: 'manual',
        mode: 'interactive',
        executionLocus: 'browser-loopback',
        releaseId: null,
        draftRevision: 'rev-42',
        triggerKey: null,
      }),
    ).not.toThrow();
  });

  it('run autonome = releaseId + serveur ; interactif = brouillon', () => {
    expect(WorkflowRunSchema.safeParse({ ...goldenRun(), mode: 'production', releaseId: null }).success).toBe(false);
    expect(WorkflowRunSchema.safeParse({ ...goldenRun(), mode: 'interactive', draftRevision: null }).success).toBe(false);
  });

  it('ARC-1 #9 : un run autonome (releaseId) ne peut jamais etre browser-loopback', () => {
    expect(WorkflowRunSchema.safeParse({ ...goldenRun(), executionLocus: 'browser-loopback' }).success).toBe(false);
    expect(() =>
      goldenRun({
        mode: 'interactive',
        releaseId: null,
        draftRevision: 'rev-1',
        executionLocus: 'browser-loopback',
        origin: 'interactive_test',
        triggerKey: null,
      }),
    ).not.toThrow();
  });

  it('transitions §4.3 : un run terminal n est jamais remis en queued', () => {
    expect(canTransitionWorkflowRun('queued', 'running')).toBe(true);
    expect(canTransitionWorkflowRun('running', 'waiting_human')).toBe(true);
    expect(canTransitionWorkflowRun('running', 'quarantined')).toBe(true);
    expect(canTransitionWorkflowRun('completed', 'queued')).toBe(false);
    expect(canTransitionWorkflowRun('failed', 'running')).toBe(false);
    expect(() => assertWorkflowRunTransition('cancelled', 'queued', RUN_ID)).toThrow(/Invalid WorkflowRun transition/);
    expect(isWorkflowRunTerminalStatus('quarantined')).toBe(true);
    expect(isWorkflowRunTerminalStatus('running')).toBe(false);
  });

  it('creation atomique idempotente : meme idempotencyKey = run rejoue, pas de doublon', () => {
    const first = goldenRun();
    const replayed = resolveRunCreation(first, { ...goldenRunInput(), runId: '64b2f0c1a2b3c4d5e6f70899' });
    expect(replayed.kind).toBe('replayed');
    expect(replayed.kind === 'replayed' && replayed.run.runId).toBe(RUN_ID);
    const otherKey = resolveRunCreation(first, { ...goldenRunInput(), idempotencyKey: 'cron:schedule-1:2026-12-08T11:00:00.000Z' });
    expect(otherKey.kind).toBe('created');
    const fromScratch = resolveRunCreation(null, goldenRunInput());
    expect(fromScratch.kind).toBe('created');
  });

  it('retry = nouveau runId en queued depuis un run terminal uniquement', () => {
    const failed = { ...goldenRun(), status: 'failed' as const, finishedAt: '2026-12-08T10:05:00.000Z' };
    const retry = buildWorkflowRunRetry(WorkflowRunSchema.parse(failed), {
      runId: '64b2f0c1a2b3c4d5e6f70831',
      idempotencyKey: 'cron:schedule-1:2026-12-08T10:00:00.000Z:retry:1',
      now: '2026-12-08T10:06:00.000Z',
    });
    expect(retry.runId).not.toBe(failed.runId);
    expect(retry.status).toBe('queued');
    expect(retry.seq).toBe(0);
    expect(retry.releaseId).toBe(RELEASE_ID);
    expect(() => buildWorkflowRunRetry(goldenRun(), { runId: '64b2f0c1a2b3c4d5e6f70832', idempotencyKey: 'k' })).toThrow(/terminal/);
  });

  it('budget : controle avant lancement/tour/tool, violations listees', () => {
    expect(checkRunBudget(BUDGET, { steps: 1, llmTurns: 1, toolCalls: 1, wallTimeMs: 1000, costUsd: 0.1 }).ok).toBe(true);
    const over = checkRunBudget(BUDGET, { steps: 11, llmTurns: 6, toolCalls: 6, wallTimeMs: 60001, costUsd: 2.5 });
    expect(over.ok).toBe(false);
    expect(over.violations).toHaveLength(5);
    // pricing inconnu : maxCostUsdPerRun absent -> aucun cout exige
    const noCost = checkRunBudget(
      { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60000 },
      { costUsd: 99 },
    );
    expect(noCost.ok).toBe(true);
  });

  it('evenements : seq strictement monotone par run (1, 2, 3...)', () => {
    const run = goldenRun();
    const e1 = buildWorkflowRunEvent(run, { type: 'run:queued', occurredAt: '2026-12-08T10:00:01.000Z' });
    const e2 = buildWorkflowRunEvent({ ...run, seq: e1.seq }, { type: 'run:started', occurredAt: '2026-12-08T10:00:02.000Z' });
    const e3 = buildWorkflowRunEvent({ ...run, seq: e2.seq }, { type: 'run:completed', occurredAt: '2026-12-08T10:01:00.000Z' });
    expect([e1.seq, e2.seq, e3.seq]).toEqual([1, 2, 3]);
    expect(nextRunEventSeq({ seq: 41 })).toBe(42);
    assertMonotoneRunEventSeq([e1, e2, e3]);
    expect(() => assertMonotoneRunEventSeq([e1, e1])).toThrow(/Non-monotone/);
    expect(() => assertMonotoneRunEventSeq([e2, e1])).toThrow(/Non-monotone/);
  });

  it('evenement golden + round-trip + rejet des payloads sensibles', () => {
    const event = buildWorkflowRunEvent(goldenRun(), { type: 'run:progressed', payload: { progress: 0.5, stage: 'llm' } });
    const parsed = WorkflowRunEventSchema.parse(JSON.parse(JSON.stringify(event)));
    expect(parsed).toEqual(event);
    expect(WorkflowRunEventSchema.safeParse({ ...event, seq: 0 }).success).toBe(false);
    expect(WorkflowRunEventSchema.safeParse({ ...event, payload: { apiKey: 'sk-...' } }).success).toBe(false);
  });
});

describe('workflowRun.contract — correctifs US-J10-14', () => {
  it('US-J10-14 #5 : origin cron/webhook/event exige mode production', () => {
    expect(() => goldenRun({ origin: 'cron', mode: 'interactive', releaseId: null, draftRevision: 'rev-1' })).toThrow(
      /requires mode 'production'/,
    );
    expect(
      WorkflowRunSchema.safeParse({ ...goldenRun(), origin: 'webhook', mode: 'interactive', releaseId: null, draftRevision: 'rev-1' })
        .success,
    ).toBe(false);
    expect(() => goldenRun({ origin: 'cron', mode: 'production' })).not.toThrow();
    expect(() =>
      goldenRun({
        origin: 'manual',
        mode: 'interactive',
        executionLocus: 'browser-loopback',
        releaseId: null,
        draftRevision: 'rev-1',
        triggerKey: null,
      }),
    ).not.toThrow();
  });

  it('US-J10-14 #1 : payload typé — les métriques tokensIn/tokensOut/costUsd sont acceptées (allowlist)', () => {
    const event = buildWorkflowRunEvent(goldenRun(), {
      type: 'llm:turn',
      payload: { provider: 'Mistral', model: 'mistral-large', tokensIn: 1200, tokensOut: 300, costUsd: 0.02, durationMs: 850 },
      occurredAt: '2026-12-08T10:00:03.000Z',
    });
    expect(event.payload).toMatchObject({ tokensIn: 1200, tokensOut: 300, costUsd: 0.02 });
    const parsed = WorkflowRunEventSchema.parse(JSON.parse(JSON.stringify(event)));
    expect(parsed).toEqual(event);
    // run:progressed garde progress/stage (rétrocompat golden)
    expect(buildWorkflowRunEvent(goldenRun(), { type: 'run:progressed', payload: { progress: 0.5, stage: 'llm' } }).payload).toEqual({
      progress: 0.5,
      stage: 'llm',
    });
  });

  it('US-J10-14 #1 : scan des VALEURS — Bearer sk-… / haute entropie rejetés « sensitive data », faux positifs exclus', () => {
    expect(() =>
      buildWorkflowRunEvent(goldenRun(), { type: 'run:progressed', payload: { message: 'appel avec Bearer sk-abcdef1234567890XYZ' } }),
    ).toThrow(/sensitive data/);
    expect(() =>
      buildWorkflowRunEvent(goldenRun(), { type: 'run:failed', payload: { reason: 'clef kX9vQ2mZpL8wN4rT6yU1iO3pA5sD7fG0hJ détectée' } }),
    ).toThrow(/sensitive data/);
    expect(containsSensitiveRunEventValue({ nested: ['ok', { deep: '-----BEGIN PRIVATE KEY-----' }] })).toBe(true);
    expect(containsSensitiveRunEventValue({ tokensIn: 42, message: 'le run a terminé après 3 étapes, tout est conforme' })).toBe(false);
    // clé inconnue rejetée (payload strict typé), même sans valeur sensible
    expect(
      WorkflowRunEventSchema.safeParse({
        ...buildWorkflowRunEvent(goldenRun(), { type: 'run:progressed' }),
        payload: { apiKey: 'valeur-normale' },
      }).success,
    ).toBe(false);
  });

  it('US-J10-14 #7 : worker_lost terminal + replay depuis la trace seq, effets idempotents non réexécutés', () => {
    expect(canTransitionWorkflowRun('worker_lost', 'running')).toBe(false);
    expect(isWorkflowRunTerminalStatus('worker_lost')).toBe(true);
    const run = goldenRun();
    const e1 = buildWorkflowRunEvent(run, { type: 'run:started', occurredAt: '2026-12-08T10:00:01.000Z' });
    const e2 = buildWorkflowRunEvent({ ...run, seq: e1.seq }, { type: 'step:completed', occurredAt: '2026-12-08T10:00:02.000Z' });
    const e3 = buildWorkflowRunEvent({ ...run, seq: e2.seq }, { type: 'tool:called', occurredAt: '2026-12-08T10:00:03.000Z' });
    const trace = [e1, e2, e3];
    const effectKeysForEvent = (event: Pick<WorkflowRunEvent, 'seq' | 'type'>) => [`effect-${event.seq}`];
    // seq 2 déjà persisté avant la perte du worker : le replay ne le réexécute pas
    const persisted = [runEffectIdempotencyKey(run.runId, 2, 'effect-2')];
    const plan = planReplayFromTrace({ runId: run.runId, trace, persistedIdempotencyKeys: persisted, effectKeysForEvent });
    expect(plan.execute.map((p) => p.seq)).toEqual([1, 3]);
    expect(plan.skipped.map((p) => p.seq)).toEqual([2]);
    expect(plan.execute[0].idempotencyKey).toBe(runEffectIdempotencyKey(run.runId, 1, 'effect-1'));
    // rejouer une seconde fois avec tout persisté : plus rien à exécuter
    const allPersisted = [...persisted, ...plan.execute.map((p) => p.idempotencyKey)];
    const replay = planReplayFromTrace({ runId: run.runId, trace, persistedIdempotencyKeys: allPersisted, effectKeysForEvent });
    expect(replay.execute).toEqual([]);
    expect(replay.skipped).toHaveLength(3);
  });
});

function goldenRunInput(): Parameters<typeof buildWorkflowRun>[0] {
  return {
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    ownerUserId: '64b2f0c1a2b3c4d5e6f70700',
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey: 'cron:schedule-1:2026-12-08T10:00:00.000Z',
    triggerKey: 'schedule-1@2026-12-08T10:00:00.000Z',
    releaseId: RELEASE_ID,
    budget: BUDGET,
    now: '2026-12-08T10:00:00.000Z',
  };
}
