/**
 * Tests unitaires du rate-limit du proxy LLM (J8-SEC / US-SEC-03, vérifié en
 * US-SEC-09) : `resolveLlmProxyRateLimitPerMin` (env `LLM_PROXY_RATE_LIMIT_PER_MIN`,
 * défauts 30 prod / 5 test) et `createLlmProxyRateLimiter` keyed par user JWT
 * (repli IP), 429 au format contrat + `Retry-After`. Le comportement 429 de bout
 * en bout sur `POST /api/llm/completions` est couvert par
 * `llm-completions.routes.test.ts`.
 */
import express, { type Request } from 'express';
import request from 'supertest';
import { createLlmProxyRateLimiter, resolveLlmProxyRateLimitPerMin } from '../../middleware/rateLimiter';
import { LLMProxyErrorCode } from '../../domain/llm/llmProxyErrors';
import type { IUser } from '../../models/User.model';

describe('resolveLlmProxyRateLimitPerMin (US-SEC-09)', () => {
  it('défaut 30 hors test, 5 en NODE_ENV=test', () => {
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'production' })).toBe(30);
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'development' })).toBe(30);
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'test' })).toBe(5);
    expect(resolveLlmProxyRateLimitPerMin({})).toBe(30);
  });

  it('env LLM_PROXY_RATE_LIMIT_PER_MIN prioritaire si entier strictement positif', () => {
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'production', LLM_PROXY_RATE_LIMIT_PER_MIN: '120' })).toBe(120);
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'test', LLM_PROXY_RATE_LIMIT_PER_MIN: '7' })).toBe(7);
  });

  it('valeurs invalides (0, négatif, non numérique, vide) → repli sur le défaut', () => {
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'production', LLM_PROXY_RATE_LIMIT_PER_MIN: '0' })).toBe(30);
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'production', LLM_PROXY_RATE_LIMIT_PER_MIN: '-5' })).toBe(30);
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'production', LLM_PROXY_RATE_LIMIT_PER_MIN: 'abc' })).toBe(30);
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'production', LLM_PROXY_RATE_LIMIT_PER_MIN: '' })).toBe(30);
    expect(resolveLlmProxyRateLimitPerMin({ NODE_ENV: 'test', LLM_PROXY_RATE_LIMIT_PER_MIN: 'NaN' })).toBe(5);
  });
});

describe('createLlmProxyRateLimiter — key = userId JWT, repli IP (US-SEC-09)', () => {
  function makeApp(max: number) {
    const app = express();
    // Simule requireAuth : injecte req.user depuis un header de test.
    app.use((req: Request, _res, next) => {
      const userHeader = req.headers['x-test-user'];
      if (typeof userHeader === 'string' && userHeader.length > 0) {
        req.user = { id: userHeader } as unknown as IUser;
      }
      next();
    });
    app.use('/api/llm', createLlmProxyRateLimiter(max), (_req, res) => {
      res.json({ ok: true });
    });
    return app;
  }

  it('au-delà de la limite → 429 RATE_LIMITED (format contrat) + Retry-After: 60', async () => {
    const app = makeApp(2);
    await request(app).post('/api/llm/completions').set('x-test-user', 'user-a').expect(200);
    await request(app).post('/api/llm/completions').set('x-test-user', 'user-a').expect(200);
    const third = await request(app).post('/api/llm/completions').set('x-test-user', 'user-a').expect(429);
    expect(third.body.code).toBe(LLMProxyErrorCode.RATE_LIMITED);
    expect(third.body.retryable).toBe(true);
    expect(third.headers['retry-after']).toBe('60');
  });

  it('la limite est scopée par user : user-a limité n impacte pas user-b', async () => {
    const app = makeApp(1);
    await request(app).post('/api/llm/completions').set('x-test-user', 'user-a').expect(200);
    await request(app).post('/api/llm/completions').set('x-test-user', 'user-a').expect(429);
    await request(app).post('/api/llm/completions').set('x-test-user', 'user-b').expect(200);
  });

  it('sans user JWT → repli sur la clé IP', async () => {
    const app = makeApp(1);
    await request(app).post('/api/llm/completions').expect(200);
    const limited = await request(app).post('/api/llm/completions').expect(429);
    expect(limited.body.code).toBe(LLMProxyErrorCode.RATE_LIMITED);
    expect(limited.headers['retry-after']).toBe('60');
  });
});
