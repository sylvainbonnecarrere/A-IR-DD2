import express from 'express';
import passport from 'passport';
import request from 'supertest';
import '../middleware/auth.middleware';
import llmCredentialsRoutes from '../routes/llm-credentials.routes';
import llmProxyRoutes from '../routes/llm-proxy.routes';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { CredentialAccessAudit } from '../models/CredentialAccessAudit.model';
import { generateAccessToken } from '../utils/jwt';
import { isEncrypted } from '../utils/encryption';
import {
  CreateCredentialResponseSchema,
  TestCredentialResponseSchema,
  CredentialsStatusResponseSchema,
} from '../domain/llm/credentials.contract';
import { LLMProxyErrorCode, CREDENTIALS_ENDPOINT_REMOVED_MIGRATION } from '../domain/llm/llmProxyErrors';

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm/credentials', llmCredentialsRoutes);
app.use('/api/llm', llmProxyRoutes);

const FIXTURE_KEY = `sk-test-${'a'.repeat(24)}`;
const FIXTURE_KEY_2 = `sk-test-${'b'.repeat(24)}`;
// US-J9-20 : credential Amazon Bedrock = JSON AWS (factice) stocké chiffré en vault.
const FIXTURE_BEDROCK_KEY = JSON.stringify({
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  region: 'eu-west-1',
});

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `cred-route-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `credroute${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^cred-route-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
    await CredentialAccessAudit.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^cred-route-.*@test\.com$/i });
}

describe('LLM credentials routes (US-SEC-02)', () => {
  // US-SEC-04 : 'OpenAI' a désormais un adapter réel (validateKey réseau via le registre) —
  // on mocke l'upstream `GET /v1/models` : 200 pour une clé fixture, 401 sinon.
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((async (_url: string, init?: RequestInit) => {
      // Le SDK `openai` passe une instance Headers (non énumérable) : on normalise.
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      if (auth.includes(FIXTURE_KEY) || auth.includes(FIXTURE_KEY_2)) {
        return new Response(JSON.stringify({ data: [{ id: 'gpt-x' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { message: 'Incorrect API key' } }), { status: 401 });
    }) as typeof fetch);
  });

  afterEach(async () => {
    fetchMock.mockRestore();
    await cleanupFixtures();
  });

  it('renvoie 401 sans JWT sur toutes les routes credentials', async () => {
    await request(app).post('/api/llm/credentials').send({ provider: 'OpenAI', apiKey: FIXTURE_KEY }).expect(401);
    await request(app).post('/api/llm/credentials/test').send({ provider: 'OpenAI' }).expect(401);
    await request(app).get('/api/llm/credentials/status').expect(401);
    await request(app).delete('/api/llm/credentials/OpenAI').expect(401);
  });

  it('POST /credentials -> 201 write-only : réponse conforme au contrat, clé chiffrée en base, jamais dans la réponse', async () => {
    const { user, accessToken } = await createUserFixture('create');

    const response = await request(app)
      .post('/api/llm/credentials')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'openai', apiKey: FIXTURE_KEY, label: 'ma cle', apiKeyExtra: 'ignore-moi' })
      .expect(201);

    const parsed = CreateCredentialResponseSchema.parse(response.body);
    expect(parsed.provider).toBe('OpenAI');
    expect(parsed.hasKey).toBe(true);
    expect(parsed.maskedHint).toBe(`sk-…${FIXTURE_KEY.slice(-4)}`);
    expect(response.text).not.toContain(FIXTURE_KEY);

    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'OpenAI' });
    expect(stored).not.toBeNull();
    expect(isEncrypted(stored!.apiKeyEncrypted!)).toBe(true);
    expect(stored!.apiKeyEncrypted).not.toContain(FIXTURE_KEY);
  });

  it('US-J9-20 — POST /credentials provider "Amazon Bedrock" (alias bedrock) -> 201 write-only, maskedHint aws-…, credential JSON jamais dans la réponse', async () => {
    const { user, accessToken } = await createUserFixture('bedrock');

    const response = await request(app)
      .post('/api/llm/credentials')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'bedrock', apiKey: FIXTURE_BEDROCK_KEY })
      .expect(201);

    const parsed = CreateCredentialResponseSchema.parse(response.body);
    expect(parsed.provider).toBe('Amazon Bedrock');
    expect(parsed.hasKey).toBe(true);
    expect(parsed.maskedHint).toBe(`aws-…${FIXTURE_BEDROCK_KEY.slice(-4)}`);
    expect(response.text).not.toContain(FIXTURE_BEDROCK_KEY);
    expect(response.text).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(response.text).not.toContain('wJalrXUtnFEMI');

    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'Amazon Bedrock' });
    expect(stored).not.toBeNull();
    expect(isEncrypted(stored!.apiKeyEncrypted!)).toBe(true);
    expect(stored!.apiKeyEncrypted).not.toContain('AKIAIOSFODNN7EXAMPLE');

    // 400 si valeur masquée renvoyée telle quelle (jamais stockée comme vraie credential)
    const masked = await request(app)
      .post('/api/llm/credentials')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'Amazon Bedrock', apiKey: 'aws-…abcd' });
    expect(masked.status).toBe(400);
    expect(JSON.stringify(masked.body)).toMatch(/masqu/i);
  });

  it('POST /credentials -> 400 si body invalide (clé manquante/trop courte, provider inconnu ou local)', async () => {
    const { accessToken } = await createUserFixture('invalid');
    const auth = { Authorization: `Bearer ${accessToken}` };

    await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'OpenAI' }).expect(400);
    await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'OpenAI', apiKey: 'short' }).expect(400);
    await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'Nope', apiKey: FIXTURE_KEY }).expect(400);
    await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'LLM local (on premise)', apiKey: FIXTURE_KEY }).expect(400);
  });

  it('QA 2026-12-03 — POST /credentials refuse une valeur masquée renvoyée telle quelle (400 explicite, jamais stockée)', async () => {
    const { accessToken } = await createUserFixture('masked-key');
    const auth = { Authorization: `Bearer ${accessToken}` };

    for (const masked of ['sk-ant-\u20266789', '\u2022'.repeat(20)]) {
      const r = await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'Anthropic', apiKey: masked });
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body)).toMatch(/masqu/i);
    }
    // aucune credential créée
    const status = await request(app).get('/api/llm/credentials/status').set(auth).expect(200);
    expect(status.body.find((s: { provider: string }) => s.provider === 'Anthropic')).toBeUndefined();
  });

  it('QA 2026-12-03 — clé < 8 car. -> 400 avec détail du champ apiKey (message exploitable côté UI)', async () => {
    const { accessToken } = await createUserFixture('short-key');
    const r = await request(app)
      .post('/api/llm/credentials')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'Anthropic', apiKey: 'short' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toMatch(/apiKey/);
  });

  it('GET /status -> 200 tableau masqué conforme au contrat, sans aucune clé', async () => {
    const { user, accessToken } = await createUserFixture('status');
    await request(app)
      .post('/api/llm/credentials')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'OpenAI', apiKey: FIXTURE_KEY })
      .expect(201);

    const response = await request(app).get('/api/llm/credentials/status').set('Authorization', `Bearer ${accessToken}`).expect(200);

    const statuses = CredentialsStatusResponseSchema.parse(response.body);
    expect(statuses).toHaveLength(1);
    expect(statuses[0].provider).toBe('OpenAI');
    expect(statuses[0].hasKey).toBe(true);
    // QA 2026-12-03 : le statut expose aussi le toggle `enabled` du doc LLMConfig
    expect(statuses[0].enabled).toBe(true);
    expect(statuses[0].maskedHint).toBe(`sk-…${FIXTURE_KEY.slice(-4)}`);
    expect(statuses[0].isValid).toBe(true);
    expect(response.text).not.toContain(FIXTURE_KEY);

    const audit = await CredentialAccessAudit.findOne({ userId: user.id, provider: 'OpenAI' }).lean();
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit)).not.toContain(FIXTURE_KEY);
  });

  it('QA 2026-12-03 — GET /status propage le toggle enabled=false du doc LLMConfig', async () => {
    const { user, accessToken } = await createUserFixture('status-disabled');
    await request(app)
      .post('/api/llm/credentials')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'Anthropic', apiKey: FIXTURE_KEY })
      .expect(201);
    // désactive le provider côté config (comme le toggle des paramètres)
    await LLMConfig.updateOne({ userId: user.id, provider: 'Anthropic' }, { $set: { enabled: false } });

    const response = await request(app).get('/api/llm/credentials/status').set('Authorization', `Bearer ${accessToken}`).expect(200);
    const statuses = CredentialsStatusResponseSchema.parse(response.body);
    const anthropic = statuses.find((s) => s.provider === 'Anthropic');
    expect(anthropic?.hasKey).toBe(true);
    expect(anthropic?.enabled).toBe(false);
  });

  it('POST /test -> teste la clé fournie ou stockée ; la réponse ne contient jamais la clé', async () => {
    const { accessToken } = await createUserFixture('test');
    const auth = { Authorization: `Bearer ${accessToken}` };

    const provided = await request(app)
      .post('/api/llm/credentials/test')
      .set(auth)
      .send({ provider: 'OpenAI', apiKey: FIXTURE_KEY })
      .expect(200);
    const parsedProvided = TestCredentialResponseSchema.parse(provided.body);
    expect(parsedProvided.valid).toBe(true);
    expect(parsedProvided.maskedHint).toBe(`sk-…${FIXTURE_KEY.slice(-4)}`);
    expect(provided.text).not.toContain(FIXTURE_KEY);

    const invalid = await request(app)
      .post('/api/llm/credentials/test')
      .set(auth)
      .send({ provider: 'OpenAI', apiKey: 'sk-too-short' })
      .expect(200);
    expect(TestCredentialResponseSchema.parse(invalid.body).valid).toBe(false);
    expect(invalid.text).not.toContain('sk-too-short');

    await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'OpenAI', apiKey: FIXTURE_KEY_2 }).expect(201);
    const fromVault = await request(app).post('/api/llm/credentials/test').set(auth).send({ provider: 'OpenAI' }).expect(200);
    const parsedFromVault = TestCredentialResponseSchema.parse(fromVault.body);
    expect(parsedFromVault.valid).toBe(true);
    expect(parsedFromVault.maskedHint).toBe(`sk-…${FIXTURE_KEY_2.slice(-4)}`);
    expect(fromVault.text).not.toContain(FIXTURE_KEY_2);
  });

  it('POST /test sans clé stockée -> 200 { valid: false }', async () => {
    const { accessToken } = await createUserFixture('test-empty');
    const response = await request(app)
      .post('/api/llm/credentials/test')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'OpenAI' })
      .expect(200);
    expect(response.body).toEqual({ valid: false, provider: 'OpenAI' });
  });

  it('DELETE /credentials/:provider -> 204 (idempotent) puis status hasKey=false', async () => {
    const { accessToken } = await createUserFixture('delete');
    const auth = { Authorization: `Bearer ${accessToken}` };

    await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'OpenAI', apiKey: FIXTURE_KEY }).expect(201);
    await request(app).delete('/api/llm/credentials/OpenAI').set(auth).expect(204);
    await request(app).delete('/api/llm/credentials/OpenAI').set(auth).expect(204);

    const status = await request(app).get('/api/llm/credentials/status').set(auth).expect(200);
    const statuses = CredentialsStatusResponseSchema.parse(status.body);
    const openai = statuses.find((entry) => entry.provider === 'OpenAI');
    expect(openai).toBeUndefined();
    expect(status.text).not.toContain(FIXTURE_KEY);
  });

  it('get-api-key* -> 410 CREDENTIALS_ENDPOINT_REMOVED (avec ou sans JWT), payload du contrat', async () => {
    const { accessToken } = await createUserFixture('410');

    for (const path of ['/api/llm/get-api-key', '/api/llm/get-all-api-keys']) {
      const withAuth = await request(app).post(path).set('Authorization', `Bearer ${accessToken}`).send({ provider: 'OpenAI' }).expect(410);
      expect(withAuth.body.code).toBe(LLMProxyErrorCode.CREDENTIALS_ENDPOINT_REMOVED);
      expect(withAuth.body.retryable).toBe(false);
      expect(withAuth.body.details.migration).toBe(CREDENTIALS_ENDPOINT_REMOVED_MIGRATION);
      expect(withAuth.text).not.toContain(FIXTURE_KEY);

      const withoutAuth = await request(app).post(path).send({ provider: 'OpenAI' }).expect(410);
      expect(withoutAuth.body.code).toBe(LLMProxyErrorCode.CREDENTIALS_ENDPOINT_REMOVED);
    }
  });

  it('anti-leak : aucune réponse HTTP des routes credentials/proxy ne contient la clé fixture', async () => {
    const { accessToken } = await createUserFixture('antileak');
    const auth = { Authorization: `Bearer ${accessToken}` };
    const bodies: string[] = [];

    const create = await request(app).post('/api/llm/credentials').set(auth).send({ provider: 'OpenAI', apiKey: FIXTURE_KEY });
    bodies.push(create.text);
    const status = await request(app).get('/api/llm/credentials/status').set(auth);
    bodies.push(status.text);
    const testProvided = await request(app).post('/api/llm/credentials/test').set(auth).send({ provider: 'OpenAI', apiKey: FIXTURE_KEY });
    bodies.push(testProvided.text);
    const testStored = await request(app).post('/api/llm/credentials/test').set(auth).send({ provider: 'OpenAI' });
    bodies.push(testStored.text);
    const removed = await request(app).post('/api/llm/get-api-key').set(auth).send({ provider: 'OpenAI', apiKey: FIXTURE_KEY });
    bodies.push(removed.text);
    const removedAll = await request(app).post('/api/llm/get-all-api-keys').set(auth);
    bodies.push(removedAll.text);
    const del = await request(app).delete('/api/llm/credentials/OpenAI').set(auth);
    bodies.push(del.text);

    expect([create.status, status.status, testProvided.status, testStored.status, removed.status, removedAll.status, del.status]).toEqual([
      201, 200, 200, 200, 410, 410, 204,
    ]);
    for (const body of bodies) {
      expect(body).not.toContain(FIXTURE_KEY);
    }
  });

  it('scoping cross-user : le statut de l user B ne voit jamais la credential de l user A', async () => {
    const userA = await createUserFixture('scope-a');
    const userB = await createUserFixture('scope-b');

    await request(app)
      .post('/api/llm/credentials')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ provider: 'OpenAI', apiKey: FIXTURE_KEY })
      .expect(201);

    const statusB = await request(app).get('/api/llm/credentials/status').set('Authorization', `Bearer ${userB.accessToken}`).expect(200);
    expect(CredentialsStatusResponseSchema.parse(statusB.body)).toEqual([]);
    expect(statusB.text).not.toContain(FIXTURE_KEY);

    const testB = await request(app)
      .post('/api/llm/credentials/test')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ provider: 'OpenAI' })
      .expect(200);
    expect(testB.body).toEqual({ valid: false, provider: 'OpenAI' });
  });
});
