import { Router, type RequestHandler } from 'express';

import { requireAuth } from '../middleware/auth.middleware';

import { j10RunsReadRateLimiter } from '../middleware/rateLimiter';

import { getJ10RuntimeStatus, type J10RuntimeStatus } from '../services/j10/runtimeStatus.service';

import { logger } from '../services/logger';

/**
 * US-EZIM-G1-04 (Gate 1) — `GET /api/j10/runtime/status` (read-only, requireAuth,
 * rate limité) : statut GLOBAL du runtime réel, agrégé par
 * `getJ10RuntimeStatus` (wiring + workerMode + sonde storage + sonde Mongo).
 *
 * - 200 `{ effectHandlers, workerMode, storageWritable, mongoVersion, mongoMinimumMajor,
 *   runtimeReady, status, label, causes }` ;
 * - `label` : `Simulation` (stub) / `Runtime prêt` (wired + prérequis OK) /
 *   `Runtime bloqué` (wired, prérequis KO + `causes` en codes courts) ;
 * - JAMAIS de secret ni de chemin absolu : `storageRoot` n'est pas exposé
 *   (booléen `storageWritable` seul), `causes` = codes stables sans détail ;
 * - sonde storage/Mongo KO → 200 dégradé (`Runtime bloqué`), jamais 500 ;
 * - statut global : requireAuth uniquement (pas d'ownership par workflow).
 *
 * Monté dans `server.ts` AVANT les routers `/api/j10` génériques (comme
 * `j10AdminRoutes`) pour éviter tout shadowing de `/runtime/status`.
 */

export interface J10RuntimeStatusRouterDeps {
  rateLimiter?: RequestHandler;
  /** Limiter LECTURE (défaut : j10RunsReadRateLimiter 300/min ; repli sur le limiter injecté en test). */
  readRateLimiter?: RequestHandler;
  /** Défaut : `getJ10RuntimeStatus` avec les sondes réelles du process. */
  getStatus?: () => Promise<J10RuntimeStatus>;
}

export function createJ10RuntimeStatusRouter(deps: J10RuntimeStatusRouterDeps = {}): Router {
  const router = Router();
  // US-QA point 6 : les GET (lectures pollées Supervision) utilisent le read limiter
  // séparé (300/min) ; en test, le limiter injecté reste la référence pour les DEUX.
  const readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter;
  const getStatus = deps.getStatus ?? (() => getJ10RuntimeStatus());

  router.get('/runtime/status', requireAuth, readRateLimiter, async (_req, res) => {
    try {
      const status = await getStatus();
      res.status(200).json(status);
    } catch (error) {
      logger.error('[J10RuntimeStatusRoute] GET /runtime/status error', {
        error: error instanceof Error ? error.message : String(error),
      });
      res.status(500).json({ error: 'Erreur lors de la lecture du statut runtime', code: 'RUNTIME_STATUS_FAILED' });
    }
  });

  return router;
}

const j10RuntimeStatusRoutes = createJ10RuntimeStatusRouter();

export default j10RuntimeStatusRoutes;
