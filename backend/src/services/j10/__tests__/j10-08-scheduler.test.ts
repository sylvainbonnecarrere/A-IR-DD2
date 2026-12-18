import mongoose from 'mongoose';

import { TriggerScheduler } from '../triggerScheduler.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowDeployment } from '../../../models/WorkflowDeployment.model';
import { WorkflowRelease } from '../../../models/WorkflowRelease.model';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { WorkflowTrigger, toTriggerContract } from '../../../models/WorkflowTrigger.model';
import { WorkflowDeploymentAudit } from '../../../models/WorkflowDeploymentAudit.model';
import { buildDeployment, buildDeploymentDeactivation } from '../../../domain/workflow/workflowDeployment.contract';
import { buildWorkflowRelease, type ReleaseSnapshot } from '../../../domain/workflow/workflowRelease.contract';
import { buildWorkflowRun } from '../../../domain/workflow/workflowRun.contract';
import { BUDGET, DEPLOYMENT_ID, OWNER_ID, RELEASE_ID, WORKFLOW_ID } from './j10Persistence.fixtures';

/**
 * US-J10-08 — scheduler Mongo (Phase 5, Tim) : planification persistée, ticks
 * idempotents (double tick → 1 run), missedRuns (skip défaut), concurrence
 * bornée (maxConcurrentRuns), kill switch, circuit breaker → paused_error,
 * reprise après crash (état 100% Mongo).
 */

const NOW = new Date('2026-12-08T10:00:00.000Z');

function triggerSnapshot(overrides: Partial<ReleaseSnapshot['nodes'][number]> = {}): ReleaseSnapshot {
  return {
    nodes: [
      {
        nodeId: 'node-trigger-1',
        kind: 'trigger',
        triggerKey: 'cron:daily-report',
        schedule: '*/15 * * * *',
        capabilities: [],
        tools: [],
        config: {},
        ...overrides,
      },
    ],
    edges: [],
    capabilities: [],
    networkPolicy: { mode: 'none', webFetchAllowlist: [] },
    timeouts: { stepTimeoutMs: 30_000, runTimeoutMs: 600_000 },
    budgets: BUDGET,
    secretRefs: [],
  };
}

async function seedActiveDeployment(options: { killSwitch?: boolean; maxConcurrentRuns?: number; snapshot?: ReleaseSnapshot } = {}) {
  const snapshot = options.snapshot ?? triggerSnapshot();
  const release = buildWorkflowRelease({
    releaseId: RELEASE_ID,
    workflowId: WORKFLOW_ID,
    version: 1,
    authorUserId: OWNER_ID,
    validation: { status: 'valid', issues: [] },
    snapshot,
    createdAt: '2026-12-08T09:00:00.000Z',
  });
  await WorkflowRelease.fromContract(release).save();
  const deployment = buildDeployment({
    deploymentId: DEPLOYMENT_ID,
    workflowId: WORKFLOW_ID,
    status: 'active',
    activeReleaseId: RELEASE_ID,
    maxConcurrentRuns: options.maxConcurrentRuns ?? 1,
    killSwitch: options.killSwitch ?? false,
    updatedAt: '2026-12-08T09:30:00.000Z',
  });
  await WorkflowDeployment.fromContract(deployment).save();
  return { release, deployment };
}

/** Pose un trigger CRON échu (nextRunAt dans le passé) pour un tick déterministe. */
async function makeCronDue(fireTime: Date) {
  await WorkflowTrigger.updateOne(
    { workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), triggerKey: 'cron:daily-report' },
    { $set: { nextRunAt: fireTime } },
  );
}

describe('US-J10-08 — scheduler Mongo (ticks idempotents, missedRuns, concurrence, kill switch, circuit breaker)', () => {
  let scheduler: TriggerScheduler;
  let store: WorkflowRuntimeStore;

  beforeEach(async () => {
    await WorkflowTrigger.syncIndexes();
    store = new WorkflowRuntimeStore(new MongoWorkflowQueue());
    scheduler = new TriggerScheduler({ store, now: () => NOW, isRuntimeWired: () => true });
  });

  it('syncAllTriggers : upsert idempotent des triggers CRON depuis le snapshot de la release active (UTC)', async () => {
    await seedActiveDeployment();
    await scheduler.syncAllTriggers(NOW);
    await scheduler.syncAllTriggers(NOW); // rejoué = idempotent
    const triggers = await WorkflowTrigger.find({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) }).lean();
    expect(triggers).toHaveLength(1);
    expect(triggers[0].kind).toBe('cron');
    expect(triggers[0].schedule).toBe('*/15 * * * *');
    expect(triggers[0].timezone).toBe('UTC');
    expect(triggers[0].missedRuns).toBe('skip');
    // nextRunAt initialisé à la prochaine occurrence UTC après NOW (10:00 → 10:15).
    expect(triggers[0].nextRunAt?.toISOString()).toBe('2026-12-08T10:15:00.000Z');
  });

  it('tick idempotent : double tick sur le même fireTime → UN SEUL run (clé cron:triggerKey:fireTime)', async () => {
    await seedActiveDeployment();
    await scheduler.syncAllTriggers(NOW);
    const fireTime = new Date('2026-12-08T10:00:00.000Z');
    await makeCronDue(fireTime);

    await scheduler.tick({ now: NOW });
    await scheduler.tick({ now: NOW }); // double tick

    const runs = await WorkflowRun.find({
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      origin: 'cron',
    }).lean();
    expect(runs).toHaveLength(1);
    expect(runs[0].triggerKey).toBe('cron:daily-report');
    expect(runs[0].idempotencyKey).toBe('cron:cron:daily-report:2026-12-08T10:00:00.000Z');
    // run autonome : release + production + server (contrat US-J10-14)
    expect(runs[0].releaseId?.toHexString()).toBe(RELEASE_ID);
    expect(runs[0].mode).toBe('production');
    expect(runs[0].executionLocus).toBe('server');
    expect(runs[0].status).toBe('queued');
    // le job est en file (capacité disponible : maxConcurrentRuns=1, aucun run actif)
    const jobs = await WorkflowQueueJob.find({ runId: runs[0].runId }).lean();
    expect(jobs).toHaveLength(1);
    // la planification a avancé (prochaine occurrence après le fireTime)
    const trigger = await WorkflowTrigger.findOne({ triggerKey: 'cron:daily-report' }).lean();
    expect(trigger?.nextRunAt?.toISOString()).toBe('2026-12-08T10:15:00.000Z');
    expect(trigger?.lastRunAt?.toISOString()).toBe('2026-12-08T10:00:00.000Z');
    // audit append-only
    const audits = await WorkflowDeploymentAudit.find({
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      action: 'trigger_fired',
    }).lean();
    expect(audits).toHaveLength(1);
  });

  it('missedRuns=skip (défaut) : les exécutions manquées (scheduler down) sont ignorées, aucun run de rattrapage', async () => {
    await seedActiveDeployment();
    await scheduler.syncAllTriggers(NOW);
    // fireTime échu de 45 min (3 occurrences manquées de */15) — scheduler down.
    await makeCronDue(new Date('2026-12-08T09:15:00.000Z'));
    const later = new Date('2026-12-08T10:00:00.000Z');
    await scheduler.tick({ now: later });
    const runs = await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) });
    expect(runs).toBe(0);
    // la planification a sauté directement à la prochaine occurrence après now.
    const trigger = await WorkflowTrigger.findOne({ triggerKey: 'cron:daily-report' }).lean();
    expect(trigger?.nextRunAt?.toISOString()).toBe('2026-12-08T10:15:00.000Z');
  });

  it('missedRuns=runOnce : au plus UN run de rattrapage pour les exécutions manquées', async () => {
    await seedActiveDeployment();
    await scheduler.syncAllTriggers(NOW);
    await WorkflowTrigger.updateOne({ triggerKey: 'cron:daily-report' }, { $set: { missedRuns: 'runOnce' } });
    await makeCronDue(new Date('2026-12-08T09:15:00.000Z'));
    await scheduler.tick({ now: NOW });
    const runs = await WorkflowRun.find({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), origin: 'cron' }).lean();
    expect(runs).toHaveLength(1);
    expect(runs[0].idempotencyKey).toBe('cron:cron:daily-report:2026-12-08T09:15:00.000Z');
  });

  it("reprise après crash : l'état (nextRunAt) est 100% Mongo — un nouveau scheduler repart du fireTime persisté", async () => {
    await seedActiveDeployment();
    await scheduler.syncAllTriggers(NOW);
    const fireTime = new Date('2026-12-08T10:00:00.000Z');
    await makeCronDue(fireTime);

    // "crash" : nouveau scheduler (nouvelle instance), même base Mongo.
    const scheduler2 = new TriggerScheduler({
      store: new WorkflowRuntimeStore(new MongoWorkflowQueue()),
      now: () => NOW,
      isRuntimeWired: () => true,
    });
    await scheduler2.tick({ now: NOW });
    const runs = await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), origin: 'cron' });
    expect(runs).toBe(1);
    // et un tick supplémentaire ne duplique pas (idempotence par fireTime).
    await scheduler2.tick({ now: NOW });
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), origin: 'cron' })).toBe(1);
  });

  it('concurrence bornée : maxConcurrentRuns=1 atteint → le run du trigger est créé `queued` SANS job (en attente)', async () => {
    await seedActiveDeployment({ maxConcurrentRuns: 1 });
    await scheduler.syncAllTriggers(NOW);
    // un run déjà en exécution consomme la seule capacité
    const running = buildWorkflowRun({
      runId: new mongoose.Types.ObjectId().toHexString(),
      workflowId: WORKFLOW_ID,
      ownerUserId: OWNER_ID,
      origin: 'manual',
      mode: 'production',
      executionLocus: 'server',
      idempotencyKey: 'manual:1',
      budget: BUDGET,
      releaseId: RELEASE_ID,
      now: '2026-12-08T09:50:00.000Z',
    });
    await WorkflowRun.fromContract(running).save();
    await WorkflowRun.updateOne({ runId: running.runId }, { $set: { status: 'running' } });

    await makeCronDue(new Date('2026-12-08T10:00:00.000Z'));
    await scheduler.tick({ now: NOW });

    const triggerRuns = await WorkflowRun.find({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID), origin: 'cron' }).lean();
    expect(triggerRuns).toHaveLength(1);
    expect(triggerRuns[0].status).toBe('queued');
    // PAS de job en file : le run attend une capacité.
    expect(await WorkflowQueueJob.countDocuments({ runId: triggerRuns[0].runId })).toBe(0);
    // audit de throttle (concurrence au plafond)
    const throttled = await WorkflowDeploymentAudit.find({ action: 'trigger_throttled' }).lean();
    expect(throttled.length).toBeGreaterThanOrEqual(1);

    // capacité libérée (run terminé) → admission du run en attente au tick suivant
    await WorkflowRun.updateOne({ runId: running.runId }, { $set: { status: 'completed', finishedAt: NOW } });
    await scheduler.admitAllWaitingRuns(NOW);
    expect(await WorkflowQueueJob.countDocuments({ runId: triggerRuns[0].runId, status: 'pending' })).toBe(1);
  });

  it('kill switch ON : aucun nouveau trigger (admitTriggerRun bloqué + audit)', async () => {
    const { release, deployment } = await seedActiveDeployment({ killSwitch: true });
    await scheduler.syncAllTriggers(NOW);
    const triggerDoc = await WorkflowTrigger.findOne({ triggerKey: 'cron:daily-report' });
    const trigger = toTriggerContract(triggerDoc!);
    const result = await scheduler.admitTriggerRun({
      deployment,
      release,
      trigger,
      kind: 'cron',
      fireKey: '2026-12-08T10:00:00.000Z',
      now: NOW,
    });
    expect(result.kind).toBe('blocked');
    expect(result).toMatchObject({ reason: 'kill_switch' });
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) })).toBe(0);
    const audits = await WorkflowDeploymentAudit.find({ action: 'trigger_throttled', reason: /kill_switch/ }).lean();
    expect(audits.length).toBeGreaterThanOrEqual(1);
  });

  it('US-EZIM-G1-02 : après deactivate (active→inactive), aucun nouveau run CRON (blocked deployment_not_active)', async () => {
    const { release, deployment } = await seedActiveDeployment();
    await scheduler.syncAllTriggers(NOW);
    const triggerDoc = await WorkflowTrigger.findOne({ triggerKey: 'cron:daily-report' });
    const trigger = toTriggerContract(triggerDoc!);

    // Avant deactivate : le trigger est admis (run créé).
    const admitted = await scheduler.admitTriggerRun({
      deployment,
      release,
      trigger,
      kind: 'cron',
      fireKey: '2026-12-08T10:00:00.000Z',
      now: NOW,
    });
    expect(admitted.kind).toBe('created');

    // Après deactivate : plus aucun nouveau run (les runs en cours, eux, continuent).
    const deactivated = buildDeploymentDeactivation(deployment, NOW);
    await WorkflowDeployment.fromContract(deactivated).save();
    const blocked = await scheduler.admitTriggerRun({
      deployment: deactivated,
      release,
      trigger,
      kind: 'cron',
      fireKey: '2026-12-08T10:15:00.000Z',
      now: new Date('2026-12-08T10:15:00.000Z'),
    });
    expect(blocked.kind).toBe('blocked');
    expect(blocked).toMatchObject({ reason: 'deployment_not_active' });
    // Un seul run (le fireTime d'avant deactivate) — aucun nouveau après.
    expect(await WorkflowRun.countDocuments({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) })).toBe(1);
  });

  it("circuit breaker : N échecs consécutifs d'un trigger → déploiement paused_error + audit circuit_breaker_open", async () => {
    await seedActiveDeployment();
    await scheduler.syncAllTriggers(NOW);
    const threshold = 3;
    const breaker = new TriggerScheduler({ store, circuitBreakerThreshold: threshold, now: () => NOW, isRuntimeWired: () => true });

    for (let i = 0; i < threshold; i += 1) {
      const run = buildWorkflowRun({
        runId: new mongoose.Types.ObjectId().toHexString(),
        workflowId: WORKFLOW_ID,
        ownerUserId: OWNER_ID,
        origin: 'cron',
        mode: 'production',
        executionLocus: 'server',
        idempotencyKey: `cron:cron:daily-report:fire-${i}`,
        triggerKey: 'cron:daily-report',
        budget: BUDGET,
        releaseId: RELEASE_ID,
        now: NOW,
      });
      await WorkflowRun.fromContract(run).save();
      await breaker.recordRunOutcome(run.runId, 'failed', NOW);
    }

    const deployment = await WorkflowDeployment.findOne({ workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) }).lean();
    expect(deployment?.status).toBe('paused_error');
    expect(deployment?.lastError).toMatch(/circuit breaker/);
    const audits = await WorkflowDeploymentAudit.find({ action: 'circuit_breaker_open' }).lean();
    expect(audits).toHaveLength(1);
    const trigger = await WorkflowTrigger.findOne({ triggerKey: 'cron:daily-report' }).lean();
    expect(trigger?.consecutiveFailures).toBe(threshold);

    // un succès reset le compteur (déploiement repassé active, release déjà seedée)
    await WorkflowDeployment.updateOne(
      { workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID) },
      { $set: { status: 'active', killSwitch: false, updatedAt: new Date('2026-12-08T10:05:00.000Z') } },
    );
    const okRun = buildWorkflowRun({
      runId: new mongoose.Types.ObjectId().toHexString(),
      workflowId: WORKFLOW_ID,
      ownerUserId: OWNER_ID,
      origin: 'webhook',
      mode: 'production',
      executionLocus: 'server',
      idempotencyKey: 'webhook:hook-1:x',
      triggerKey: 'hook-1#webhook',
      budget: BUDGET,
      releaseId: RELEASE_ID,
      now: NOW,
    });
    await WorkflowRun.fromContract(okRun).save();
    await WorkflowTrigger.create({
      triggerId: new mongoose.Types.ObjectId(),
      workflowId: new mongoose.Types.ObjectId(WORKFLOW_ID),
      deploymentId: new mongoose.Types.ObjectId(DEPLOYMENT_ID),
      nodeId: 'node-hook',
      triggerKey: 'hook-1#webhook',
      kind: 'webhook',
      webhookSecretRef: 'vault://credentials/webhook-main',
      consecutiveFailures: 2,
      missedRuns: 'skip',
      timezone: 'UTC',
      createdAt: NOW,
      updatedAt: NOW,
    });
    await breaker.recordRunOutcome(okRun.runId, 'completed', NOW);
    const reset = await WorkflowTrigger.findOne({ triggerKey: 'hook-1#webhook' }).lean();
    expect(reset?.consecutiveFailures).toBe(0);
  });
});
