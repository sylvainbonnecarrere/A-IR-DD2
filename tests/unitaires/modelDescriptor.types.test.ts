import { describe, expect, it } from '@jest/globals';

import {
  getDisabledParameters,
  getVisibleParameters,
  isParameterVisible,
  type LLMExecutionConfig,
  type ModelDescriptor,
  type ParameterDefinition,
} from '../../types/llm/modelDescriptor.types';

const reasoningModel: ModelDescriptor = {
  id: 'claude-sonnet-5-5',
  providerId: 'anthropic',
  displayName: 'Claude Sonnet 5.5',
  family: 'claude',
  status: 'active',
  limits: { contextWindow: 200_000, maxOutputTokens: 64_000 },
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
    {
      name: 'temperature',
      label: 'Temperature',
      control: 'slider',
      min: 0,
      max: 1,
      step: 0.1,
      defaultValue: 0.7,
    },
    {
      name: 'reasoningEffort',
      label: 'Reasoning effort',
      control: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'high', label: 'High' },
      ],
      defaultValue: 'none',
      disables: [{ when: 'high', parameters: ['temperature'] }],
    },
    {
      name: 'jsonSchema',
      label: 'Schéma JSON',
      control: 'json_schema',
      visibleWhen: [{ parameter: 'responseFormat', op: 'equals', value: 'json_schema' }],
    },
  ],
  provenance: 'curated',
  verifiedAt: '2026-12-01T00:00:00.000Z',
};

const simpleModel: ModelDescriptor = {
  id: 'gpt-5',
  providerId: 'openai',
  displayName: 'GPT-5',
  family: 'gpt',
  status: 'preview',
  limits: { contextWindow: 128_000, maxOutputTokens: 16_384 },
  capabilities: {
    streaming: true,
    toolCalling: true,
    strictStructuredOutputs: true,
    vision: true,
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
  supportedParameters: [{ name: 'temperature', label: 'Temperature', control: 'slider', min: 0, max: 2, defaultValue: 1 }],
  provenance: 'verified',
};

const inferredModel: ModelDescriptor = {
  id: 'qwen3-local',
  providerId: 'lmstudio',
  displayName: 'qwen3-local',
  family: 'lmstudio',
  status: 'active',
  limits: { contextWindow: 32_000, maxOutputTokens: 4_096 },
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
  supportedParameters: [{ name: 'temperature', label: 'Temperature', control: 'slider', min: 0, max: 1, defaultValue: 0.7 }],
  provenance: 'inferred',
};

describe('Miroir front modelDescriptor.types (US-J9-01)', () => {
  it('les types miroirs couvrent les 3 statuts et 3 provenances', () => {
    const statuses: ModelDescriptor['status'][] = ['active', 'preview', 'deprecated'];
    const provenances: ModelDescriptor['provenance'][] = ['curated', 'inferred', 'verified'];
    expect(statuses.length).toBe(3);
    expect(provenances.length).toBe(3);
  });

  it('getVisibleParameters pilote les champs sans `if provider` (démo 3 modèles)', () => {
    const cfg: LLMExecutionConfig = { responseFormat: 'json_schema' };
    const fields = (m: ModelDescriptor) => getVisibleParameters(m, cfg).map((p) => p.name);
    expect(fields(reasoningModel)).toContain('jsonSchema');
    expect(fields(simpleModel)).not.toContain('jsonSchema');
    expect(fields(inferredModel)).toEqual(['temperature']);
  });

  it('isParameterVisible évalue visibleWhen (equals / not_equals)', () => {
    const jsonSchemaParam: ParameterDefinition = {
      name: 'jsonSchema',
      label: 'Schéma',
      control: 'json_schema',
      visibleWhen: [{ parameter: 'responseFormat', op: 'not_equals', value: 'text' }],
    };
    expect(isParameterVisible(jsonSchemaParam, { responseFormat: 'json' })).toBe(true);
    expect(isParameterVisible(jsonSchemaParam, { responseFormat: 'text' })).toBe(false);
  });

  it('getDisabledParameters applique disables[]', () => {
    expect(getDisabledParameters(reasoningModel, { reasoningEffort: 'high' })).toContain('temperature');
    expect(getDisabledParameters(reasoningModel, { reasoningEffort: 'none' })).toEqual([]);
  });

  it('les contrôles de paramètres couvrent slider/select/number/toggle/json_schema', () => {
    const controls: ParameterDefinition['control'][] = ['slider', 'select', 'number', 'toggle', 'json_schema'];
    expect(controls.length).toBe(5);
  });
});
