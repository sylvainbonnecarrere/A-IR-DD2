/**
 * @file llmConfigService.test.ts
 * @description Tests US-SEC-08 (J8-SEC) : en mode guest, les configs LLM (clés API
 * en clair) sont persistées en sessionStorage — jamais en localStorage — avec
 * migration one-shot d'une copie legacy.
 */

import {
  clearLocalConfigs,
  deleteLLMConfig,
  getAllLLMConfigs,
  getLLMConfig,
  upsertLLMConfig,
  validateProvider,
} from '../../services/llmConfigService';
import { GUEST_SECRET_KEYS, GUEST_STORAGE_KEYS, readGuestSecret } from '../../utils/guestDataUtils';

const GUEST_OPTIONS = { useApi: false };

describe('llmConfigService — US-SEC-08 (guest : secrets en sessionStorage)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('upsertLLMConfig (guest) écrit en sessionStorage et PAS en localStorage', async () => {
    await upsertLLMConfig('OpenAI', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST_OPTIONS);

    expect(sessionStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS)).not.toBeNull();
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS)).toBeNull();

    const configs = await getAllLLMConfigs(GUEST_OPTIONS);
    expect(configs).toHaveLength(1);
    expect(configs[0].provider).toBe('OpenAI');
    expect(configs[0].apiKey).toBe('guest-test-key-placeholder');
    expect(configs[0].hasApiKey).toBe(true);
  });

  it('getLLMConfig / validateProvider (guest) lisent depuis sessionStorage', async () => {
    await upsertLLMConfig('Mistral', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST_OPTIONS);

    const config = await getLLMConfig('Mistral', GUEST_OPTIONS);
    expect(config?.provider).toBe('Mistral');

    const validation = await validateProvider('Mistral', GUEST_OPTIONS);
    expect(validation.valid).toBe(true);
    expect(validation.hasApiKey).toBe(true);
  });

  it('migre une copie legacy localStorage (llm_configs_guest) vers sessionStorage à la lecture', async () => {
    localStorage.setItem(
      GUEST_STORAGE_KEYS.LLM_CONFIGS,
      JSON.stringify([{ id: 'local_1', provider: 'OpenAI', enabled: true, apiKeyPlaintext: 'legacy-key-placeholder', capabilities: {} }]),
    );

    const configs = await getAllLLMConfigs(GUEST_OPTIONS);

    expect(configs).toHaveLength(1);
    expect(configs[0].apiKey).toBe('legacy-key-placeholder'); // back-compat apiKeyPlaintext
    expect(sessionStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS)).not.toBeNull();
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS)).toBeNull();
  });

  it('deleteLLMConfig (guest) réécrit en sessionStorage, toujours pas de localStorage', async () => {
    await upsertLLMConfig('OpenAI', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST_OPTIONS);
    await upsertLLMConfig('Mistral', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST_OPTIONS);

    await deleteLLMConfig('OpenAI', GUEST_OPTIONS);

    const configs = await getAllLLMConfigs(GUEST_OPTIONS);
    expect(configs.map((c) => c.provider)).toEqual(['Mistral']);
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS)).toBeNull();
  });

  it('clearLocalConfigs nettoie sessionStorage ET localStorage', async () => {
    await upsertLLMConfig('OpenAI', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST_OPTIONS);
    localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY, 'legacy');

    clearLocalConfigs();

    expect(sessionStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS)).toBeNull();
    expect(readGuestSecret(GUEST_STORAGE_KEYS.LLM_CONFIGS)).toBeNull();
    expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY)).toBe('legacy'); // clearLocalConfigs ne touche qu'à sa propre clé
  });

  it("aucune clé secrète guest n'est présente en localStorage après écriture", async () => {
    await upsertLLMConfig(
      'OpenAI',
      { apiKey: 'guest-test-key-placeholder', enabled: true, localEndpoint: 'http://localhost:1234' },
      GUEST_OPTIONS,
    );

    for (const key of Object.values(GUEST_SECRET_KEYS)) {
      expect(localStorage.getItem(key)).toBeNull();
    }
  });
});
