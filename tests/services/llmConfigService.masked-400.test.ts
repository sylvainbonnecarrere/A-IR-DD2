/**
 * QA 2026-12-03 — régression : une valeur masquée ('…' maskedHint / '•' legacy) ne doit
 * jamais être postée comme clé réelle sur /api/llm/credentials, et une clé < 8 car. doit
 * échouer côté client avec un message explicite (et non un 400 opaque du serveur).
 */
import { upsertLLMConfig } from '../../services/llmConfigService';
import { isMaskedSecretValue } from '../../utils/llmProviderUtils';
import * as llmProxyClient from '../../services/llmProxyClient';

const API_OPTIONS = { useApi: true, token: 'tok' };

describe('isMaskedSecretValue', () => {
  it('détecte les deux marqueurs de masquage', () => {
    expect(isMaskedSecretValue('sk-ant-…6789')).toBe(true);
    expect(isMaskedSecretValue('••••••••••••••••••••')).toBe(true);
    expect(isMaskedSecretValue('sk-ant-realkey123456')).toBe(false);
    expect(isMaskedSecretValue('')).toBe(false);
    expect(isMaskedSecretValue(undefined)).toBe(false);
  });
});

describe('upsertLLMConfig (API) — QA 2026-12-03', () => {
  let saveSpy: jest.SpyInstance;
  beforeEach(() => {
    saveSpy = jest
      .spyOn(llmProxyClient, 'saveCredential')
      .mockResolvedValue({ provider: 'Anthropic', hasKey: true, maskedHint: 'sk-ant-…6789', updatedAt: new Date().toISOString() });
    global.fetch = jest
      .fn()
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'c1', provider: 'Anthropic', enabled: true, capabilities: {}, hasApiKey: true }),
      }) as unknown as typeof fetch;
  });
  afterEach(() => {
    saveSpy.mockRestore();
    delete (global as { fetch?: unknown }).fetch;
  });

  it('valeur masquée → erreur explicite, AUCUN appel à /api/llm/credentials', async () => {
    await expect(upsertLLMConfig('Anthropic', { apiKey: 'sk-ant-…6789', enabled: true }, API_OPTIONS)).rejects.toThrow(/masquée/i);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('clé trop courte (< 8) → erreur explicite « minimum 8 caractères », aucun appel credentials', async () => {
    await expect(upsertLLMConfig('Anthropic', { apiKey: 'short', enabled: true }, API_OPTIONS)).rejects.toThrow(/8 caractères/);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('clé valide → saveCredential appelé avec la clé réelle', async () => {
    await upsertLLMConfig('Anthropic', { apiKey: 'sk-ant-reallylongkey123', enabled: true }, API_OPTIONS);
    expect(saveSpy).toHaveBeenCalledWith('Anthropic', 'sk-ant-reallylongkey123');
  });
});
