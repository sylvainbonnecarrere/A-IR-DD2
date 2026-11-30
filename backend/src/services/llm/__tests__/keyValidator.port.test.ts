/**
 * Tests du branchement du port KeyValidator sur les vrais adapters (US-SEC-03) :
 * `createAdapterKeyValidator(registry)` délègue à `adapter.validateKey` quand le
 * provider a un adapter (appel réseau léger mocké ici), sinon repli sur le check
 * de format US-SEC-02 (aucun réseau). Clés factices uniquement.
 */
import { createAdapterKeyValidator, createFormatKeyValidator } from '../keyValidator.port';
import { createLLMProviderRegistry } from '../llmProviderRegistry';
import { credentialVaultService } from '../credentialVault.service';

const FIXTURE_KEY = `sk-ant-${'d'.repeat(24)}`;

describe('KeyValidatorPort branché sur le registre (US-SEC-03)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('provider avec adapter (anthropic) → validateKey de l adapter (GET /v1/models mocké)', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'claude-x' }] }), { status: 200 }));
    const validator = createAdapterKeyValidator(createLLMProviderRegistry());

    await expect(validator.validate('anthropic', FIXTURE_KEY)).resolves.toEqual({
      valid: true,
      capabilities: expect.arrayContaining(['web_search', 'web_fetch']),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.anthropic.com/v1/models?limit=1');

    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 }));
    await expect(validator.validate('Anthropic', FIXTURE_KEY)).resolves.toEqual({ valid: false });
  });

  it('provider sans adapter (ex. provider inconnu du registre) → repli check de format, aucun réseau', async () => {
    const validator = createAdapterKeyValidator(createLLMProviderRegistry());

    await expect(validator.validate('unknown-provider', `sk-${'e'.repeat(24)}`)).resolves.toMatchObject({ valid: true });
    await expect(validator.validate('unknown-provider', 'short')).resolves.toMatchObject({ valid: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('provider avec adapter (US-SEC-04 : OpenAI) → validateKey réel de l adapter via le registre', async () => {
    const validator = createAdapterKeyValidator(createLLMProviderRegistry());

    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'gpt-x' }] }), { status: 200 }));
    await expect(validator.validate('OpenAI', FIXTURE_KEY)).resolves.toMatchObject({ valid: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.openai.com/v1/models');

    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }));
    await expect(validator.validate('openai', FIXTURE_KEY)).resolves.toEqual({ valid: false });
  });

  it('le singleton du vault teste une credential Anthropic via l adapter (testCredential)', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));

    const result = await credentialVaultService.testCredential('user-x', { provider: 'anthropic', apiKey: FIXTURE_KEY });

    expect(result.valid).toBe(true);
    expect(result.provider).toBe('Anthropic');
    expect(result.maskedHint).toBe(`sk-ant-…${FIXTURE_KEY.slice(-4)}`);
    expect(JSON.stringify(result)).not.toContain(FIXTURE_KEY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('le repli format reste disponible (createFormatKeyValidator inchangé)', async () => {
    await expect(createFormatKeyValidator().validate('Anthropic', FIXTURE_KEY)).resolves.toMatchObject({ valid: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
