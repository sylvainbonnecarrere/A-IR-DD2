/**
 * @file llm-completions.routes.ts
 * @description Route du proxy LLM unifié (J8-SEC / US-SEC-03) :
 * `POST /api/llm/completions` — SSE (`text/event-stream`, `X-Accel-Buffering: no`,
 * flush par chunk via `formatSseFrame`, fin de flux = chunk `done`), ou réponse
 * JSON complète si `stream: false`.
 *
 * Garde-fous : `requireAuth` + Zod (`UnifiedChatRequestSchema`) + rejet 400 de
 * toute clé de secret dans le body (`hasForbiddenSecretKey`) + rate-limit par
 * user (`llmProxyRateLimiter`). `AbortController` sur `req.on('close')` : abort
 * client → interruption du flux amont (stop facturation), distinct de la fin
 * normale (`res.writableEnded`). Aucune clé API n'est jamais loggée ni renvoyée :
 * elle n'existe que dans la portée de `adapter.streamChat(req, apiKey, signal)`.
 */
import { Router, Request, Response, type RequestHandler } from 'express';

import { requireAuth } from '../middleware/auth.middleware';
import { formatZodValidationDetails } from '../middleware/validation.middleware';
import { llmProxyRateLimiter } from '../middleware/rateLimiter';
import { UNIFIED_CHAT_FORBIDDEN_KEY_HINT, UnifiedChatRequestSchema, hasForbiddenSecretKey } from '../domain/llm/unifiedChat.types';
import { SSE_RESPONSE_HEADERS, formatSseFrame } from '../domain/llm/unifiedStream.types';
import { LLMProxyErrorCode, LlmProxyError } from '../domain/llm/llmProxyErrors';
import { LLMOrchestrationProxy, UnifiedChatResponseSchema, llmOrchestrationProxy } from '../services/llm/llmOrchestrationProxy';
import { logger } from '../services/logger';
import { errorMessageOf } from '../utils/errorGuards';
import type { IUser } from '../models/User.model';

export interface LlmCompletionsRouterDeps {
  proxy: LLMOrchestrationProxy;
  rateLimiter: RequestHandler;
}

export function createLlmCompletionsRouter(
  deps: LlmCompletionsRouterDeps = { proxy: llmOrchestrationProxy, rateLimiter: llmProxyRateLimiter },
): Router {
  const router = Router();

  router.post('/completions', requireAuth, deps.rateLimiter, async (req: Request, res: Response) => {
    if (hasForbiddenSecretKey(req.body)) {
      return res.status(400).json(new LlmProxyError(LLMProxyErrorCode.INVALID_REQUEST, UNIFIED_CHAT_FORBIDDEN_KEY_HINT).toJSON());
    }
    const parsed = UnifiedChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(
        new LlmProxyError(LLMProxyErrorCode.INVALID_REQUEST, 'Requête LLM invalide', {
          issues: formatZodValidationDetails(parsed.error),
        }).toJSON(),
      );
    }
    const chatRequest = parsed.data;
    const user = req.user as IUser;

    const controller = new AbortController();
    let clientAborted = false;
    // Détection de l'abort client : `res.on('close')` + `writableEnded` distingue
    // la fermeture normale (réponse terminée) de l'abort client mid-stream.
    // (`req.on('close')` ne convient pas : sur Node >= 16 il se déclenche dès la fin
    // du body de la requête, pas à la fermeture de la socket.)
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
        controller.abort();
      }
    });

    if (!chatRequest.stream) {
      try {
        const response = await deps.proxy.complete(user.id, chatRequest, controller.signal);
        return res.json(UnifiedChatResponseSchema.parse(response));
      } catch (error) {
        if (clientAborted || controller.signal.aborted) return;
        return sendProxyError(res, error, false);
      }
    }

    let headersSent = false;
    let sawDone = false;
    const ensureSseHeaders = () => {
      if (!headersSent) {
        res.writeHead(200, SSE_RESPONSE_HEADERS);
        headersSent = true;
      }
    };

    try {
      for await (const chunk of deps.proxy.stream(user.id, chatRequest, controller.signal)) {
        ensureSseHeaders();
        if (chunk.type === 'done') sawDone = true;
        res.write(formatSseFrame(chunk));
      }
      ensureSseHeaders();
      if (!sawDone) {
        res.write(formatSseFrame({ type: 'done', finishReason: clientAborted ? 'aborted' : 'error' }));
      }
      res.end();
    } catch (error) {
      if (clientAborted || controller.signal.aborted) {
        logger.info('[LLMCompletions] flux interrompu par le client', { userId: user.id, provider: chatRequest.provider });
        if (!res.writableEnded) {
          try {
            ensureSseHeaders();
            if (!sawDone) res.write(formatSseFrame({ type: 'done', finishReason: 'aborted' }));
            res.end();
          } catch {
            // socket client déjà fermé : rien à écrire
          }
        }
        return;
      }
      sendProxyError(res, error, headersSent, sawDone);
    }
  });

  return router;
}

function sendProxyError(res: Response, error: unknown, headersSent: boolean, sawDone = false): void {
  if (error instanceof LlmProxyError) {
    if (error.code === LLMProxyErrorCode.RATE_LIMITED) {
      res.set('Retry-After', '60');
    }
    if (!headersSent) {
      res.status(error.httpStatus ?? 500).json(error.toJSON());
      return;
    }
    if (!sawDone) {
      res.write(formatSseFrame({ type: 'error', code: error.code, message: error.message, retryable: error.retryable }));
    }
    res.end();
    return;
  }
  logger.error('[LLMCompletions] erreur inattendue', { reason: errorMessageOf(error) });
  const fallback = new LlmProxyError(LLMProxyErrorCode.PROVIDER_UPSTREAM_ERROR, 'Erreur interne du proxy LLM');
  if (!headersSent) {
    res.status(502).json(fallback.toJSON());
    return;
  }
  if (!sawDone) {
    res.write(formatSseFrame({ type: 'error', ...fallback.toJSON() }));
  }
  res.end();
}

export default createLlmCompletionsRouter();
