/**
 * Lot R1 (chantier point 5-bis, correctif L2 — US-J10-SEC-R1) :
 * - GET /api/auth/me renvoie TOUJOURS user + accessToken de la MÊME credential ;
 *   Bearer A + cookie B (identités différentes) → 401 AUTH_CREDENTIAL_MISMATCH ;
 *   Bearer invalide + cookie valide → 401 (extracteur Bearer prioritaire, documenté) ;
 *   cookie seul → 200 avec user.id === sub(accessToken).
 * - authReadRateLimiter AVANT requireAuth sur /me (les 401 anonymes passent par
 *   le limiter — observable via les headers RateLimit-* sur la réponse 401).
 * - POST /api/llm-configs : apiKey non-string → 422 API_KEY_INVALID_TYPE (avant
 *   écriture) ; apiKey string → 422 API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT (inchangé).
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';
import jwt from 'jsonwebtoken';

import '../middleware/auth.middleware';
import authRoutes from '../routes/auth.routes';
import llmConfigsRoutes from '../routes/llm-configs.routes';
import { cookieParserLite, ACCESS_TOKEN_COOKIE } from '../utils/cookies';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { generateAccessToken } from '../utils/jwt';

const app = express();
app.use(express.json());
app.use(cookieParserLite);
app.use(passport.initialize());
app.use('/api/auth', authRoutes);
app.use('/api/llm-configs', llmConfigsRoutes);

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `sec-r1-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `secr1${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

afterEach(async () => {
  const users = await User.find({ email: /^sec-r1-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((u) => u._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^sec-r1-.*@test\.com$/i });
});

describe('Lot R1 — GET /api/auth/me : même identité user + accessToken', () => {
  it('Bearer A + cookie B (identités différentes) → 401 AUTH_CREDENTIAL_MISMATCH', async () => {
    const a = await createUserFixture('a');
    const b = await createUserFixture('b');

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .set('Cookie', `${ACCESS_TOKEN_COOKIE}=${b.accessToken}`)
      .expect(401);

    expect(res.body.code).toBe('AUTH_CREDENTIAL_MISMATCH');
    expect(res.body.user).toBeUndefined();
    expect(res.body.accessToken).toBeUndefined();
  });

  it('Bearer invalide + cookie valide → 401 (extracteur Bearer prioritaire, documenté)', async () => {
    const b = await createUserFixture('b');

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-valid-jwt')
      .set('Cookie', `${ACCESS_TOKEN_COOKIE}=${b.accessToken}`)
      .expect(401);

    expect(res.body.code).toBeUndefined(); // 401 passport classique
  });

  it('cookie seul → 200 cohérent : user.id === sub(accessToken renvoyé)', async () => {
    const b = await createUserFixture('cookie-only');

    const res = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `${ACCESS_TOKEN_COOKIE}=${b.accessToken}`)
      .expect(200);

    expect(res.body.user.id).toBe(b.user.id);
    const decoded = jwt.decode(res.body.accessToken) as { sub: string };
    expect(decoded.sub).toBe(b.user.id);
    expect(res.body.accessToken).toBe(b.accessToken); // token du cookie, pas un token régénéré
  });

  it('Bearer seul → 200 et accessToken renvoyé = le Bearer (même credential)', async () => {
    const a = await createUserFixture('bearer-only');

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .expect(200);

    expect(res.body.user.id).toBe(a.user.id);
    expect(res.body.accessToken).toBe(a.accessToken);
  });

  it('Bearer A + cookie A (même identité) → 200, accessToken = Bearer A', async () => {
    const a = await createUserFixture('same');

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .set('Cookie', `${ACCESS_TOKEN_COOKIE}=${a.accessToken}`)
      .expect(200);

    expect(res.body.user.id).toBe(a.user.id);
    expect(res.body.accessToken).toBe(a.accessToken);
  });

  it('sans aucune credential → 401 et la réponse passe par authReadRateLimiter (headers RateLimit présents)', async () => {
    const res = await request(app).get('/api/auth/me').expect(401);
    // standardHeaders: true → le limiter a traité la requête AVANT requireAuth.
    expect(res.headers['ratelimit-limit']).toBeDefined();
  });
});

describe('Lot R1 — POST /api/llm-configs : 422 dédié pour apiKey non-string', () => {
  it('apiKey: 123 → 422 API_KEY_INVALID_TYPE, avant toute écriture', async () => {
    const { user, accessToken } = await createUserFixture('type');

    const res = await request(app)
      .post('/api/llm-configs')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'OpenAI', enabled: true, apiKey: 123 })
      .expect(422);

    expect(res.body.code).toBe('API_KEY_INVALID_TYPE');
    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'OpenAI' });
    expect(stored).toBeNull();
  });

  it('apiKey: "sk-…" (string) → 422 API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT (inchangé)', async () => {
    const { accessToken } = await createUserFixture('refused');

    const res = await request(app)
      .post('/api/llm-configs')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'OpenAI', enabled: true, apiKey: 'sk-test-canary-xxxxxxxx' })
      .expect(422);

    expect(res.body.code).toBe('API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT');
  });

  it('apiKey absent → comportement existant (pas de 422 type)', async () => {
    const { accessToken } = await createUserFixture('absent');

    const res = await request(app)
      .post('/api/llm-configs')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ provider: 'OpenAI', enabled: true })
      .expect(200);

    expect(res.body.provider).toBe('OpenAI');
  });
});
