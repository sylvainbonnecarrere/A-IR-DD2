import { Router, type RequestHandler } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { j10RunsRateLimiter } from '../middleware/rateLimiter';
import { j10WorkerMetrics } from '../services/j10/workerMetrics';
import { resolveJ10WorkerMode } from '../services/j10/workerMode';

/**
 * Routes admin J10-RUNTIME (US-J10-17 §5 — métriques minimales) :
 * - `GET /api/j10/admin/metrics` : snapshot des compteurs en mémoire du
 *   process (jobs claims/heartbeats/completes/fails, runs running/queued,
 *   events relayés/ignorés — totaux + par minute) + mode worker.
 *   Réservé au rôle `admin` (401 sans token, 403 si non admin).
 *   Aucun état métier persistant : métriques du process courant uniquement.
 */

export interface J10AdminRouterDeps {
  rateLimiter?: RequestHandler;
  metrics?: typeof j10WorkerMetrics;
}

export function createJ10AdminRouter(deps: J10AdminRouterDeps = {}): Router {
  const router = Router();
  const rateLimiter = deps.rateLimiter ?? j10RunsRateLimiter;
  const metrics = deps.metrics ?? j10WorkerMetrics;

  router.get('/metrics', requireAuth, requireRole(['admin']), rateLimiter, (_req, res) => {
    res.status(200).json({
      workerMode: resolveJ10WorkerMode(),
      metrics: metrics.snapshot(),
    });
  });

  return router;
}

const j10AdminRoutes = createJ10AdminRouter();
export default j10AdminRoutes;
