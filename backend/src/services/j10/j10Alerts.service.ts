import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { WorkflowRun } from '../../models/WorkflowRun.model';
import { collectQueueMetrics, type J10QueueMetrics } from './workerMetricsSnapshot.service';
import { logger } from '../logger';

/**
 * Alertes J10 à seuils (US-J10-11, Phase 7) :
 *
 * - `queue_backlog` : un job `pending` depuis plus de `oldestPendingJobMs` (10 min) ;
 * - `run_failure_rate` : taux d'échec des runs terminés dans la fenêtre glissante
 *   `runFailureWindowMs` (5 min) > `runFailureRate` (20 %), avec un échantillon minimal
 *   `minFinishedRunsInWindow` (5) pour éviter le bruit ;
 * - `lease_expired_unreclaimed` : des jobs `locked` dont le lease est expiré depuis
 *   plus de `staleLeaseMs` (60 s) sans être re-claimés (worker perdu soupçonné).
 *
 * Émission : log structuré `alert:*` (les alertes queue sont globales, non liées à un
 * déploiement — les alertes liées à un déploiement passent déjà par l'audit append-only
 * `WorkflowDeploymentAudit`, ex. `circuit_breaker_open` US-J10-08). Aucun secret, aucun
 * chemin absolu dans les détails.
 *
 * `evaluateJ10Alerts` est PURE (testée unitairement sans Mongo) ; `checkJ10AlertsOnce`
 * collecte l'état Mongo puis évalue.
 */

export const J10_ALERT_THRESHOLDS = {
  /** Job pending > 10 min → alerte backlog. */
  oldestPendingJobMs: 10 * 60_000,
  /** Taux d'échec runs > 20 % sur 5 min → alerte. */
  runFailureRate: 0.2,
  runFailureWindowMs: 5 * 60_000,
  /** Échantillon minimal de runs terminés dans la fenêtre avant de déclencher. */
  minFinishedRunsInWindow: 5,
  /** Lease expiré depuis > 60 s sans re-claim → alerte. */
  staleLeaseMs: 60_000,
} as const;

export type J10AlertThresholds = typeof J10_ALERT_THRESHOLDS;

export type J10AlertCode = 'queue_backlog' | 'run_failure_rate' | 'lease_expired_unreclaimed';

export interface J10Alert {
  code: J10AlertCode;
  severity: 'warning' | 'critical';
  message: string;
  /** Détails numériques/horodatés uniquement — aucun secret, aucun chemin. */
  details: Record<string, string | number | null>;
  triggeredAt: string;
}

export interface J10AlertInput {
  queue: Pick<J10QueueMetrics, 'jobs' | 'oldestPendingAgeMs'>;
  /** Runs terminés dans la fenêtre glissante. */
  runsWindow: { finished: number; failed: number; windowMs: number };
  now: Date;
}

function buildAlert(
  code: J10AlertCode,
  severity: J10Alert['severity'],
  message: string,
  details: J10Alert['details'],
  now: Date,
): J10Alert {
  return { code, severity, message, details, triggeredAt: now.toISOString() };
}

/**
 * Évaluation PURE des seuils (sans Mongo) — testée unitairement.
 * Retourne la liste des alertes déclenchées (vide = RAS).
 */
export function evaluateJ10Alerts(input: J10AlertInput, thresholds: J10AlertThresholds = J10_ALERT_THRESHOLDS): J10Alert[] {
  const alerts: J10Alert[] = [];
  const { now } = input;

  if (input.queue.oldestPendingAgeMs !== null && input.queue.oldestPendingAgeMs > thresholds.oldestPendingJobMs) {
    alerts.push(
      buildAlert(
        'queue_backlog',
        'critical',
        `backlog queue J10 : job pending depuis ${Math.round(input.queue.oldestPendingAgeMs / 1000)} s (> ${Math.round(thresholds.oldestPendingJobMs / 1000)} s)`,
        {
          oldestPendingAgeMs: input.queue.oldestPendingAgeMs,
          pending: input.queue.jobs.pending,
          thresholdMs: thresholds.oldestPendingJobMs,
        },
        now,
      ),
    );
  }

  const { finished, failed, windowMs } = input.runsWindow;
  if (finished >= thresholds.minFinishedRunsInWindow && finished > 0) {
    const rate = failed / finished;
    if (rate > thresholds.runFailureRate) {
      alerts.push(
        buildAlert(
          'run_failure_rate',
          'critical',
          `taux d'échec des runs J10 = ${Math.round(rate * 100)} % sur la fenêtre ${Math.round(windowMs / 1000)} s (> ${Math.round(thresholds.runFailureRate * 100)} %)`,
          { failed, finished, rate, windowMs, thresholdRate: thresholds.runFailureRate },
          now,
        ),
      );
    }
  }

  // Lease expiré non re-claimé : derivé de staleLocked + âge — l'âge exact du plus vieux
  // lease expiré est borné par staleLeaseMs côté collecteur ; on alerte dès qu'un job
  // staleLocked existe depuis plus du seuil (le collecteur fournit le compte).
  if (input.queue.jobs.staleLocked > 0) {
    alerts.push(
      buildAlert(
        'lease_expired_unreclaimed',
        'warning',
        `${input.queue.jobs.staleLocked} job(s) J10 en lease expiré non re-claimé(s) (> ${Math.round(thresholds.staleLeaseMs / 1000)} s)`,
        { staleLocked: input.queue.jobs.staleLocked, thresholdMs: thresholds.staleLeaseMs },
        now,
      ),
    );
  }

  return alerts;
}

/** Collecte l'état courant (Mongo) et évalue les alertes ; log structuré `alert:*` par alerte. */
export async function checkJ10AlertsOnce(now: Date = new Date()): Promise<J10Alert[]> {
  const queue = await collectQueueMetrics(now);
  const staleLocked = await collectStaleLockedCount(now);
  const windowStart = new Date(now.getTime() - J10_ALERT_THRESHOLDS.runFailureWindowMs);
  const finishedRuns = await WorkflowRun.find({ finishedAt: { $gte: windowStart, $lte: now } })
    .select('status finishedAt')
    .lean();
  const failed = finishedRuns.filter((run) => run.status === 'failed').length;
  const input: J10AlertInput = {
    queue: { jobs: { ...queue.jobs, staleLocked }, oldestPendingAgeMs: queue.oldestPendingAgeMs },
    runsWindow: { finished: finishedRuns.length, failed, windowMs: J10_ALERT_THRESHOLDS.runFailureWindowMs },
    now,
  };
  const alerts = evaluateJ10Alerts(input);
  for (const alert of alerts) {
    // Log structuré append-only côté log ; alerte globale (non liée à un déploiement).
    logger.warn(`alert:${alert.code}`, { ...alert });
  }
  return alerts;
}

export async function collectStaleLockedCount(now: Date = new Date()): Promise<number> {
  return WorkflowQueueJob.countDocuments({
    status: 'locked',
    lockedUntil: { $lte: new Date(now.getTime() - J10_ALERT_THRESHOLDS.staleLeaseMs) },
  });
}
