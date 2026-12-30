import express, { type Express, type Request, type RequestHandler } from 'express';
import request from 'supertest';

import '../middleware/auth.middleware';
import {
  createJ10RunsRateLimiter,
  createJ10RunsReadRateLimiter,
  resolveJ10RunsRateLimitPerMin,
  resolveJ10RunsReadRateLimitPerMin,
} from '../middleware/rateLimiter';
import { createJ10RuntimeStatusRouter } from '../routes/j10RuntimeStatus.routes';
import type { J10RuntimeStatus } from '../services/j10/runtimeStatus.service';
import { User } from '../models/User.model';
import { generateAccessToken } from '../utils/jwt';

/**
 * US-QA point 6 (2026-12-30) — rate limiter LECTURE séparé `j10RunsReadRateLimiter`
 * (~300/min/user, env `J10_RUNS_READ_RATE_LIMIT_PER_MIN`) vs limiter de MUTATION
 * `j10RunsRateLimiter` (60/min inchangé). Tests unitaires + résolution route.
 */

const noopRateLimiter: RequestHandler = (_req, _res, next) => next();

describe('resolveJ10RunsReadRateLimitPerMin (US-QA point 6)', () => {
  it('défaut 300 hors test, 50 en NODE_ENV=test', () => {
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'production' })).toBe(300);
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'development' })).toBe(300);
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'test' })).toBe(50);
    expect(resolveJ10RunsReadRateLimitPerMin({})).toBe(300);
  });

  it('env J10_RUNS_READ_RATE_LIMIT_PER_MIN prioritaire si entier strictement positif', () => {
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'production', J10_RUNS_READ_RATE_LIMIT_PER_MIN: '500' })).toBe(500);
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'test', J10_RUNS_READ_RATE_LIMIT_PER_MIN: '7' })).toBe(7);
  });

  it('valeurs invalides (0, négatif, non numérique, vide) → repli sur le défaut', () => {
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'production', J10_RUNS_READ_RATE_LIMIT_PER_MIN: '0' })).toBe(300);
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'production', J10_RUNS_READ_RATE_LIMIT_PER_MIN: '-5' })).toBe(300);
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'production', J10_RUNS_READ_RATE_LIMIT_PER_MIN: 'abc' })).toBe(300);
    expect(resolveJ10RunsReadRateLimitPerMin({ NODE_ENV: 'test', J10_RUNS_READ_RATE_LIMIT_PER_MIN: 'NaN' })).toBe(50);
  });

  it('le limiter de mutation conserve son propre résolution (60/5, env J10_RUNS_RATE_LIMIT_PER_MIN)', () => {
    expect(resolveJ10RunsRateLimitPerMin({ NODE_ENV: 'production' })).toBe(60);
    expect(resolveJ10RunsRateLimitPerMin({ NODE_ENV: 'test' })).toBe(5);
    expect(resolveJ10RunsRateLimitPerMin({ NODE_ENV: 'production', J10_RUNS_RATE_LIMIT_PER_MIN: '90' })).toBe(90);
  });
});

describe('createJ10RunsReadRateLimiter — 429 au-delà de la limite (US-QA point 6)', () => {
  function makeApp(max: number, method: 'get' | 'post' = 'get'): Express {
    const app = express();
    // Simule requireAuth : injecte req.user depuis un header de test.
    app.use((req: Request, _res, next) => {
      const userHeader = req.headers['x-test-user'];
      if (typeof userHeader === 'string' && userHeader.length > 0) {
        req.user = { id: userHeader } as never;
      }
      next();
    });
    const limiter = method === 'get' ? createJ10RunsReadRateLimiter(max) : createJ10RunsRateLimiter(max);
    app.use('/api/j10/runs', limiter, (req, res) => {
      res.json({ ok: true, method: req.method });
    });
    return app;
  }

  it('lecture : au-delà de la limite → 429 RATE_LIMITED + Retry-After: 60', async () => {
    const app = makeApp(2, 'get');
    await request(app).get('/api/j10/runs').set('x-test-user', 'user-a').expect(200);
    await request(app).get('/api/j10/runs').set('x-test-user', 'user-a').expect(200);
    const third = await request(app).get('/api/j10/runs').set('x-test-user', 'user-a').expect(429);
    expect(third.body.code).toBe('RATE_LIMITED');
    expect(third.headers['retry-after']).toBe('60');
  });

  it("clé par utilisateur : un autre user n'est pas bridé par le quota du premier", async () => {
    const app = makeApp(1, 'get');
    await request(app).get('/api/j10/runs').set('x-test-user', 'user-a').expect(200);
    await request(app).get('/api/j10/runs').set('x-test-user', 'user-a').expect(429);
    await request(app).get('/api/j10/runs').set('x-test-user', 'user-b').expect(200);
  });

  it('mutation : le limiter de mutation conserve sa propre limite (60/min par défaut, factory inchangée)', async () => {
    const app = makeApp(2, 'post');
    await request(app).post('/api/j10/runs').set('x-test-user', 'user-a').expect(200);
    await request(app).post('/api/j10/runs').set('x-test-user', 'user-a').expect(200);
    const third = await request(app).post('/api/j10/runs').set('x-test-user', 'user-a').expect(429);
    expect(third.body.code).toBe('RATE_LIMITED');
  });
});

describe('résolution route : GET utilise le read limiter, repli sur le limiter injecté en test (US-QA point 6)', () => {
  let token: string;

  beforeAll(async () => {
    const user = await User.create({
      email: `j10-read-ratelimit-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10readrl${Date.now()}`,
    });
    token = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  });

  afterAll(async () => {
    await User.deleteMany({ email: /j10-read-ratelimit-/i });
  });

  const fakeStatus = (): Promise<J10RuntimeStatus> =>
    Promise.resolve({
      effectHandlers: 'stub',
      workerMode: 'embedded',
      storageWritable: true,
      mongoVersion: '8.0.0',
      mongoMinimumMajor: 7,
      runtimeReady: true,
      status: 'ready',
      label: 'Runtime prêt',
      causes: [],
    } as J10RuntimeStatus);

  function makeRouterApp(deps: { rateLimiter?: RequestHandler; readRateLimiter?: RequestHandler }): Express {
    const app: Express = express();
    app.use(express.json());
    app.use('/api/j10', createJ10RuntimeStatusRouter({ ...deps, getStatus: fakeStatus }));
    return app;
  }

  it('GET avec readRateLimiter injecté (max 2) → 429 au 3e appel', async () => {
    const app = makeRouterApp({ rateLimiter: noopRateLimiter, readRateLimiter: createJ10RunsReadRateLimiter(2) });
    await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`).expect(200);
    await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`).expect(200);
    await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`).expect(429);
  });

  it('sans readRateLimiter injecté, le limiter injecté (noop) reste la référence → pas de 429', async () => {
    const app = makeRouterApp({ rateLimiter: noopRateLimiter });
    for (let i = 0; i < 5; i += 1) {
      await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`).expect(200);
    }
  });
});
