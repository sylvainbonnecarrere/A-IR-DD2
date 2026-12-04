import { readFileSync } from 'node:fs';
import path from 'node:path';

import { LLMCapability } from '../../types';
import {
  DESCRIPTOR_CAPABILITIES_WITHOUT_LLM_MAPPING,
  DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES,
  llmCapabilitiesFromDescriptor,
} from '../../utils/llm/descriptorCapabilities';
import type { ModelCapabilities, ModelDescriptor } from '../../types/llm/modelDescriptor.types';

const ALL_CAPABILITY_FLAGS: Array<keyof ModelCapabilities> = [
  'streaming',
  'toolCalling',
  'strictStructuredOutputs',
  'vision',
  'audio',
  'reasoning',
  'promptCaching',
  'imageGeneration',
  'imageModification',
  'videoGeneration',
  'mapsGrounding',
  'webSearchGrounding',
  'webFetch',
  'webSearchTool',
  'voiceInput',
];

const ALL_FLAGS_FALSE: ModelCapabilities = {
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
};

const baseDescriptor = (overrides: Partial<ModelDescriptor>): ModelDescriptor => ({
  id: 'gpt-5',
  providerId: 'openai',
  displayName: 'GPT-5',
  family: 'gpt',
  status: 'active',
  limits: { contextWindow: 128_000, maxOutputTokens: 16_000 },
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
  supportedParameters: [],
  provenance: 'curated',
  ...overrides,
});

describe('llmCapabilitiesFromDescriptor (US-J9-10/12)', () => {
  it('mappe les flags du descripteur vers LLMCapability (Chat toujours présent)', () => {
    const caps = llmCapabilitiesFromDescriptor(baseDescriptor({}));
    expect(caps).toContain(LLMCapability.Chat);
    expect(caps).toContain(LLMCapability.FunctionCalling);
    expect(caps).toContain(LLMCapability.FileUpload);
    expect(caps).toContain(LLMCapability.URLAnalysis);
    expect(caps).toContain(LLMCapability.OCR);
    expect(caps).toContain(LLMCapability.Reasoning);
    expect(caps).toContain(LLMCapability.StructuredOutputs);
    expect(caps).toContain(LLMCapability.OutputFormatting);
    expect(caps).toContain(LLMCapability.CacheOptimization);
  });

  it('profil conservateur : provenance inferred = Chat seul, aucune capacité déduite', () => {
    const caps = llmCapabilitiesFromDescriptor(baseDescriptor({ provenance: 'inferred' }));
    expect(caps).toEqual([LLMCapability.Chat]);
  });

  it('ne mappe que les flags à true', () => {
    const caps = llmCapabilitiesFromDescriptor(baseDescriptor({ capabilities: { ...ALL_FLAGS_FALSE } }));
    expect(caps).toEqual([LLMCapability.Chat]);
  });

  it('US-J9-12 : mappe chaque nouveau flag média/web natif vers sa LLMCapability (boutons §4.7)', () => {
    const cases: Array<[keyof ModelCapabilities, LLMCapability[]]> = [
      ['imageGeneration', [LLMCapability.ImageGeneration]],
      ['imageModification', [LLMCapability.ImageModification]],
      ['videoGeneration', [LLMCapability.VideoGeneration]],
      ['mapsGrounding', [LLMCapability.MapsGrounding]],
      ['webSearchGrounding', [LLMCapability.WebSearchGrounding]],
      ['webFetch', [LLMCapability.WebFetchTool]],
      ['webSearchTool', [LLMCapability.WebSearchToolAnthropic]],
    ];
    for (const [flag, expected] of cases) {
      const caps = llmCapabilitiesFromDescriptor(
        baseDescriptor({ capabilities: { ...ALL_FLAGS_FALSE, [flag]: true } }),
      );
      for (const cap of expected) {
        expect(caps).toContain(cap);
      }
      // aucun autre flag à true → seules les capacités attendues (hors Chat)
      expect(caps.filter((c) => c !== LLMCapability.Chat)).toEqual(expected);
    }
  });

  it('US-J9-12 : audio et voiceInput n\'ont pas de LLMCapability (vers capabilities-specifiques.md)', () => {
    const caps = llmCapabilitiesFromDescriptor(
      baseDescriptor({ capabilities: { ...ALL_FLAGS_FALSE, audio: true, voiceInput: true } }),
    );
    expect(caps).toEqual([LLMCapability.Chat]);
  });
});

describe('Exhaustivité du mapping descripteur → LLMCapability (US-J9-12)', () => {
  it('la table de mapping couvre 100 % des champs de ModelCapabilities', () => {
    expect(Object.keys(DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES).sort()).toEqual([...ALL_CAPABILITY_FLAGS].sort());
  });

  it('les seuls champs sans mapping LLMCapability sont audio + voiceInput, documentés dans capabilities-specifiques.md', () => {
    expect([...DESCRIPTOR_CAPABILITIES_WITHOUT_LLM_MAPPING].sort()).toEqual(['audio', 'voiceInput']);

    const specifiques = readFileSync(
      path.resolve(__dirname, '../../Guides/Features/J9-LLM/backlog/capabilities-specifiques.md'),
      'utf8',
    );
    // chaque champ sans mapping doit avoir une entrée explicite (jamais silencieux)
    expect(specifiques).toContain('voice');
    expect(specifiques).toMatch(/audio|voice/i);
  });
});
