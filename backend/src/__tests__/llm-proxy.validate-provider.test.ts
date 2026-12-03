/**
 * QA 2026-12-03 — régression `POST /api/llm/validate-provider` (J8-SEC cutover) :
 * - le provider est normalisé (id proxy minuscule 'anthropic' OU nom d'affichage 'Anthropic') ;
 * - `hasApiKey`/`valid` viennent du VAULT (LLMConfig.hasApiKey()), seule source de vérité
 *   post-J8 — un upsert /api/llm-configs sans apiKey ne doit plus vider la credential.
 *
 * Canary factice uniquement (fichier de test exclu du hook anti-secret).
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';

import '../middleware/auth.middleware';
import llmProxyRoutes from '../routes/llm-proxy.routes';
import llmConfigsRoutes from '../routes/llm-configs.routes';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { credentialVaultService } from '../services/llm/credentialVault.service';
import { generateAccessToken } from '../utils/jwt';

const CANARY = `sk-canary${'K'.repeat(24)}`;

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm-configs', llmConfigsRoutes);
app.use('/api/llm', llmProxyRoutes);

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `validate-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `validate${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

afterEach(async () => {
  const users = await User.find({ email: /^validate-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((u) => u._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^validate-.*@test\.com$/i });
});

describe('QA 2026-12-03 — validate-provider lit le vault et normalise le provider', () => {
  it("credential vault enregistrée, puis upsert llm-configs SANS apiKey → valid:true (id minuscule ET nom d'affichage)", async () => {
    const { user, accessToken } = await createUserFixture('vault');
    const auth = { Authorization: `Bearer ${accessToken}` };

    // 1. clé write-only via le vault (comme POST /api/llm/credentials)
    await credentialVaultService.setCredential(user.id, { provider: 'anthropic', apiKey: CANARY });

    // 2. flux front réel : upsert config SANS apiKey (ne doit pas vider le vault)
    await request(app).post('/api/llm-configs').set(auth).send({ provider: 'Anthropic', enabled: true, capabilities: {} }).expect(200);

    // 3. validate-provider avec l'id proxy minuscule (ce que le front envoie)
    const lower = await request(app).post('/api/llm/validate-provider').set(auth).send({ provider: 'anthropic' }).expect(200);
    expect(lower.body.valid).toBe(true);
    expect(lower.body.hasApiKey).toBe(true);
    expect(lower.body.enabled).toBe(true);
    expect(JSON.stringify(lower.body)).not.toContain(CANARY);

    // 4. idem avec le nom d'affichage
    const display = await request(app).post('/api/llm/validate-provider').set(auth).send({ provider: 'Anthropic' }).expect(200);
    expect(display.body.valid).toBe(true);
    expect(display.body.hasApiKey).toBe(true);
  });

  it("provider sans credential → valid:false (pas d'erreur 500)", async () => {
    const { accessToken } = await createUserFixture('empty');
    const auth = { Authorization: `Bearer ${accessToken}` };

    const res = await request(app).post('/api/llm/validate-provider').set(auth).send({ provider: 'openai' }).expect(200);
    expect(res.body.valid).toBe(false);
    expect(res.body.hasApiKey).toBe(false);
  });
});
