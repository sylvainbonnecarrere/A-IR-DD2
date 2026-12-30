import { Router, type RequestHandler } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { j10RunsReadRateLimiter } from '../middleware/rateLimiter';
import { j10WorkerMetrics } from '../services/j10/workerMetrics';
import { resolveJ10WorkerMode } from '../services/j10/workerMode';
import { collectQueueMetrics, listWorkerMetricsSnapshots } from '../services/j10/workerMetricsSnapshot.service';
import { J10_ALERT_THRESHOLDS } from '../services/j10/j10Alerts.service';
import { logger } from '../services/logger';

/**
 * Routes admin J10-RUNTIME (US-J10-17 §5 + US-J10-11 Phase 7 — métriques agrégées) :
 * - `GET /api/j10/admin/metrics` (rôle `admin` ; 401 sans token, 403 si non admin) :
 *   - `metrics` : snapshot en mémoire du process API (compteurs locaux) ;
 *   - `workers` : derniers snapshots persistés dans Mongo par chaque worker DÉDIÉ
 *     (collection `j10_worker_metrics_snapshots`, un document par workerId, TTL) ;
 *   - `queue` : métriques de la queue Mongo (jobs pending/locked/failed/completed,
 *     `staleLocked`, âge du plus vieux job pending = latence de queue, runs
 *     queued/running) ;
 *   - `alerts` : seuils documentés actuellement en vigueur.
 *   Aucun secret, aucun chemin absolu.
 */

export interface J10AdminRouterDeps {
  rateLimiter?: RequestHandler;
  /** Limiter LECTURE (défaut : j10RunsReadRateLimiter 300/min ; repli sur le limiter injecté en test). */
  readRateLimiter?: RequestHandler;
  metrics?: typeof j10WorkerMetrics;
  collectQueue?: () => ReturnType<typeof collectQueueMetrics>;
  listWorkers?: () => ReturnType<typeof listWorkerMetricsSnapshots>;
}

export function createJ10AdminRouter(deps: J10AdminRouterDeps = {}): Router {
  const router = Router();
  // US-QA point 6 : les GET (lectures pollées Supervision) utilisent le read limiter
  // séparé (300/min) ; en test, le limiter injecté reste la référence pour les DEUX.
  const readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter;
  const metrics = deps.metrics ?? j10WorkerMetrics;
  const collectQueue = deps.collectQueue ?? (() => collectQueueMetrics());
  const listWorkers = deps.listWorkers ?? (() => listWorkerMetricsSnapshots());

  router.get('/metrics', requireAuth, requireRole(['admin']), readRateLimiter, async (_req, res) => {
    try {
      const [queue, workers] = await Promise.all([collectQueue(), listWorkers()]);
      res.status(200).json({
        workerMode: resolveJ10WorkerMode(),
        metrics: metrics.snapshot(),
        workers,
        queue,
        alerts: { thresholds: J10_ALERT_THRESHOLDS },
      });
    } catch (error) {
      logger.error('[J10AdminRoute] GET /metrics error', { error: error instanceof Error ? error.message : String(error) });
      res.status(500).json({ error: 'Erreur lors de la lecture des métriques', code: 'METRICS_READ_FAILED' });
    }
  });

  return router;
}

const j10AdminRoutes = createJ10AdminRouter();
export default j10AdminRoutes;
