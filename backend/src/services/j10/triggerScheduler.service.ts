import mongoose from 'mongoose';

import { WorkflowDeployment, toDeploymentContract } from '../../models/WorkflowDeployment.model';
import { Workflow } from '../../models/Workflow.model';
import { toReleaseContract } from '../../models/WorkflowRelease.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { WorkflowTrigger, toTriggerContract, type IWorkflowTrigger } from '../../models/WorkflowTrigger.model';
import { WorkflowRuntimeStore } from './workflowRuntimeStore';
import { isJ10EffectHandlersWired } from './effectHandlersWiring';
import { MongoWorkflowQueue } from './MongoWorkflowQueue.service';
import { j10WorkerMetrics } from './workerMetrics';
import { logger } from '../logger';
import {
  assertDeploymentTransition,
  buildDeployment,
  deploymentAcceptsNewTriggers,
  type WorkflowDeployment as WorkflowDeploymentContract,
} from '../../domain/workflow/workflowDeployment.contract';
import type { WorkflowRelease as WorkflowReleaseContract, ReleaseSnapshotNode } from '../../domain/workflow/workflowRelease.contract';
import type { WorkflowRunOrigin, WorkflowRunStatus } from '../../domain/workflow/workflowRun.contract';
import {
  DEFAULT_CIRCUIT_BREAKER_THRESHOLD,
  TRIGGER_ORIGIN_BY_KIND,
  buildTriggerRunIdempotencyKey,
  buildWorkflowTrigger,
  countMissedOccurrences,
  isTriggerArmed,
  nextCronFire,
  type WorkflowTrigger as WorkflowTriggerContract,
  type WorkflowTriggerKind,
} from '../../domain/workflow/workflowTrigger.contract';

/**
 * Scheduler de triggers J10 (US-J10-08, Phase 5 — Tim) — planification 100%
 * persistée dans Mongo (`workflow_triggers`), AUCUN `setInterval`/`Map` mémoire
 * ne porte l'état : la boucle ne fait que réveiller `tick()`, tout le reste est
 * atomique côté Mongo.
 *
 * - `syncAllTriggers` : upsert des triggers des nœuds `kind: 'trigger'` du
 *   snapshot de la release active de chaque déploiement `active` (CRON :
 *   `schedule` + `nextRunAt` initialisé en UTC ; webhook : `webhookSecretRef`) ;
 * - `tick` idempotent : un fire CRON n'est exécuté qu'une fois par `fireTime`
 *   (clé d'idempotence `cron:<triggerKey>:<fireTime>` + index unique
 *   `(workflowId, idempotencyKey)` sur le run) — double tick = 1 run ;
 * - missedRuns (terminologie.md §5) : `skip` (défaut) ignore les exécutions
 *   manquées (scheduler down), `runOnce` en rattrape AU PLUS UNE ;
 * - reprise après crash : l'état (`nextRunAt`) vit dans Mongo, un scheduler
 *   redémarré repart de `nextRunAt` persisté (aucun fire perdu ni dupliqué) ;
 * - concurrence bornée : `maxConcurrentRuns` du déploiement ; au-delà, le run
 *   est créé `queued` SANS job (mis en attente), admis quand une capacité se
 *   libère (`admitWaitingRuns`) ;
 * - kill switch ON / déploiement non `active` : aucun nouveau trigger ;
 * - circuit breaker : N échecs consécutifs d'un trigger → le déploiement passe
 *   `paused_error` + audit `circuit_breaker_open`.
 */

export type TriggerFireResult =
  | { kind: 'created'; runId: string; deferred: boolean }
  | { kind: 'replayed'; runId: string; deferred: boolean }
  | {
      kind: 'blocked';
      reason:
        'kill_switch' | 'deployment_not_active' | 'runtime_not_wired' | 'trigger_disarmed' | 'trigger_disabled' | 'trigger_not_in_release';
    }
  | { kind: 'skipped_missed_runs' };

export interface TriggerSchedulerOptions {
  store?: WorkflowRuntimeStore;
  queue?: MongoWorkflowQueue;
  pollIntervalMs?: number;
  circuitBreakerThreshold?: number;
  now?: () => Date;
  /** US-J10-21 (C1) : garde de tirage — vrai quand le process a câblé les vrais handlers (défaut : flag global au boot). */
  isRuntimeWired?: () => boolean;
}

const DEFAULT_POLL_INTERVAL_MS = 5_000;
/** Statuts de run qui consomment une capacité de concurrence. */
const EXECUTING_RUN_STATUSES: readonly WorkflowRunStatus[] = ['running', 'waiting_human', 'blocked'];

export class TriggerScheduler {
  private readonly store: WorkflowRuntimeStore;
  private readonly queue: MongoWorkflowQueue;
  private readonly pollIntervalMs: number;
  private readonly circuitBreakerThreshold: number;
  private readonly now: () => Date;
  private readonly isRuntimeWired: () => boolean;
  private running = false;
  private loopPromise: Promise<void> | null = null;

  constructor(options: TriggerSchedulerOptions = {}) {
    this.queue = options.queue ?? new MongoWorkflowQueue();
    this.store = options.store ?? new WorkflowRuntimeStore(this.queue);
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.circuitBreakerThreshold = options.circuitBreakerThreshold ?? DEFAULT_CIRCUIT_BREAKER_THRESHOLD;
    this.now = options.now ?? (() => new Date());
    this.isRuntimeWired = options.isRuntimeWired ?? isJ10EffectHandlersWired;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Démarre la boucle en tâche de fond — ne bloque jamais l'appelant. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.loopPromise = this.runLoop().catch((error: unknown) => {
      logger.error('[J10 scheduler] boucle interrompue (arrêt propre)', {
        error: error instanceof Error ? error.message : String(error),
      });
      this.running = false;
    });
    logger.info('[J10 scheduler] démarré (embedded)', { pollIntervalMs: this.pollIntervalMs });
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.loopPromise) {
      await this.loopPromise;
      this.loopPromise = null;
    }
    logger.info('[J10 scheduler] arrêté');
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      try {
        await this.tick();
      } catch (error) {
        logger.warn('[J10 scheduler] tick en échec (retry au prochain poll)', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }
  }

  /**
   * UN tick du scheduler : synchronisation des triggers des déploiements actifs,
   * fire des CRON dus (idempotent), admission des runs en attente de capacité.
   * Appelable manuellement (tests, QA) — idempotent.
   */
  async tick(options?: { now?: Date }): Promise<void> {
    const now = options?.now ?? this.now();
    await this.syncAllTriggers(now);
    await this.fireDueCronTriggers(now);
    await this.admitAllWaitingRuns(now);
    // US-J10-17 : jauges instantanées des runs (métriques minimales en mémoire).
    const [running, queued] = await Promise.all([
      WorkflowRun.countDocuments({ status: { $in: EXECUTING_RUN_STATUSES } }),
      WorkflowRun.countDocuments({ status: 'queued' }),
    ]);
    j10WorkerMetrics.setRunGauges(running, queued);
  }

  // -------------------------------------------------------------------------
  // Synchronisation des triggers depuis les snapshots des releases actives
  // -------------------------------------------------------------------------

  async syncAllTriggers(now: Date = this.now()): Promise<void> {
    const deployments = await WorkflowDeployment.find({ status: 'active' });
    for (const deploymentDoc of deployments) {
      const deployment = toDeploymentContract(deploymentDoc);
      if (!deployment.activeReleaseId) continue;
      const releaseDoc = await this.store.findRelease(deployment.activeReleaseId);
      if (!releaseDoc) continue;
      await this.syncTriggersForRelease(deployment, toReleaseContract(releaseDoc), now);
    }
  }

  /** Upsert (idempotent) des triggers d'un déploiement depuis le snapshot de sa release active. */
  async syncTriggersForRelease(
    deployment: WorkflowDeploymentContract,
    release: WorkflowReleaseContract,
    now: Date = this.now(),
  ): Promise<void> {
    for (const node of release.snapshot.nodes) {
      if ((node.kind ?? 'agent') !== 'trigger') continue;
      const triggerKey = node.triggerKey;
      if (!triggerKey) continue;
      const triggerNode = { ...node, triggerKey };
      if (node.schedule) {
        await this.upsertTrigger(deployment, triggerNode, 'cron', now);
      } else {
        await this.upsertTrigger(deployment, triggerNode, 'webhook', now);
      }
    }
  }

  private async upsertTrigger(
    deployment: WorkflowDeploymentContract,
    node: ReleaseSnapshotNode & { triggerKey: string },
    kind: WorkflowTriggerKind,
    now: Date,
  ): Promise<void> {
    const triggerKey = kind === 'webhook' && node.schedule ? `${node.triggerKey}#webhook` : node.triggerKey;
    const existing = await WorkflowTrigger.findOne({
      workflowId: new mongoose.Types.ObjectId(deployment.workflowId),
      triggerKey,
    });
    if (existing) {
      // Mise à jour de la planification si l'expression a changé (nouvelle release active).
      const schedule = kind === 'cron' ? node.schedule : undefined;
      const timezone = kind === 'cron' ? (node.timezone ?? existing.timezone ?? 'UTC') : existing.timezone;
      const needsNextRun =
        kind === 'cron' && (!existing.nextRunAt || (schedule && (existing.schedule !== schedule || existing.timezone !== timezone)));
      existing.deploymentId = new mongoose.Types.ObjectId(deployment.deploymentId);
      existing.nodeId = node.nodeId;
      existing.kind = kind;
      existing.name = node.name;
      existing.schedule = schedule;
      existing.timezone = timezone;
      if (kind === 'cron') existing.missedRuns = node.missedRuns ?? existing.missedRuns ?? 'skip';
      existing.webhookSecretRef = kind === 'webhook' ? (node.webhookSecretRef ?? existing.webhookSecretRef) : undefined;
      if (needsNextRun && schedule) {
        existing.nextRunAt = new Date(nextCronFire(schedule, now.toISOString(), timezone));
      }
      existing.updatedAt = now;
      await existing.save();
      return;
    }
    const trigger = buildWorkflowTrigger({
      triggerId: new mongoose.Types.ObjectId().toHexString(),
      workflowId: deployment.workflowId,
      deploymentId: deployment.deploymentId,
      nodeId: node.nodeId,
      triggerKey,
      kind,
      name: node.name,
      ...(kind === 'cron' && node.schedule
        ? {
            schedule: node.schedule,
            timezone: node.timezone ?? 'UTC',
            nextRunAt: nextCronFire(node.schedule, now.toISOString(), node.timezone ?? 'UTC'),
          }
        : {}),
      ...(kind === 'webhook' && node.webhookSecretRef ? { webhookSecretRef: node.webhookSecretRef } : {}),
      missedRuns: node.missedRuns ?? 'skip',
      now,
    });
    try {
      await WorkflowTrigger.fromContract(trigger).save();
    } catch (error) {
      // Course de création concurrente : l'autre upsert a gagné, on relit.
      if ((error as { code?: number }).code === 11000) return;
      throw error;
    }
  }

  // -------------------------------------------------------------------------
  // Fire CRON (idempotent par fireTime)
  // -------------------------------------------------------------------------

  private async fireDueCronTriggers(now: Date): Promise<void> {
    const due = await WorkflowTrigger.find({ kind: 'cron', nextRunAt: { $lte: now } }).sort({ nextRunAt: 1 });
    for (const triggerDoc of due) {
      try {
        await this.fireCronTrigger(triggerDoc, now);
      } catch (error) {
        logger.error('[J10 scheduler] fire CRON en échec', {
          triggerKey: triggerDoc.triggerKey,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private async fireCronTrigger(triggerDoc: IWorkflowTrigger, now: Date): Promise<void> {
    const trigger = toTriggerContract(triggerDoc);
    if (!trigger.schedule || !trigger.nextRunAt) return;
    const fireTime = new Date(trigger.nextRunAt);
    const deploymentDoc = await WorkflowDeployment.findOne({
      workflowId: new mongoose.Types.ObjectId(trigger.workflowId),
    });
    if (!deploymentDoc) return;
    const deployment = toDeploymentContract(deploymentDoc);
    const releaseDoc = deployment.activeReleaseId ? await this.store.findRelease(deployment.activeReleaseId) : null;

    if (!isTriggerArmed(trigger)) {
      const nextRunAt = nextCronFire(trigger.schedule, now.toISOString(), trigger.timezone);
      const claimed = await WorkflowTrigger.findOneAndUpdate(
        {
          triggerId: new mongoose.Types.ObjectId(trigger.triggerId),
          nextRunAt: fireTime,
          armed: false,
        },
        { $set: { nextRunAt: new Date(nextRunAt), updatedAt: now } },
        { returnDocument: 'after' },
      );
      if (claimed) {
        const releaseAuthor = releaseDoc ? toReleaseContract(releaseDoc).authorUserId : null;
        const workflowOwner = releaseAuthor
          ? null
          : await Workflow.findById(new mongoose.Types.ObjectId(trigger.workflowId)).select('userId').lean();
        const authorUserId = releaseAuthor ?? workflowOwner?.userId?.toHexString();
        if (authorUserId) {
          await this.store.appendDeploymentAudit({
            deploymentId: trigger.deploymentId,
            workflowId: trigger.workflowId,
            action: 'trigger_skipped_disarmed',
            reason: `${trigger.triggerKey} ignoré à ${fireTime.toISOString()} (armed=false)`,
            authorUserId,
            occurredAt: now,
          });
        }
      }
      return;
    }

    // missedRuns (terminologie.md §5) : exécutions manquées = scheduler down.
    const missed = countMissedOccurrences(trigger.schedule, fireTime, now, trigger.timezone);
    if (missed >= 1 && trigger.missedRuns === 'skip') {
      // skip par défaut : aucune exécution manquée n'est rejouée, on avance.
      await this.advanceSchedule(trigger, fireTime, nextCronFire(trigger.schedule, now.toISOString(), trigger.timezone), now);
      logger.info('[J10 scheduler] fire CRON manqué ignoré (missedRuns=skip)', { triggerKey: trigger.triggerKey, fireTime });
      return;
    }

    if (!releaseDoc) return;
    const release = toReleaseContract(releaseDoc);

    const result = await this.admitTriggerRun({
      deployment,
      release,
      trigger,
      kind: 'cron',
      fireKey: fireTime.toISOString(),
      jobPayload: { origin: 'cron', triggerKey: trigger.triggerKey },
    });

    // Avance ATOMIQUE de la planification, conditionnée au fireTime traité :
    // un double tick (ou deux schedulers) ne fire jamais deux runs pour le
    // même fireTime (idempotence du run + condition nextRunAt == fireTime).
    const next = nextCronFire(trigger.schedule, fireTime.toISOString(), trigger.timezone);
    const advanced = await this.advanceSchedule(
      trigger,
      fireTime,
      next > now.toISOString() ? next : nextCronFire(trigger.schedule, now.toISOString(), trigger.timezone),
      now,
    );
    if (result.kind === 'blocked') {
      logger.info('[J10 scheduler] trigger bloqué (kill switch / déploiement inactif)', {
        triggerKey: trigger.triggerKey,
        reason: result.reason,
      });
    } else if (result.kind !== 'skipped_missed_runs' && advanced) {
      logger.info('[J10 scheduler] trigger CRON fired', {
        triggerKey: trigger.triggerKey,
        fireTime: fireTime.toISOString(),
        result: result.kind,
      });
    }
  }

  /** Avance `nextRunAt`/`lastRunAt` UNIQUEMENT si le fireTime n'a pas déjà été traité (condition atomique). */
  private async advanceSchedule(trigger: WorkflowTriggerContract, fireTime: Date, nextRunAtISO: string, now: Date): Promise<boolean> {
    const updated = await WorkflowTrigger.findOneAndUpdate(
      {
        triggerId: new mongoose.Types.ObjectId(trigger.triggerId),
        nextRunAt: fireTime,
      },
      {
        $set: {
          nextRunAt: new Date(nextRunAtISO),
          lastRunAt: fireTime,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );
    return updated !== null;
  }

  // -------------------------------------------------------------------------
  // Admission d'un trigger (CRON ou webhook) : kill switch, concurrence, run
  // -------------------------------------------------------------------------

  /**
   * Admission d'un run de trigger sur le déploiement actif : kill switch /
   * statut vérifiés (`deploymentAcceptsNewTriggers`), concurrence bornée
   * (`maxConcurrentRuns` — au-delà le run reste `queued` en attente, sans job),
   * création idempotente du run (`workflowId` + `idempotencyKey`), audit.
   */
  async admitTriggerRun(input: {
    deployment: WorkflowDeploymentContract;
    release: WorkflowReleaseContract;
    trigger: WorkflowTriggerContract;
    kind: WorkflowTriggerKind;
    fireKey: string;
    origin?: WorkflowRunOrigin;
    jobPayload?: Record<string, unknown>;
    now?: Date;
  }): Promise<TriggerFireResult> {
    const now = input.now ?? this.now();
    const { deployment, release, trigger, kind, fireKey } = input;

    if (!isTriggerArmed(trigger)) {
      await this.store.appendDeploymentAudit({
        deploymentId: deployment.deploymentId,
        workflowId: deployment.workflowId,
        action: 'trigger_skipped_disarmed',
        reason: `${kind}:${trigger.triggerKey} ignoré (armed=false)`,
        authorUserId: release.authorUserId,
        occurredAt: now,
      });
      return { kind: 'blocked', reason: 'trigger_disarmed' };
    }

    const releaseNode = release.snapshot.nodes.find(
      (node) => (node.kind ?? 'agent') === 'trigger' && node.triggerKey === trigger.triggerKey,
    );
    if (!releaseNode) {
      await this.store.appendDeploymentAudit({
        deploymentId: deployment.deploymentId,
        workflowId: deployment.workflowId,
        action: 'trigger_blocked',
        reason: `${kind}:${trigger.triggerKey} absent de la release active`,
        authorUserId: release.authorUserId,
        occurredAt: now,
      });
      return { kind: 'blocked', reason: 'trigger_not_in_release' };
    }
    if (releaseNode.enabled === false) {
      await this.store.appendDeploymentAudit({
        deploymentId: deployment.deploymentId,
        workflowId: deployment.workflowId,
        action: 'trigger_blocked',
        reason: `${kind}:${trigger.triggerKey} désactivé dans le graphe (enabled=false)`,
        authorUserId: release.authorUserId,
        occurredAt: now,
      });
      return { kind: 'blocked', reason: 'trigger_disabled' };
    }

    // US-J10-21 (C1) : le scheduler REFUSE de tirer tant que le process n'a
    // pas de fabrique de vrais handlers câblée — événement `trigger_blocked` audité.
    if (!this.isRuntimeWired()) {
      await this.store.appendDeploymentAudit({
        deploymentId: deployment.deploymentId,
        workflowId: deployment.workflowId,
        action: 'trigger_blocked',
        reason: `${kind}:${trigger.triggerKey} bloqué (runtime_not_wired — aucun vrai handler d'effets câblé, J10_EFFECT_HANDLERS non 'wired')`,
        authorUserId: release.authorUserId,
        occurredAt: now,
      });
      logger.warn('[J10 scheduler] trigger bloqué — runtime non câblé (trigger_blocked)', {
        triggerKey: trigger.triggerKey,
      });
      return { kind: 'blocked', reason: 'runtime_not_wired' };
    }

    if (!deploymentAcceptsNewTriggers(deployment)) {
      const reason = deployment.killSwitch ? 'kill_switch' : 'deployment_not_active';
      await this.store.appendDeploymentAudit({
        deploymentId: deployment.deploymentId,
        workflowId: deployment.workflowId,
        action: 'trigger_throttled',
        reason: `${kind}:${trigger.triggerKey} bloqué (${reason})`,
        authorUserId: release.authorUserId,
        occurredAt: now,
      });
      return { kind: 'blocked', reason };
    }

    const idempotencyKey = buildTriggerRunIdempotencyKey(kind, trigger.triggerKey, fireKey);
    const activeRuns = await this.countActiveRuns(deployment.workflowId);
    const deferred = activeRuns >= deployment.maxConcurrentRuns;

    const resolution = await this.store.createRunAtomically(
      {
        runId: new mongoose.Types.ObjectId().toHexString(),
        workflowId: deployment.workflowId,
        ownerUserId: release.authorUserId,
        origin: input.origin ?? TRIGGER_ORIGIN_BY_KIND[kind],
        mode: 'production',
        executionLocus: 'server',
        idempotencyKey,
        budget: release.snapshot.budgets,
        releaseId: release.releaseId,
        triggerKey: trigger.triggerKey,
        now,
      },
      {
        jobPayload: input.jobPayload ?? { origin: input.origin ?? TRIGGER_ORIGIN_BY_KIND[kind], triggerKey: trigger.triggerKey },
        deferJob: deferred,
      },
    );

    await this.store.appendDeploymentAudit({
      deploymentId: deployment.deploymentId,
      workflowId: deployment.workflowId,
      action: deferred ? 'trigger_throttled' : 'trigger_fired',
      ...(deferred ? { reason: `concurrence au plafond (maxConcurrentRuns=${deployment.maxConcurrentRuns}) — run en attente` } : {}),
      toReleaseId: release.releaseId,
      authorUserId: release.authorUserId,
      occurredAt: now,
    });

    return { kind: resolution.kind, runId: resolution.run.runId, deferred };
  }

  /**
   * Nombre de runs "actifs" d'un workflow (consommant une capacité de
   * concurrence) : runs en exécution + runs `queued` AYANT un job en file.
   */
  async countActiveRuns(workflowId: string): Promise<number> {
    const workflowObjectId = new mongoose.Types.ObjectId(workflowId);
    const executing = await WorkflowRun.countDocuments({ workflowId: workflowObjectId, status: { $in: EXECUTING_RUN_STATUSES } });
    const queuedRuns = await WorkflowRun.find({ workflowId: workflowObjectId, status: 'queued' }).select('idempotencyKey').lean();
    let queuedWithJob = 0;
    for (const run of queuedRuns) {
      const job = await WorkflowQueueJob.findOne({
        idempotencyKey: run.idempotencyKey,
        status: { $in: ['pending', 'locked'] },
      })
        .select('_id')
        .lean();
      if (job) queuedWithJob += 1;
    }
    return executing + queuedWithJob;
  }

  /** Admission des runs `queued` sans job tant que la capacité le permet (concurrence bornée). */
  async admitAllWaitingRuns(now: Date = this.now()): Promise<void> {
    const deployments = await WorkflowDeployment.find({ status: 'active' });
    for (const deploymentDoc of deployments) {
      const deployment = toDeploymentContract(deploymentDoc);
      if (!deploymentAcceptsNewTriggers(deployment)) continue;
      await this.admitWaitingRunsForDeployment(deployment, now);
    }
  }

  async admitWaitingRunsForDeployment(deployment: WorkflowDeploymentContract, now: Date = this.now()): Promise<number> {
    let admitted = 0;
    for (;;) {
      const activeRuns = await this.countActiveRuns(deployment.workflowId);
      if (activeRuns >= deployment.maxConcurrentRuns) break;
      const waiting = await WorkflowRun.find({
        workflowId: new mongoose.Types.ObjectId(deployment.workflowId),
        status: 'queued',
      })
        .sort({ queuedAt: 1 })
        .lean();
      let next: (typeof waiting)[number] | null = null;
      for (const run of waiting) {
        const job = await WorkflowQueueJob.findOne({ idempotencyKey: run.idempotencyKey }).select('status').lean();
        if (!job || job.status === 'completed' || job.status === 'failed') {
          next = run;
          break;
        }
      }
      if (!next) break;
      const enqueued = await this.store.enqueueRunJob(next.runId.toHexString(), deployment.workflowId, next.idempotencyKey, {
        origin: next.origin,
        ...(next.triggerKey ? { triggerKey: next.triggerKey } : {}),
      });
      if (!enqueued) {
        // Job déjà présent (course) : compte quand même comme admis.
      }
      admitted += 1;
      logger.info('[J10 scheduler] run en attente admis (capacité libérée)', {
        workflowId: deployment.workflowId,
        runId: next.runId.toHexString(),
        now: now.toISOString(),
      });
    }
    return admitted;
  }

  // -------------------------------------------------------------------------
  // Circuit breaker (N échecs consécutifs d'un trigger → paused_error)
  // -------------------------------------------------------------------------

  /**
   * Enregistre le résultat d'un run de trigger : échec terminal →
   * `consecutiveFailures + 1` ; succès → reset à 0. Au-delà du seuil, le
   * déploiement passe `paused_error` (transition `active -> paused_error`, §4.2)
   * + audit `circuit_breaker_open`. Appelé par le worker (hook `onRunSettled`).
   */
  async recordRunOutcome(runId: string, status: WorkflowRunStatus, now: Date = this.now()): Promise<void> {
    const run = await this.store.findRun(runId);
    if (!run) return;
    const origin = run.origin as string;
    if (origin !== 'cron' && origin !== 'webhook' && origin !== 'event') return;
    if (!run.triggerKey) return;

    const workflowId = run.workflowId.toHexString();
    const trigger =
      (await WorkflowTrigger.findOne({ workflowId: run.workflowId, triggerKey: run.triggerKey })) ??
      (await WorkflowTrigger.findOne({ workflowId: run.workflowId, triggerKey: `${run.triggerKey}#webhook` }));
    if (!trigger) return;

    const failed = status === 'failed' || status === 'timed_out' || status === 'worker_lost';
    const consecutiveFailures = failed ? trigger.consecutiveFailures + 1 : 0;
    trigger.consecutiveFailures = consecutiveFailures;
    trigger.updatedAt = now;
    await trigger.save();

    if (consecutiveFailures < this.circuitBreakerThreshold) return;

    const deploymentDoc = await WorkflowDeployment.findOne({ workflowId: run.workflowId });
    if (!deploymentDoc) return;
    const deployment = toDeploymentContract(deploymentDoc);
    if (deployment.status !== 'active') return;

    // Circuit breaker : active -> paused_error (state machine §4.2) + audit.
    assertDeploymentTransition(deployment.status, 'paused_error', deployment.workflowId);
    const paused = buildDeployment({
      ...deployment,
      status: 'paused_error',
      lastError: `circuit breaker: ${consecutiveFailures} échecs consécutifs du trigger '${run.triggerKey}' (${origin})`,
      updatedAt: now,
    });
    await this.store.saveDeployment(paused);
    await this.store.appendDeploymentAudit({
      deploymentId: deployment.deploymentId,
      workflowId: deployment.workflowId,
      action: 'circuit_breaker_open',
      reason: `trigger '${run.triggerKey}' (${origin}) : ${consecutiveFailures} échecs consécutifs >= seuil ${this.circuitBreakerThreshold}`,
      authorUserId: run.ownerUserId.toHexString(),
      occurredAt: now,
    });
    logger.error('[J10 scheduler] circuit breaker ouvert — déploiement paused_error', {
      workflowId,
      triggerKey: run.triggerKey,
      consecutiveFailures,
    });
  }
}
