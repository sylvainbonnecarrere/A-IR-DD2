/**
 * US-J9-13 — spec UX QA 2026-12-07 : la clé i18n du placeholder de recherche de
 * `SearchableSelect` doit exister dans les 6 locales.
 */
import fr from '../../i18n/fr';
import en from '../../i18n/en';
import de from '../../i18n/de';
import es from '../../i18n/es';
import pt from '../../i18n/pt';
import ua from '../../i18n/ua';

describe('i18n searchableSelect_searchPlaceholder (US-J9-13, ×6 locales)', () => {
  const locales = { fr, en, de, es, pt, ua } as const;

  it('la clé existe et est non vide dans les 6 locales', () => {
    for (const [name, dict] of Object.entries(locales)) {
      const value = (dict as unknown as Record<string, string>).searchableSelect_searchPlaceholder;
      expect(typeof value).toBe('string');
      expect((value ?? '').trim().length).toBeGreaterThan(0);
      expect(value).toBeDefined();
      expect(name.length).toBeGreaterThan(0);
    }
  });
});
