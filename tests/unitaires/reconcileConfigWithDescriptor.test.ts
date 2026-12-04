import { describe, expect, it } from '@jest/globals';

import {
  checkConfigCompatibility,
  getDefaultExecutionConfig,
  normalizeExecutionConfigForDescriptor,
  reconcileConfigWithDescriptor,
} from '../../utils/llm/reconcileConfigWithDescriptor';
import type { LLMExecutionConfig, ModelDescriptor } from '../../types/llm/modelDescriptor.types';

const makeDescriptor = (overrides: Partial<ModelDescriptor>): ModelDescriptor => ({
  id: 'model-a',
  providerId: 'openai',
  displayName: 'Model A',
  family: 'gpt',
  status: 'active',
  limits: { contextWindow: 128_000, maxOutputTokens: 16_000 },
  capabilities: {
    streaming: true,
    toolCalling: true,
    strictStructuredOutputs: false,
    vision: false,
    audio: false,
    reasoning: false,
    promptCaching: false,
    imageGeneration: false,
    imageModification: false,
    videoGeneration: false,
    mapsGrounding: false,
    webSearchGrounding: false,
    webFetch: false,
    webSearchTool: false,
    voiceInput: false,
  },
  supportedParameters: [
    { name: 'temperature', label: 'Temperature', control: 'slider', min: 0, max: 2, step: 0.1, defaultValue: 0.7 },
    { name: 'maxTokens', label: 'Max tokens', control: 'number', min: 1, max: 16_000, defaultValue: 4_096 },
  ],
  provenance: 'curated',
  ...overrides,
});

const reasoningDescriptor = makeDescriptor({
  id: 'model-b-reasoning',
  provenance: 'curated',
  capabilities: {
    streaming: true,
    toolCalling: true,
    strictStructuredOutputs: true,
    vision: true,
    audio: false,
    reasoning: true,
    promptCaching: true,
    imageGeneration: false,
    imageModification: false,
    videoGeneration: false,
    mapsGrounding: false,
    webSearchGrounding: false,
    webFetch: false,
    webSearchTool: false,
    voiceInput: false,
  },
  supportedParameters: [
    { name: 'maxTokens', label: 'Max tokens', control: 'number', min: 1, max: 64_000, defaultValue: 8_192 },
    {
      name: 'reasoningEffort',
      label: 'Reasoning effort',
      control: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' },
      ],
      defaultValue: 'low',
    },
    {
      name: 'thinkingBudgetTokens',
      label: 'Budget thinking',
      control: 'number',
      min: 1_024,
      disables: [{ parameters: ['temperature'] }],
    },
    { name: 'temperature', label: 'Temperature', control: 'slider', min: 0, max: 1, step: 0.1 },
    {
      name: 'responseFormat',
      label: 'Format',
      control: 'select',
      options: [
        { value: 'text', label: 'Text' },
        { value: 'json_schema', label: 'JSON schema' },
      ],
      visibleWhen: [{ parameter: 'reasoningEffort', op: 'not_equals', value: 'none' }],
    },
  ],
});

const inferredDescriptor = makeDescriptor({
  id: 'model-unknown',
  provenance: 'inferred',
  supportedParameters: [{ name: 'maxTokens', label: 'Max tokens', control: 'number', min: 1 }],
});

describe('US-J9-08 — reconcileConfigWithDescriptor', () => {
  it('garde les paramètres compatibles et applique les défauts pour les nouveaux', () => {
    const current: LLMExecutionConfig = { modelId: 'model-a', providerId: 'openai', maxTokens: 1_024 };
    const { config, adjustments } = reconcileConfigWithDescriptor(current, reasoningDescriptor);

    expect(config.modelId).toBe('model-b-reasoning');
    expect(config.maxTokens).toBe(1_024); // conservé (supporté par le nouveau modèle)
    expect(config.reasoningEffort).toBe('low'); // défaut appliqué pour le nouveau paramètre
    expect(adjustments.some((a) => a.field === 'reasoningEffort' && a.rule === 'default-applied-on-model-change')).toBe(true);
  });

  it('nettoie les paramètres non supportés par le nouveau modèle (avec ajustement remonté)', () => {
    const current: LLMExecutionConfig = { modelId: 'model-a', providerId: 'openai', temperature: 0.9, jsonSchema: { type: 'object' } };
    const { config, adjustments } = reconcileConfigWithDescriptor(
      current,
      makeDescriptor({
        id: 'model-c',
        supportedParameters: [{ name: 'maxTokens', label: 'Max tokens', control: 'number', min: 1, defaultValue: 2_048 }],
      }),
    );

    expect(config.temperature).toBeUndefined();
    expect(config.jsonSchema).toBeUndefined();
    expect(config.maxTokens).toBe(2_048); // défaut du nouveau modèle
    expect(
      adjustments
        .filter((a) => a.rule === 'parameter-not-supported-by-model')
        .map((a) => a.field)
        .sort(),
    ).toEqual(['jsonSchema', 'temperature']);
  });

  it('résout les exclusions (disables + temperature vs reasoning) au changement de modèle', () => {
    const current: LLMExecutionConfig = { modelId: 'model-a', providerId: 'openai', temperature: 0.8, reasoningEffort: 'high' };
    const { config, adjustments } = reconcileConfigWithDescriptor(current, reasoningDescriptor);

    expect(config.temperature).toBeUndefined(); // retirée : conflit reasoning
    expect(config.reasoningEffort).toBe('high'); // le raisonnement est conservé
    expect(adjustments.some((a) => a.rule === 'temperature-vs-reasoning')).toBe(true);
  });

  it('modèle inferred = conservateur : aucun paramètre retiré, aucun défaut imposé', () => {
    const current: LLMExecutionConfig = { modelId: 'model-a', providerId: 'openai', temperature: 0.5, maxTokens: 512 };
    const { config, adjustments } = reconcileConfigWithDescriptor(current, inferredDescriptor);

    expect(config.temperature).toBe(0.5); // conservé (capacités inconnues)
    expect(config.maxTokens).toBe(512); // conservé aussi
    expect(config.modelId).toBe('model-unknown');
    expect(adjustments).toEqual([]);
  });

  it('getDefaultExecutionConfig applique enableTools/enablePromptCaching + defaultValue des params', () => {
    const defaults = getDefaultExecutionConfig(reasoningDescriptor);
    expect(defaults.enableTools).toBe(true);
    expect(defaults.enablePromptCaching).toBe(false);
    expect(defaults.maxTokens).toBe(8_192);
    expect(defaults.reasoningEffort).toBe('low');
  });

  it('checkConfigCompatibility remonte les violations (json_schema sans strict, tools sans toolCalling)', () => {
    const descriptor = makeDescriptor({
      id: 'm',
      capabilities: {
        streaming: true,
        toolCalling: false,
        strictStructuredOutputs: false,
        vision: false,
        audio: false,
        reasoning: false,
        promptCaching: false,
        imageGeneration: false,
        imageModification: false,
        videoGeneration: false,
        mapsGrounding: false,
        webSearchGrounding: false,
        webFetch: false,
        webSearchTool: false,
        voiceInput: false,
      },
      supportedParameters: [
        { name: 'responseFormat', label: 'Format', control: 'select', options: [{ value: 'json_schema', label: 'JSON schema' }] },
        { name: 'jsonSchema', label: 'Schéma', control: 'json_schema' },
        { name: 'enableTools', label: 'Tools', control: 'toggle' },
        { name: 'enablePromptCaching', label: 'Caching', control: 'toggle' },
      ],
    });
    const violations = checkConfigCompatibility(descriptor, {
      responseFormat: 'json_schema',
      jsonSchema: { type: 'object' },
      enableTools: true,
      enablePromptCaching: true,
    });
    const rules = violations.map((v) => v.rule);
    expect(rules).toContain('json_schema-requires-strict-structured-outputs');
    expect(rules).toContain('prompt-caching-unsupported');
    expect(rules).toContain('tools-unsupported');
  });

  it('normalizeExecutionConfigForDescriptor rétrograde json_schema -> json et retire jsonSchema', () => {
    const descriptor = makeDescriptor({
      id: 'm',
      supportedParameters: [
        { name: 'responseFormat', label: 'Format', control: 'select', options: [{ value: 'json_schema', label: 'JSON schema' }] },
        { name: 'jsonSchema', label: 'Schéma', control: 'json_schema' },
      ],
    });
    const { config, adjustments } = normalizeExecutionConfigForDescriptor(descriptor, {
      responseFormat: 'json_schema',
      jsonSchema: { type: 'object' },
    });
    expect(config.responseFormat).toBe('json');
    expect(config.jsonSchema).toBeUndefined();
    expect(adjustments.map((a) => a.rule)).toContain('json_schema-requires-strict-structured-outputs');
  });
});
