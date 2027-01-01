// Rate limiting pour les routes LMStudio
import { logger } from '../services/logger';
import rateLimit, { ipKeyGenerator, type RateLimitRequestHandler } from 'express-rate-limit';
import { LMSTUDIO_CONFIG } from '../config/lmstudio.config';
import { LLMProxyErrorCode, LlmProxyError } from '../domain/llm/llmProxyErrors';
import type { IUser } from '../models/User.model';

/**
 * Rate limiter global pour toutes les routes LMStudio
 * Limite : 60 requêtes par minute par IP
 */
export const lmstudioRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: LMSTUDIO_CONFIG.MAX_REQUESTS_PER_MINUTE,
  message: {
    error: 'Too many requests to LMStudio proxy',
    details: `Maximum ${LMSTUDIO_CONFIG.MAX_REQUESTS_PER_MINUTE} requests per minute allowed. Please try again later.`,
    retryAfter: '60 seconds',
  },
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable `X-RateLimit-*` headers

  // Skip successful requests from counting (optionnel)
  // skipSuccessfulRequests: false,

  // Skip failed requests from counting (optionnel)
  // skipFailedRequests: false,

  // Ne PAS utiliser keyGenerator custom pour éviter l'erreur IPv6
  // express-rate-limit gère automatiquement IPv4 et IPv6

  // Handler custom pour logging
  handler: (req, res) => {
    logger.warn(`[LMStudio Proxy] Rate limit exceeded for IP: ${req.ip}`);
    res.status(429).json({
      error: 'Too many requests',
      details: `Maximum ${LMSTUDIO_CONFIG.MAX_REQUESTS_PER_MINUTE} requests per minute allowed`,
      retryAfter: '60 seconds',
    });
  },
});

/**
 * Rate limiter pour les routes credentials LLM (J8-SEC / US-SEC-02)
 * Limite : 60 requêtes par minute par IP
 */
export const llmCredentialsRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: {
    error: 'Too many credentials requests',
    details: 'Maximum 60 credentials requests per minute allowed',
    retryAfter: '60 seconds',
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn(`[LLM Credentials] Rate limit exceeded for IP: ${req.ip}`);
    res.status(429).json({
      error: 'Too many requests',
      details: 'Maximum 60 credentials requests per minute allowed',
      retryAfter: '60 seconds',
    });
  },
});

/**
 * Rate limiter strict pour les endpoints coûteux (chat/completions)
 * Limite : 30 requêtes par minute (plus strict)
 */
export const strictRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30, // Plus strict pour le streaming
  message: {
    error: 'Too many chat requests',
    details: 'Maximum 30 chat requests per minute allowed',
    retryAfter: '60 seconds',
  },
  standardHeaders: true,
  legacyHeaders: false,
  // Ne PAS utiliser keyGenerator custom pour éviter l'erreur IPv6
  handler: (req, res) => {
    logger.warn(`[LMStudio Proxy] Strict rate limit exceeded for IP: ${req.ip}`);
    res.status(429).json({
      error: 'Too many chat requests',
      details: 'Maximum 30 chat completion requests per minute allowed',
      retryAfter: '60 seconds',
    });
  },
});

/**
 * Rate limiter du proxy LLM unifié `POST /api/llm/completions` (J8-SEC / US-SEC-03),
 * par utilisateur (clé = userId JWT, repli IP). Limite configurable par env
 * `LLM_PROXY_RATE_LIMIT_PER_MIN` (défaut 30 ; valeur basse 5 en `NODE_ENV=test`).
 * Réponse 429 au format d'erreur stable du contrat (`RATE_LIMITED` + `Retry-After`).
 */
export function resolveLlmProxyRateLimitPerMin(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.LLM_PROXY_RATE_LIMIT_PER_MIN;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return env.NODE_ENV === 'test' ? 5 : 30;
}

export function createLlmProxyRateLimiter(max: number = resolveLlmProxyRateLimitPerMin()): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: (req) => {
      const user = req.user as IUser | undefined;
      if (user?.id) return `user:${user.id}`;
      return req.ip ? ipKeyGenerator(req.ip) : 'unknown';
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const user = req.user as IUser | undefined;
      logger.warn('[LLM Proxy] Rate limit exceeded', { userId: user?.id ?? null });
      const error = new LlmProxyError(LLMProxyErrorCode.RATE_LIMITED, `Limite de ${max} requêtes/minute atteinte pour le proxy LLM`);
      res.set('Retry-After', '60');
      res.status(429).json(error.toJSON());
    },
  });
}

export const llmProxyRateLimiter = createLlmProxyRateLimiter();

/**
 * Rate limiter des routes J10-RUNTIME (`/api/j10/runs/...`, US-J10-04) :
 * par utilisateur (clé = userId JWT, repli IP via ipKeyGenerator), 60 req/min
 * (5 en `NODE_ENV=test`). Configurable par env `J10_RUNS_RATE_LIMIT_PER_MIN`.
 * Réponse 429 JSON stable.
 */
export function resolveJ10RunsRateLimitPerMin(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.J10_RUNS_RATE_LIMIT_PER_MIN;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return env.NODE_ENV === 'test' ? 5 : 60;
}

export function createJ10RunsRateLimiter(max: number = resolveJ10RunsRateLimitPerMin()): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: (req) => {
      const user = req.user as IUser | undefined;
      if (user?.id) return `user:${user.id}`;
      return req.ip ? ipKeyGenerator(req.ip) : 'unknown';
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const user = req.user as IUser | undefined;
      logger.warn('[J10 runs] Rate limit exceeded', { userId: user?.id ?? null });
      res.set('Retry-After', '60');
      res.status(429).json({ error: 'Too many requests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
    },
  });
}

export const j10RunsRateLimiter = createJ10RunsRateLimiter();

/**
 * Rate limiter LECTURE des routes J10-RUNTIME (US-QA point 6, 2026-12-30) :
 * SÉPARÉ du limiter de mutation `j10RunsRateLimiter` (60 req/min) pour que les
 * lectures pollées par le panneau Supervision ne soient pas bridées (429 console
 * récurrents bloquants DoD §8). Par utilisateur (clé = userId JWT, repli IP via
 * ipKeyGenerator), **300 req/min** par défaut (50 en `NODE_ENV=test`).
 * Configurable par env `J10_RUNS_READ_RATE_LIMIT_PER_MIN` (pattern insight-27 A3).
 * Les lectures sont idempotentes et l'ownership (404/403 anti-oracle) est
 * inchangé — pas d'énumération supplémentaire possible au-delà de l'existant.
 * Réponse 429 JSON stable (même contrat que le limiter de mutation).
 */
export function resolveJ10RunsReadRateLimitPerMin(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.J10_RUNS_READ_RATE_LIMIT_PER_MIN;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return env.NODE_ENV === 'test' ? 50 : 300;
}

export function createJ10RunsReadRateLimiter(max: number = resolveJ10RunsReadRateLimitPerMin()): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: (req) => {
      const user = req.user as IUser | undefined;
      if (user?.id) return `user:${user.id}`;
      return req.ip ? ipKeyGenerator(req.ip) : 'unknown';
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const user = req.user as IUser | undefined;
      logger.warn('[J10 runs read] Rate limit exceeded', { userId: user?.id ?? null });
      res.set('Retry-After', '60');
      res.status(429).json({ error: 'Too many requests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
    },
  });
}

export const j10RunsReadRateLimiter = createJ10RunsReadRateLimiter();

/**
 * Rate limiter LECTURE des routes d'auth (lot L2, 2026-12-31) : `GET /api/auth/me`
 * fait de l'autorisation (requireAuth) — CodeQL "Missing rate limiting" sinon.
 * Par utilisateur (clé = userId JWT, repli IP), 60 req/min (300 en NODE_ENV=test).
 */
export const authReadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 300 : 60,
  keyGenerator: (req) => {
    const user = req.user as IUser | undefined;
    if (user?.id) return `auth-read:${user.id}`;
    return req.ip ? ipKeyGenerator(req.ip) : 'auth-read:unknown';
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    const user = req.user as IUser | undefined;
    logger.warn('[Auth read] Rate limit exceeded', { userId: user?.id ?? null });
    res.set('Retry-After', '60');
    res.status(429).json({ error: 'Too many requests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
  },
});

/**
 * Lot R1 (point 5-bis, alerte revue sécurité #214) : limiteurs SÉPARÉS pour
 * `GET /api/auth/me` et `POST /api/auth/logout` — un quota partagé permettait
 * à un flood sur /me d'empêcher le logout (cookies de session non supprimés).
 * /me reste AVANT requireAuth (401 anonymes comptés), clés distinctes.
 */
function createAuthReadLimiter(scope: 'me' | 'logout') {
  return rateLimit({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 300 : 60,
    keyGenerator: (req) => {
      const user = req.user as IUser | undefined;
      if (user?.id) return `auth-${scope}:${user.id}`;
      return req.ip ? ipKeyGenerator(req.ip) : `auth-${scope}:unknown`;
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const user = req.user as IUser | undefined;
      logger.warn(`[Auth ${scope}] Rate limit exceeded`, { userId: user?.id ?? null });
      res.set('Retry-After', '60');
      res.status(429).json({ error: 'Too many requests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
    },
  });
}
export const authMeRateLimiter = createAuthReadLimiter('me');
export const authLogoutRateLimiter = createAuthReadLimiter('logout');

/**
 * Lot R1 : limiteur de mutation DÉDIÉ à `POST /api/llm-configs` (ne partage pas
 * le quota de `/api/llm/credentials`).
 */
export const llmConfigsMutationRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 300 : 60,
  keyGenerator: (req) => {
    const user = req.user as IUser | undefined;
    if (user?.id) return `llm-configs-mutation:${user.id}`;
    return req.ip ? ipKeyGenerator(req.ip) : 'llm-configs-mutation:unknown';
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.set('Retry-After', '60');
    res.status(429).json({ error: 'Too many requests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
  },
});

export function createJ10TriggerTestRateLimiter(max = process.env.NODE_ENV === 'test' ? 100 : 10): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: (req) => {
      const user = req.user as IUser | undefined;
      if (user?.id) return `trigger-test:${user.id}`;
      return req.ip ? `trigger-test:${ipKeyGenerator(req.ip)}` : 'trigger-test:unknown';
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const user = req.user as IUser | undefined;
      logger.warn('[J10 trigger test] Rate limit exceeded', { userId: user?.id ?? null });
      res.set('Retry-After', '60');
      res.status(429).json({ error: 'Too many trigger tests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
    },
  });
}

export const j10TriggerTestRateLimiter = createJ10TriggerTestRateLimiter();

/**
 * Rate limiter des webhooks J10 (US-J10-08, `POST /api/j10/webhooks/:triggerKey`) :
 * par `triggerKey` + IP (pas de JWT — l'authentification est la signature HMAC),
 * 30 req/min par défaut (1000 en `NODE_ENV=test`). Configurable par env
 * `J10_WEBHOOK_RATE_LIMIT_PER_MIN`. Réponse 429 JSON stable.
 */
export function resolveJ10WebhookRateLimitPerMin(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.J10_WEBHOOK_RATE_LIMIT_PER_MIN;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return env.NODE_ENV === 'test' ? 1000 : 30;
}

export function createJ10WebhookRateLimiter(max: number = resolveJ10WebhookRateLimitPerMin()): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: (req) => {
      const triggerKey = typeof req.params?.triggerKey === 'string' ? req.params.triggerKey : 'unknown';
      return req.ip ? `webhook:${triggerKey}:${ipKeyGenerator(req.ip)}` : `webhook:${triggerKey}:unknown`;
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      logger.warn('[J10 webhook] Rate limit exceeded', { triggerKey: req.params?.triggerKey ?? null });
      res.set('Retry-After', '60');
      res.status(429).json({ error: 'Too many requests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
    },
  });
}

export const j10WebhookRateLimiter = createJ10WebhookRateLimiter();

/**
 * Rate limiter des mutations du graphe workflow V2 (US-J10-15 :
 * `POST/PUT/DELETE /api/workflows/:id/v2/nodes|edges`, `PUT /api/workflows/:id/draft`) :
 * par utilisateur (clé = userId JWT, repli IP via ipKeyGenerator), 60 req/min
 * (5 en `NODE_ENV=test`). Configurable par env `WORKFLOW_GRAPH_RATE_LIMIT_PER_MIN`.
 * Réponse 429 JSON stable.
 */
export function resolveWorkflowGraphRateLimitPerMin(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.WORKFLOW_GRAPH_RATE_LIMIT_PER_MIN;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return env.NODE_ENV === 'test' ? 5 : 60;
}

export function createWorkflowGraphRateLimiter(max: number = resolveWorkflowGraphRateLimitPerMin()): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: (req) => {
      const user = req.user as IUser | undefined;
      if (user?.id) return `user:${user.id}`;
      return req.ip ? ipKeyGenerator(req.ip) : 'unknown';
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const user = req.user as IUser | undefined;
      logger.warn('[Workflow graph V2] Rate limit exceeded', { userId: user?.id ?? null });
      res.set('Retry-After', '60');
      res.status(429).json({ error: 'Too many requests', code: 'RATE_LIMITED', retryAfter: '60 seconds' });
    },
  });
}

export const workflowGraphMutationRateLimiter = createWorkflowGraphRateLimiter();
