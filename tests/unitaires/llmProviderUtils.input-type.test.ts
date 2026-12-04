/**
 * QA 2026-12-04 (Corrections.md §3a) — le champ de saisie de la clé API doit être un
 * champ TEXTE normal (write-only : la clé n'est jamais réaffichée), jamais un champ
 * `password` qui déclenche la popup « sauvegarder ce mot de passe ? » du navigateur.
 */
import { getInputType } from '../../utils/llmProviderUtils';

describe('getInputType (QA Corrections.md §3a)', () => {
  it('provider cloud → text (plus de popup gestionnaire de mots de passe)', () => {
    expect(getInputType('Anthropic')).toBe('text');
    expect(getInputType('OpenAI')).toBe('text');
    expect(getInputType('Gemini')).toBe('text');
  });

  it('provider local → text (inchangé)', () => {
    expect(getInputType('LMStudio')).toBe('text');
    expect(getInputType('Ollama')).toBe('text');
  });
});
