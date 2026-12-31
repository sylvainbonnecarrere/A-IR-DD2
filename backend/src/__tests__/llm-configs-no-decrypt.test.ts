/**
 * Suite US-SEC-10 (J8-SEC) : vault = seul déchiffreur (insight-03 §1).
 * Les routes `/api/llm-configs` masquent depuis l'indice stocké à l'écriture
 * (`LLMConfig.apiKeyMaskedHint`, contrat `buildMaskedHint` ≤ 4 derniers cars)
 * et n'appellent JAMAIS `getDecryptedApiKey()`. Le masquage d'une valeur déjà
 * masquée (`…` maskedHint ou `•` repli legacy) ne doit jamais être réécrit comme
 * une vraie clé.
 *
 * L1-3a (2026-12-31) : `apiKey` est REFUSÉ sur POST /api/llm-configs (422
 * API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT) — l'écriture de clé passe par le
 * vault `POST /api/llm/credentials`. Les tests d'écriture ci-dessous utilisent
 * donc le vault (chemin canonique) ; les refus 422 sont assertés explicitement.
 *
 * Canary factice uniquement (fichier de test exclu du hook anti-secret).
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';

import '../middleware/auth.middleware';
import llmConfigsRoutes from '../routes/llm-configs.routes';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { generateAccessToken } from '../utils/jwt';
import { credentialVaultService } from '../services/llm/credentialVault.service';

const CANARY = `sk-canary${'K'.repeat(24)}`;
const EXPECTED_HINT = `sk-ant-\u2026${CANARY.slice(-4)}`;

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm-configs', llmConfigsRoutes);

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `no-decrypt-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `nodecrypt${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

afterEach(async () => {
  const users = await User.find({ email: /^no-decrypt-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((u) => u._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^no-decrypt-.*@test\.com$/i });
});

describe('US-SEC-10 — /api/llm-configs masque sans déchiffrer (vault seul déchiffreur)', () => {
  it('L1-3a — apiKey REFUSÉ sur POST /api/llm-configs (422 + code documenté, rien n’est stocké)', async () => {
    const { user, accessToken } = await createUserFixture('refused');
    const auth = { Authorization: `Bearer ${accessToken}` };

    const post = await request(app)
      .post('/api/llm-configs')
      .set(auth)
      .send({ provider: 'Anthropic', enabled: true, apiKey: CANARY })
      .expect(422);
    expect(post.body.code).toBe('API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT');
    expect(JSON.stringify(post.body)).not.toContain(CANARY);

    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'Anthropic' });
    expect(stored).toBeNull();
  });

  it('écriture via le vault stocke apiKeyMaskedHint (≤ 24 cars, jamais la clé) ; lectures = hint, 0 appel à getDecryptedApiKey', async () => {
    const { user, accessToken } = await createUserFixture('read');
    const auth = { Authorization: `Bearer ${accessToken}` };

    // Écriture via le CHEMIN CANONIQUE (vault write-only, chiffre AES-256-GCM +
    // stocke l'indice masqué) — L1-3a : plus d'écriture de clé sur llm-configs.
    await credentialVaultService.setCredential(user.id, { provider: 'anthropic', apiKey: CANARY });

    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'Anthropic' });
    expect(stored?.apiKeyEncrypted).toBeTruthy();
    expect(stored?.apiKeyMaskedHint).toBe(EXPECTED_HINT);
    expect(stored?.apiKeyMaskedHint?.length).toBeLessThanOrEqual(24);
    expect(stored?.apiKeyMaskedHint).not.toContain(CANARY);

    // Lectures : AUCUN déchiffrement (spy), réponse masquée = indice stocké.
    const spy = jest.spyOn(LLMConfig.prototype, 'getDecryptedApiKey');
    try {
      const list = await request(app).get('/api/llm-configs').set(auth).expect(200);
      const one = await request(app).get('/api/llm-configs/Anthropic').set(auth).expect(200);

      expect(list.body[0].apiKey).toBe(EXPECTED_HINT);
      expect(one.body.apiKey).toBe(EXPECTED_HINT);
      for (const body of [JSON.stringify(list.body), JSON.stringify(one.body)]) {
        expect(body).not.toContain(CANARY);
        expect(body).not.toMatch(/sk-[A-Za-z0-9_-]{8,}/);
      }
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('L1-3a — update avec valeur masquée (maskedHint …) REFUSÉ aussi (422) : la clé chiffrée n’est pas réécrite', async () => {
    const { user, accessToken } = await createUserFixture('masked');
    const auth = { Authorization: `Bearer ${accessToken}` };

    // Clé de référence via le vault (chemin canonique).
    await credentialVaultService.setCredential(user.id, { provider: 'openai', apiKey: CANARY });
    const before = await LLMConfig.findOne({ userId: user.id, provider: 'OpenAI' });
    expect(before?.apiKeyEncrypted).toBeTruthy();

    // Toute valeur apiKey présente — même masquée — est refusée (422), l'update
    // n'a PAS lieu : la clé stockée déchiffre toujours le canary.
    const upd = await request(app)
      .post('/api/llm-configs')
      .set(auth)
      .send({ provider: 'OpenAI', enabled: false, apiKey: `sk-\u2026${CANARY.slice(-4)}` })
      .expect(422);
    expect(upd.body.code).toBe('API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT');

    const after = await LLMConfig.findOne({ userId: user.id, provider: 'OpenAI' });
    expect(after?.apiKeyEncrypted).toBe(before?.apiKeyEncrypted);
    expect(after?.enabled).toBe(before?.enabled);
    expect(after?.getDecryptedApiKey()).toBe(CANARY);
  });

  it('L1-3a — création avec valeur masquée -> 422 (jamais de clé factice stockée)', async () => {
    const { user, accessToken } = await createUserFixture('create');
    const auth = { Authorization: `Bearer ${accessToken}` };

    await request(app).post('/api/llm-configs').set(auth).send({ provider: 'Gemini', enabled: true, apiKey: 'AIza\u2026wxyz' }).expect(422);

    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'Gemini' });
    expect(stored).toBeNull();
  });

  it('QA 2026-12-03 — update SANS apiKey (champ absent, flux write-only J8) : la credential vault est CONSERVÉE', async () => {
    const { user, accessToken } = await createUserFixture('no-wipe');
    const auth = { Authorization: `Bearer ${accessToken}` };

    // 1. la clé part write-only via le vault (POST /api/llm/credentials)
    await credentialVaultService.setCredential(user.id, { provider: 'anthropic', apiKey: CANARY });
    const withKey = await LLMConfig.findOne({ userId: user.id, provider: 'Anthropic' });
    expect(withKey?.hasApiKey()).toBe(true);

    // 2. le front poste ensuite /api/llm-configs SANS apiKey (enable/capabilities seuls)
    const upd = await request(app)
      .post('/api/llm-configs')
      .set(auth)
      .send({ provider: 'Anthropic', enabled: true, capabilities: {} })
      .expect(200);
    expect(upd.body.hasApiKey).toBe(true);
    expect(upd.body.apiKey).toBe(EXPECTED_HINT);

    // 3. la clé chiffrée n'a PAS été effacée (bug QA : setApiKey('') vidait le vault)
    const after = await LLMConfig.findOne({ userId: user.id, provider: 'Anthropic' });
    expect(after?.apiKeyEncrypted).toBe(withKey?.apiKeyEncrypted);
    expect(after?.hasApiKey()).toBe(true);
    expect(after?.getDecryptedApiKey()).toBe(CANARY);
  });

  it("QA 2026-12-03 — provider GLM (10e provider, US-J9-07) accepté par le schéma d'upsert", async () => {
    const { accessToken } = await createUserFixture('glm');
    const auth = { Authorization: `Bearer ${accessToken}` };

    const post = await request(app)
      .post('/api/llm-configs')
      .set(auth)
      .send({ provider: 'GLM', enabled: true, capabilities: {} })
      .expect(200);
    expect(post.body.provider).toBe('GLM');
    expect(post.body.hasApiKey).toBe(false); // pas de clé fournie : aucune credential créée
  });
});
