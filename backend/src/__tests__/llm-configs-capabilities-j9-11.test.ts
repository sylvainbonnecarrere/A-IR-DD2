/**
 * US-J9-11 — `/api/llm-configs` accepte encore le champ `capabilities` (Zod optional,
 * rétrocompat) mais l'IGNORE à l'exécution : aucune écriture du champ en base.
 * - save SANS le champ → 200 (flux front actuel)
 * - save AVEC le champ → 200, champ stocké laissé tel quel (non écrasé, non lu)
 * Aucune écriture destructive en base.
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';

import '../middleware/auth.middleware';
import llmConfigsRoutes from '../routes/llm-configs.routes';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { generateAccessToken } from '../utils/jwt';

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm-configs', llmConfigsRoutes);

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `j9-11-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `j911${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

afterEach(async () => {
  const users = await User.find({ email: /^j9-11-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((u) => u._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^j9-11-.*@test\.com$/i });
});

describe('US-J9-11 — upsert accepte `capabilities` (rétrocompat) mais ne l\u2019écrit plus', () => {
  it('save SANS le champ capabilities → 200 (flux front US-J9-11)', async () => {
    const { accessToken } = await createUserFixture('no-caps');
    const auth = { Authorization: `Bearer ${accessToken}` };

    const post = await request(app).post('/api/llm-configs').set(auth).send({ provider: 'OpenAI', enabled: true }).expect(200);

    expect(post.body.provider).toBe('OpenAI');
    expect(post.body.enabled).toBe(true);
  });

  it('création AVEC capabilities → 200, champ NON écrit depuis le body (default {} du schéma)', async () => {
    const { user, accessToken } = await createUserFixture('create-caps');
    const auth = { Authorization: `Bearer ${accessToken}` };

    await request(app)
      .post('/api/llm-configs')
      .set(auth)
      .send({ provider: 'Gemini', enabled: true, capabilities: { Chat: false, WebSearch: true } })
      .expect(200);

    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'Gemini' });
    expect(stored).not.toBeNull();
    expect(stored?.capabilities).toEqual({});
  });

  it('update AVEC capabilities → 200, champ stocké laissé tel quel (non écrasé)', async () => {
    const { user, accessToken } = await createUserFixture('update-caps');
    const auth = { Authorization: `Bearer ${accessToken}` };

    await request(app).post('/api/llm-configs').set(auth).send({ provider: 'Mistral', enabled: true }).expect(200);
    const before = await LLMConfig.findOne({ userId: user.id, provider: 'Mistral' });
    expect(before?.capabilities).toEqual({});

    const upd = await request(app)
      .post('/api/llm-configs')
      .set(auth)
      .send({ provider: 'Mistral', enabled: false, capabilities: { Chat: false, Embedding: true } })
      .expect(200);

    expect(upd.body.enabled).toBe(false);
    const after = await LLMConfig.findOne({ userId: user.id, provider: 'Mistral' });
    expect(after?.capabilities).toEqual(before?.capabilities); // inchangé, aucune écriture destructive
  });
});
