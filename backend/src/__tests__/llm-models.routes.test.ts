/**
 * Tests de la route GET /api/llm/models (J9-LLM / US-J9-02) : requireAuth
 * (401 sans JWT), scoping userId, réponse { models, aliases, generatedAt }
 * conforme au contrat, et preuve zero-secret (la clé vault n'apparaît jamais
 * dans la réponse). Provider `/models` mocké côté serveur.
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';
import '../middleware/auth.middleware';
import { createLlmModelsRouter } from '../routes/llm-models.routes';
import { createModelCatalogService } from '../services/llm/modelCatalog.service';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { LegacyModelAlias } from '../models/LegacyModelAlias.model';
import { generateAccessToken } from '../utils/jwt';
import { ModelCatalogResponseSchema } from '../domain/llm/modelCatalog.contract';

const FIXTURE_KEY = `sk-test-${'c'.repeat(24)}`;

const app = express();
app.use(express.json());
app.use(passport.initialize());

const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((async (url: unknown) => {
  const href = String(url);
  // CodeQL incomplete-url-substring-sanitization : comparer le hostname exact, pas un substring
  let host = '';
  try {
    host = new URL(href).hostname;
  } catch {
    host = '';
  }
  if (host === 'api.openai.com') {
    return new Response(JSON.stringify({ object: 'list', data: [{ id: 'gpt-5' }, { id: 'gpt-9-ultra' }] }), {
      status: 200,
    });
  }
  return new Response(JSON.stringify({ error: 'down' }), { status: 503 });
}) as typeof fetch);

const catalogService = createModelCatalogService({ fetchImpl: fetchMock as unknown as typeof fetch });
app.use('/api/llm', createLlmModelsRouter({ catalog: catalogService, rateLimiter: (_req, _res, next) => next() }));

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `models-route-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `modelsroute${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^models-route-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
    await LegacyModelAlias.deleteMany({ alias: /^route-test-/ });
  }
  await User.deleteMany({ email: /^models-route-.*@test\.com$/i });
}

describe('GET /api/llm/models (US-J9-02)', () => {
  afterEach(async () => {
    await cleanupFixtures();
  });

  it('renvoie 401 sans JWT', async () => {
    await request(app).get('/api/llm/models').expect(401);
  });

  it('renvoie 200 { models, aliases, generatedAt } conforme au contrat, sans aucun secret', async () => {
    const { user, accessToken } = await createUserFixture('ok');
    const config = new LLMConfig({ userId: user._id, provider: 'OpenAI', enabled: true });
    config.setApiKey(FIXTURE_KEY);
    await config.save();
    await LegacyModelAlias.create({
      alias: 'route-test-gpt-4o',
      targetModelId: 'gpt-5',
      providerId: 'openai',
      source: 'seed',
    });

    const response = await request(app).get('/api/llm/models').set('Authorization', `Bearer ${accessToken}`).expect(200);

    const parsed = ModelCatalogResponseSchema.parse(response.body);
    expect(parsed.generatedAt).toBeTruthy();
    expect(parsed.aliases.some((alias) => alias.alias === 'route-test-gpt-4o')).toBe(true);

    const byId = new Map(parsed.models.map((model) => [`${model.providerId}/${model.id}`, model]));
    expect(byId.get('openai/gpt-5')?.provenance).toBe('curated');
    expect(byId.get('openai/gpt-9-ultra')?.provenance).toBe('inferred');

    // Preuve zero-secret : la clé API n'apparaît NIGAVE dans la réponse.
    expect(response.text).not.toContain(FIXTURE_KEY);
    expect(JSON.stringify(response.body)).not.toContain('sk-test-');
  });

  it('un utilisateur sans clé reçoit le baseline curaté (le catalogue ne casse jamais)', async () => {
    const { accessToken } = await createUserFixture('baseline');
    const response = await request(app).get('/api/llm/models').set('Authorization', `Bearer ${accessToken}`).expect(200);
    const parsed = ModelCatalogResponseSchema.parse(response.body);
    expect(parsed.models.length).toBeGreaterThan(0);
    expect(parsed.models.every((model) => model.provenance === 'curated')).toBe(true);
  });
});
