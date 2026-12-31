/**
 * Suite anti-leak HTTP (J8-SEC / US-SEC-09) : une clé canary est posée via le
 * VRAI chemin d'écriture (`POST /api/llm/credentials`, chiffrée AES-256-GCM au
 * repos), puis toutes les routes sensibles sont appelées et **chaque réponse
 * (corps + headers) est scannée** : aucun canary, aucun pattern de secret
 * (`sk-…`, `AIza…`, `xai-…`, `ghp_…`, `-----BEGIN … PRIVATE KEY-----`).
 *
 * Exclusions documentées :
 * - le scan porte sur les RÉPONSES uniquement ; le corps de la requête
 *   `POST /api/llm/credentials` (write-only, sur TLS) contient la clé par contrat
 *   et n'est jamais renvoyé ;
 * - aucune route de test/fixture n'est montée ici (les fichiers de test sont
 *   exclus des patterns par le hook anti-secret) ;
 * - routes hors périmètre de ce scan : `/api/health`, routes runtime/sandbox
 *   (hors surface credentials) ; `/api/lmstudio/*` et `/api/local-llm/*` sont
 *   des routes endpoints locaux loopback — depuis L1-3b (2026-12-31) elles sont
 *   en **requireAuth** et couvertes par `local-endpoints-auth.test.ts` (401).
 *
 * Clés factices (canaries) uniquement.
 */
import express from 'express';
import passport from 'passport';
import request, { type Response as SupertestResponse } from 'supertest';
import mongoose from 'mongoose';

import '../middleware/auth.middleware';
import authRoutes from '../routes/auth.routes';
import llmConfigsRoutes from '../routes/llm-configs.routes';
import llmCredentialsRoutes from '../routes/llm-credentials.routes';
import llmUsageRoutes from '../routes/llm-usage.routes';
import llmProxyRoutes from '../routes/llm-proxy.routes';
import userWorkspaceRoutes from '../routes/user-workspace.routes';
import workspacesRoutes from '../routes/workspaces.routes';
import { createLlmCompletionsRouter } from '../routes/llm-completions.routes';
import { createLlmProxyRateLimiter } from '../middleware/rateLimiter';
import { llmOrchestrationProxy } from '../services/llm/llmOrchestrationProxy';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { CredentialAccessAudit } from '../models/CredentialAccessAudit.model';
import { LlmUsageMetric } from '../models/LlmUsageMetric.model';
import { generateAccessToken, generateRefreshToken } from '../utils/jwt';
import { LLMProxyErrorCode } from '../domain/llm/llmProxyErrors';

// Canaries factices (matchent les patterns scannés) — fichiers de test exclus du hook anti-secret.
const CANARY_SK = `sk-canary${'K'.repeat(24)}`;
const CANARY_AIZA = `AIzaCanary${'G'.repeat(28)}`;

const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'sk-…', re: /sk-[A-Za-z0-9_-]{8,}/g },
  { name: 'AIza…', re: /AIza[A-Za-z0-9_-]{8,}/g },
  { name: 'xai-…', re: /xai-[A-Za-z0-9_-]{8,}/g },
  { name: 'ghp_…', re: /ghp_[A-Za-z0-9]{8,}/g },
  { name: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/auth', authRoutes);
app.use('/api/llm-configs', llmConfigsRoutes);
app.use('/api/llm/credentials', llmCredentialsRoutes);
app.use('/api/llm/usage', llmUsageRoutes);
app.use('/api/llm', createLlmCompletionsRouter({ proxy: llmOrchestrationProxy, rateLimiter: createLlmProxyRateLimiter(200) }));
app.use('/api/llm', llmProxyRoutes);
app.use('/api/user', userWorkspaceRoutes);
app.use('/api/workspaces', workspacesRoutes);

const GOLDEN_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_01","usage":{"input_tokens":25,"output_tokens":1}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Bonjour"}}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":42}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

interface CapturedResponse {
  label: string;
  status: number;
  text: string;
  headers: string;
}

function scanCaptured(captured: CapturedResponse[]): void {
  for (const entry of captured) {
    const haystack = `${entry.headers}\n${entry.text}`;
    expect(haystack).not.toContain(CANARY_SK);
    expect(haystack).not.toContain(CANARY_AIZA);
    for (const { name, re } of SECRET_PATTERNS) {
      re.lastIndex = 0;
      const match = haystack.match(re);
      expect({ label: entry.label, pattern: name, match }).toEqual({ label: entry.label, pattern: name, match: null });
    }
  }
}

function headersToString(headers: Record<string, unknown>): string {
  return Object.entries(headers)
    .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(',') : String(value)}`)
    .join('\n');
}

async function capture(label: string, promise: Promise<SupertestResponse>): Promise<SupertestResponse> {
  const response = await promise;
  captured.push({
    label,
    status: response.status,
    text: response.text,
    headers: headersToString(response.headers as Record<string, unknown>),
  });
  return response;
}

let captured: CapturedResponse[] = [];

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `anti-leak-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `antileak${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  const refreshToken = generateRefreshToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken, refreshToken };
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^anti-leak-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
    await CredentialAccessAudit.deleteMany({ userId: { $in: userIds } });
    await LlmUsageMetric.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^anti-leak-.*@test\.com$/i });
}

function validCompletionBody(overrides: Record<string, unknown> = {}) {
  return {
    provider: 'anthropic',
    model: 'claude-x',
    stream: true,
    messages: [{ role: 'user', content: 'Salut' }],
    ...overrides,
  };
}

describe('Suite anti-leak HTTP (US-SEC-09)', () => {
  let fetchMock: jest.SpyInstance;
  let lastUpstreamAuth: string | null = null;

  beforeEach(() => {
    captured = [];
    lastUpstreamAuth = null;
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((async (url: unknown, init?: RequestInit) => {
      const urlStr = String(url);
      const auth = new Headers(init?.headers).get('x-api-key') ?? new Headers(init?.headers).get('authorization') ?? '';
      if (urlStr.includes('api.anthropic.com/v1/messages')) {
        lastUpstreamAuth = auth;
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            for (const event of GOLDEN_SSE_EVENTS) controller.enqueue(encoder.encode(event));
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      if (urlStr.includes('api.anthropic.com/v1/models')) {
        lastUpstreamAuth = auth;
        if (auth.includes(CANARY_SK)) {
          return new Response(JSON.stringify({ data: [{ id: 'claude-x', type: 'model' }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 });
      }
      return new Response(JSON.stringify({ error: { message: 'unexpected upstream' } }), { status: 500 });
    }) as typeof fetch);
  });

  afterEach(async () => {
    fetchMock.mockRestore();
    await cleanupFixtures();
  });

  it('aucune réponse (corps + headers) des routes sensibles ne contient le canary ni un pattern de secret', async () => {
    const { user, accessToken, refreshToken } = await createUserFixture('scan');
    const auth = { Authorization: `Bearer ${accessToken}` };

    // 0. routes sans JWT → 401 (scannées aussi)
    await capture('completions sans JWT → 401', request(app).post('/api/llm/completions').send(validCompletionBody()).expect(401));
    await capture('credentials/status sans JWT → 401', request(app).get('/api/llm/credentials/status').expect(401));
    await capture('llm-configs sans JWT → 401', request(app).get('/api/llm-configs').expect(401));

    // 1. login (réponse = tokens JWT, jamais de clé fournisseur)
    await capture(
      'POST /api/auth/login',
      request(app).post('/api/auth/login').send({ email: user.email, password: 'Password123' }).expect(200),
    );
    await capture(
      'POST /api/auth/login (mauvais mot de passe) → 401',
      request(app).post('/api/auth/login').send({ email: user.email, password: 'WrongPass1' }).expect(401),
    );
    await capture('POST /api/auth/refresh', request(app).post('/api/auth/refresh').send({ refreshToken }).expect(200));
    await capture('POST /api/auth/logout', request(app).post('/api/auth/logout').set(auth).expect(200));

    // 2. pose du canary via le VRAI chemin write-only (chiffré au repos)
    await capture(
      'POST /api/llm/credentials (canary sk-…) → 201',
      request(app).post('/api/llm/credentials').set(auth).send({ provider: 'anthropic', apiKey: CANARY_SK }).expect(201),
    );
    // second canary via le vault (chemin canonique — la config Gemini existe
    // pour les captures GET/DELETE /api/llm-configs/Gemini plus bas).
    await capture(
      'POST /api/llm/credentials (canary AIza… gemini → 201)',
      request(app).post('/api/llm/credentials').set(auth).send({ provider: 'gemini', apiKey: CANARY_AIZA }).expect(201),
    );
    // L1-3a : l'ancienne route llm-configs REFUSE apiKey (422, jamais échoée).
    await capture(
      'POST /api/llm-configs (canary AIza… → 422 refusé, jamais échoé)',
      request(app).post('/api/llm-configs').set(auth).send({ provider: 'Gemini', enabled: true, apiKey: CANARY_AIZA }).expect(422),
    );

    // 3. routes credentials read/test/delete
    await capture('GET /api/llm/credentials/status', request(app).get('/api/llm/credentials/status').set(auth).expect(200));
    await capture(
      'POST /api/llm/credentials/test (clé stockée)',
      request(app).post('/api/llm/credentials/test').set(auth).send({ provider: 'anthropic' }).expect(200),
    );
    await capture(
      'POST /api/llm/credentials/test (clé fournie)',
      request(app).post('/api/llm/credentials/test').set(auth).send({ provider: 'anthropic', apiKey: CANARY_SK }).expect(200),
    );

    // 4. proxy LLM : SSE + stream:false (la clé part amont, jamais dans la réponse)
    const sse = await capture(
      'POST /api/llm/completions (SSE)',
      request(app).post('/api/llm/completions').set(auth).send(validCompletionBody()).expect(200),
    );
    expect(sse.headers['content-type']).toContain('text/event-stream');
    await capture(
      'POST /api/llm/completions stream:false',
      request(app)
        .post('/api/llm/completions')
        .set(auth)
        .send(validCompletionBody({ stream: false }))
        .expect(200),
    );
    // le canary a bien été transmis amont (sinon le scénario ne teste rien)
    expect(lastUpstreamAuth).toContain(CANARY_SK);

    // 5. get-api-key* → 410 (contrat), validate-provider
    for (const path of ['/api/llm/get-api-key', '/api/llm/get-all-api-keys']) {
      const removed = await capture(
        `POST ${path} → 410`,
        request(app).post(path).set(auth).send({ provider: 'anthropic', apiKey: CANARY_SK }).expect(410),
      );
      expect(removed.body.code).toBe(LLMProxyErrorCode.CREDENTIALS_ENDPOINT_REMOVED);
    }
    await capture(
      'POST /api/llm/validate-provider',
      request(app).post('/api/llm/validate-provider').set(auth).send({ provider: 'Anthropic' }).expect(200),
    );

    // 6. llm-configs read/delete
    await capture('GET /api/llm-configs', request(app).get('/api/llm-configs').set(auth).expect(200));
    await capture('GET /api/llm-configs/Gemini', request(app).get('/api/llm-configs/Gemini').set(auth).expect(200));
    await capture('GET /api/llm-configs/Anthropic', request(app).get('/api/llm-configs/Anthropic').set(auth).expect(200));
    await capture('DELETE /api/llm-configs/Gemini', request(app).delete('/api/llm-configs/Gemini').set(auth).expect(200));

    // 7. métriques usage + workspace
    await capture('GET /api/llm/usage/summary', request(app).get('/api/llm/usage/summary').set(auth).expect(200));
    await capture('GET /api/user/workspace', request(app).get('/api/user/workspace').set(auth));
    await capture('GET /api/user/workspace/default', request(app).get('/api/user/workspace/default').set(auth));
    await capture(
      'GET /api/workspaces/:id (404 attendu, réponse scannée)',
      request(app).get(`/api/workspaces/${new mongoose.Types.ObjectId()}`).set(auth),
    );

    // 8. DELETE credential
    await capture(
      'DELETE /api/llm/credentials/anthropic → 204',
      request(app).delete('/api/llm/credentials/anthropic').set(auth).expect(204),
    );

    // ── Assertions anti-leak globales ──────────────────────────────
    expect(captured.length).toBeGreaterThanOrEqual(15);
    scanCaptured(captured);

    // le stockage au repos ne contient jamais le canary en clair
    const configs = await LLMConfig.find({ userId: user.id }).lean();
    for (const config of configs) {
      expect(config.apiKeyEncrypted ?? '').not.toContain(CANARY_SK);
      expect(config.apiKeyEncrypted ?? '').not.toContain(CANARY_AIZA);
    }
    const audits = await CredentialAccessAudit.find({ userId: user.id }).lean();
    expect(JSON.stringify(audits)).not.toContain(CANARY_SK);
    const metrics = await LlmUsageMetric.find({ userId: user.id }).lean();
    expect(metrics.length).toBeGreaterThan(0);
    expect(JSON.stringify(metrics)).not.toContain(CANARY_SK);
    // métriques = compteurs uniquement (pas de contenu, pas de coût)
    for (const metricDoc of metrics) {
      expect(Object.keys(metricDoc).sort()).toEqual(
        expect.arrayContaining([
          'userId',
          'provider',
          'model',
          'tokensIn',
          'tokensOut',
          'totalTokens',
          'createdAt',
          'updatedAt',
          '_id',
          '__v',
        ]),
      );
      expect(metricDoc).not.toHaveProperty('cost');
      expect(metricDoc).not.toHaveProperty('prompt');
      expect(metricDoc).not.toHaveProperty('content');
    }
  });

  it('le masque (maskedHint) ne déclenche pas les patterns de secret (max 4 derniers caractères après …)', async () => {
    const { accessToken } = await createUserFixture('mask');
    const auth = { Authorization: `Bearer ${accessToken}` };

    const created = await request(app)
      .post('/api/llm/credentials')
      .set(auth)
      .send({ provider: 'anthropic', apiKey: CANARY_SK })
      .expect(201);
    // maskedHint = préfixe provider + … + 4 derniers caractères max (jamais plus)
    expect(created.body.maskedHint.endsWith(`…${CANARY_SK.slice(-4)}`)).toBe(true);
    expect(created.body.maskedHint).not.toContain(CANARY_SK.slice(0, -4));

    const status = await capture(
      'GET /api/llm/credentials/status (maskedHint)',
      request(app).get('/api/llm/credentials/status').set(auth).expect(200),
    );
    scanCaptured(captured);
    expect(status.body[0].maskedHint).toBe(created.body.maskedHint);
  });
});
