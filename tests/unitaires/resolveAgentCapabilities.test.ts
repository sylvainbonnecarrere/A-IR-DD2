/**
 * US-J9-14 — tests du resolver runtime `resolveAgentCapabilities`
 * (héritage prototype + surcharge tracée + défaut descripteur).
 */
import { LLMCapability } from '../../types';
import type { ModelCapabilities, ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import { resolveAgentCapabilities } from '../../utils/llm/resolveAgentCapabilities';

const baseCapabilities = (overrides: Partial<ModelCapabilities>): ModelCapabilities => ({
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
  ...overrides,
});

const curatedDescriptor = (overrides: Partial<ModelDescriptor> = {}): ModelDescriptor => ({
  id: 'gpt-5',
  providerId: 'openai',
  displayName: 'GPT-5',
  family: 'gpt',
  status: 'active',
  limits: { contextWindow: 128_000, maxOutputTokens: 16_000 },
  capabilities: baseCapabilities({ toolCalling: true, vision: true }),
  supportedParameters: [],
  provenance: 'curated',
  ...overrides,
});

const inferredDescriptor = (): ModelDescriptor =>
  curatedDescriptor({ id: 'modele-inconnu', provenance: 'inferred', capabilities: baseCapabilities({}) });

describe('US-J9-14 — resolveAgentCapabilities', () => {
  it('surcharge tracée (customizedFields ∋ capabilities) → capabilities de l\u2019instance', () => {
    const instance = {
      customizedFields: ['model', 'capabilities'],
      configuration_json: { capabilities: [LLMCapability.Chat, LLMCapability.Reasoning] },
    };
    const prototype = { capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling] };

    expect(resolveAgentCapabilities(instance, prototype, curatedDescriptor())).toEqual([LLMCapability.Chat, LLMCapability.Reasoning]);
  });

  it('surcharge tracée mais champ instance absent → retombe sur le prototype', () => {
    const instance = { customizedFields: ['capabilities'], configuration_json: null };
    const prototype = { capabilities: [LLMCapability.Chat, LLMCapability.OCR] };

    expect(resolveAgentCapabilities(instance, prototype, curatedDescriptor())).toEqual([LLMCapability.Chat, LLMCapability.OCR]);
  });

  it('héritage prototype quand aucune surcharge tracée (customizedFields absent = legacy)', () => {
    const instance = { configuration_json: { capabilities: [LLMCapability.Chat] } };
    const prototype = { capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling, LLMCapability.Reasoning] };

    expect(resolveAgentCapabilities(instance, prototype, curatedDescriptor())).toEqual(prototype.capabilities);
  });

  it('défaut descripteur quand ni surcharge ni prototype (instance sans lien)', () => {
    expect(resolveAgentCapabilities({ customizedFields: [], configuration_json: null }, null, curatedDescriptor())).toEqual([
      LLMCapability.Chat,
      LLMCapability.FunctionCalling,
      LLMCapability.FileUpload,
      LLMCapability.URLAnalysis,
      LLMCapability.OCR,
    ]);
  });

  it('descripteur inferred → profil conservateur (Chat seul)', () => {
    expect(resolveAgentCapabilities(undefined, undefined, inferredDescriptor())).toEqual([LLMCapability.Chat]);
  });

  it('ni surcharge, ni prototype, ni descripteur → défaut [Chat]', () => {
    expect(resolveAgentCapabilities(null, null, null)).toEqual([LLMCapability.Chat]);
    expect(resolveAgentCapabilities(undefined, undefined, undefined)).toEqual([LLMCapability.Chat]);
  });

  it('valeurs non tableau tolérées (rétrocompat) : customizedFields non tableau ignoré', () => {
    const instance = { customizedFields: 'capabilities', configuration_json: { capabilities: [LLMCapability.Chat] } };
    const prototype = { capabilities: [LLMCapability.Chat, LLMCapability.Embedding] };

    expect(resolveAgentCapabilities(instance, prototype, null)).toEqual([LLMCapability.Chat, LLMCapability.Embedding]);
  });

  it('prototype.capabilities non tableau → ignoré, retombe sur le descripteur', () => {
    const instance = { customizedFields: ['model'], configuration_json: { capabilities: [LLMCapability.Chat] } };

    expect(resolveAgentCapabilities(instance, { capabilities: 'Chat' }, curatedDescriptor())).toEqual(
      resolveAgentCapabilities(null, null, curatedDescriptor()),
    );
  });
});
