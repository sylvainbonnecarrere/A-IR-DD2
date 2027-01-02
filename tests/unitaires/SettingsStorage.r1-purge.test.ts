/**
 * Lot R1 (chantier point 5-bis) : purge one-shot legacy des `llmConfigs` dans
 * `user_settings_guest` (localStorage guest) — migration J4.4 : plus aucune
 * config LLM (donc aucune clé API) ne persiste côté navigateur guest.
 */
import SettingsStorage, { getSettingsStorage, purgeLegacyGuestLlmConfigs } from '../../utils/SettingsStorage';

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
    dump: () => ({ ...store }),
  };
})();

Object.defineProperty(window, 'localStorage', { value: localStorageMock });

describe('Lot R1 — purge one-shot llmConfigs dans user_settings_guest', () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  test('getSettings purge llmConfigs legacy et réécrit le localStorage sans la clé', async () => {
    localStorageMock.setItem(
      'user_settings_guest',
      JSON.stringify({
        llmConfigs: { OpenAI: { apiKey: 'sk-legacy-secret', enabled: true } },
        preferences: { language: 'en', theme: 'light' },
        updatedAt: '2026-12-30T10:00:00.000Z',
      }),
    );

    const storage = getSettingsStorage(null); // guest
    const settings = await storage.getSettings();

    // llmConfigs n'est plus exposé…
    expect(settings.llmConfigs).toEqual({});
    // …et la copie legacy a été purgée du localStorage (one-shot, persisté)…
    const persisted = JSON.parse(localStorageMock.getItem('user_settings_guest') as string);
    expect('llmConfigs' in persisted).toBe(false);
    expect(JSON.stringify(persisted)).not.toContain('sk-legacy-secret');
    // …les préférences sont préservées.
    expect(settings.preferences).toEqual({ language: 'en', theme: 'light' });
  });

  test('getSettings sans llmConfigs legacy ne réécrit rien (pas de purge inutile)', async () => {
    const raw = JSON.stringify({ preferences: { language: 'fr', theme: 'dark' } });
    localStorageMock.setItem('user_settings_guest', raw);

    const storage = SettingsStorage.GuestSettingsStorage ? getSettingsStorage(null) : getSettingsStorage(null);
    const settings = await storage.getSettings();

    expect(settings.llmConfigs).toEqual({});
    expect(localStorageMock.getItem('user_settings_guest')).toBe(raw);
  });

  test('saveSettings en guest ne réintroduit pas de llmConfigs persistées', async () => {
    localStorageMock.setItem(
      'user_settings_guest',
      JSON.stringify({ llmConfigs: { Mistral: { apiKey: 'sk-x' } }, preferences: { language: 'fr', theme: 'dark' } }),
    );

    const storage = getSettingsStorage(null);
    await storage.getSettings(); // purge one-shot
    await storage.saveSettings({ preferences: { theme: 'light' } });

    const persisted = JSON.parse(localStorageMock.getItem('user_settings_guest') as string);
    // Lot R1 (alerte #214) : la clé llmConfigs n'est plus écrite du tout
    expect('llmConfigs' in persisted).toBe(false);
    expect(JSON.stringify(persisted)).not.toContain('sk-x');
    expect(persisted.preferences.theme).toBe('light');
  });

  test('saveSettings ne persiste JAMAIS llmConfigs (préférences + date uniquement)', async () => {
    const storage = getSettingsStorage(null); // guest
    await storage.saveSettings({
      llmConfigs: { OpenAI: { apiKey: 'sk-never-persist', enabled: true } },
      preferences: { language: 'de' },
    } as never);

    const persisted = JSON.parse(localStorageMock.getItem('user_settings_guest') as string);
    expect('llmConfigs' in persisted).toBe(false);
    expect(JSON.stringify(persisted)).not.toContain('sk-never-persist');
    expect(persisted.preferences.language).toBe('de');
    expect(persisted.updatedAt).toBeTruthy();
  });

  test('purgeLegacyGuestLlmConfigs au boot (mode invité, sans auth) purge la copie legacy', () => {
    localStorageMock.setItem(
      'user_settings_guest',
      JSON.stringify({ llmConfigs: { OpenAI: { apiKey: 'sk-boot-purge' } }, preferences: { language: 'fr' } }),
    );
    purgeLegacyGuestLlmConfigs();
    const persisted = JSON.parse(localStorageMock.getItem('user_settings_guest') as string);
    expect('llmConfigs' in persisted).toBe(false);
    expect(JSON.stringify(persisted)).not.toContain('sk-boot-purge');
    expect(persisted.preferences.language).toBe('fr');
    // idempotent
    purgeLegacyGuestLlmConfigs();
    expect('llmConfigs' in JSON.parse(localStorageMock.getItem('user_settings_guest') as string)).toBe(false);
  });
});
