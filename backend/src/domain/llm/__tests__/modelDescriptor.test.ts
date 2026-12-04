import { describe, expect, it } from '@jest/globals';

import {
  ModelDescriptorSchema,
  ParameterDefinitionSchema,
  LLMExecutionConfigSchema,
  ProvenanceSchema,
  ModelStatusSchema,
  checkCompatibility,
  getDisabledParameters,
  getVisibleParameters,
  isParameterVisible,
  buildInferredDescriptor,
  type ModelDescriptor,
  type LLMExecutionConfig,
} from '../modelDescriptor';

import { UnifiedChatRequestSchema, hasForbiddenSecretKey } from '../unifiedChat.types';

import { ValidateKeyResultSchema } from '../llmProviderRegistry.types';

// ---------------------------------------------------------------------------
// Fixtures : 3 modèles représentatifs (démo "0 if provider")
// ---------------------------------------------------------------------------

const claudeReasoning: ModelDescriptor = {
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
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ],
      defaultValue: 'none',
      disables: [
        { when: 'low', parameters: ['temperature'] },
        { when: 'medium', parameters: ['temperature'] },
        { when: 'high', parameters: ['temperature'] },
      ],
    },
    {
      name: 'responseFormat',
      label: 'Format de sortie',
      control: 'select',
      options: [
        { value: 'text', label: 'Texte' },
        { value: 'json', label: 'JSON' },
        { value: 'json_schema', label: 'JSON Schema strict' },
      ],
      defaultValue: 'text',
      visibleWhen: [{ parameter: 'enableTools', op: 'equals', value: true }],
    },
    {
      name: 'jsonSchema',
      label: 'Schéma JSON',
      control: 'json_schema',
      visibleWhen: [{ parameter: 'responseFormat', op: 'equals', value: 'json_schema' }],
    },
    {
      name: 'enablePromptCaching',
      label: 'Prompt caching',
      control: 'toggle',
      defaultValue: false,
    },
    {
      name: 'maxTokens',
      label: 'Max tokens',
      control: 'number',
      min: 1,
      defaultValue: 4_096,
    },
  ],
  pricing: { inputPerMillion: 3, outputPerMillion: 15, currency: 'USD' },
  provenance: 'curated',
  verifiedAt: '2026-12-01T00:00:00.000Z',
};

const gptChat: ModelDescriptor = {
  id: 'gpt-5',
  providerId: 'openai',
  displayName: 'GPT-5',
  family: 'gpt',
  status: 'active',
  limits: { contextWindow: 128_000, maxOutputTokens: 16_384 },
  capabilities: {
    streaming: true,
    toolCalling: true,
    strictStructuredOutputs: true,
    vision: true,
    audio: false,
    reasoning: true,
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
    {
      name: 'temperature',
      label: 'Temperature',
      control: 'slider',
      min: 0,
      max: 2,
      step: 0.1,
      defaultValue: 1,
    },
    {
      name: 'reasoningEffort',
      label: 'Reasoning effort',
      control: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ],
      defaultValue: 'none',
      disables: [
        { when: 'low', parameters: ['temperature'] },
        { when: 'medium', parameters: ['temperature'] },
        { when: 'high', parameters: ['temperature'] },
      ],
    },
    {
      name: 'responseFormat',
      label: 'Format de sortie',
      control: 'select',
      options: [
        { value: 'text', label: 'Texte' },
        { value: 'json', label: 'JSON' },
        { value: 'json_schema', label: 'JSON Schema strict' },
      ],
      defaultValue: 'text',
    },
    {
      name: 'jsonSchema',
      label: 'Schéma JSON',
      control: 'json_schema',
      visibleWhen: [{ parameter: 'responseFormat', op: 'equals', value: 'json_schema' }],
    },
    {
      name: 'maxTokens',
      label: 'Max tokens',
      control: 'number',
      min: 1,
      defaultValue: 4_096,
    },
  ],
  provenance: 'curated',
};

const localInferred: ModelDescriptor = buildInferredDescriptor({
  id: 'qwen3-8b-local',
  providerId: 'lmstudio',
  contextWindow: 32_000,
  maxOutputTokens: 4_096,
});

describe('ModelDescriptorSchema (contrat pivot)', () => {
  it('valide un descripteur curaté complet (Claude reasoning)', () => {
    const result = ModelDescriptorSchema.safeParse(claudeReasoning);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.provenance).toBe('curated');
      expect(result.data.capabilities.reasoning).toBe(true);
      expect(result.data.supportedParameters.length).toBe(6);
    }
  });

  it('valide un descripteur minimal (champs requis seuls)', () => {
    const minimal = {
      id: 'm',
      providerId: 'p',
      displayName: 'M',
      family: 'f',
      status: 'active',
      limits: { contextWindow: 1000, maxOutputTokens: 100 },
      capabilities: { streaming: true },
      provenance: 'inferred',
    };
    const result = ModelDescriptorSchema.safeParse(minimal);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.supportedParameters).toEqual([]);
      expect(result.data.capabilities.toolCalling).toBe(false);
    }
  });

  it('rejette un descripteur invalide (id vide, status inconnu, provenance inconnue, limites négatives)', () => {
    expect(ModelDescriptorSchema.safeParse({ ...claudeReasoning, id: '' }).success).toBe(false);
    expect(ModelDescriptorSchema.safeParse({ ...claudeReasoning, status: 'unknown' }).success).toBe(false);
    expect(ModelDescriptorSchema.safeParse({ ...claudeReasoning, provenance: 'guessed' }).success).toBe(false);
    expect(
      ModelDescriptorSchema.safeParse({
        ...claudeReasoning,
        limits: { contextWindow: -1, maxOutputTokens: 100 },
      }).success,
    ).toBe(false);
    expect(ModelStatusSchema.safeParse('active').success).toBe(true);
    expect(ProvenanceSchema.safeParse('verified').success).toBe(true);
    expect(ProvenanceSchema.safeParse('inferred').success).toBe(true);
  });

  it('valide ParameterDefinition (tous les contrôles, disables, visibleWhen)', () => {
    for (const control of ['slider', 'select', 'number', 'toggle', 'json_schema'] as const) {
      expect(ParameterDefinitionSchema.safeParse({ name: 'p', label: 'P', control }).success).toBe(true);
    }
    expect(ParameterDefinitionSchema.safeParse({ name: 'p', label: 'P', control: 'unknown' }).success).toBe(false);
    expect(
      ParameterDefinitionSchema.safeParse({
        name: 'reasoningEffort',
        label: 'R',
        control: 'select',
        options: [{ value: 'high', label: 'High' }],
        disables: [{ when: 'high', parameters: ['temperature'] }],
        visibleWhen: [{ parameter: 'mode', op: 'equals', value: 'advanced' }],
      }).success,
    ).toBe(true);
  });

  it('valide LLMExecutionConfigSchema (partiel, bornes température)', () => {
    expect(LLMExecutionConfigSchema.safeParse({}).success).toBe(true);
    expect(LLMExecutionConfigSchema.safeParse({ temperature: 0.5, maxTokens: 1024 }).success).toBe(true);
    expect(LLMExecutionConfigSchema.safeParse({ temperature: 2.5 }).success).toBe(false);
    expect(LLMExecutionConfigSchema.safeParse({ maxTokens: 0 }).success).toBe(false);
    expect(LLMExecutionConfigSchema.safeParse({ reasoningEffort: 'high', responseFormat: 'json_schema' }).success).toBe(true);
    expect(LLMExecutionConfigSchema.safeParse({ reasoningEffort: 'ultra' }).success).toBe(false);
  });
});

describe('Règles de compatibilité (fonctions pures)', () => {
  it('temperature + reasoningEffort (hors none) = violation', () => {
    const config: LLMExecutionConfig = { temperature: 0.5, reasoningEffort: 'high' };
    const violations = checkCompatibility(claudeReasoning, config);
    expect(violations.some((v) => v.rule === 'temperature-vs-reasoning')).toBe(true);
  });

  it('temperature + thinkingBudgetTokens = violation', () => {
    const config: LLMExecutionConfig = { temperature: 0.5, thinkingBudgetTokens: 4096 };
    const violations = checkCompatibility(claudeReasoning, config);
    expect(violations.some((v) => v.rule === 'temperature-vs-reasoning')).toBe(true);
  });

  it('temperature seule OU reasoningEffort=none seul = OK', () => {
    expect(checkCompatibility(claudeReasoning, { temperature: 0.5 }).some((v) => v.rule === 'temperature-vs-reasoning')).toBe(false);
    expect(checkCompatibility(claudeReasoning, { reasoningEffort: 'none' }).some((v) => v.rule === 'temperature-vs-reasoning')).toBe(false);
    expect(checkCompatibility(claudeReasoning, { reasoningEffort: 'low', temperature: undefined }).length).toBe(0);
  });

  it('json_schema exige strictStructuredOutputs + présence de jsonSchema', () => {
    const strictOk: LLMExecutionConfig = {
      responseFormat: 'json_schema',
      jsonSchema: { type: 'object' },
    };
    expect(checkCompatibility(claudeReasoning, strictOk).length).toBe(0);

    const noSchema: LLMExecutionConfig = { responseFormat: 'json_schema' };
    const v1 = checkCompatibility(claudeReasoning, noSchema);
    expect(v1.some((v) => v.rule === 'json_schema-requires-schema')).toBe(true);

    // Modèle sans strictStructuredOutputs (profil conservateur inferred)
    const v2 = checkCompatibility(localInferred, strictOk);
    expect(v2.some((v) => v.rule === 'json_schema-requires-strict-structured-outputs')).toBe(true);
  });

  it('enablePromptCaching exige capabilities.promptCaching', () => {
    const v = checkCompatibility(gptChat, { enablePromptCaching: true });
    expect(v.some((x) => x.rule === 'prompt-caching-unsupported')).toBe(true);
    expect(checkCompatibility(claudeReasoning, { enablePromptCaching: true }).length).toBe(0);
  });

  it('enableTools exige capabilities.toolCalling', () => {
    const v = checkCompatibility(localInferred, { enableTools: true });
    expect(v.some((x) => x.rule === 'tools-unsupported')).toBe(true);
  });

  it('paramètre non déclaré dans supportedParameters = violation', () => {
    const v = checkCompatibility(localInferred, { enablePromptCaching: true, temperature: 0.3 });
    expect(v.some((x) => x.rule === 'parameter-not-supported-by-model' && x.parameters.includes('enablePromptCaching'))).toBe(true);
  });

  it('matrice de cas : config valide sur les 3 modèles ne produit aucune violation', () => {
    const cfg: LLMExecutionConfig = { temperature: 0.7, maxTokens: 2048 };
    expect(checkCompatibility(claudeReasoning, cfg)).toEqual([]);
    expect(checkCompatibility(gptChat, cfg)).toEqual([]);
    expect(checkCompatibility(localInferred, cfg)).toEqual([]);
  });
});

describe('disables[] / visibleWhen (fonctions pures, 0 if provider)', () => {
  it('getDisabledParameters applique les règles disables du descripteur', () => {
    expect(getDisabledParameters(claudeReasoning, { reasoningEffort: 'high' })).toContain('temperature');
    expect(getDisabledParameters(claudeReasoning, { reasoningEffort: 'none' })).not.toContain('temperature');
    expect(getDisabledParameters(claudeReasoning, {})).toEqual([]);
  });

  it('isParameterVisible / getVisibleParameters évaluent visibleWhen', () => {
    const jsonSchemaParam = claudeReasoning.supportedParameters.find((p) => p.name === 'jsonSchema')!;
    expect(isParameterVisible(jsonSchemaParam, { responseFormat: 'json_schema' })).toBe(true);
    expect(isParameterVisible(jsonSchemaParam, { responseFormat: 'text' })).toBe(false);

    const visible = getVisibleParameters(claudeReasoning, { responseFormat: 'json_schema', enableTools: true });
    const names = visible.map((p) => p.name);
    expect(names).toContain('jsonSchema');
    expect(names).toContain('temperature');

    const visible2 = getVisibleParameters(claudeReasoning, { responseFormat: 'text', enableTools: false });
    expect(visible2.map((p) => p.name)).not.toContain('jsonSchema');
  });

  it('DÉMO 0 `if provider` : le descripteur décide seul des champs sur 3 modèles', () => {
    // Pour chaque modèle, getVisibleParameters retourne la liste pilotée
    // exclusivement par supportedParameters/visibleWhen — aucun test de providerId.
    const models = [claudeReasoning, gptChat, localInferred];
    const cfg: LLMExecutionConfig = { temperature: 0.7, responseFormat: 'text' };
    for (const m of models) {
      const fields = getVisibleParameters(m, cfg).map((p) => p.name);
      expect(Array.isArray(fields)).toBe(true);
      expect(fields).toContain('temperature');
    }
    // Le modèle inféré (profil conservateur) n'expose PAS reasoningEffort
    expect(getVisibleParameters(localInferred, cfg).map((p) => p.name)).not.toContain('reasoningEffort');
    expect(getVisibleParameters(claudeReasoning, cfg).map((p) => p.name)).toContain('reasoningEffort');
  });
});

describe('buildInferredDescriptor (profil conservateur, provenance inferred)', () => {
  it('produit un descripteur conservateur : streaming seul, pas de tools/vision/reasoning', () => {
    const d = buildInferredDescriptor({ id: 'unknown-model', providerId: 'openai' });
    expect(d.provenance).toBe('inferred');
    expect(d.capabilities).toEqual({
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
    });
    expect(d.status).toBe('active');
    expect(ModelDescriptorSchema.safeParse(d).success).toBe(true);
  });
});

describe('US-J9-12 — extension rétrocompatible de ModelCapabilitiesSchema', () => {
  it('rétrocompat : un descripteur ancien (sans les 8 nouveaux champs) reste valide, defaults false', () => {
    const legacy = {
      id: 'legacy-model',
      providerId: 'openai',
      displayName: 'Legacy',
      family: 'gpt',
      status: 'active',
      limits: { contextWindow: 8_000, maxOutputTokens: 4_096 },
      capabilities: { streaming: true, toolCalling: true },
      provenance: 'curated',
    };
    const result = ModelDescriptorSchema.safeParse(legacy);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.capabilities).toEqual({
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
      });
    }
  });

  it('les 8 nouveaux champs acceptent true et restent des booleans stricts', () => {
    const withNew = {
      ...claudeReasoning,
      capabilities: {
        ...claudeReasoning.capabilities,
        imageGeneration: true,
        webSearchTool: true,
        voiceInput: 'oui',
      },
    };
    expect(ModelDescriptorSchema.safeParse(withNew).success).toBe(false);
    const ok = ModelDescriptorSchema.safeParse({
      ...claudeReasoning,
      capabilities: { ...claudeReasoning.capabilities, imageGeneration: true, webSearchTool: true },
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.capabilities.imageGeneration).toBe(true);
      expect(ok.data.capabilities.webSearchTool).toBe(true);
      expect(ok.data.capabilities.voiceInput).toBe(false);
    }
  });

  it('golden round-trip : parse(JSON) du profil inferred = descripteur inchangé', () => {
    const inferred = buildInferredDescriptor({ id: 'm-local', providerId: 'lmstudio' });
    const parsedInferred = ModelDescriptorSchema.safeParse(JSON.parse(JSON.stringify(inferred)));
    expect(parsedInferred.success).toBe(true);
    if (parsedInferred.success) expect(parsedInferred.data).toEqual(inferred);
  });
});

describe('Rétrocompatibilité du contrat domain/llm/ existant', () => {
  it('les schémas existants restent importables et inchangés (ajout uniquement)', () => {
    expect(
      UnifiedChatRequestSchema.safeParse({
        provider: 'anthropic',
        model: 'claude-test',
        messages: [{ role: 'user', content: 'hi' }],
      }).success,
    ).toBe(true);
    expect(hasForbiddenSecretKey({ apiKey: 'sk-fake' })).toBe(true);
    expect(ValidateKeyResultSchema.safeParse({ valid: true }).success).toBe(true);
  });
});
