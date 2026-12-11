import { connectDatabase, disconnectDatabase } from '../config/database';
import { configureLogger, logger } from '../services/logger';
import { GenericWorkflowWorker } from '../services/j10/GenericWorkflowWorker';
import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';
import {
  createRealEffectHandlersFactory,
  j10EffectHandlersEnvWired,
  setJ10EffectHandlersWired,
} from '../services/j10/effectHandlersWiring';
import { resolveJ10WorkerMode } from '../services/j10/workerMode';
import { j10WorkerMetrics } from '../services/j10/workerMetrics';
import { snapshotWorkerMetrics } from '../services/j10/workerMetricsSnapshot.service';
import { checkJ10AlertsOnce } from '../services/j10/j10Alerts.service';

/**
 * Entrypoint du worker J10 DÉDIÉ (US-J10-03 + US-J10-11 Phase 7) — `J10_WORKER_MODE=dedicated`.
 *
 * En dev, le worker est EMBEDDED dans le process API (défaut hors production) ;
 * en prod, ce process séparé consomme la queue durable Mongo
 * (`workflow_queue_jobs`) : claim par lease → exécute → persiste la trace →
 * ack/complete/fail. Lancement : `npm run worker:j10` (backend).
 *
 * US-J10-11 — supervision du process dédié :
 * - toutes les 10 s, le worker persiste un snapshot de ses métriques en mémoire dans
 *   Mongo (`j10_worker_metrics_snapshots`, un document par workerId, TTL 15 min) ;
 *   l'API agrège ces snapshots dans `GET /api/j10/admin/metrics` (multi-process) ;
 * - toutes les 30 s, évaluation des alertes à seuils (backlog queue > 10 min, taux
 *   d'échec runs > 20 % / 5 min, lease expiré non re-claimé) → log structuré `alert:*`.
 *
 * Transfert d'epoch (runbook-j10-03 §7) : l'API n'arrête jamais brutalement
 * l'embedded — en mode `dedicated` le process API ne démarre pas le worker embedded ;
 * les leases expirés des jobs `locked` sont re-claimés par ce process dédié.
 */

const SNAPSHOT_INTERVAL_MS = 10_000;
const ALERT_CHECK_INTERVAL_MS = 30_000;

async function main(): Promise<void> {
  configureLogger();
  const mode = resolveJ10WorkerMode();
  if (mode !== 'dedicated') {
    logger.warn('[J10 worker dedicated] J10_WORKER_MODE n\'est pas "dedicated" — arrêt (utiliser le mode embedded dans le process API)', {
      mode,
    });
    return;
  }
  await connectDatabase();
  // US-J10-21 (C1) : worker dédié avec les VRAIS handlers quand
  // `J10_EFFECT_HANDLERS=wired` — fabrique par run (proxy BFF zero-secret).
  const wired = j10EffectHandlersEnvWired();
  setJ10EffectHandlersWired(wired);
  const store = new WorkflowRuntimeStore();
  const worker = new GenericWorkflowWorker({
    workerId: process.env.J10_WORKER_ID ?? undefined,
    store,
    ...(wired ? { effectHandlersFactory: createRealEffectHandlersFactory({ store }) } : {}),
  });
  worker.start();

  // US-J10-11 : snapshot périodique des métriques (agrégation multi-process côté API).
  const persistSnapshot = async (): Promise<void> => {
    try {
      await snapshotWorkerMetrics({ workerId: worker.id, workerMode: mode, metrics: j10WorkerMetrics });
    } catch (error) {
      logger.warn('[J10 worker dedicated] persistance du snapshot de métriques en échec', {
        workerId: worker.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
  await persistSnapshot();
  const snapshotTimer = setInterval(() => void persistSnapshot(), SNAPSHOT_INTERVAL_MS);

  // US-J10-11 : alertes à seuils (log structuré `alert:*`).
  const runAlertCheck = async (): Promise<void> => {
    try {
      await checkJ10AlertsOnce();
    } catch (error) {
      logger.warn('[J10 worker dedicated] évaluation des alertes en échec', {
        workerId: worker.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const alertTimer = setInterval(() => void runAlertCheck(), ALERT_CHECK_INTERVAL_MS);

  const shutdown = async (signal: string): Promise<void> => {
    logger.info('[J10 worker dedicated] arrêt demandé', { signal });
    clearInterval(snapshotTimer);
    clearInterval(alertTimer);
    await worker.stop();
    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  logger.error('[J10 worker dedicated] erreur fatale', { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
