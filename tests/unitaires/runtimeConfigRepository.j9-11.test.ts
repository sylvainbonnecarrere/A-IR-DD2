/**
 * US-J9-11 — le boot ne fusionne plus les capabilities provider-level :
 * `mergeCapabilities` est retiré du chemin de boot, les configs runtime gardent
 * les defaults du provider ; `serverCapabilities` (/credentials/status) est
 * toujours propagé (filtre ∩ utilisé ailleurs, lecture seule).
 */
import {
  INITIAL_RUNTIME_LLM_CONFIGS,
  buildRuntimeConfigsFromApiKeys,
  buildRuntimeConfigsFromUiConfigs,
  mapRuntimeConfigsToUiConfigs,
} from '../../services/runtimeConfigRepository';
import { LLMCapability, LLMProvider } from '../../types';

describe('US-J9-11 — buildRuntimeConfigsFromApiKeys ignore le champ provider `capabilities`', () => {
  it('un statut serveur avec capabilities ne modifie PAS les capabilities runtime (defaults conservés)', () => {
    // `capabilities` n'est plus dans RuntimeConfigSource : on force le passage pour
    // prouver qu'il est ignoré même si un vieux flux l'envoie encore.
    const legacySource = {
      provider: LLMProvider.OpenAI,
      enabled: true,
      hasApiKey: true,
      serverCapabilities: ['chat', 'tools'],
      capabilities: { [LLMCapability.Chat]: false, [LLMCapability.Embedding]: true },
    };

    const configs = buildRuntimeConfigsFromApiKeys([legacySource]);
    const openai = configs.find((c) => c.provider === LLMProvider.OpenAI);
    const initialOpenAI = INITIAL_RUNTIME_LLM_CONFIGS.find((c) => c.provider === LLMProvider.OpenAI);

    expect(openai?.capabilities).toEqual(initialOpenAI?.capabilities);
    expect(openai?.capabilities?.[LLMCapability.Chat]).toBe(true); // default, pas false du payload
    expect(openai?.capabilities?.[LLMCapability.Embedding]).toBeUndefined(); // pas injecté
    expect(openai?.serverCapabilities).toEqual(['chat', 'tools']); // ∩ filter toujours là
  });
});

describe('US-J9-11 — buildRuntimeConfigsFromUiConfigs (guest) ignore `capabilities`', () => {
  it('une config guest avec capabilities persistées garde les defaults runtime', () => {
    const guestConfigs = [
      {
        id: 'local_1',
        provider: 'OpenAI',
        enabled: true,
        capabilities: { [LLMCapability.Chat]: false },
        hasApiKey: true,
        createdAt: 'now',
        updatedAt: 'now',
      },
    ];

    const configs = buildRuntimeConfigsFromUiConfigs(guestConfigs);
    const openai = configs.find((c) => c.provider === LLMProvider.OpenAI);
    const initialOpenAI = INITIAL_RUNTIME_LLM_CONFIGS.find((c) => c.provider === LLMProvider.OpenAI);

    expect(openai?.capabilities).toEqual(initialOpenAI?.capabilities);
    expect(openai?.capabilities?.[LLMCapability.Chat]).toBe(true);
  });
});

describe('US-J9-11 — mapRuntimeConfigsToUiConfigs propage serverCapabilities (lecture seule)', () => {
  it('serverCapabilities est exposé sur la config UI (affichage read-only SettingsModal)', () => {
    const uiConfigs = mapRuntimeConfigsToUiConfigs([
      {
        provider: LLMProvider.Gemini,
        enabled: true,
        apiKey: '',
        capabilities: { [LLMCapability.Chat]: true },
        serverCapabilities: ['chat', 'web_search'],
        hasApiKey: true,
      },
    ]);

    const gemini = uiConfigs.find((c) => c.provider === LLMProvider.Gemini);
    expect(gemini?.serverCapabilities).toEqual(['chat', 'web_search']);
  });
});
