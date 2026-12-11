import { randomUUID } from 'crypto';
import {
  createAgentTurnStateMachine,
  dispatchAgentTurn as dispatchTurn,
  executeAgentTurnEffects as executeEffects,
  isAgentTurnTerminal,
  type AgentHumanInput,
  type AgentTurnEffect,
  type AgentTurnEvent,
  type AgentTurnMachine,
  type AgentTurnTraceEntry,
} from '../../domain/agentTurn/agentTurnStateMachine';
import {
  AgentHumanInputSchema,
  isWorkflowRunTerminalStatus,
  planReplayFromTrace,
  runEffectIdempotencyKey,
  type WorkflowRunStatus,
} from '../../domain/workflow/workflowRun.contract';
import {
  ReleaseNodeOutputSchema,
  type ArtifactRef,
  type ReleaseNodeOutput,
  type ReleaseSnapshot,
} from '../../domain/workflow/workflowRelease.contract';
import { graphDefFromSnapshot, orchestrateGraphRun, type GraphNodeDef } from './graphRunOrchestrator';
import { MongoWorkflowQueue, type ClaimedJob } from './MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from './workflowRuntimeStore';
import { createStubAgentTurnEffectHandlers, effectKeyOf } from './stubAgentTurnEffectHandlers';
import { MAX_WEB_FETCH_ALLOWED_HOSTS, resolveRunAllowedHosts } from './webFetchGuard';

/** Forme minimale d'un lot de handlers d'effets (stub US-J10-03/04 ou réels US-J10-05). */
export interface EffectHandlersBundle {
  handlers: import('../../domain/agentTurn/agentTurnStateMachine').AgentTurnEffectHandlers;
  events: AgentTurnEvent[];
  executedEffectKeys: string[];
  /** Outils connus de la state machine — DOIT venir du bundle (stub vs réel), jamais en dur. */
  knownTools: readonly string[];
  requireHumanForTools?: readonly string[];
}
import { createRunWorkspace, type RunWorkspace } from './runWorkspace';
import { j10WorkerMetrics, type J10WorkerMetrics } from './workerMetrics';
import { logger } from '../logger';
import type { WorkflowQueueJobErrorClass } from '../../models/WorkflowQueueJob.model';

/**
 * Contexte d'effets d'un run (US-J10-06) : `allowedHosts` = allowlist web_fetch
 * résolue pour CE run (snapshot de release ou config run du payload de job) ;
 * `replayOf` = run source quand le job est un replay (effets déjà persistés
 * dans la trace source = sautés, jamais ré-exécutés).
 */
export interface RunEffectContext {
  allowedHosts?: readonly string[];
  replayOf?: string;
  /** US-J10-10 : décision humaine re-dispatchée par la route human-input (job de reprise d'un run `waiting_human`). */
  humanInput?: AgentHumanInput;
}

/**
 * Worker générique J10-RUNTIME (US-J10-03, Phase 2 — RAPPORT-ARC-1 §11, #5/#6/#7).
 *
 * Boucle : claim (lease Mongo) → exécute → persiste les `AgentTurnTraceEntry`
 * (`seq` monotone, clés d'idempotence des effets) → ack/complete/fail avec
 * `errorClass`. Reprise d'un run interrompu (crash worker = lease abandonné) :
 * le job re-claimé est rejoué depuis la trace persistée — les effets déjà
 * persistés (clés `runEffectIdempotencyKey`) ne sont PAS ré-exécutés
 * (insight-02 §4, ARC-1 #13).
 *
 * Le moteur agentique complet arrive en US-J10-05 : ici seuls les adaptateurs
 * de persistance sont réels, les effets passent par le stub borné
 * (`createStubAgentTurnEffectHandlers`).
 *
 * Mode embedded : `start()` ne bloque JAMAIS la boucle Express — la boucle tourne
 * en tâche async de fond et chaque job est isolé (try/catch individuel).
 */

export interface GenericWorkflowWorkerOptions {
  workerId?: string;
  queue?: MongoWorkflowQueue;
  store?: WorkflowRuntimeStore;
  pollIntervalMs?: number;
  leaseDurationMs?: number;
  heartbeatIntervalMs?: number;
  maxTurns?: number;
  /**
   * RunWorkspace (US-J10-04) : répertoire isolé `<storageRoot>/runs/<runId>/`
   * créé à la création du run ; le worker le recoit et garantit son existence
   * avant d'exécuter un job.
   */
  workspace?: RunWorkspace;
  /** Fabrique de handlers d'effets par run — par défaut le stub borné US-J10-03/04. US-J10-05 : les vrais handlers (LLM BFF + web_fetch) sont injectés ici. US-J10-06 : le contexte (allowlist web_fetch, replayOf) est transmis à la fabrique. US-J10-16 : `nodeId` (4e arg) permet une fabrique par nœud en run multi-nœuds. */
  effectHandlersFactory?: (runId: string, workspace: RunWorkspace, context?: RunEffectContext, nodeId?: string) => EffectHandlersBundle;
  now?: () => Date;
  /**
   * US-J10-08 : hook appelé quand un run atteint un statut terminal (completed,
   * failed, cancelled, …) — alimente le circuit breaker des triggers
   * (`TriggerScheduler.recordRunOutcome`).
   */
  onRunSettled?: (runId: string, status: WorkflowRunStatus) => void | Promise<void>;
  /**
   * US-J10-17 : métriques minimales en mémoire (claims/heartbeats/completes/
   * fails) — par défaut l'instance partagée du process.
   */
  metrics?: J10WorkerMetrics;
}

const DEFAULT_POLL_INTERVAL_MS = 1_000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 5_000;
const MAX_LOOP_ITERATIONS = 1_000;

const RUN_STATUS_BY_TURN_STATE: Record<string, WorkflowRunStatus> = {
  done: 'completed',
  error: 'failed',
  waiting_human: 'waiting_human',
  blocked: 'blocked',
};

const JOB_ERROR_CLASS_BY_TURN_ERROR: Record<string, WorkflowQueueJobErrorClass> = {
  provider: 'unknown',
  protocol: 'protocol',
  tool: 'unknown',
};

export class GenericWorkflowWorker {
  private readonly workerId: string;
  private readonly queue: MongoWorkflowQueue;
  private readonly store: WorkflowRuntimeStore;
  private readonly pollIntervalMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly maxTurns: number;
  private readonly workspace: RunWorkspace;
  private readonly effectHandlersFactory: (
    runId: string,
    workspace: RunWorkspace,
    context?: RunEffectContext,
    nodeId?: string,
  ) => EffectHandlersBundle;
  private readonly onRunSettled?: (runId: string, status: WorkflowRunStatus) => void | Promise<void>;
  private readonly metrics: J10WorkerMetrics;
  private readonly now: () => Date;
  private running = false;
  private loopPromise: Promise<void> | null = null;
  /**
   * US-J10-16 : sérialise les appends d'événements de run PAR run — en fan-out,
   * plusieurs nœuds parallèles du même run appendent des `step:*` simultanément ;
   * une chaîne de promesses par runId évite la course sur le `seq` monotone.
   */
  private readonly runEventChains = new Map<string, Promise<unknown>>();
  /** Garde-fou : true si aucune fabrique réelle d'handlers n'est injectée (stub par défaut). */
  private readonly usesDefaultStubHandlers: boolean;

  constructor(options: GenericWorkflowWorkerOptions = {}) {
    this.workerId = options.workerId ?? `j10-worker-${randomUUID()}`;
    this.queue = options.queue ?? new MongoWorkflowQueue({ leaseDurationMs: options.leaseDurationMs });
    this.store = options.store ?? new WorkflowRuntimeStore(this.queue);
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.maxTurns = options.maxTurns ?? 8;
    this.workspace = options.workspace ?? createRunWorkspace();
    this.effectHandlersFactory =
      options.effectHandlersFactory ?? ((runId, workspace) => createStubAgentTurnEffectHandlers({ runId, workspace }));
    this.usesDefaultStubHandlers = options.effectHandlersFactory === undefined;
    if (this.usesDefaultStubHandlers) {
      logger.warn('[J10 worker] aucun effectHandlersFactory injecté — handlers STUB (interdits pour les runs de production, fail-closed)', {
        workerId: this.workerId,
      });
    }
    this.onRunSettled = options.onRunSettled;
    this.metrics = options.metrics ?? j10WorkerMetrics;
    this.now = options.now ?? (() => new Date());
  }

  get id(): string {
    return this.workerId;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Démarre la boucle en tâche de fond — ne bloque jamais l'appelant (mode embedded). */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.loopPromise = this.runLoop().catch((error: unknown) => {
      logger.error('[J10 worker] boucle interrompue (arrêt propre)', {
        workerId: this.workerId,
        error: error instanceof Error ? error.message : String(error),
      });
      this.running = false;
    });
    logger.info('[J10 worker] démarré (embedded)', { workerId: this.workerId, pollIntervalMs: this.pollIntervalMs });
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.loopPromise) {
      await this.loopPromise;
      this.loopPromise = null;
    }
    logger.info('[J10 worker] arrêté', { workerId: this.workerId });
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      let claimed: ClaimedJob | null = null;
      try {
        claimed = await this.queue.claim(this.workerId, { now: this.now() });
      } catch (error) {
        logger.warn('[J10 worker] claim échoué (retry au prochain poll)', {
          workerId: this.workerId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      if (!claimed) {
        await this.sleep(this.pollIntervalMs);
        continue;
      }
      try {
        await this.processJob(claimed);
      } catch (error) {
        // Erreur isolée : le job est fail, la boucle continue (jamais de crash du process API).
        const message = error instanceof Error ? error.message : String(error);
        logger.error('[J10 worker] job en échec', { workerId: this.workerId, jobId: claimed.job.jobId, error: message });
        await this.queue.fail(claimed.job.jobId, this.workerId, 'unknown', message, { now: this.now() }).catch(() => undefined);
        this.metrics.jobFailed();
      }
    }
  }

  /** Traite UN job claimé : claim → exécute → persiste la trace → ack/complete/fail. */
  async processJob(claimed: ClaimedJob): Promise<void> {
    const { job } = claimed;
    this.metrics.jobClaimed();
    const runId = job.runId.toHexString();
    const heartbeat = setInterval(() => {
      void this.queue
        .heartbeat(job.jobId, this.workerId, { now: this.now() })
        .then((ok) => {
          if (ok) this.metrics.jobHeartbeat();
        })
        .catch(() => undefined);
    }, this.heartbeatIntervalMs);
    heartbeat.unref?.();
    try {
      const run = await this.store.findRun(runId);
      if (!run) {
        await this.queue.fail(job.jobId, this.workerId, 'unknown', `run ${runId} introuvable`, { now: this.now() });
        this.metrics.jobFailed();
        return;
      }
      const status = run.status as WorkflowRunStatus;
      // US-J10-06 : le worker respecte `cancelled` — un run annulé (même re-claimé
      // après expiration de lease) n'est JAMAIS repris : le job est acquitté.
      if (isWorkflowRunTerminalStatus(status)) {
        await this.queue.complete(job.jobId, this.workerId, { now: this.now() });
        this.metrics.jobCompleted();
        return;
      }

      // Garde-fou fail-closed : handlers d'effets STUB (aucune fabrique injectée) =
      // INTERDITS pour un run de production (mode 'production' = origins autonomes
      // cron/webhook). Le run échoue proprement (event run:failed errorClass 'config',
      // transition -> failed, job fail) au lieu d'exécuter silencieusement des effets
      // bouchonnés. Le câblage des vrais handlers (contexte par nœud) est suivi en §12.
      if (this.usesDefaultStubHandlers && run.mode === 'production' && (status === 'queued' || status === 'running')) {
        const message = "handlers d'effets stub interdits en production (aucun effectHandlersFactory injecté)";
        logger.error('[J10 worker] ' + message, { workerId: this.workerId, runId });
        await this.store.appendRunEvent(
          { runId, workflowId: run.workflowId.toHexString(), seq: run.seq },
          { type: 'run:failed', payload: { errorClass: 'security', message } },
        );
        await this.store.transitionRun(runId, status, 'failed', { finishedAt: this.now() }, this.now());
        await this.queue.fail(job.jobId, this.workerId, 'security', message, { now: this.now() });
        this.metrics.jobFailed();
        await this.onRunSettled?.(runId, 'failed');
        return;
      }

      // US-J10-06 : contexte d'effets du run — allowlist web_fetch (snapshot de
      // release si run de release, sinon config run du payload de job) et
      // `replayOf` quand le job rejoue un run depuis sa trace.
      const payload = (job.payload ?? {}) as Record<string, unknown>;
      const replayOf = typeof payload.replayOf === 'string' && /^[a-f\d]{24}$/i.test(payload.replayOf) ? payload.replayOf : undefined;
      const runConfigAllowlist = Array.isArray(payload.allowedHosts)
        ? payload.allowedHosts.filter((h): h is string => typeof h === 'string').slice(0, MAX_WEB_FETCH_ALLOWED_HOSTS)
        : [];
      const release = run.releaseId ? await this.store.findRelease(run.releaseId.toHexString()) : null;
      const allowedHosts = resolveRunAllowedHosts(
        release ? release.snapshot.networkPolicy.webFetchAllowlist : null,
        runConfigAllowlist,
        run.releaseId !== null,
      );
      // US-J10-10 : job de reprise d'un run `waiting_human` — la décision humaine
      // est lue depuis le payload du job (validée par le schéma du contrat domaine,
      // jamais de confiance dans le brut) et injectée dans le contexte d'effets.
      let humanInput: AgentHumanInput | undefined;
      if (payload.humanInput !== undefined) {
        const parsedHumanInput = AgentHumanInputSchema.safeParse(payload.humanInput);
        if (parsedHumanInput.success) {
          humanInput = parsedHumanInput.data;
        } else {
          logger.warn('[J10 worker] payload humanInput invalide ignoré', { workerId: this.workerId, runId });
        }
      }
      const effectContext: RunEffectContext = {
        allowedHosts,
        ...(replayOf !== undefined ? { replayOf } : {}),
        ...(humanInput !== undefined ? { humanInput } : {}),
      };

      // US-J10-04 : le worker recoit le RunWorkspace a la creation du run et
      // garantit le repertoire isole avant toute execution d'effets.
      await this.workspace.ensureRunDir(runId);

      if (status === 'queued') {
        await this.store.transitionRun(runId, 'queued', 'running', { startedAt: this.now() }, this.now());
        await this.store.appendRunEvent(
          { runId, workflowId: run.workflowId.toHexString(), seq: run.seq },
          { type: 'run:started', payload: { message: 'run démarré par le worker J10', stage: 'worker' } },
        );
      }

      // US-J10-16 : run multi-nœuds quand le run a un graphe (release ou brouillon V2) ;
      // sinon la tranche verticale historique (1 tour agentique) est inchangée.
      const graph = await this.loadRunGraph(run);
      const outcome =
        graph !== null && graph.nodes.length > 0
          ? await this.executeGraphRun(runId, run, graph, effectContext)
          : await this.executeRun(runId, effectContext);
      const runStatus = RUN_STATUS_BY_TURN_STATE[outcome.state] ?? 'failed';

      const reloaded = await this.store.findRun(runId);
      const currentSeq = reloaded?.seq ?? 0;
      if (outcome.state === 'cancelled') {
        // US-J10-06 : annulation propre — effets non exécutés stoppés au
        // checkpoint, trace conservée, transition running→cancelled si la route
        // ne l'a pas déjà fait (job acquitté dans tous les cas).
        try {
          if (reloaded && !isWorkflowRunTerminalStatus(reloaded.status as WorkflowRunStatus)) {
            await this.store.appendRunEvent(
              { runId, workflowId: run.workflowId.toHexString(), seq: reloaded.seq },
              { type: 'run:cancelled', payload: { message: outcome.message } },
            );
            await this.store.transitionRun(
              runId,
              reloaded.status as WorkflowRunStatus,
              'cancelled',
              { finishedAt: this.now() },
              this.now(),
            );
          }
        } catch (error) {
          logger.warn('[J10 worker] transition cancelled en course (déjà annulé ?)', {
            workerId: this.workerId,
            runId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        await this.queue.complete(job.jobId, this.workerId, { now: this.now() });
        this.metrics.jobCompleted();
        await this.onRunSettled?.(runId, 'cancelled');
      } else if (outcome.state === 'done') {
        await this.store.appendRunEvent(
          { runId, workflowId: run.workflowId.toHexString(), seq: currentSeq },
          { type: 'run:completed', payload: { message: outcome.message } },
        );
        await this.store.transitionRun(runId, 'running', 'completed', { finishedAt: this.now() }, this.now());
        await this.queue.complete(job.jobId, this.workerId, { now: this.now() });
        this.metrics.jobCompleted();
        await this.onRunSettled?.(runId, 'completed');
      } else if (outcome.state === 'error') {
        const errorClass = JOB_ERROR_CLASS_BY_TURN_ERROR[outcome.errorClass ?? 'protocol'] ?? 'unknown';
        await this.store.appendRunEvent(
          { runId, workflowId: run.workflowId.toHexString(), seq: currentSeq },
          { type: 'run:failed', payload: { errorClass, message: outcome.message } },
        );
        await this.store.transitionRun(runId, 'running', 'failed', { finishedAt: this.now() }, this.now());
        await this.queue.fail(job.jobId, this.workerId, errorClass, outcome.message, { now: this.now() });
        this.metrics.jobFailed();
        await this.onRunSettled?.(runId, 'failed');
      } else {
        await this.store.appendRunEvent(
          { runId, workflowId: run.workflowId.toHexString(), seq: currentSeq },
          { type: runStatus === 'waiting_human' ? 'run:waiting_human' : 'run:blocked', payload: { message: outcome.message } },
        );
        await this.store.transitionRun(runId, 'running', runStatus, undefined, this.now());
        await this.queue.complete(job.jobId, this.workerId, { now: this.now() });
        this.metrics.jobCompleted();
      }
      logger.info('[J10 worker] run traité', { workerId: this.workerId, runId, runStatus });
    } finally {
      clearInterval(heartbeat);
    }
  }

  /**
   * Exécute (ou reprend) le tour agentique d'un run. Reprise après crash :
   * la machine est restaurée depuis le dernier checkpoint de la trace et les
   * effets déjà persistés (clés d'idempotence) sont sautés — jamais ré-exécutés.
   * US-J10-06 : un run REPLAY (`ctx.replayOf`) amorce les effets sautés depuis
   * la trace du run source (clés d'idempotence recalculées pour ce runId +
   * clés d'effet), et un run annulé (`cancelled`) est stoppé au prochain
   * checkpoint sans exécuter d'effet supplémentaire.
   */
  private async executeRun(
    runId: string,
    ctx: RunEffectContext = {},
  ): Promise<{ state: string; message: string; errorClass?: string; answer?: string }> {
    const trace = await this.store.listTrace(runId);
    const bundle = this.effectHandlersFactory(runId, this.workspace, ctx);
    const persistedKeys = new Set(trace.flatMap((entry) => entry.effectIdempotencyKeys));
    let persistedEffectKeys: Set<string> | undefined;
    if (ctx.replayOf) {
      const sourceTrace = await this.store.listTrace(ctx.replayOf);
      for (const sourceEntry of sourceTrace) {
        for (const sourceEffect of sourceEntry.effects as AgentTurnEffect[]) {
          const key = effectKeyOf(sourceEffect);
          persistedKeys.add(runEffectIdempotencyKey(runId, sourceEntry.seq, key));
          (persistedEffectKeys ??= new Set<string>()).add(key);
        }
      }
      logger.info('[J10 worker] replay : effets persistés du run source sautés', {
        runId,
        replayOf: ctx.replayOf,
        skipped: persistedEffectKeys?.size ?? 0,
      });
    }

    let machine: AgentTurnMachine;
    const seqCounter = { seq: trace.length };
    const pending: AgentTurnEvent[] = [];

    if (trace.length > 0) {
      const last = trace[trace.length - 1];
      machine = last.machineSnapshot as AgentTurnMachine;
      const plan = planReplayFromTrace({
        runId,
        trace: trace.map((entry) => ({ seq: entry.seq, type: entry.event as never })),
        persistedIdempotencyKeys: [...persistedKeys],
        effectKeysForEvent: (event) => {
          const entry = trace.find((t) => t.seq === event.seq);
          return entry ? entry.effects.map((effect) => effectKeyOf(effect as never)) : [event.type];
        },
      });
      logger.info('[J10 worker] reprise par replay de la trace', { runId, persisted: plan.skipped.length, aExecuter: plan.execute.length });
    } else {
      machine = createAgentTurnStateMachine({
        maxTurns: this.maxTurns,
        knownTools: bundle.knownTools,
        requireHumanForTools: bundle.requireHumanForTools ?? [],
      });
      const dispatched = dispatchTurn(machine, { type: 'start' });
      machine = dispatched.machine;
      pending.push(
        ...(await this.executeAndPersist(runId, dispatched.entry, machine, seqCounter, persistedKeys, bundle, persistedEffectKeys)),
      );
    }

    // US-J10-10 : reprise d'un run `waiting_human` — la décision humaine portée
    // par le job de re-dispatch est consommée comme événement `human_input`
    // (state machine US-J10-13 : unblock → reprise du run).
    if (machine.state === 'waiting_human' && ctx.humanInput !== undefined) {
      pending.push({ type: 'human_input', input: ctx.humanInput });
    }

    return this.driveTurnLoop(runId, machine, pending, seqCounter, persistedKeys, bundle, persistedEffectKeys);
  }

  /**
   * US-J10-16 : graphe d'exécution d'un run — snapshot de la release (run
   * autonome) ou graphe V2 brouillon (run interactif). `null` = pas de graphe
   * persisté → tranche verticale historique (1 tour agentique).
   */
  private async loadRunGraph(run: {
    releaseId: unknown;
    workflowId: { toHexString(): string };
    mode: string;
  }): Promise<Pick<ReleaseSnapshot, 'nodes' | 'edges'> | null> {
    try {
      if (run.releaseId) {
        const release = await this.store.findRelease((run.releaseId as { toHexString(): string }).toHexString());
        if (release) {
          const snapshot = release.snapshot as ReleaseSnapshot;
          return { nodes: snapshot.nodes, edges: snapshot.edges };
        }
        return null;
      }
      if (run.mode === 'interactive') {
        return this.store.findDraftGraph(run.workflowId.toHexString());
      }
      return null;
    } catch (error) {
      logger.warn('[J10 worker] chargement du graphe du run en échec — repli tranche verticale', {
        workerId: this.workerId,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * US-J10-16 : exécute un run multi-nœuds via l'orchestrateur de graphe
   * (parcours topologique déterministe, branches conditionnelles, fan-out borné
   * par `maxConcurrentRuns` du déploiement, join, stratégies d'échec par nœud,
   * chaînage d'artefacts hash-vérifiés dans le RunWorkspace).
   */
  private async executeGraphRun(
    runId: string,
    run: { workflowId: { toHexString(): string } },
    graph: Pick<ReleaseSnapshot, 'nodes' | 'edges'>,
    ctx: RunEffectContext,
  ): Promise<{ state: string; message: string; errorClass?: string }> {
    const workflowId = run.workflowId.toHexString();
    const deployment = await this.store.findDeployment(workflowId).catch(() => null);
    const maxConcurrentRuns = deployment?.maxConcurrentRuns ?? 1;

    const outputPath = (nodeId: string): string => `output/nodes/${nodeId}/result.json`;

    const readNodeOutput = async (nodeId: string): Promise<ReleaseNodeOutput | null> => {
      try {
        if ((await this.workspace.findArtifact(runId, outputPath(nodeId))) === null) return null;
        const { data } = await this.workspace.readArtifact(runId, outputPath(nodeId));
        return ReleaseNodeOutputSchema.parse(JSON.parse(data.toString('utf-8')));
      } catch {
        return null;
      }
    };

    const writeNodeOutput = async (output: ReleaseNodeOutput): Promise<ArtifactRef> => {
      const written = await this.workspace.writeArtifact(runId, outputPath(output.nodeId), JSON.stringify(output), 'application/json');
      return {
        relativePath: written.metadata.relativePath,
        sha256: written.metadata.sha256,
        contentType: written.metadata.contentType,
        sizeBytes: written.metadata.sizeBytes,
      };
    };

    const appendStepEvent = async (
      type: 'step:started' | 'step:completed' | 'step:failed',
      nodeId: string,
      payload: Record<string, unknown>,
    ): Promise<void> => {
      const append = async (): Promise<void> => {
        const current = await this.store.findRun(runId);
        await this.store.appendRunEvent({ runId, workflowId, seq: current?.seq ?? 0 }, { type, nodeId, payload });
      };
      const previous = this.runEventChains.get(runId) ?? Promise.resolve();
      const chained = previous.then(append, append);
      this.runEventChains.set(
        runId,
        chained.catch(() => undefined),
      );
      await chained;
    };

    // US-J10-16 : compteur `seq` de trace + clés d'idempotence PARTAGÉS entre tous
    // les nœuds du run — en fan-out (nœuds parallèles), chaque nœud a son propre
    // tour mais la trace du run reste strictement monotone (index unique runId+seq).
    const initialTrace = await this.store.listTrace(runId);
    const sharedSeqCounter = { seq: initialTrace.length };
    const sharedPersistedKeys = new Set(initialTrace.flatMap((entry) => entry.effectIdempotencyKeys));

    const executeNode = async (
      node: GraphNodeDef,
      inputs: ArtifactRef[],
    ): Promise<{
      status: 'completed' | 'failed';
      data: Record<string, unknown>;
      artifacts: ArtifactRef[];
      errorClass?: string;
      message?: string;
    }> => {
      // US-J10-17 : isolation d'erreur par nœud EN FAN-OUT — un throw d'un nœud
      // parallèle ne doit ni casser les autres nœuds du run, ni la boucle
      // worker, ni les appends d'events des autres nœuds : il est converti ici
      // en résultat `failed` (l'orchestrateur isole à son tour chaque nœud).
      try {
        await appendStepEvent('step:started', node.nodeId, { message: `nœud '${node.nodeId}' démarré` });
        const outcome = await this.executeNodeTurn(runId, node, ctx, sharedSeqCounter, sharedPersistedKeys);
        if (outcome.state === 'done') {
          await appendStepEvent('step:completed', node.nodeId, { message: outcome.message });
          return { status: 'completed', data: { answer: outcome.answer ?? outcome.message, inputs }, artifacts: [] };
        }
        const errorClass = outcome.errorClass ?? 'unknown';
        await appendStepEvent('step:failed', node.nodeId, { message: outcome.message, errorClass: errorClass as never });
        return { status: 'failed', data: {}, artifacts: [], errorClass, message: outcome.message };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error('[J10 worker] nœud throwé en fan-out — isolé', {
          workerId: this.workerId,
          runId,
          nodeId: node.nodeId,
          error: message,
        });
        await appendStepEvent('step:failed', node.nodeId, { message: 'échec isolé du nœud', errorClass: 'unknown' }).catch(() => undefined);
        return { status: 'failed', data: {}, artifacts: [], errorClass: 'unknown', message };
      }
    };

    const outcome = await orchestrateGraphRun(graphDefFromSnapshot(graph), {
      maxConcurrentRuns,
      executeNode,
      writeNodeOutput,
      readNodeOutput,
    });

    logger.info('[J10 worker] run multi-nœuds terminé', {
      workerId: this.workerId,
      runId,
      status: outcome.status,
      nodes: outcome.nodeResults.map((r) => `${r.nodeId}:${r.status}`),
    });

    if (outcome.status === 'failed') {
      return { state: 'error', message: outcome.message, errorClass: outcome.errorClass };
    }
    return { state: 'done', message: outcome.message };
  }

  /**
   * US-J10-16 : exécute le tour agentique d'UN nœud du graphe (machine à états
   * dédiée au nœud, trace taguée `nodeId`). Reprise : si la dernière entrée de
   * trace de CE nœud existe, la machine est restaurée depuis son checkpoint.
   */
  private async executeNodeTurn(
    runId: string,
    node: GraphNodeDef,
    ctx: RunEffectContext,
    seqCounter: { seq: number },
    persistedKeys: Set<string>,
  ): Promise<{ state: string; message: string; errorClass?: string; answer?: string }> {
    const trace = await this.store.listTrace(runId);
    const bundle = this.effectHandlersFactory(runId, this.workspace, ctx, node.nodeId);
    const pending: AgentTurnEvent[] = [];

    const nodeEntries = trace.filter((entry) => entry.nodeId === node.nodeId);
    let machine: AgentTurnMachine;
    const lastSnapshot = nodeEntries.length > 0 ? (nodeEntries[nodeEntries.length - 1].machineSnapshot as AgentTurnMachine) : null;
    // Reprise uniquement si le checkpoint restauré est NON terminal — sinon
    // (retry US-J10-16) on repart d'une machine neuve pour retenter le nœud.
    if (lastSnapshot !== null && !isAgentTurnTerminal(lastSnapshot.state)) {
      machine = lastSnapshot;
    } else {
      machine = createAgentTurnStateMachine({
        maxTurns: this.maxTurns,
        knownTools: bundle.knownTools,
        requireHumanForTools: bundle.requireHumanForTools ?? [],
      });
      const dispatched = dispatchTurn(machine, { type: 'start' });
      machine = dispatched.machine;
      pending.push(
        ...(await this.executeAndPersist(runId, dispatched.entry, machine, seqCounter, persistedKeys, bundle, undefined, node.nodeId)),
      );
    }
    // US-J10-10 : reprise d'un nœud `waiting_human` (run multi-nœuds) — même
    // injection de la décision humaine que la tranche verticale.
    if (machine.state === 'waiting_human' && ctx.humanInput !== undefined) {
      pending.push({ type: 'human_input', input: ctx.humanInput });
    }
    return this.driveTurnLoop(runId, machine, pending, seqCounter, persistedKeys, bundle, undefined, node.nodeId);
  }

  /**
   * Boucle commune de conduite d'une machine à états agentique jusqu'à un état
   * terminal / attente (US-J10-16 : partagée entre la tranche verticale 1 nœud
   * et chaque nœud d'un run multi-nœuds).
   */
  private async driveTurnLoop(
    runId: string,
    machine: AgentTurnMachine,
    pending: AgentTurnEvent[],
    seqCounter: { seq: number },
    persistedKeys: Set<string>,
    bundle: EffectHandlersBundle,
    persistedEffectKeys?: Set<string>,
    nodeId?: string,
  ): Promise<{ state: string; message: string; errorClass?: string; answer?: string }> {
    let iterations = 0;
    while (!isAgentTurnTerminal(machine.state) && machine.state !== 'waiting_human' && machine.state !== 'blocked') {
      // US-J10-06 : checkpoint d'annulation — un run passé à `cancelled` (par la
      // route) est stoppé ici, avant toute exécution d'effet supplémentaire.
      const currentRun = await this.store.findRun(runId);
      if (currentRun && currentRun.status === 'cancelled') {
        return { state: 'cancelled', message: 'run annulé — effets non exécutés stoppés au checkpoint' };
      }
      if (pending.length === 0) {
        // Reprise : l'état restauré attend un événement dont l'effet est déjà
        // persisté — on re-délivre le résultat SANS ré-exécuter l'effet.
        const resumed = this.synthesizeResumeEvent(machine);
        if (!resumed) break;
        pending.push(resumed);
      }
      const event = pending.shift() as AgentTurnEvent;
      const dispatched = dispatchTurn(machine, event);
      machine = dispatched.machine;
      pending.push(
        ...(await this.executeAndPersist(runId, dispatched.entry, machine, seqCounter, persistedKeys, bundle, persistedEffectKeys, nodeId)),
      );
      if (++iterations > MAX_LOOP_ITERATIONS) {
        throw new Error(`Agent turn loop exceeded ${MAX_LOOP_ITERATIONS} iterations for run ${runId}`);
      }
    }

    if (machine.state === 'done') {
      // US-J10-16 : la réponse finale du nœud (dernier message assistant du
      // transcript) est transmise comme `data.answer` aux nœuds aval.
      const lastAssistant = [...machine.transcript].reverse().find((message) => message.role === 'assistant');
      return { state: 'done', message: 'tour agentique terminé (stub US-J10-03)', answer: lastAssistant?.content };
    }
    if (machine.state === 'error') {
      return { state: 'error', message: machine.lastError?.message ?? 'erreur inconnue', errorClass: machine.lastError?.errorClass };
    }
    return {
      state: machine.state,
      message: machine.blockedReason ?? machine.humanContract?.question ?? `run en attente (${machine.state})`,
    };
  }

  /** Exécute les effets NON persistés de l'entrée, persiste la trace (seq+1) + checkpoint, renvoie les événements produits. US-J10-06 : `persistedEffectKeys` (replay depuis un run source) fait aussi sauter un effet dont la clé d'effet est déjà persistée. US-J10-16 : `nodeId` taggue l'entrée de trace en run multi-nœuds. */
  private async executeAndPersist(
    runId: string,
    entry: AgentTurnTraceEntry,
    machineAfter: AgentTurnMachine,
    seqCounter: { seq: number },
    persistedKeys: Set<string>,
    stub: EffectHandlersBundle,
    persistedEffectKeys?: Set<string>,
    nodeId?: string,
  ): Promise<AgentTurnEvent[]> {
    const seq = seqCounter.seq + 1;
    seqCounter.seq = seq;
    const keys = entry.effects.map((effect) => runEffectIdempotencyKey(runId, seq, effectKeyOf(effect)));
    const toExecute = entry.effects.filter(
      (effect, index) => !persistedKeys.has(keys[index]) && !persistedEffectKeys?.has(effectKeyOf(effect)),
    );
    stub.events.length = 0;
    const failEvents = await executeEffects(toExecute, stub.handlers);
    await this.store.appendTraceEntry(runId, { ...entry, seq, machineSnapshot: machineAfter }, keys, nodeId);
    for (const key of keys) persistedKeys.add(key);
    return [...failEvents, ...stub.events];
  }

  /** Re-délivre un résultat d'effet déjà persisté (replay) sans ré-exécuter l'effet. */
  private synthesizeResumeEvent(machine: AgentTurnMachine): AgentTurnEvent | null {
    if (machine.state === 'running') {
      return { type: 'llm_result', result: { kind: 'final', text: '[j10-stub] replayed final answer' } };
    }
    if (machine.state === 'tool_call') {
      const toolCall = machine.pendingToolCalls[0];
      if (!toolCall) return null;
      return {
        type: 'tool_result',
        result: { toolCallId: toolCall.toolCallId, status: 'success', output: { stub: true, replayed: true } },
      };
    }
    return null;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
