/**
 * Tests du ModelCatalogService hybride (J9-LLM / US-J9-02) : fusion registre
 * curaté + découverte `/models` (providers mockés, fixtures), TTL du cache,
 * repli provider down, cache isolé par (userId, credential), passage
 * inferred -> verified, résolution d'alias legacy. Clés factices uniquement.
 */
import { User } from '../../../models/User.model';
import { LLMConfig } from '../../../models/LLMConfig.model';
import { LegacyModelAlias } from '../../../models/LegacyModelAlias.model';
import type { CredentialVaultService } from '../../../domain/llm/credentials.contract';
import { CATALOG_CACHE_TTL_MS } from '../../../domain/llm/modelCatalog.contract';
import { ModelCatalogService, createModelCatalogService } from '../modelCatalog.service';

const FIXTURE_KEY_OPENAI = `sk-test-${'a'.repeat(24)}`;
const FIXTURE_KEY_ANTHROPIC = `sk-ant-test-${'b'.repeat(20)}`;

const OPENAI_MODELS_FIXTURE = {
  object: 'list',
  data: [{ id: 'gpt-5' }, { id: 'gpt-5-mini' }, { id: 'gpt-9-ultra' }],
};

const ANTHROPIC_PAGE_1 = {
  data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }, { id: 'claude-haiku-5-9' }],
  has_more: true,
  first_id: 'claude-sonnet-5-5',
  last_id: 'claude-haiku-5-9',
};

const ANTHROPIC_PAGE_2 = {
  data: [{ id: 'claude-opus-5-1', display_name: 'Claude Opus 5.1' }],
  has_more: false,
  first_id: 'claude-opus-5-1',
  last_id: 'claude-opus-5-1',
};

type FetchCall = { url: string; headers: Record<string, string> };

function makeFetchMock(handler: (url: string) => { ok: boolean; status: number; body: unknown }): {
  fetchImpl: typeof fetch;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (url: unknown, init?: { headers?: Record<string, string> }) => {
    const href = String(url);
    calls.push({ url: href, headers: (init?.headers ?? {}) as Record<string, string> });
    const result = handler(href);
    return {
      ok: result.ok,
      status: result.status,
      json: async () => result.body,
    } as Response;
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function defaultProviderModelsHandler(url: string): { ok: boolean; status: number; body: unknown } {
  // CodeQL incomplete-url-substring-sanitization : hostname exact, pas de substring d'URL
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = '';
  }
  if (host === 'api.openai.com') return { ok: true, status: 200, body: OPENAI_MODELS_FIXTURE };
  if (host === 'api.anthropic.com') {
    if (url.includes('after=')) return { ok: true, status: 200, body: ANTHROPIC_PAGE_2 };
    return { ok: true, status: 200, body: ANTHROPIC_PAGE_1 };
  }
  return { ok: false, status: 500, body: { error: 'down' } };
}

function makeVault(keys: Record<string, string | null>): CredentialVaultService {
  return {
    getApiKey: jest.fn(async (_userId: string, provider: string) => keys[provider] ?? null),
    setCredential: jest.fn(),
    deleteCredential: jest.fn(),
    testCredential: jest.fn(),
    listStatus: jest.fn(),
  } as unknown as CredentialVaultService;
}

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `catalog-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `catalog${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  return user;
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^catalog-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
    await LegacyModelAlias.deleteMany({ alias: /^test-alias-/ });
  }
  await User.deleteMany({ email: /^catalog-.*@test\.com$/i });
}

describe('ModelCatalogService (US-J9-02)', () => {
  afterEach(async () => {
    await cleanupFixtures();
  });

  it('fusionne registre curaté + découverte : curated gagne, inconnu = profil conservateur inferred', async () => {
    const user = await createUserFixture('merge');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    const { fetchImpl, calls } = makeFetchMock(defaultProviderModelsHandler);
    const service = createModelCatalogService({
      vault: makeVault({ OpenAI: FIXTURE_KEY_OPENAI }),
      fetchImpl,
    });

    const catalog = await service.getCatalog(user.id);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('api.openai.com/v1/models');
    // La clé n'est transmise que dans l'en-tête Authorization, jamais loggée/répondue.
    expect(calls[0].headers.Authorization).toBe(`Bearer ${FIXTURE_KEY_OPENAI}`);

    const byId = new Map(catalog.models.map((model) => [`${model.providerId}/${model.id}`, model]));
    // gpt-5 existe dans le registre curaté : descripteur curaté (pricing, verifiedAt).
    const gpt5 = byId.get('openai/gpt-5');
    expect(gpt5?.provenance).toBe('curated');
    expect(gpt5?.verifiedAt).toBeDefined();
    expect(gpt5?.pricing).toBeDefined();
    // gpt-9-ultra inconnu : profil conservateur inferred, aucune capacité déduite.
    const ultra = byId.get('openai/gpt-9-ultra');
    expect(ultra?.provenance).toBe('inferred');
    expect(ultra?.verifiedAt).toBeUndefined();
    expect(ultra?.capabilities).toMatchObject({
      streaming: true,
      toolCalling: false,
      strictStructuredOutputs: false,
      vision: false,
      reasoning: false,
      promptCaching: false,
    });
    // Baseline curaté présent même sans credential Anthropic.
    expect(byId.get('anthropic/claude-sonnet-5-5')?.provenance).toBe('curated');
    expect(catalog.generatedAt).toBeTruthy();
    expect(catalog.aliases).toEqual([]);
  });

  it('suit la pagination Anthropic (has_more/last_id) et infère les modèles inconnus', async () => {
    const user = await createUserFixture('pages');
    await LLMConfig.create({ userId: user._id, provider: 'Anthropic', enabled: true });
    const { fetchImpl, calls } = makeFetchMock(defaultProviderModelsHandler);
    const service = createModelCatalogService({
      vault: makeVault({ Anthropic: FIXTURE_KEY_ANTHROPIC }),
      fetchImpl,
    });

    const catalog = await service.getCatalog(user.id);

    expect(calls).toHaveLength(2);
    expect(calls[1].url).toContain('after=claude-haiku-5-9');
    const haiku = catalog.models.find((model) => model.id === 'claude-haiku-5-9');
    expect(haiku?.provenance).toBe('inferred');
    expect(haiku?.providerId).toBe('anthropic');
    expect(catalog.models.some((model) => model.id === 'claude-opus-5-1' && model.provenance === 'curated')).toBe(true);
  });

  it('met en cache par (userId, credential) avec TTL ~6 h : pas de nouvel appel avant expiration', async () => {
    const user = await createUserFixture('ttl');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    const { fetchImpl, calls } = makeFetchMock(defaultProviderModelsHandler);
    let now = 1_000_000;
    const service = createModelCatalogService({
      vault: makeVault({ OpenAI: FIXTURE_KEY_OPENAI }),
      fetchImpl,
      now: () => now,
    });

    await service.getCatalog(user.id);
    await service.getCatalog(user.id);
    expect(calls).toHaveLength(1);

    // Avant expiration du TTL : toujours un seul appel.
    now += CATALOG_CACHE_TTL_MS - 1;
    await service.getCatalog(user.id);
    expect(calls).toHaveLength(1);

    // Après le TTL : nouvel appel provider.
    now += 2;
    await service.getCatalog(user.id);
    expect(calls).toHaveLength(2);
  });

  it('provider down -> repli sur le registre curaté, le catalogue ne casse jamais', async () => {
    const user = await createUserFixture('down');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    const { fetchImpl } = makeFetchMock(() => ({ ok: false, status: 503, body: { error: 'down' } }));
    const service = createModelCatalogService({
      vault: makeVault({ OpenAI: FIXTURE_KEY_OPENAI }),
      fetchImpl,
    });

    const catalog = await service.getCatalog(user.id);

    const openaiModels = catalog.models.filter((model) => model.providerId === 'openai');
    expect(openaiModels.length).toBeGreaterThan(0);
    expect(openaiModels.every((model) => model.provenance === 'curated')).toBe(true);
    expect(openaiModels.some((model) => model.id === 'gpt-5')).toBe(true);
  });

  it('sans clé en vault pour le provider -> repli curaté sans appel réseau', async () => {
    const user = await createUserFixture('nokey');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    const { fetchImpl, calls } = makeFetchMock(defaultProviderModelsHandler);
    const service = createModelCatalogService({ vault: makeVault({}), fetchImpl });

    const catalog = await service.getCatalog(user.id);
    expect(calls).toHaveLength(0);
    expect(catalog.models.some((model) => model.id === 'gpt-5' && model.provenance === 'curated')).toBe(true);
  });

  it('cache isolé par (userId, credential) : jamais de cache global cross-user', async () => {
    const userA = await createUserFixture('isoA');
    const userB = await createUserFixture('isoB');
    await LLMConfig.create({ userId: userA._id, provider: 'OpenAI', enabled: true });
    await LLMConfig.create({ userId: userB._id, provider: 'OpenAI', enabled: true });
    const { fetchImpl, calls } = makeFetchMock(defaultProviderModelsHandler);
    const service = createModelCatalogService({
      vault: makeVault({ OpenAI: FIXTURE_KEY_OPENAI }),
      fetchImpl,
    });

    await service.getCatalog(userA.id);
    await service.getCatalog(userA.id);
    expect(calls).toHaveLength(1);

    // Un autre utilisateur a SON propre cache : nouvel appel provider.
    await service.getCatalog(userB.id);
    expect(calls).toHaveLength(2);
    expect(service.getCacheSize()).toBe(2);

    // invalidateUser ne purge que l'utilisateur visé.
    service.invalidateUser(userA.id);
    expect(service.getCacheSize()).toBe(1);
    await service.getCatalog(userA.id);
    expect(calls).toHaveLength(3);
  });

  it('markModelVerified fait passer inferred -> verified + verifiedAt (test de capability explicite)', async () => {
    const user = await createUserFixture('verified');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    const { fetchImpl } = makeFetchMock(defaultProviderModelsHandler);
    const service = createModelCatalogService({
      vault: makeVault({ OpenAI: FIXTURE_KEY_OPENAI }),
      fetchImpl,
    });

    const before = await service.getCatalog(user.id);
    const ultra = before.models.find((model) => model.id === 'gpt-9-ultra');
    expect(ultra?.provenance).toBe('inferred');

    const updated = service.markModelVerified(user.id, 'openai', 'gpt-9-ultra', '2026-12-02T10:00:00.000Z');
    expect(updated).toBe(1);

    // Cache encore chaud : la prochaine lecture reflète le passage à verified.
    const after = await service.getCatalog(user.id);
    const verified = after.models.find((model) => model.id === 'gpt-9-ultra');
    expect(verified?.provenance).toBe('verified');
    expect(verified?.verifiedAt).toBe('2026-12-02T10:00:00.000Z');
  });

  it('résout un alias legacy (collection Mongo) vers le modèle courant', async () => {
    const user = await createUserFixture('alias');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    await LegacyModelAlias.create({
      alias: 'test-alias-gpt-4o',
      targetModelId: 'gpt-5',
      providerId: 'openai',
      source: 'migration',
      reason: 'test',
    });
    const { fetchImpl } = makeFetchMock(defaultProviderModelsHandler);
    const service = createModelCatalogService({
      vault: makeVault({ OpenAI: FIXTURE_KEY_OPENAI }),
      fetchImpl,
    });

    const resolved = await service.resolveAlias(user.id, 'TEST-ALIAS-GPT-4O');
    expect(resolved?.id).toBe('gpt-5');
    expect(resolved?.provenance).toBe('curated');

    const catalog = await service.getCatalog(user.id);
    expect(catalog.aliases.some((alias) => alias.alias === 'test-alias-gpt-4o' && alias.targetModelId === 'gpt-5')).toBe(true);

    expect(await service.resolveAlias(user.id, 'test-alias-inconnu')).toBeNull();
  });

  it('utilisateur sans aucune clé cloud reçoit le registre curaté complet (baseline)', async () => {
    const user = await createUserFixture('baseline');
    const { fetchImpl, calls } = makeFetchMock(defaultProviderModelsHandler);
    const service: ModelCatalogService = createModelCatalogService({ vault: makeVault({}), fetchImpl });

    const catalog = await service.getCatalog(user.id);
    expect(calls).toHaveLength(0);
    expect(catalog.models.length).toBeGreaterThanOrEqual(5);
    expect(catalog.models.every((model) => model.provenance === 'curated')).toBe(true);
  });
});
