/**
 * QA 2026-12-03 vague 3 — validation formulaire des paramètres LLM avant sauvegarde :
 * provider cloud activé = clé réelle requise (min 8) si aucune clé en vault ; les erreurs
 * doivent être signalées inline (pas un 400/erreur opaque).
 */
import { validateLLMConfigsForSave } from '../../utils/llmProviderUtils';

describe('validateLLMConfigsForSave (QA vague 3)', () => {
  const originals = (entries: Record<string, { hasApiKey?: boolean }>) => new Map(Object.entries(entries));

  it('provider cloud activé sans clé et sans clé en vault → erreur inline « clé requise »', () => {
    const errors = validateLLMConfigsForSave(
      [{ provider: 'Anthropic', enabled: true, apiKey: '' }],
      originals({ Anthropic: { hasApiKey: false } }),
    );
    expect(errors.Anthropic).toMatch(/requise/i);
  });

  it('clé en vault + champ vide → OK (clé conservée côté serveur, write-only)', () => {
    const errors = validateLLMConfigsForSave(
      [{ provider: 'Anthropic', enabled: true, apiKey: '' }],
      originals({ Anthropic: { hasApiKey: true } }),
    );
    expect(errors.Anthropic).toBeUndefined();
  });

  it('clé trop courte → erreur « minimum 8 caractères »', () => {
    const errors = validateLLMConfigsForSave([{ provider: 'OpenAI', enabled: true, apiKey: 'short' }], originals({}));
    expect(errors.OpenAI).toMatch(/8 caractères/);
  });

  it('valeur masquée → erreur explicite (jamais postée comme clé réelle)', () => {
    const errors = validateLLMConfigsForSave([{ provider: 'OpenAI', enabled: true, apiKey: 'sk-…1234' }], originals({}));
    expect(errors.OpenAI).toMatch(/masquée/i);
  });

  it('provider désactivé ou local → aucune erreur', () => {
    const errors = validateLLMConfigsForSave(
      [
        { provider: 'OpenAI', enabled: false, apiKey: '' },
        { provider: 'LLM local (on premise)', enabled: true, apiKey: '' },
      ],
      originals({}),
    );
    expect(errors).toEqual({});
  });

  it('clé valide → aucune erreur', () => {
    const errors = validateLLMConfigsForSave([{ provider: 'Anthropic', enabled: true, apiKey: 'sk-ant-abcdef0123456789' }], originals({}));
    expect(errors).toEqual({});
  });
});
