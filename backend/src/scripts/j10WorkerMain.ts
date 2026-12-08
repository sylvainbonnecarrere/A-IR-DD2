import { connectDatabase, disconnectDatabase } from '../config/database';
import { configureLogger, logger } from '../services/logger';
import { GenericWorkflowWorker } from '../services/j10/GenericWorkflowWorker';
import { resolveJ10WorkerMode } from '../services/j10/workerMode';

/**
 * Entrypoint du worker J10 DÉDIÉ (US-J10-03) — `J10_WORKER_MODE=dedicated`.
 *
 * En dev, le worker est EMBEDDED dans le process API (défaut hors production) ;
 * en prod, ce process séparé consomme la queue durable Mongo
 * (`workflow_queue_jobs`) : claim par lease → exécute → persiste la trace →
 * ack/complete/fail. Lancement : `npm run worker:j10` (backend).
 */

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
  const worker = new GenericWorkflowWorker({ workerId: process.env.J10_WORKER_ID ?? undefined });
  worker.start();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info('[J10 worker dedicated] arrêt demandé', { signal });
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
