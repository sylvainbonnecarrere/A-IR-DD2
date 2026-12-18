import { Router, type Request, type RequestHandler, type Response } from 'express';

import { z } from 'zod';

import { j10WebhookRateLimiter } from '../middleware/rateLimiter';

import { TriggerScheduler } from '../services/j10/triggerScheduler.service';
import {
  WebhookReceiver,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  type WebhookSecretResolver,
  vaultWebhookSecretResolver,
} from '../services/j10/webhookReceiver.service';
import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';
import { logger } from '../services/logger';

/**
 * Route webhook J10-RUNTIME (US-J10-08, Phase 5 — Tim) :
 *
 * `POST /api/j10/webhooks/:triggerKey` — PAS de JWT : l'authentification est la
 * signature HMAC (secret lu côté serveur depuis le vault via `webhookSecretRef`).
 *
 * - body LU EN RAW (Buffer) — monté AVANT le parser JSON global (server.ts) ;
 * - headers `x-j10-signature: sha256=<hex>` (HMAC-SHA256 de `<ts>.<rawBody>`) et
 *   `x-j10-timestamp` (ms unix, tolérance 5 min, anti-replay) ;
 * - 202 `{ accepted, runId, replayed }` (enqueue idempotent) ;
 * - 401 signature manquante/invalide ou triggerKey inconnu ;
 * - 400 timestamp expiré/malformé ou signature malformée ;
 * - 409 kill switch ON / déploiement non accepteur de triggers ;
 * - 429 rate limit (par triggerKey + IP) ;
 * - rétention (décision 2026-12-08, US-J10-20) : le payload n'est JAMAIS
 *   persisté — seule son empreinte sha256 sert de clé d'idempotence.
 */

const triggerKeyParamSchema = z.string().trim().min(1).max(300);

export interface J10WebhooksRouterDeps {
  store?: WorkflowRuntimeStore;
  scheduler?: TriggerScheduler;
  receiver?: WebhookReceiver;
  secretResolver?: WebhookSecretResolver;
  rateLimiter?: RequestHandler;
  now?: () => Date;
}

export function createJ10WebhooksRouter(deps: J10WebhooksRouterDeps = {}): Router {
  const router = Router();
  const store = deps.store ?? new WorkflowRuntimeStore();
  const scheduler = deps.scheduler ?? new TriggerScheduler({ store });
  const receiver = deps.receiver ?? new WebhookReceiver(scheduler, store, deps.secretResolver ?? vaultWebhookSecretResolver);
  const rateLimiter = deps.rateLimiter ?? j10WebhookRateLimiter;
  const now = deps.now ?? (() => new Date());

  router.post('/webhooks/:triggerKey', rateLimiter, async (req: Request, res: Response) => {
    try {
      const paramsResult = triggerKeyParamSchema.safeParse(req.params.triggerKey);
      if (!paramsResult.success) {
        return res.status(400).json({ error: 'triggerKey invalide', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      }
      // Body raw (Buffer) exigé : monté avec express.raw avant le parser JSON.
      if (!Buffer.isBuffer(req.body)) {
        return res.status(400).json({
          error: 'Corps brut requis (Content-Type quelconque, lu en raw) — monter la route avant le parser JSON',
          code: 'RAW_BODY_REQUIRED',
        });
      }
      const result = await receiver.receive(
        paramsResult.data,
        req.body,
        {
          signature: req.header(WEBHOOK_SIGNATURE_HEADER),
          timestamp: req.header(WEBHOOK_TIMESTAMP_HEADER),
        },
        now(),
      );
      return res.status(result.status).json(result.body);
    } catch (error) {
      logger.error('[J10WebhooksRoute] POST /webhooks/:triggerKey error', {
        triggerKey: req.params.triggerKey,
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors du traitement du webhook', code: 'WEBHOOK_PROCESS_FAILED' });
    }
  });

  return router;
}

export default createJ10WebhooksRouter();
