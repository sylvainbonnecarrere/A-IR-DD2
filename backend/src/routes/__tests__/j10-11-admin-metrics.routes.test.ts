import express, { type RequestHandler } from 'express';
import passport from 'passport';
import request from 'supertest';
import mongoose from 'mongoose';
import '../../middleware/auth.middleware';
import { User } from '../../models/User.model';
import { WorkflowWorkerMetricsSnapshot } from '../../models/WorkflowWorkerMetricsSnapshot.model';
import { WorkflowQueueJob } from '../../models/WorkflowQueueJob.model';
import { createJ10AdminRouter } from '../j10Admin.routes';
import { generateAccessToken } from '../../utils/jwt';
import { J10WorkerMetrics } from '../../services/j10/workerMetrics';
import { persistWorkerMetricsSnapshot } from '../../services/j10/workerMetricsSnapshot.service';

/**
 * US-J10-11 — GET /api/j10/admin/metrics (QA HTTP) :
 * - 401 sans token, 403 non-admin, 200 admin ;
 * - 200 agrège : métriques du process API + derniers snapshots workers persistés
 *   (multi-process) + métriques queue Mongo (pending/locked/failed, latence du plus
 *   vieux pending, runs queued/running) + seuils d'alertes documentés.
 */

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(passport.initialize());
  const passThrough: RequestHandler = (_req, _res, next) => next();
  app.use('/api/j10/admin', createJ10AdminRouter({ rateLimiter: passThrough }));
  return app;
}

describe('US-J10-11 — GET /api/j10/admin/metrics (agrégation multi-process)', () => {
  let app: express.Express;
  let adminToken: string;
  let userToken: string;

  beforeAll(async () => {
    await Promise.all([WorkflowWorkerMetricsSnapshot.syncIndexes(), WorkflowQueueJob.syncIndexes()]);
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({ email: /^j10-admin-metrics-/i }),
      WorkflowWorkerMetricsSnapshot.deleteMany({}),
      WorkflowQueueJob.deleteMany({}),
    ]);
    app = buildApp();
    const admin = await User.create({
      email: `j10-admin-metrics-admin-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10adm${Date.now()}`,
      role: 'admin',
    });
    const user = await User.create({
      email: `j10-admin-metrics-user-${Date.now()}@test.com`,
      password: 'test-only-password-123',
      username: `j10usr${Date.now()}`,
      role: 'user',
    });
    adminToken = generateAccessToken({ sub: admin.id, email: admin.email, role: admin.role });
    userToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  });

  it('401 sans token', async () => {
    const res = await request(app).get('/api/j10/admin/metrics');
    expect(res.status).toBe(401);
  });

  it('403 pour un non-admin', async () => {
    const res = await request(app).get('/api/j10/admin/metrics').set('Authorization', `Bearer ${userToken}`);
    expect(res.status).toBe(403);
  });

  it('200 admin : agrège métriques process API + snapshot worker persisté + queue + seuils alertes', async () => {
    // Snapshot persisté par un worker dédié (simulé).
    const workerMetrics = new J10WorkerMetrics();
    workerMetrics.jobClaimed();
    workerMetrics.jobCompleted();
    await persistWorkerMetricsSnapshot({
      workerId: 'worker-dedicated-1',
      workerMode: 'dedicated',
      metrics: workerMetrics.snapshot(),
      runsRunning: 1,
      runsQueued: 0,
    });

    // Un job pending dans la queue (latence mesurable).
    const now = new Date();
    await WorkflowQueueJob.create({
      jobId: 'job-metrics-1',
      runId: new mongoose.Types.ObjectId('64b2f0c1a2b3c4d5e6f70830'),
      workflowId: new mongoose.Types.ObjectId('64b2f0c1a2b3c4d5e6f70800'),
      idempotencyKey: 'admin-metrics-1',
      status: 'pending',
      createdAt: new Date(now.getTime() - 65_000),
      updatedAt: new Date(now.getTime() - 65_000),
    });

    const res = await request(app).get('/api/j10/admin/metrics').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.workerMode).toBeDefined();
    expect(res.body.metrics.counters).toBeDefined();

    // Multi-process : le snapshot du worker dédié est agrégé.
    expect(Array.isArray(res.body.workers)).toBe(true);
    const worker = res.body.workers.find((w: { workerId: string }) => w.workerId === 'worker-dedicated-1');
    expect(worker).toBeDefined();
    expect(worker.metrics.counters.jobsClaimed).toBe(1);
    expect(worker.runsRunning).toBe(1);

    // Queue Mongo : compteurs + latence du plus vieux pending (~65 s).
    expect(res.body.queue.jobs.pending).toBe(1);
    expect(res.body.queue.oldestPendingAgeMs).toBeGreaterThanOrEqual(60_000);
    expect(res.body.queue.runs).toEqual({ queued: 0, running: 0 });

    // Seuils d'alertes documentés exposés.
    expect(res.body.alerts.thresholds.oldestPendingJobMs).toBe(600_000);
    expect(res.body.alerts.thresholds.runFailureRate).toBe(0.2);
  });
});
