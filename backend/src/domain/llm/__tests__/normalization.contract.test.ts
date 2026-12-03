import { describe, expect, it } from '@jest/globals';

import { checkCompatibility, buildInferredDescriptor, type LLMExecutionConfig, type ModelDescriptor } from '../modelDescriptor';
import { findCuratedModel, resolveModelDescriptor } from '../modelRegistry.curated';
import {
  NormalizationAdjustmentSchema,
  getDefaultConfig,
  normalizeExecutionConfig,
  normalizeUnifiedRequest,
  validateCompatibility,
} from '../normalization.contract';
import { UnifiedChatRequestSchema } from '../unifiedChat.types';
import type { UnifiedChatRequest } from '../unifiedChat.types';
import { UnifiedStreamChunkSchema } from '../unifiedStream.types';

// ---------------------------------------------------------------------------
// Fixtures : descripteurs curatés (registre US-J9-02) + profil inferred
// ---------------------------------------------------------------------------

const gpt5 = findCuratedModel('gpt-5') as ModelDescriptor;
const claudeSonnet = findCuratedModel('claude-sonnet-5-5') as ModelDescriptor;
const inferred = buildInferredDescriptor({ id: 'modele-inconnu-x', providerId: 'openai' });

const baseRequest = (overrides: Partial<UnifiedChatRequest> = {}): UnifiedChatRequest =>
  UnifiedChatRequestSchema.parse({
    provider: 'openai',
    model: 'gpt-5',
    messages: [{ role: 'user', content: 'bonjour' }],
    ...overrides,
  });

describe('normalization.contract — US-J9-04', () => {
  describe('Preuve d’acceptation : config legacy temperature + reasoningEffort', () => {
    it('temperature: 0.8 + reasoningEffort: high sur gpt-5 → config valide ET ajustement remonté', () => {
      const legacy: LLMExecutionConfig = {
        modelId: 'gpt-5',
        providerId: 'openai',
        temperature: 0.8,
        reasoningEffort: 'high',
      };
      // Avant normalisation : la config legacy viole la règle mutuelle.
      expect(checkCompatibility(gpt5, legacy).map((v) => v.rule)).toContain('temperature-vs-reasoning');

      const { config, adjustments } = normalizeExecutionConfig(gpt5, legacy);

      // Après normalisation : payload (config) valide + ajustement remonté.
      expect(checkCompatibility(gpt5, config)).toEqual([]);
      expect(config.temperature).toBeUndefined();
      expect(config.reasoningEffort).toBe('high');
      expect(adjustments).toHaveLength(1);
      expect(adjustments[0]).toMatchObject({
        field: 'temperature',
        previousValue: 0.8,
      });
      expect(['temperature-vs-reasoning', 'parameter-disabled-by-descriptor']).toContain(adjustments[0].rule);
      expect(adjustments[0].newValue).toBeUndefined();
      expect(NormalizationAdjustmentSchema.parse(adjustments[0])).toEqual(adjustments[0]);
    });

    it('règle checkCompatibility temperature-vs-reasoning (modèle reasoning sans disables déclaré)', () => {
      const reasoningNoDisables: ModelDescriptor = {
        ...gpt5,
        id: 'modele-reasoning-x',
        supportedParameters: gpt5.supportedParameters.filter((p) => p.name !== 'reasoningEffort'),
        capabilities: { ...gpt5.capabilities, reasoning: true },
      };
      // reasoningEffort n'est plus supporté → retiré ; on teste la règle via thinkingBudgetTokens.
      const legacy: LLMExecutionConfig = { temperature: 0.8, thinkingBudgetTokens: 4_096 };
      const noBudgetSupport = {
        ...reasoningNoDisables,
        supportedParameters: reasoningNoDisables.supportedParameters.filter((p) => p.name !== 'thinkingBudgetTokens'),
      };
      const { config, adjustments } = normalizeExecutionConfig(noBudgetSupport, legacy);
      // thinkingBudgetTokens non supporté → retiré (règle 5), puis temperature n'a plus de conflit.
      expect(config.thinkingBudgetTokens).toBeUndefined();
      expect(adjustments.some((a) => a.field === 'thinkingBudgetTokens' && a.rule === 'parameter-not-supported-by-model')).toBe(true);
      expect(checkCompatibility(noBudgetSupport, config)).toEqual([]);
    });

    it('même preuve au niveau requête unifiée (outputConfig legacy) → temperature retirée du payload', () => {
      const req = baseRequest({
        outputConfig: { temperature: 0.8, reasoningEffort: 'high' },
      });
      const { request, adjustments } = normalizeUnifiedRequest(gpt5, req);

      expect(request.outputConfig?.temperature).toBeUndefined();
      expect(request.outputConfig?.reasoningEffort).toBe('high');
      expect(adjustments.map((a) => a.field)).toEqual(['outputConfig.temperature']);
      expect(adjustments[0].previousValue).toBe(0.8);
    });

    it('thinkingBudgetTokens réglé désactive temperature (règle disables du descripteur, claude-sonnet-5-5)', () => {
      const legacy: LLMExecutionConfig = {
        modelId: 'claude-sonnet-5-5',
        providerId: 'anthropic',
        temperature: 0.8,
        thinkingBudgetTokens: 8_192,
      };
      const { config, adjustments } = normalizeExecutionConfig(claudeSonnet, legacy);
      expect(config.temperature).toBeUndefined();
      expect(config.thinkingBudgetTokens).toBe(8_192);
      expect(adjustments.some((a) => a.field === 'temperature' && a.rule === 'parameter-disabled-by-descriptor')).toBe(true);
      expect(checkCompatibility(claudeSonnet, config)).toEqual([]);
    });
  });

  describe('normalizeExecutionConfig — résolution des autres règles checkCompatibility', () => {
    it('json_schema sur modèle sans strictStructuredOutputs → rétrogradé en json + jsonSchema retiré', () => {
      const noStrict: ModelDescriptor = {
        ...gpt5,
        id: 'gpt-5',
        capabilities: { ...gpt5.capabilities, strictStructuredOutputs: false },
      };
      const config: LLMExecutionConfig = {
        modelId: 'gpt-5',
        providerId: 'openai',
        responseFormat: 'json_schema',
        jsonSchema: { type: 'object' },
      };
      const { config: fixed, adjustments } = normalizeExecutionConfig(noStrict, config);
      expect(fixed.responseFormat).toBe('json');
      expect(fixed.jsonSchema).toBeUndefined();
      expect(adjustments.map((a) => a.field).sort()).toEqual(['jsonSchema', 'responseFormat']);
      expect(adjustments.every((a) => a.rule === 'json_schema-requires-strict-structured-outputs')).toBe(true);
      expect(checkCompatibility(noStrict, fixed)).toEqual([]);
    });

    it('json_schema sans jsonSchema → rétrogradé en json', () => {
      const { config: fixed, adjustments } = normalizeExecutionConfig(gpt5, { responseFormat: 'json_schema' });
      expect(fixed.responseFormat).toBe('json');
      expect(adjustments).toHaveLength(1);
      expect(adjustments[0].rule).toBe('json_schema-requires-schema');
    });

    it('enableTools sur modèle sans toolCalling → enableTools=false', () => {
      const { config: fixed, adjustments } = normalizeExecutionConfig(inferred, { enableTools: true });
      expect(fixed.enableTools).toBe(false);
      expect(adjustments[0]).toMatchObject({ field: 'enableTools', rule: 'tools-unsupported', newValue: false });
    });

    it('paramètre non déclaré dans supportedParameters → retiré avec ajustement', () => {
      const { config: fixed, adjustments } = normalizeExecutionConfig(inferred, { maxTokens: 512, reasoningEffort: 'low' });
      // Profil inferred : seuls temperature et maxTokens sont supportés.
      expect(fixed.reasoningEffort).toBeUndefined();
      expect(adjustments.some((a) => a.field === 'reasoningEffort' && a.rule === 'parameter-not-supported-by-model')).toBe(true);
      expect(fixed.maxTokens).toBe(512);
    });

    it('config déjà valide → aucun ajustement, config inchangée', () => {
      const { config, adjustments } = normalizeExecutionConfig(gpt5, { temperature: 0.7, maxTokens: 1_024 });
      expect(adjustments).toEqual([]);
      expect(config).toEqual({ temperature: 0.7, maxTokens: 1_024 });
    });
  });

  describe('normalizeUnifiedRequest — passe requête des adapters', () => {
    it('modèle curaté + tools alors que toolCalling=false → tools retirés, champ `tools` remonté', () => {
      const noTools = { ...inferred, id: 'gpt-5', provenance: 'curated' as const };
      const req = baseRequest({
        model: 'gpt-5',
        tools: [{ name: 'web_search', description: '', inputSchema: { type: 'object', properties: {} } }],
      });
      const { request, adjustments } = normalizeUnifiedRequest(noTools, req);
      expect(request.tools).toBeUndefined();
      expect(adjustments.map((a) => a.field)).toEqual(['tools']);
      expect(adjustments[0].rule).toBe('tools-unsupported');
    });

    it('modèle inferred (capacités inconnues) → AUCUN ajustement, requête transmise telle quelle (règle conservatrice)', () => {
      const req = baseRequest({
        model: 'modele-inconnu-x',
        tools: [{ name: 't', description: '', inputSchema: {} }],
        outputConfig: { temperature: 0.8, jsonSchema: { type: 'object' } },
      });
      const { request, adjustments } = normalizeUnifiedRequest(inferred, req);
      expect(adjustments).toEqual([]);
      expect(request).toBe(req);
    });

    it('jsonSchema sur modèle curaté sans strictStructuredOutputs → format json + jsonSchema retiré de la requête', () => {
      const noStrict = {
        ...gpt5,
        id: 'gpt-5',
        capabilities: { ...gpt5.capabilities, strictStructuredOutputs: false },
      };
      const req = baseRequest({ outputConfig: { temperature: 0.5, jsonSchema: { type: 'object' } } });
      const { request, adjustments } = normalizeUnifiedRequest(noStrict, req);
      expect(request.outputConfig?.jsonSchema).toBeUndefined();
      expect(request.outputConfig?.format).toBe('json');
      expect(request.outputConfig?.temperature).toBe(0.5);
      expect(adjustments.map((a) => a.field).sort()).toEqual(['outputConfig.format', 'outputConfig.jsonSchema']);
    });

    it('le chunk `normalization_adjustments` est valide dans le contrat de stream (rétrocompatible)', () => {
      const { adjustments } = normalizeUnifiedRequest(gpt5, baseRequest({ outputConfig: { temperature: 0.8, reasoningEffort: 'high' } }));
      const chunk = { type: 'normalization_adjustments', model: 'gpt-5', adjustments };
      expect(UnifiedStreamChunkSchema.parse(chunk)).toEqual(chunk);
    });
  });

  describe('getDefaultConfig — défauts effectifs (insight-09 §4)', () => {
    it('applique defaultValue des supportedParameters + enableTools=true / enablePromptCaching=false', () => {
      const defaults = getDefaultConfig(gpt5);
      expect(defaults).toMatchObject({
        modelId: 'gpt-5',
        providerId: 'openai',
        temperature: 1,
        maxTokens: 4_096,
        reasoningEffort: 'medium',
        enableTools: true,
        enablePromptCaching: false,
      });
    });
  });

  describe('validateCompatibility — brouillon tolérant vs release strict (prépare J10)', () => {
    const legacy: LLMExecutionConfig = { temperature: 0.8, reasoningEffort: 'high' };

    it('mode draft : un brouillon invalide ne bloque pas (accepted=true, violations signalées)', () => {
      const result = validateCompatibility(gpt5, legacy, 'draft');
      expect(result.accepted).toBe(true);
      expect(result.violations.length).toBeGreaterThan(0);
    });

    it('mode release : une release invalide est refusée (accepted=false)', () => {
      const result = validateCompatibility(gpt5, legacy, 'release');
      expect(result.accepted).toBe(false);
      expect(result.violations.map((v) => v.rule)).toContain('temperature-vs-reasoning');
    });

    it('mode release : une release valide est acceptée', () => {
      const result = validateCompatibility(gpt5, { temperature: 0.7 }, 'release');
      expect(result).toEqual({ mode: 'release', accepted: true, violations: [] });
    });
  });

  describe('resolveModelDescriptor — résolution sans I/O', () => {
    it('retourne le modèle curaté quand l’id est connu (scope provider d’abord)', () => {
      expect(resolveModelDescriptor('openai', 'gpt-5').provenance).toBe('curated');
      expect(resolveModelDescriptor('anthropic', 'claude-sonnet-5-5').id).toBe('claude-sonnet-5-5');
    });

    it('retourne un profil conservateur inferred quand le modèle est inconnu', () => {
      const descriptor = resolveModelDescriptor('grok', 'grok-x');
      expect(descriptor.provenance).toBe('inferred');
      expect(descriptor.capabilities.toolCalling).toBe(false);
    });
  });
});
