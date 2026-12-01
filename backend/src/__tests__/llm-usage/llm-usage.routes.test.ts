/**
 * Tests de `GET /api/llm/usage/summary` (J8-SEC / US-SEC-09) : requireAuth,
 * agrégation par jour/provider/model scopée à l'utilisateur courant,
 * compteurs uniquement (aucun contenu, aucun `cost`).
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';
import mongoose from 'mongoose';
import '../../middleware/auth.middleware';
import llmUsageRoutes from '../../routes/llm-usage.routes';
import { User } from '../../models/User.model';
import { LlmUsageMetric } from '../../models/LlmUsageMetric.model';
import { generateAccessToken } from '../../utils/jwt';

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm/usage', llmUsageRoutes);

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `llm-usage-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `llmusage${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^llm-usage-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await LlmUsageMetric.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^llm-usage-.*@test\.com$/i });
}

function metric(overrides: Record<string, unknown>) {
  return {
    userId: new mongoose.Types.ObjectId(),
    provider: 'anthropic',
    model: 'claude-x',
    tokensIn: 10,
    tokensOut: 5,
    totalTokens: 15,
    ...overrides,
  };
}

describe('GET /api/llm/usage/summary (US-SEC-09)', () => {
  afterEach(async () => {
    await cleanupFixtures();
  });

  it('401 sans JWT', async () => {
    await request(app).get('/api/llm/usage/summary').expect(401);
  });

  it('agrège par jour/provider/model pour l utilisateur courant uniquement (scoping userId)', async () => {
    const { user, accessToken } = await createUserFixture('summary');
    const other = await createUserFixture('other');
    const today = new Date();
    const yesterday = new Date(Date.now() - 26 * 60 * 60 * 1000);

    await LlmUsageMetric.create([
      metric({ userId: user._id, provider: 'anthropic', model: 'claude-x', tokensIn: 10, tokensOut: 5, totalTokens: 15, createdAt: today }),
      metric({ userId: user._id, provider: 'anthropic', model: 'claude-x', tokensIn: 20, tokensOut: 7, totalTokens: 27, createdAt: today }),
      metric({ userId: user._id, provider: 'openai', model: 'gpt-x', tokensIn: 3, tokensOut: 1, totalTokens: 4, createdAt: yesterday }),
      metric({
        userId: other.user._id,
        provider: 'anthropic',
        model: 'claude-x',
        tokensIn: 999,
        tokensOut: 999,
        totalTokens: 1998,
        createdAt: today,
      }),
    ]);

    const response = await request(app).get('/api/llm/usage/summary').set('Authorization', `Bearer ${accessToken}`).expect(200);

    expect(response.body.userId).toBe(user.id);
    expect(response.body.days).toBe(30);
    expect(Array.isArray(response.body.items)).toBe(true);
    // agrégation : 2 appels anthropic/claude-x aujourd'hui fusionnés
    const todayAnthropic = response.body.items.find(
      (item: { date: string; provider: string; model: string }) => item.provider === 'anthropic' && item.model === 'claude-x',
    );
    expect(todayAnthropic).toMatchObject({ tokensIn: 30, tokensOut: 12, totalTokens: 42, calls: 2 });
    const openai = response.body.items.find((item: { provider: string }) => item.provider === 'openai');
    expect(openai).toMatchObject({ tokensIn: 3, tokensOut: 1, totalTokens: 4, calls: 1 });
    // scoping : aucune donnée de l'autre user
    expect(response.body.totals).toEqual({ tokensIn: 33, tokensOut: 13, totalTokens: 46, calls: 3 });
    expect(JSON.stringify(response.body)).not.toContain('1998');
    // compteurs uniquement : aucun champ de contenu ni de coût
    for (const item of response.body.items) {
      expect(Object.keys(item).sort()).toEqual(['calls', 'date', 'model', 'provider', 'tokensIn', 'tokensOut', 'totalTokens']);
    }
    expect(Object.keys(response.body).sort()).toEqual(['days', 'items', 'since', 'totals', 'userId']);
  });

  it('param days borné à 90 (défaut 30 si invalide) et exclut les métriques trop vieilles', async () => {
    const { user, accessToken } = await createUserFixture('days');
    const old = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000);
    await LlmUsageMetric.create([
      metric({ userId: user._id, tokensIn: 1, tokensOut: 1, totalTokens: 2, createdAt: new Date() }),
      metric({ userId: user._id, tokensIn: 50, tokensOut: 50, totalTokens: 100, createdAt: old }),
    ]);

    const clamped = await request(app).get('/api/llm/usage/summary?days=500').set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(clamped.body.days).toBe(90);
    expect(clamped.body.totals.calls).toBe(1); // la métrique de -100j est hors fenêtre

    const invalid = await request(app).get('/api/llm/usage/summary?days=abc').set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(invalid.body.days).toBe(30);
  });

  it('réponse vide propre quand aucune métrique', async () => {
    const { user, accessToken } = await createUserFixture('empty');
    const response = await request(app).get('/api/llm/usage/summary').set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(response.body.items).toEqual([]);
    expect(response.body.totals).toEqual({ tokensIn: 0, tokensOut: 0, totalTokens: 0, calls: 0 });
    expect(response.body.userId).toBe(user.id);
  });
});
