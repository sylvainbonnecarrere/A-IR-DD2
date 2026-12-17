import express, { type RequestHandler } from 'express';
import mongoose from 'mongoose';
import passport from 'passport';
import request from 'supertest';
import '../middleware/auth.middleware';
import { createJ10WorkflowDeploymentsRouter } from '../routes/j10WorkflowDeployments.routes';
import { User } from '../models/User.model';
import { Workflow } from '../models/Workflow.model';
import { WorkflowDeployment } from '../models/WorkflowDeployment.model';
import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';
import { buildWorkflowRelease } from '../domain/workflow/workflowRelease.contract';
import { GOLDEN_SNAPSHOT } from '../services/j10/__tests__/j10Persistence.fixtures';
import { generateAccessToken } from '../utils/jwt';

/**
 * US-EZIM-G0-01 (Gate 0) — garde d'activation fail-closed :
 * tant que le process n'a pas de vrais handlers câblés, l'activation est
 * refusée `422 RUNTIME_NOT_WIRED` ; avec handlers câblés (`wired`), une
 * release valide s'active (`200`). Preuve CI du mode démo vs mode local réel.
 */

const noopRateLimiter: RequestHandler = (_req, _res, next) => next();

function buildApp(isRuntimeWired: boolean) {
  const app = express();
  app.use(express.json());
  app.use(passport.initialize());
  app.use(
    '/api/j10',
    createJ10WorkflowDeploymentsRouter({
      isRuntimeWired: () => isRuntimeWired,
      rateLimiter: noopRateLimiter,
    }),
  );
  return app;
}

describe('US-EZIM-G0-01 — garde 422 RUNTIME_NOT_WIRED vs activation wired', () => {
  let user: InstanceType<typeof User>;
  let accessToken: string;
  let workflowId: string;
  let releaseId: string;
  const store = new WorkflowRuntimeStore();

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    user = await User.create({
      email: `j10-gate0-${suffix}@test.com`,
      password: 'Password123',
      username: `j10gate0${suffix}`,
      role: 'user',
      isActive: true,
    });
    accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  });

  beforeEach(async () => {
    // Le setup global vide les collections (hors users) après chaque test :
    // les fixtures workflow/release sont recréées avant chaque test.
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const workflow = await Workflow.create({
      userId: user._id,
      name: `gate0-${suffix}`,
      isActive: true,
    });
    workflowId = workflow.id;

    releaseId = new mongoose.Types.ObjectId().toHexString();
    await store.createRelease(
      buildWorkflowRelease({
        releaseId,
        workflowId,
        version: 1,
        authorUserId: user.id,
        validation: { status: 'valid', issues: [] },
        snapshot: GOLDEN_SNAPSHOT,
        createdAt: new Date().toISOString(),
      }),
    );
    await WorkflowDeployment.syncIndexes();
  });

  afterAll(async () => {
    if (user) {
      await User.deleteMany({ _id: user._id });
    }
  });

  it('mode stub (handlers non câblés) : activation refusée 422 RUNTIME_NOT_WIRED', async () => {
    const response = await request(buildApp(false))
      .post(`/api/j10/workflows/${workflowId}/deployments/activate`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ releaseId })
      .expect(422);

    expect(response.body.code).toBe('RUNTIME_NOT_WIRED');
  });

  it('mode wired (handlers câblés) : activation 200, déploiement actif', async () => {
    const response = await request(buildApp(true))
      .post(`/api/j10/workflows/${workflowId}/deployments/activate`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ releaseId })
      .expect(200);

    expect(response.body.deployment.status).toBe('active');
    expect(response.body.deployment.activeReleaseId).toBe(releaseId);
  });
});
