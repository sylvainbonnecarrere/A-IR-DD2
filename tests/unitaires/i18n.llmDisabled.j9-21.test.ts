/**
 * US-J9-21 — les 4 nouvelles clés i18n (badge prototype, hint instance,
 * toast chat + titre) doivent exister et être non vides dans les 6 locales.
 */
import fr from '../../i18n/fr';
import en from '../../i18n/en';
import de from '../../i18n/de';
import es from '../../i18n/es';
import pt from '../../i18n/pt';
import ua from '../../i18n/ua';

const KEYS = [
  'prototype_llmDisabled_badge',
  'agentConfig_llm_providerUnavailableHint',
  'agentChat_llmNotConfigured_title',
  'agentChat_llmKeyMissing_toast',
] as const;

describe('i18n US-J9-21 (provider désactivé) — ×6 locales', () => {
  const locales = { fr, en, de, es, pt, ua } as const;

  it('chaque clé existe et est non vide dans les 6 locales', () => {
    for (const [name, dict] of Object.entries(locales)) {
      for (const key of KEYS) {
        const value = (dict as unknown as Record<string, string>)[key];
        expect(typeof value).toBe('string');
        expect((value ?? '').trim().length).toBeGreaterThan(0);
        expect(value).toBeDefined();
        expect(name.length).toBeGreaterThan(0);
      }
    }
  });

  it('le toast FR contient exactement la formulation QA attendue', () => {
    expect((fr as unknown as Record<string, string>).agentChat_llmKeyMissing_toast).toBe(
      "La clé API d'utilisation de ce LLM n'est plus renseignée",
    );
  });
});
