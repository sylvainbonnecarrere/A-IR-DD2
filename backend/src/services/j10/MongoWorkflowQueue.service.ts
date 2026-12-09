import mongoose from 'mongoose';
import { WorkflowQueueJob, type IWorkflowQueueJob, type WorkflowQueueJobErrorClass } from '../../models/WorkflowQueueJob.model';
import { DURABLE_RUN_WRITE_CONCERN } from '../runtime/durableRunWriteConcern';

/**
 * Queue durable Mongo `workflow_queue_jobs` (US-J10-03, Phase 2 — RAPPORT-ARC-1
 * §11 phase 2, critères #5/#6/#7). Aucune `Map` en mémoire : toute l'état de la
 * file vit dans Mongo.
 *
 * - `enqueue` atomique + idempotent par `idempotencyKey` (index unique) : un
 *   double enqueue (webhook rejoué, CRON rejoué) retourne le job existant ;
 * - `claim` atomique par `findOneAndUpdate` : pose le lease (`lockedBy`,
 *   `lockedUntil`) en une seule opération — deux workers concurrents ne peuvent
 *   jamais claim le même job ;
 * - `heartbeat` : prolonge le lease, uniquement pour le détenteur du lease ;
 * - reprise après crash : un job `locked` dont `lockedUntil <= now` est
 *   re-claimable (le worker crashé a abandonné son lease) ;
 * - `complete` / `fail` (avec `errorClass`) : acquittement, uniquement par le
 *   détenteur du lease.
 */

export interface EnqueueJobInput {
  jobId: string;
  runId: string;
  workflowId: string;
  idempotencyKey: string;
  payload?: Record<string, unknown>;
  now?: Date;
}

export type EnqueueJobResult = { kind: 'enqueued'; job: IWorkflowQueueJob } | { kind: 'existing'; job: IWorkflowQueueJob };

export interface ClaimedJob {
  job: IWorkflowQueueJob;
  leaseDurationMs: number;
}

export interface MongoWorkflowQueueOptions {
  leaseDurationMs?: number;
}

const DEFAULT_LEASE_DURATION_MS = 30_000;
const MIN_LEASE_DURATION_MS = 1_000;
const MAX_LEASE_DURATION_MS = 86_400_000;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

export class MongoWorkflowQueue {
  private readonly leaseDurationMs: number;

  constructor(options: MongoWorkflowQueueOptions = {}) {
    const leaseDurationMs = options.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS;
    if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < MIN_LEASE_DURATION_MS || leaseDurationMs > MAX_LEASE_DURATION_MS) {
      throw new RangeError(`leaseDurationMs must be an integer between ${MIN_LEASE_DURATION_MS} and ${MAX_LEASE_DURATION_MS}`);
    }
    this.leaseDurationMs = leaseDurationMs;
  }

  get leaseDuration(): number {
    return this.leaseDurationMs;
  }

  /**
   * Enqueue atomique idempotent : l'index unique `idempotencyKey` rend
   * l'insertion atomique — en cas de course, le perdant reçoit une erreur de
   * doublon et relit le job gagnant (jamais de second job).
   */
  async enqueue(input: EnqueueJobInput): Promise<EnqueueJobResult> {
    const now = input.now ?? new Date();
    const base = {
      jobId: input.jobId,
      runId: new mongoose.Types.ObjectId(input.runId),
      workflowId: new mongoose.Types.ObjectId(input.workflowId),
      idempotencyKey: input.idempotencyKey,
      status: 'pending' as const,
      lockedBy: null,
      lockedUntil: null,
      attempts: 0,
      errorClass: null,
      errorMessage: null,
      payload: input.payload ?? {},
      createdAt: now,
      updatedAt: now,
    };
    try {
      const job = await WorkflowQueueJob.create(base);
      return { kind: 'enqueued', job };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await WorkflowQueueJob.findOne({ idempotencyKey: input.idempotencyKey });
      if (!existing) throw error;
      return { kind: 'existing', job: existing };
    }
  }

  /**
   * Claim atomique (FIFO) : transition `pending -> locked` OU re-claim d'un
   * lease expiré (`locked` + `lockedUntil <= now`), en UNE opération
   * `findOneAndUpdate`. Renvoie null si aucun job n'est claimable.
   */
  async claim(workerId: string, options?: { now?: Date }): Promise<ClaimedJob | null> {
    if (!workerId.trim()) throw new Error('workerId is required');
    const now = options?.now ?? new Date();
    const lockedUntil = new Date(now.getTime() + this.leaseDurationMs);
    const job = await WorkflowQueueJob.findOneAndUpdate(
      {
        $or: [{ status: 'pending' }, { status: 'locked', lockedUntil: { $lte: now } }],
      },
      {
        $set: {
          status: 'locked',
          lockedBy: workerId,
          lockedUntil,
          updatedAt: now,
        },
        $inc: { attempts: 1 },
      },
      {
        returnDocument: 'after',
        sort: { createdAt: 1, _id: 1 },
        writeConcern: DURABLE_RUN_WRITE_CONCERN,
      },
    );
    if (!job) return null;
    return { job, leaseDurationMs: this.leaseDurationMs };
  }

  /** Heartbeat : prolonge le lease, uniquement si le worker détient toujours le lease et qu'il n'est pas expiré. */
  async heartbeat(jobId: string, workerId: string, options?: { now?: Date }): Promise<boolean> {
    const now = options?.now ?? new Date();
    const lockedUntil = new Date(now.getTime() + this.leaseDurationMs);
    const job = await WorkflowQueueJob.findOneAndUpdate(
      {
        jobId,
        status: 'locked',
        lockedBy: workerId,
        lockedUntil: { $gt: now },
      },
      { $set: { lockedUntil, updatedAt: now } },
      { returnDocument: 'after', writeConcern: DURABLE_RUN_WRITE_CONCERN },
    );
    return job !== null;
  }

  /** Ack : termine le job avec succès (uniquement par le détenteur du lease). */
  async complete(jobId: string, workerId: string, options?: { now?: Date }): Promise<boolean> {
    return this.settle(jobId, workerId, { status: 'completed' }, options);
  }

  /** Fail : termine le job en échec avec `errorClass` (uniquement par le détenteur du lease). */
  async fail(
    jobId: string,
    workerId: string,
    errorClass: WorkflowQueueJobErrorClass,
    errorMessage: string,
    options?: { now?: Date },
  ): Promise<boolean> {
    return this.settle(jobId, workerId, { status: 'failed', errorClass, errorMessage: errorMessage.slice(0, 2000) }, options);
  }

  private async settle(jobId: string, workerId: string, set: Record<string, unknown>, options?: { now?: Date }): Promise<boolean> {
    const now = options?.now ?? new Date();
    const job = await WorkflowQueueJob.findOneAndUpdate(
      { jobId, status: 'locked', lockedBy: workerId },
      { $set: { ...set, lockedBy: null, lockedUntil: null, updatedAt: now } },
      { returnDocument: 'after', writeConcern: DURABLE_RUN_WRITE_CONCERN },
    );
    return job !== null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<IWorkflowQueueJob | null> {
    return WorkflowQueueJob.findOne({ idempotencyKey });
  }
}
