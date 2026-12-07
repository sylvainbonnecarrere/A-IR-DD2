/**
 * Tests du registre curaté (J9-LLM) — US-J9-05 : modèles 5.x/gpt-5.x présents,
 * et correctif insight-13 §1 (`disables` avec `when` explicite excluant 'none',
 * cohérent avec `checkCompatibility`).
 */
import { describe, expect, it } from '@jest/globals';

import { CURATED_MODEL_REGISTRY, curatedModelsForProvider, resolveModelDescriptor } from '../modelRegistry.curated';
import {
  checkCompatibility,
  getDisabledParameters,
  ModelDescriptorSchema,
  type LLMExecutionConfig,
  type ModelCapabilities,
} from '../modelDescriptor';

const NEW_CAPABILITY_FLAGS: Array<keyof ModelCapabilities> = [
  'imageGeneration',
  'imageModification',
  'videoGeneration',
  'mapsGrounding',
  'webSearchGrounding',
  'webFetch',
  'webSearchTool',
  'voiceInput',
];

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

  it('US-J9-12 : les entrées (19 + 5 Bedrock US-J9-20 = 24) valident ModelDescriptorSchema (golden) et les 8 nouveaux champs sont des booleans', () => {
    expect(CURATED_MODEL_REGISTRY.length).toBe(24);
    for (const model of CURATED_MODEL_REGISTRY) {
      const parsed = ModelDescriptorSchema.safeParse(JSON.parse(JSON.stringify(model)));
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data).toEqual(model);
      for (const flag of NEW_CAPABILITY_FLAGS) {
        expect(typeof model.capabilities[flag]).toBe('boolean');
      }
    }
  });

  it('US-J9-12 : valeurs curatées retenues par provider (médias natifs / tools web natifs)', () => {
    const capsOf = (id: string) => resolveModelDescriptor(CURATED_MODEL_REGISTRY.find((m) => m.id === id)!.providerId, id).capabilities;

    // Anthropic : web_search + web_fetch natifs
    for (const id of ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-opus-5-1']) {
      expect(capsOf(id).webSearchTool).toBe(true);
      expect(capsOf(id).webFetch).toBe(true);
      expect(capsOf(id).imageGeneration).toBe(false);
    }
    // OpenAI gpt-5.x : web_search + web_fetch natifs ; gpt-4o déprécié = conservateur
    expect(capsOf('gpt-5').webSearchTool).toBe(true);
    expect(capsOf('gpt-5').webFetch).toBe(true);
    expect(capsOf('gpt-5-mini').webSearchTool).toBe(true);
    expect(capsOf('gpt-4o').webSearchTool).toBe(false);
    expect(capsOf('gpt-4o').webFetch).toBe(false);
    // Gemini 3 : image natif + grounding Search/Maps + url_context + entrée vocale
    for (const id of ['gemini-3-pro', 'gemini-3-flash']) {
      const c = capsOf(id);
      expect(c.imageGeneration).toBe(true);
      expect(c.imageModification).toBe(true);
      expect(c.mapsGrounding).toBe(true);
      expect(c.webSearchGrounding).toBe(true);
      expect(c.webFetch).toBe(true);
      expect(c.voiceInput).toBe(true);
      expect(c.videoGeneration).toBe(false);
    }
    // Sonar (Perplexity) = web search groundé par conception ; grok/glm/mistral/kimi = web_search natif
    expect(capsOf('sonar').webSearchGrounding).toBe(true);
    expect(capsOf('grok-4').webSearchTool).toBe(true);
    expect(capsOf('glm-4.6').webSearchTool).toBe(true);
    expect(capsOf('mistral-large-latest').webSearchTool).toBe(true);
    expect(capsOf('kimi-k2').webSearchTool).toBe(true);
    // Conservateurs : aucun média natif
    for (const id of ['glm-4-plus', 'deepseek-chat', 'deepseek-reasoner', 'qwen-plus', 'qwen-max']) {
      const c = capsOf(id);
      for (const flag of NEW_CAPABILITY_FLAGS) expect(c[flag]).toBe(false);
    }
  });

  it('US-J9-20 : entrées Bedrock curatées — Ergo (profils cross-region) + famille Nova, vérifiées doc AWS 2026-12-07', () => {
    // Ergo : texte uniquement, raisonnement toujours actif, tools + structured outputs + caching + web search serveur
    for (const id of ['global.amazon.ergo-1.0', 'us.amazon.ergo-1.0']) {
      const descriptor = resolveModelDescriptor('bedrock', id);
      expect(descriptor.provenance).toBe('curated');
      expect(descriptor.limits).toEqual({ contextWindow: 1_048_576, maxOutputTokens: 131_072 });
      expect(descriptor.capabilities.vision).toBe(false);
      expect(descriptor.capabilities.reasoning).toBe(true);
      expect(descriptor.capabilities.toolCalling).toBe(true);
      expect(descriptor.capabilities.strictStructuredOutputs).toBe(true);
      expect(descriptor.capabilities.promptCaching).toBe(true);
      expect(descriptor.capabilities.webSearchTool).toBe(true);
      // Ergo : 'none' non proposé (400 amont) — le descripteur n'offre que low/medium/high
      const effort = descriptor.supportedParameters.find((p) => p.name === 'reasoningEffort');
      expect(effort?.options?.map((o) => o.value)).toEqual(['low', 'medium', 'high']);
    }
    expect(resolveModelDescriptor('bedrock', 'global.amazon.ergo-1.0').pricing).toEqual({
      inputPerMillion: 1.0,
      outputPerMillion: 3.0,
      currency: 'USD',
    });
    expect(resolveModelDescriptor('bedrock', 'us.amazon.ergo-1.0').pricing).toEqual({
      inputPerMillion: 1.1,
      outputPerMillion: 3.3,
      currency: 'USD',
    });
    // Nova : Pro/Lite vision, Micro texte seul
    expect(resolveModelDescriptor('bedrock', 'amazon.nova-pro-v1:0').capabilities.vision).toBe(true);
    expect(resolveModelDescriptor('bedrock', 'amazon.nova-lite-v1:0').capabilities.vision).toBe(true);
    expect(resolveModelDescriptor('bedrock', 'amazon.nova-micro-v1:0').capabilities.vision).toBe(false);
    // Modèle inconnu côté Bedrock -> profil inferred conservateur (jamais de capacité déduite du nom)
    const unknown = resolveModelDescriptor('bedrock', 'amazon.quelquechose-inconnu');
    expect(unknown.provenance).toBe('inferred');
    expect(unknown.capabilities.toolCalling).toBe(false);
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
