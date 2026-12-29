import express, { type Express, type RequestHandler } from 'express';

import request from 'supertest';

import '../../middleware/auth.middleware';

import { createJ10RuntimeStatusRouter } from '../j10RuntimeStatus.routes';

import { getJ10RuntimeStatus, type J10RuntimeStatus } from '../../services/j10/runtimeStatus.service';

import { User } from '../../models/User.model';

import { generateAccessToken } from '../../utils/jwt';

import config from '../../config/environment';

/**
 * US-EZIM-G1-04 (Gate 1) — tests HTTP de `GET /api/j10/runtime/status` :
 * - 401 sans token (requireAuth) ;
 * - les 3 états du contrat : stub → `Simulation`, wired OK → `Runtime prêt`,
 *   wired + sonde KO → `Runtime bloqué` + cause (200 dégradé, JAMAIS 500) ;
 * - aucun secret ni chemin absolu dans la réponse (assert sur le corps sérialisé) ;
 * - contrat de réponse = clés whitelistées uniquement.
 */

const noopRateLimiter: RequestHandler = (_req, _res, next) => next();

function makeApp(getStatus: () => Promise<J10RuntimeStatus>): Express {
  const app: Express = express();
  app.use(express.json());
  app.use('/api/j10', createJ10RuntimeStatusRouter({ rateLimiter: noopRateLimiter, getStatus }));
  return app;
}

function statusWith(overrides: { wired: boolean; storageWritable: boolean; mongoVersion: string | null }): () => Promise<J10RuntimeStatus> {
  return () =>
    getJ10RuntimeStatus({
      isWired: () => overrides.wired,
      workerMode: () => 'embedded',
      probeStorageWritable: async () => overrides.storageWritable,
      probeMongoVersion: async () => overrides.mongoVersion,
    });
}

describe('US-EZIM-G1-04 — GET /api/j10/runtime/status', () => {
  let token: string;
  let userId: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const user = await User.create({
      email: `j10-g1-04-status-${suffix}@test.com`,
      password: 'Password123',
      username: `g104rt${suffix}`.slice(0, 30),
      role: 'user',
      isActive: true,
    });
    userId = user.id;
    token = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  });

  afterAll(async () => {
    await User.deleteMany({ _id: userId });
  });

  it('401 sans token', async () => {
    const app = makeApp(statusWith({ wired: false, storageWritable: true, mongoVersion: '8.0.4' }));
    const res = await request(app).get('/api/j10/runtime/status');
    expect(res.status).toBe(401);
  });

  it('stub → 200 « Simulation » (runtimeReady false)', async () => {
    const app = makeApp(statusWith({ wired: false, storageWritable: true, mongoVersion: '8.0.4' }));
    const res = await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      effectHandlers: 'stub',
      workerMode: 'embedded',
      status: 'simulation',
      label: 'Simulation',
      runtimeReady: false,
      causes: [],
    });
  });

  it('wired + prérequis OK → 200 « Runtime prêt » (runtimeReady true)', async () => {
    const app = makeApp(statusWith({ wired: true, storageWritable: true, mongoVersion: '8.0.4' }));
    const res = await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      effectHandlers: 'wired',
      status: 'ready',
      label: 'Runtime prêt',
      runtimeReady: true,
      storageWritable: true,
      mongoVersion: '8.0.4',
      causes: [],
    });
  });

  it('wired + storage KO → 200 « Runtime bloqué » + cause (pas de 500)', async () => {
    const app = makeApp(statusWith({ wired: true, storageWritable: false, mongoVersion: '8.0.4' }));
    const res = await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      effectHandlers: 'wired',
      status: 'blocked',
      label: 'Runtime bloqué',
      runtimeReady: false,
      storageWritable: false,
      causes: ['STORAGE_NOT_WRITABLE'],
    });
  });

  it('wired + Mongo KO → 200 « Runtime bloqué » + MONGO_UNREACHABLE (pas de 500)', async () => {
    const app = makeApp(statusWith({ wired: true, storageWritable: true, mongoVersion: null }));
    const res = await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'blocked',
      label: 'Runtime bloqué',
      runtimeReady: false,
      mongoVersion: null,
      causes: ['MONGO_UNREACHABLE'],
    });
  });

  it('aucun secret ni chemin absolu dans la réponse — clés whitelistées uniquement', async () => {
    const app = makeApp(statusWith({ wired: true, storageWritable: false, mongoVersion: null }));
    const res = await request(app).get('/api/j10/runtime/status').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const serialized = JSON.stringify(res.body);

    // Le storageRoot résolu (potentiellement absolu) ne doit JAMAIS apparaître.
    expect(config.j10.storageRoot.length).toBeGreaterThan(0);
    expect(serialized).not.toContain(config.j10.storageRoot);

    // Aucun secret d'environnement / de config dans le corps.
    const secrets = [
      process.env.JWT_SECRET,
      process.env.REFRESH_TOKEN_SECRET,
      process.env.ENCRYPTION_KEY,
      process.env.MONGODB_URI,
      config.jwt.secret,
      config.jwt.refreshSecret,
      config.encryption.key,
      config.mongodbUri,
    ].filter((value): value is string => typeof value === 'string' && value.length > 0);
    for (const secret of secrets) {
      expect(serialized).not.toContain(secret);
    }

    // Contrat : uniquement les clés whitelistées (rien de plus, rien de moins).
    expect(Object.keys(res.body).sort()).toEqual([
      'causes',
      'effectHandlers',
      'label',
      'mongoMinimumMajor',
      'mongoVersion',
      'runtimeReady',
      'status',
      'storageWritable',
      'workerMode',
    ]);
  });
});
