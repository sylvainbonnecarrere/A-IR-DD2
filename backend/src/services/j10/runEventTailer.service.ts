import mongoose from 'mongoose';
import { WorkflowRunEvent, type IWorkflowRunEvent } from '../../models/WorkflowRunEvent.model';
import { buildRuntimeEvent, type RuntimeEventEnvelope, type RuntimeEventType } from '../../domain/execution/runtimeEvent.contract';
import { getConfiguredRuntimeEventEmitter, type RuntimeEventEmitter } from '../runtimeEventPublisher.service';
import { j10WorkerMetrics, type J10WorkerMetrics } from './workerMetrics';
import { logger } from '../logger';

/**
 * Relais socket des events J10 (US-J10-17 §1) — tailer `WorkflowRunEvent` dans
 * le PROCESS API (embedded OU dedicated : en `dedicated` le worker n'a aucun
 * câblage socket, c'est l'API qui porte le relais).
 *
 * - poll par `_id` croissant (ObjectId mongoose = horodaté à l'insert),
 *   **compatible standalone** — PAS de change stream (exige un replica set) ;
 * - borne de poll configurable (`J10_EVENT_TAILER_POLL_MS`, défaut 1 s) ;
 * - le worker écrit d'abord dans Mongo (`seq` monotone par run) : le relais
 *   n'est qu'un MIROIR, idempotent côté front grâce au `seq` porté dans le
 *   payload (`runId` + `seq` = clé de dédup) ;
 * - mapping event J10 → enveloppe `runtime:event` : aucun chemin absolu ni
 *   donnée sensible (le payload ne transporte que des clés whitelistées du
 *   contrat runtime + le scan « sensitive data » existant re-valide à l'émission) ;
 * - ne démarre/ne s'arrête que proprement avec le serveur (comme
 *   `TriggerScheduler.start()`) et n'émet RIEN si aucun émetteur n'est câblé
 *   (`wsManager` absent → émission comptée `skipped`, jamais d'erreur).
 */

export interface RunEventTailerOptions {
  pollIntervalMs?: number;
  batchSize?: number;
  emitter?: RuntimeEventEmitter | null;
  metrics?: J10WorkerMetrics;
  now?: () => Date;
}

const DEFAULT_POLL_INTERVAL_MS = 1_000;
const DEFAULT_BATCH_SIZE = 200;
const MAX_DEDUPE_ENTRIES = 2_000;

/**
 * Mapping type d'event J10 → type d'event runtime (contrat `runtime:event`).
 * Les `step:*` / `tool:*` / `llm:turn` deviennent des `run:progressed` avec le
 * type d'origine en `stage` (clé whitelistée) — le front reçoit bien un
 * `runtime:event` pour chaque `step:*`.
 */
const J10_TO_RUNTIME_TYPE: Record<string, RuntimeEventType> = {
  'run:queued': 'run:queued',
  'run:started': 'run:started',
  'run:progressed': 'run:progressed',
  'run:waiting_human': 'run:progressed',
  'run:blocked': 'run:progressed',
  'run:human_input': 'run:progressed',
  'run:completed': 'run:completed',
  'run:failed': 'run:failed',
  'run:timed_out': 'run:failed',
  'run:cancelled': 'run:stopped',
  'run:worker_lost': 'run:failed',
  'run:quarantined': 'run:quarantined',
  'step:started': 'run:progressed',
  'step:completed': 'run:progressed',
  'step:failed': 'run:progressed',
  'tool:called': 'run:progressed',
  'tool:completed': 'run:progressed',
  'llm:turn': 'run:progressed',
};

/**
 * Construit l'enveloppe `runtime:event` d'un event J10 persisté.
 * - `workspaceId` = `workflowId` du run (la room socket est keyed par
 *   `Workflow._id` — cf. `WebSocketManager.hasWorkspaceOwnership`) ;
 * - payload whitelisté : `runId`, `workflowId`, `seq`, `nodeId?`, `stage`,
 *   `status`, `message?`, `errorCode?` — jamais de chemin absolu ni de secret
 *   (re-validé par `buildRuntimeEvent` + scan sensitive-data du contrat).
 */
export function mapRunEventToRuntimeEvent(event: IWorkflowRunEvent | LeanRunEvent): RuntimeEventEnvelope {
  const runId = event.runId.toHexString();
  const workflowId = event.workflowId.toHexString();
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const type = J10_TO_RUNTIME_TYPE[event.type] ?? 'run:progressed';
  const isLifecycle = event.type.startsWith('run:');
  const message = typeof payload.message === 'string' && payload.message.trim().length > 0 ? payload.message.trim() : undefined;
  const errorClass = typeof payload.errorClass === 'string' && payload.errorClass.trim().length > 0 ? payload.errorClass.trim() : undefined;
  return buildRuntimeEvent({
    type,
    aggregateType: 'run',
    aggregateId: runId,
    workspaceId: workflowId,
    correlationId: `j10:${runId}:${event.seq}`,
    payload: Object.fromEntries(
      Object.entries({
        runId,
        workflowId,
        seq: event.seq,
        ...(event.nodeId !== undefined && event.nodeId !== null ? { nodeId: event.nodeId } : {}),
        stage: event.type,
        // US-J10-10 : `run:human_input` débloque le run (waiting_human→running) —
        // le statut exposé est `running`, pas le type brut de l'event.
        ...(isLifecycle ? { status: event.type === 'run:human_input' ? 'running' : event.type.slice('run:'.length) } : {}),
        ...(message !== undefined ? { message } : {}),
        ...(errorClass !== undefined ? { errorCode: errorClass } : {}),
      }).filter(([, value]) => value !== undefined),
    ),
    occurredAt: event.occurredAt,
  });
}

/** Forme lean d'un event de run (évite de traîner un Document mongoose). */
export interface LeanRunEvent {
  runId: mongoose.Types.ObjectId;
  workflowId: mongoose.Types.ObjectId;
  seq: number;
  type: string;
  nodeId?: string;
  occurredAt: Date;
  payload: Record<string, unknown>;
}

export class RunEventTailer {
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private readonly emitter: RuntimeEventEmitter | null;
  private readonly metrics: J10WorkerMetrics;
  private readonly now: () => Date;
  private running = false;
  private loopPromise: Promise<void> | null = null;
  private lastEventId: mongoose.Types.ObjectId | null = null;
  /** Dédup (runId, seq) — borne mémoire, rend le relais idempotent. */
  private readonly emittedSeqs = new Map<string, number>();

  constructor(options: RunEventTailerOptions = {}) {
    const envPoll = Number.parseInt(process.env.J10_EVENT_TAILER_POLL_MS ?? '', 10);
    this.pollIntervalMs = options.pollIntervalMs ?? (Number.isSafeInteger(envPoll) && envPoll >= 100 ? envPoll : DEFAULT_POLL_INTERVAL_MS);
    this.batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    this.emitter = options.emitter === undefined ? getConfiguredRuntimeEventEmitter() : options.emitter;
    this.metrics = options.metrics ?? j10WorkerMetrics;
    this.now = options.now ?? (() => new Date());
  }

  get isRunning(): boolean {
    return this.running;
  }

  /**
   * Démarre la boucle en tâche de fond — ne bloque jamais l'appelant.
   * Le curseur démarre au DERNIER event connu : seuls les nouveaux events
   * sont relayés (l'historique 30 j reste disponible en polling HTTP).
   */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.loopPromise = this.runLoop().catch((error: unknown) => {
      logger.error('[J10 event tailer] boucle interrompue (arrêt propre)', {
        error: error instanceof Error ? error.message : String(error),
      });
      this.running = false;
    });
    logger.info('[J10 event tailer] démarré', { pollIntervalMs: this.pollIntervalMs, batchSize: this.batchSize });
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.loopPromise) {
      await this.loopPromise;
      this.loopPromise = null;
    }
    logger.info('[J10 event tailer] arrêté');
  }

  private async runLoop(): Promise<void> {
    await this.initCursor();
    while (this.running) {
      try {
        await this.pollOnce();
      } catch (error) {
        logger.warn('[J10 event tailer] poll en échec (retry au prochain poll)', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }
  }

  /** Curseur = dernier `_id` connu au démarrage (jamais de replay d'historique). */
  private async initCursor(): Promise<void> {
    const last = await WorkflowRunEvent.findOne({}).sort({ _id: -1 }).select({ _id: 1 }).lean();
    this.lastEventId = last?._id ?? null;
  }

  /**
   * UN poll : tous les events d'_id > curseur, par ordre croissant, émis un par
   * un (dédup `runId`+`seq`). Appelable manuellement (tests, QA) — idempotent.
   * Sans curseur (poll manuel hors boucle), part du début de la collection ;
   * la boucle `start()` initialise le curseur au dernier event connu.
   * Renvoie le nombre d'events relayés.
   */
  async pollOnce(): Promise<number> {
    const query = this.lastEventId ? { _id: { $gt: this.lastEventId } } : {};
    const events = await WorkflowRunEvent.find(query).sort({ _id: 1 }).limit(this.batchSize).lean();
    let relayed = 0;
    for (const event of events) {
      this.lastEventId = event._id;
      if (this.relay(event as LeanRunEvent)) relayed += 1;
    }
    return relayed;
  }

  /**
   * Relais d'UN event : dédup (runId, seq) puis émission via l'émetteur.
   * Sans émetteur câblé (wsManager absent) → rien n'est émis (skipped).
   */
  relay(event: LeanRunEvent): boolean {
    const dedupeKey = `${event.runId.toHexString()}:${event.seq}`;
    if (this.emittedSeqs.has(dedupeKey)) {
      this.metrics.eventRelaySkipped();
      return false;
    }
    if (!this.emitter) {
      this.metrics.eventRelaySkipped();
      return false;
    }
    let envelope: RuntimeEventEnvelope;
    try {
      envelope = mapRunEventToRuntimeEvent(event);
    } catch (error) {
      // Payload non conforme au contrat runtime (ex. donnée sensible détectée
      // par le scan) : jamais émis, jamais bloquant.
      logger.warn('[J10 event tailer] event ignoré (mapping refusé)', {
        runId: event.runId.toHexString(),
        seq: event.seq,
        error: error instanceof Error ? error.message : String(error),
      });
      this.metrics.eventRelaySkipped();
      return false;
    }
    const emitted = this.emitter.emitRuntimeEvent(event.workflowId.toHexString(), envelope);
    if (!emitted) {
      this.metrics.eventRelaySkipped();
      return false;
    }
    this.emittedSeqs.set(dedupeKey, event.seq);
    if (this.emittedSeqs.size > MAX_DEDUPE_ENTRIES) {
      const firstKey = this.emittedSeqs.keys().next().value;
      if (firstKey !== undefined) this.emittedSeqs.delete(firstKey);
    }
    this.metrics.eventRelayed();
    return true;
  }
}
