/**
 * US-J9-22 — la nouvelle clé i18n `workflow.relaunchDisabled` (title du bouton
 * « Relancer » désactivé quand le run n'est pas en échec terminal) doit exister
 * et être non vide dans les 6 locales.
 */
import fr from '../../i18n/fr';
import en from '../../i18n/en';
import de from '../../i18n/de';
import es from '../../i18n/es';
import pt from '../../i18n/pt';
import ua from '../../i18n/ua';

describe('i18n US-J9-22 (bouton Relancer désactivé) — ×6 locales', () => {
  const locales = { fr, en, de, es, pt, ua } as const;

  it('workflow.relaunchDisabled existe et est non vide dans les 6 locales', () => {
    for (const dict of Object.values(locales)) {
      const value = (dict as unknown as { workflow: Record<string, string> }).workflow.relaunchDisabled;
      expect(typeof value).toBe('string');
      expect((value ?? '').trim().length).toBeGreaterThan(0);
    }
  });
});
