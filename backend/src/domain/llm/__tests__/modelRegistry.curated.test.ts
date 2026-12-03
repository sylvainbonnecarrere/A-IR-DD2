/**
 * Tests du registre curaté (J9-LLM) — US-J9-05 : modèles 5.x/gpt-5.x présents,
 * et correctif insight-13 §1 (`disables` avec `when` explicite excluant 'none',
 * cohérent avec `checkCompatibility`).
 */
import { describe, expect, it } from '@jest/globals';

import { CURATED_MODEL_REGISTRY, curatedModelsForProvider, resolveModelDescriptor } from '../modelRegistry.curated';
import { checkCompatibility, getDisabledParameters, type LLMExecutionConfig } from '../modelDescriptor';

describe('Registre curaté — US-J9-05 (vague 1 : modèles à jour)', () => {
  it('expose les modèles curatés 5.x Anthropic et gpt-5.x OpenAI', () => {
    const anthropicIds = curatedModelsForProvider('anthropic').map((model) => model.id);
    expect(anthropicIds).toEqual(
      expect.arrayContaining(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5']),
    );
    const openaiIds = curatedModelsForProvider('openai').map((model) => model.id);
    expect(openaiIds).toEqual(expect.arrayContaining(['gpt-5', 'gpt-5-mini']));

    for (const model of CURATED_MODEL_REGISTRY) {
      expect(model.provenance).toBe('curated');
      expect(model.verifiedAt).toBeDefined();
      if (model.status === 'active') {
        expect(model.capabilities.reasoning).toBe(true);
      }
    }
  });

  it('resolveModelDescriptor : curaté scope provider d\u2019abord, fallback profil inferred conservateur', () => {
    expect(resolveModelDescriptor('anthropic', 'claude-sonnet-5-5').id).toBe('claude-sonnet-5-5');
    expect(resolveModelDescriptor('anthropic', 'modele-inconnu-x').provenance).toBe('inferred');
  });

  it('insight-13 §1 : gpt-5 reasoningEffort "none" ne désactive PAS temperature (cohérent avec checkCompatibility)', () => {
    const gpt5 = resolveModelDescriptor('openai', 'gpt-5');
    const configNone: LLMExecutionConfig = { modelId: 'gpt-5', providerId: 'openai', reasoningEffort: 'none', temperature: 0.5 };
    expect(getDisabledParameters(gpt5, configNone)).toEqual([]);
    expect(checkCompatibility(gpt5, configNone)).toEqual([]);

    const configHigh: LLMExecutionConfig = { modelId: 'gpt-5', providerId: 'openai', reasoningEffort: 'high', temperature: 0.5 };
    expect(getDisabledParameters(gpt5, configHigh)).toEqual(['temperature']);
    expect(checkCompatibility(gpt5, configHigh).map((v) => v.rule)).toContain('temperature-vs-reasoning');
  });
});
