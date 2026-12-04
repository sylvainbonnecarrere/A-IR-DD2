import { LLMCapability } from '../../types';
import { llmCapabilitiesFromDescriptor } from '../../utils/llm/descriptorCapabilities';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';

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
  },
  supportedParameters: [],
  provenance: 'curated',
  ...overrides,
});

describe('llmCapabilitiesFromDescriptor (US-J9-10)', () => {
  it('mappe les flags du descripteur vers LLMCapability (Chat toujours présent)', () => {
    const caps = llmCapabilitiesFromDescriptor(baseDescriptor({}));
    expect(caps).toContain(LLMCapability.Chat);
    expect(caps).toContain(LLMCapability.FunctionCalling);
    expect(caps).toContain(LLMCapability.FileUpload);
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
    const caps = llmCapabilitiesFromDescriptor(
      baseDescriptor({
        capabilities: {
          streaming: true,
          toolCalling: false,
          strictStructuredOutputs: false,
          vision: false,
          audio: false,
          reasoning: false,
          promptCaching: false,
        },
      }),
    );
    expect(caps).toEqual([LLMCapability.Chat]);
  });
});
