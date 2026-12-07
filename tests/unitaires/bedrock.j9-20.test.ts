/**
 * US-J9-20 — Provider Amazon Bedrock côté front :
 * - enum `LLMProvider.AmazonBedrock` + entrée `INITIAL_RUNTIME_LLM_CONFIGS` (liste
 *   des providers des Paramètres LLM) ;
 * - boot : statut vault (hasApiKey/maskedHint/serverCapabilities) propagé, champ
 *   provider-level `capabilities` toujours ignoré (règle US-J9-11) ;
 * - `normalizeProviderId('Amazon Bedrock')` -> id catalogue `bedrock` (miroir registre) ;
 * - mapping descripteur -> LLMCapability pour un descripteur Ergo (Chat/FunctionCalling/
 *   Reasoning/WebSearchTool) ;
 * - preuve grep : `components/llm/LLMConfigForm.tsx` ne contient aucun `if provider`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { LLMCapability, LLMProvider } from '../../types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import { INITIAL_RUNTIME_LLM_CONFIGS, buildRuntimeConfigsFromApiKeys } from '../../services/runtimeConfigRepository';
import { normalizeProviderId } from '../../utils/llm/providerId';
import { llmCapabilitiesFromDescriptor } from '../../utils/llm/descriptorCapabilities';

describe('US-J9-20 — enum + configs runtime front (Amazon Bedrock)', () => {
  it('LLMProvider.AmazonBedrock = "Amazon Bedrock" et entrée présente dans INITIAL_RUNTIME_LLM_CONFIGS', () => {
    expect(LLMProvider.AmazonBedrock).toBe('Amazon Bedrock');
    const bedrock = INITIAL_RUNTIME_LLM_CONFIGS.find((c) => c.provider === LLMProvider.AmazonBedrock);
    expect(bedrock).toBeDefined();
    expect(bedrock?.enabled).toBe(false);
    expect(bedrock?.apiKey).toBe(''); // jamais de clé côté client (zero-secret)
    expect(bedrock?.hasApiKey).toBeUndefined();
  });

  it('boot : statut vault Bedrock propagé (hasApiKey/maskedHint/serverCapabilities), capabilities provider-level ignorées', () => {
    const configs = buildRuntimeConfigsFromApiKeys([
      {
        provider: LLMProvider.AmazonBedrock,
        enabled: true,
        hasApiKey: true,
        maskedHint: 'aws-…wxyz',
        serverCapabilities: ['chat', 'stream', 'tools', 'vision', 'reasoning', 'json_schema'],
      },
    ]);
    const bedrock = configs.find((c) => c.provider === LLMProvider.AmazonBedrock);
    expect(bedrock?.hasApiKey).toBe(true);
    expect(bedrock?.enabled).toBe(true);
    expect(bedrock?.maskedHint).toBe('aws-…wxyz');
    expect(bedrock?.serverCapabilities).toContain('tools');
    const initial = INITIAL_RUNTIME_LLM_CONFIGS.find((c) => c.provider === LLMProvider.AmazonBedrock);
    expect(bedrock?.capabilities).toEqual(initial?.capabilities); // US-J9-11 : inchangé
    expect(bedrock?.capabilities?.[LLMCapability.Chat]).toBe(true);
  });

  it('normalizeProviderId (miroir front du registre) : "Amazon Bedrock"/"bedrock"/"aws" -> "bedrock"', () => {
    expect(normalizeProviderId('Amazon Bedrock')).toBe('bedrock');
    expect(normalizeProviderId('bedrock')).toBe('bedrock');
    expect(normalizeProviderId('aws')).toBe('bedrock');
    expect(normalizeProviderId(' amazon ')).toBe('bedrock');
  });
});

describe('US-J9-20 — descripteur Ergo -> LLMCapability (mapping, 0 if provider)', () => {
  it('un descripteur Ergo (Bedrock) mappe Chat/FunctionCalling/Reasoning/WebSearchTool', () => {
    const ergoDescriptor = {
      id: 'global.amazon.ergo-1.0',
      providerId: 'bedrock',
      displayName: 'Amazon Ergo 1.0',
      family: 'ergo',
      status: 'active',
      limits: { contextWindow: 1_048_576, maxOutputTokens: 131_072 },
      capabilities: {
        streaming: true,
        toolCalling: true,
        strictStructuredOutputs: true,
        vision: false,
        audio: false,
        reasoning: true,
        promptCaching: true,
        imageGeneration: false,
        imageModification: false,
        videoGeneration: false,
        mapsGrounding: false,
        webSearchGrounding: false,
        webFetch: false,
        webSearchTool: true,
        voiceInput: false,
      },
      supportedParameters: [],
      provenance: 'curated',
    } as ModelDescriptor;
    const caps = llmCapabilitiesFromDescriptor(ergoDescriptor);
    expect(caps).toEqual(
      expect.arrayContaining([
        LLMCapability.Chat,
        LLMCapability.FunctionCalling,
        LLMCapability.Reasoning,
        LLMCapability.StructuredOutputs,
        LLMCapability.CacheOptimization,
        LLMCapability.WebSearchToolAnthropic,
      ]),
    );
    expect(caps).not.toContain(LLMCapability.FileUpload); // vision=false
  });
});

describe("US-J9-20 — preuve grep : le formulaire polymorphe n'a aucun `if provider`", () => {
  it('components/llm/LLMConfigForm.tsx ne contient aucun `if provider ===`', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../../components/llm/LLMConfigForm.tsx'), 'utf8');
    expect(source).not.toMatch(/if\s*\(\s*provider\s*===/);
  });
});
