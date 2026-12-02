import '../middleware/auth.middleware';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { CredentialAccessAudit } from '../models/CredentialAccessAudit.model';
import { isEncrypted } from '../utils/encryption';
import { buildMaskedHint, VAULT_CACHE_TTL_MS } from '../domain/llm/credentials.contract';
import { LlmProxyError, LLMProxyErrorCode } from '../domain/llm/llmProxyErrors';
import { createCredentialVaultService } from '../services/llm/credentialVault.service';
import { createFormatKeyValidator, type KeyValidatorPort } from '../services/llm/keyValidator.port';

const VALID_KEY = `sk-test-${'a'.repeat(24)}`;
const OTHER_KEY = `sk-test-${'b'.repeat(24)}`;

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `vault-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `vault${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  return user;
}

async function cleanupUsers() {
  const users = await User.find({ email: /^vault-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
    await CredentialAccessAudit.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^vault-.*@test\.com$/i });
}

describe('CredentialVaultService (US-SEC-02)', () => {
  afterEach(async () => {
    await cleanupUsers();
    jest.restoreAllMocks();
  });

  function stubValidator(): KeyValidatorPort {
    return {
      validate: async (_provider: string, apiKey: string) => ({
        valid: apiKey === VALID_KEY || apiKey === OTHER_KEY,
        capabilities: ['chat'],
      }),
    };
  }

  it('setCredential chiffre AES-256-GCM avant stockage et ne renvoie jamais la clé', async () => {
    const user = await createUserFixture('set');
    const vault = createCredentialVaultService(stubValidator());

    const result = await vault.setCredential(user.id, { provider: 'openai', apiKey: VALID_KEY });

    expect(result.provider).toBe('OpenAI');
    expect(result.hasKey).toBe(true);
    expect(result.maskedHint).toBe(buildMaskedHint('sk-', VALID_KEY));
    expect(result.maskedHint.length).toBeLessThanOrEqual(24);
    expect(JSON.stringify(result)).not.toContain(VALID_KEY);
    expect(result.updatedAt).toEqual(expect.any(String));

    const stored = await LLMConfig.findOne({ userId: user.id, provider: 'OpenAI' });
    expect(stored).not.toBeNull();
    expect(stored!.apiKeyEncrypted).toBeDefined();
    expect(isEncrypted(stored!.apiKeyEncrypted!)).toBe(true);
    expect(stored!.apiKeyEncrypted).not.toContain(VALID_KEY);
  });

  it('getApiKey déchiffre, met en cache (TTL 60 s) et rescope par userId (cross-user)', async () => {
    const userA = await createUserFixture('a');
    const userB = await createUserFixture('b');
    const vault = createCredentialVaultService(stubValidator());
    await vault.setCredential(userA.id, { provider: 'OpenAI', apiKey: VALID_KEY });

    const findOneSpy = jest.spyOn(LLMConfig, 'findOne');

    await expect(vault.getApiKey(userA.id, 'OpenAI')).resolves.toBe(VALID_KEY);
    expect(findOneSpy).toHaveBeenCalledTimes(1);

    findOneSpy.mockClear();
    await expect(vault.getApiKey(userA.id, 'OpenAI')).resolves.toBe(VALID_KEY);
    expect(findOneSpy).not.toHaveBeenCalled();

    findOneSpy.mockClear();
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + VAULT_CACHE_TTL_MS + 1);
    await expect(vault.getApiKey(userA.id, 'OpenAI')).resolves.toBe(VALID_KEY);
    expect(findOneSpy).toHaveBeenCalledTimes(1);
    nowSpy.mockRestore();

    await expect(vault.getApiKey(userB.id, 'OpenAI')).resolves.toBeNull();
    await expect(vault.getApiKey(userA.id, 'ProviderInconnu')).resolves.toBeNull();
  });

  it('purge le cache à chaque update/delete de credential', async () => {
    const user = await createUserFixture('purge');
    const vault = createCredentialVaultService(stubValidator());
    await vault.setCredential(user.id, { provider: 'Anthropic', apiKey: VALID_KEY });
    await expect(vault.getApiKey(user.id, 'Anthropic')).resolves.toBe(VALID_KEY);

    const findOneSpy = jest.spyOn(LLMConfig, 'findOne');

    await vault.setCredential(user.id, { provider: 'Anthropic', apiKey: OTHER_KEY });
    findOneSpy.mockClear();
    await expect(vault.getApiKey(user.id, 'Anthropic')).resolves.toBe(OTHER_KEY);
    expect(findOneSpy).toHaveBeenCalledTimes(1);

    findOneSpy.mockClear();
    await vault.deleteCredential(user.id, 'Anthropic');
    await expect(vault.getApiKey(user.id, 'Anthropic')).resolves.toBeNull();
    expect(await LLMConfig.findOne({ userId: user.id, provider: 'Anthropic' })).toBeNull();
  });

  it('recordAccess écrit un audit sans valeur de clé', async () => {
    const user = await createUserFixture('audit');
    const vault = createCredentialVaultService(stubValidator());
    await vault.setCredential(user.id, { provider: 'OpenAI', apiKey: VALID_KEY });

    await vault.recordAccess(user.id, 'OpenAI', { tokens: 42 });

    // Tri déterministe (at desc, _id desc) : setCredential a déjà écrit un audit SANS tokens pour
    // ce (userId, provider) — un findOne sans tri retombe parfois sur le mauvais doc (flake CI).
    const audit = await CredentialAccessAudit.findOne({ userId: user.id, provider: 'OpenAI' }).sort({ at: -1, _id: -1 }).lean();
    expect(audit).not.toBeNull();
    expect(audit!.at).toBeInstanceOf(Date);
    expect(audit!.tokens).toBe(42);
    expect(Object.keys(audit!)).not.toContain('apiKey');
    expect(JSON.stringify(audit)).not.toContain(VALID_KEY);

    await vault.getApiKey(user.id, 'OpenAI');
    const audits = await CredentialAccessAudit.find({ userId: user.id, provider: 'OpenAI' }).lean();
    expect(audits.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(audits)).not.toContain(VALID_KEY);
  });

  it('testCredential valide une clé fournie ou la clé stockée, sans jamais la renvoyer', async () => {
    const user = await createUserFixture('test');
    const otherUser = await createUserFixture('test-empty');
    const vault = createCredentialVaultService(stubValidator());

    const provided = await vault.testCredential(user.id, { provider: 'OpenAI', apiKey: VALID_KEY });
    expect(provided.valid).toBe(true);
    expect(provided.capabilities).toEqual(['chat']);
    expect(provided.maskedHint).toBe(buildMaskedHint('sk-', VALID_KEY));
    expect(JSON.stringify(provided)).not.toContain(VALID_KEY);

    const invalid = await vault.testCredential(user.id, { provider: 'OpenAI', apiKey: 'sk-wrong-value' });
    expect(invalid.valid).toBe(false);
    expect(JSON.stringify(invalid)).not.toContain('sk-wrong-value');

    await vault.setCredential(user.id, { provider: 'OpenAI', apiKey: VALID_KEY });
    const fromVault = await vault.testCredential(user.id, { provider: 'OpenAI' });
    expect(fromVault.valid).toBe(true);
    expect(fromVault.maskedHint).toBe(buildMaskedHint('sk-', VALID_KEY));
    expect(JSON.stringify(fromVault)).not.toContain(VALID_KEY);

    const noKey = await vault.testCredential(otherUser.id, { provider: 'OpenAI' });
    expect(noKey).toEqual({ valid: false, provider: 'OpenAI' });
  });

  it('listStatus renvoie un statut masqué par provider, jamais la clé', async () => {
    const user = await createUserFixture('status');
    const vault = createCredentialVaultService(stubValidator());
    await vault.setCredential(user.id, { provider: 'OpenAI', apiKey: VALID_KEY });
    await vault.setCredential(user.id, { provider: 'Mistral', apiKey: 'M'.repeat(32) });

    const statuses = await vault.listStatus(user.id);
    expect(statuses).toHaveLength(2);

    const openai = statuses.find((status) => status.provider === 'OpenAI');
    expect(openai).toBeDefined();
    expect(openai!.hasKey).toBe(true);
    expect(openai!.maskedHint).toBe(buildMaskedHint('sk-', VALID_KEY));
    expect(openai!.isValid).toBe(true);
    expect(openai!.updatedAt).toEqual(expect.any(String));

    expect(JSON.stringify(statuses)).not.toContain(VALID_KEY);
    expect(JSON.stringify(statuses)).not.toContain('M'.repeat(32));
  });

  it('rejette les providers inconnus et les providers locaux sur setCredential', async () => {
    const user = await createUserFixture('reject');
    const vault = createCredentialVaultService(stubValidator());

    await expect(vault.setCredential(user.id, { provider: 'Nope', apiKey: VALID_KEY })).rejects.toMatchObject({
      code: LLMProxyErrorCode.INVALID_REQUEST,
    });
    await expect(vault.setCredential(user.id, { provider: 'LLM local (on premise)', apiKey: VALID_KEY })).rejects.toBeInstanceOf(
      LlmProxyError,
    );
    expect(await LLMConfig.findOne({ userId: user.id })).toBeNull();
  });

  it('validateur par défaut (format check) : préfixes par provider, jamais de réseau', async () => {
    const validator = createFormatKeyValidator();

    await expect(validator.validate('OpenAI', `sk-${'a'.repeat(24)}`)).resolves.toMatchObject({ valid: true });
    await expect(validator.validate('OpenAI', 'sk-short')).resolves.toMatchObject({ valid: false });
    await expect(validator.validate('Anthropic', `sk-ant-${'a'.repeat(24)}`)).resolves.toMatchObject({ valid: true });
    await expect(validator.validate('Gemini', `AIza${'a'.repeat(35)}`)).resolves.toMatchObject({ valid: true });
    await expect(validator.validate('Mistral', 'M'.repeat(32))).resolves.toMatchObject({ valid: true });
    await expect(validator.validate('Mistral', 'too-short')).resolves.toMatchObject({ valid: false });
    await expect(validator.validate('Arc-LLM', 'arcfixture-0123456789')).resolves.toMatchObject({ valid: true });
    await expect(validator.validate('Arc-LLM', 'no')).resolves.toMatchObject({ valid: false });
    await expect(validator.validate('ProviderInconnu', 'generic-key_0123456789')).resolves.toMatchObject({ valid: true });
  });
});
