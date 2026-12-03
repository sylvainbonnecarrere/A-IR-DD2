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
    expect(anthropicIds).toEqual(expect.arrayContaining(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5']));
    const openaiIds = curatedModelsForProvider('openai').map((model) => model.id);
    expect(openaiIds).toEqual(expect.arrayContaining(['gpt-5', 'gpt-5-mini']));

    for (const model of CURATED_MODEL_REGISTRY) {
      expect(model.provenance).toBe('curated');
      expect(model.verifiedAt).toBeDefined();
      // US-J9-05 : les modèles actifs de la vague 1 (anthropic/openai) font du raisonnement.
      if (model.status === 'active' && (model.providerId === 'anthropic' || model.providerId === 'openai')) {
        expect(model.capabilities.reasoning).toBe(true);
      }
    }
  });

  it('US-J9-07 (vague 3) : chaque provider glm/mistral/deepseek/qwen/kimi/perplexity a un descripteur de famille curaté', () => {
    for (const providerId of ['glm', 'mistral', 'deepseek', 'qwen', 'kimi', 'perplexity']) {
      const models = curatedModelsForProvider(providerId);
      expect(models.length).toBeGreaterThanOrEqual(1);
      for (const model of models) {
        expect(model.family).toBe(providerId);
        expect(model.provenance).toBe('curated');
        expect(model.verifiedAt).toBeDefined();
      }
    }
    expect(curatedModelsForProvider('glm').map((m) => m.id)).toEqual(expect.arrayContaining(['glm-4.6']));
    expect(curatedModelsForProvider('deepseek').map((m) => m.id)).toEqual(expect.arrayContaining(['deepseek-chat', 'deepseek-reasoner']));
    // deepseek-reasoner : reasoning sans toolCalling (l'adapter DeepSeek ne envoie pas les tools aux modèles reasoning).
    const reasoner = resolveModelDescriptor('deepseek', 'deepseek-reasoner');
    expect(reasoner.capabilities.reasoning).toBe(true);
    expect(reasoner.capabilities.toolCalling).toBe(false);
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
