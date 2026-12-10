import { logger } from '../logger';

/**
 * Métriques minimales du worker J10 (US-J10-17 §5) — compteurs EN MÉMOIRE
 * (par process) + fenêtres glissantes par minute. Aucune dépendance ajoutée,
 * aucun état métier persistant : utile pour US-J10-11 (dashboard supervision).
 *
 * Compteurs :
 * - jobs : claims / heartbeats / completes / fails ;
 * - runs : running / queued (instantanés, recalculés par poll) ;
 * - relais socket : events relayés / ignorés (dedupe ou émission refusée) ;
 * - chaque compteur est aussi suivi par minute (anneau de 60 seaux de 1 s).
 */

export interface WorkerMetricsSnapshot {
  since: string;
  counters: {
    jobsClaimed: number;
    jobsHeartbeats: number;
    jobsCompleted: number;
    jobsFailed: number;
    runsRunning: number;
    runsQueued: number;
    eventsRelayed: number;
    eventsRelaySkipped: number;
  };
  perMinute: {
    jobsClaimed: number;
    jobsHeartbeats: number;
    jobsCompleted: number;
    jobsFailed: number;
    eventsRelayed: number;
    eventsRelaySkipped: number;
  };
}

const MINUTE_BUCKETS = 60;
const BUCKET_MS = 1_000;

interface CounterState {
  total: number;
  buckets: number[];
  bucketStart: number;
}

function createCounter(now: number): CounterState {
  return { total: 0, buckets: new Array<number>(MINUTE_BUCKETS).fill(0), bucketStart: now };
}

function tickCounter(counter: CounterState, now: number): void {
  if (now - counter.bucketStart >= BUCKET_MS) {
    const elapsed = Math.floor((now - counter.bucketStart) / BUCKET_MS);
    const shift = Math.min(elapsed, MINUTE_BUCKETS);
    for (let i = 0; i < shift; i += 1) {
      counter.buckets.push(0);
      counter.buckets.shift();
    }
    counter.bucketStart += shift * BUCKET_MS;
  }
  counter.buckets[MINUTE_BUCKETS - 1] += 1;
}

function counterTotal(counter: CounterState): number {
  return counter.total;
}

function counterPerMinute(counter: CounterState): number {
  return counter.buckets.reduce((sum, value) => sum + value, 0);
}

export class J10WorkerMetrics {
  private readonly startedAt: Date;
  private readonly now: () => Date;
  private readonly jobsClaimed: CounterState;
  private readonly jobsHeartbeats: CounterState;
  private readonly jobsCompleted: CounterState;
  private readonly jobsFailed: CounterState;
  private readonly eventsRelayed: CounterState;
  private readonly eventsRelaySkipped: CounterState;
  private runsRunning = 0;
  private runsQueued = 0;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
    this.startedAt = this.now();
    const nowMs = this.startedAt.getTime();
    this.jobsClaimed = createCounter(nowMs);
    this.jobsHeartbeats = createCounter(nowMs);
    this.jobsCompleted = createCounter(nowMs);
    this.jobsFailed = createCounter(nowMs);
    this.eventsRelayed = createCounter(nowMs);
    this.eventsRelaySkipped = createCounter(nowMs);
  }

  private bump(counter: CounterState): void {
    counter.total += 1;
    tickCounter(counter, this.now().getTime());
  }

  jobClaimed(): void {
    this.bump(this.jobsClaimed);
  }

  jobHeartbeat(): void {
    this.bump(this.jobsHeartbeats);
  }

  jobCompleted(): void {
    this.bump(this.jobsCompleted);
  }

  jobFailed(): void {
    this.bump(this.jobsFailed);
  }

  eventRelayed(): void {
    this.bump(this.eventsRelayed);
  }

  eventRelaySkipped(): void {
    this.bump(this.eventsRelaySkipped);
  }

  /** États instantanés des runs (recalculés par le scheduler/worker au poll). */
  setRunGauges(running: number, queued: number): void {
    this.runsRunning = running;
    this.runsQueued = queued;
  }

  snapshot(): WorkerMetricsSnapshot {
    return {
      since: this.startedAt.toISOString(),
      counters: {
        jobsClaimed: counterTotal(this.jobsClaimed),
        jobsHeartbeats: counterTotal(this.jobsHeartbeats),
        jobsCompleted: counterTotal(this.jobsCompleted),
        jobsFailed: counterTotal(this.jobsFailed),
        runsRunning: this.runsRunning,
        runsQueued: this.runsQueued,
        eventsRelayed: counterTotal(this.eventsRelayed),
        eventsRelaySkipped: counterTotal(this.eventsRelaySkipped),
      },
      perMinute: {
        jobsClaimed: counterPerMinute(this.jobsClaimed),
        jobsHeartbeats: counterPerMinute(this.jobsHeartbeats),
        jobsCompleted: counterPerMinute(this.jobsCompleted),
        jobsFailed: counterPerMinute(this.jobsFailed),
        eventsRelayed: counterPerMinute(this.eventsRelayed),
        eventsRelaySkipped: counterPerMinute(this.eventsRelaySkipped),
      },
    };
  }

  /** Log structuré périodique (appelé par le scheduler toutes les minutes). */
  logSnapshot(): void {
    logger.info('[J10 metrics]', this.snapshot());
  }
}

/** Instance partagée du process (worker embedded ou dédié, tailer API). */
export const j10WorkerMetrics = new J10WorkerMetrics();
