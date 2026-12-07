/**
 * US-J9-15 — tests des helpers purs `utils/llm/capabilityConfig.ts`
 * (lecture rétrocompatible `configuration_json.capabilityConfig`, défauts descripteur,
 * fusion options, patch de persistance).
 */
import { LLMCapability } from '../../types';
import type { ModelCapabilities, ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import {
  buildCapabilityConfigPatch,
  capabilityFormDefaults,
  capabilityFormFields,
  pickKnownKeys,
  readCapabilityConfig,
  readCapabilityConfigMap,
  resolveCapabilityOptions,
} from '../../utils/llm/capabilityConfig';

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

const descriptor = (overrides: Partial<ModelDescriptor> = {}): ModelDescriptor => ({
  id: 'gemini-3-pro',
  providerId: 'google',
  displayName: 'Gemini 3 Pro',
  family: 'gemini',
  status: 'active',
  limits: { contextWindow: 1_000_000, maxOutputTokens: 8_000 },
  capabilities: baseCapabilities({ imageGeneration: true }),
  supportedParameters: [],
  provenance: 'curated',
  ...overrides,
});

describe('US-J9-15 capabilityConfig — lecture rétrocompatible', () => {
  it('retourne {} quand configuration_json est null/absent', () => {
    expect(readCapabilityConfig(null, LLMCapability.ImageGeneration)).toEqual({});
    expect(readCapabilityConfig({}, LLMCapability.ImageGeneration)).toEqual({});
    expect(readCapabilityConfig({ configuration_json: null }, LLMCapability.ImageGeneration)).toEqual({});
    expect(readCapabilityConfig({ configuration_json: {} }, LLMCapability.ImageGeneration)).toEqual({});
  });

  it('lit capabilityConfig[cap] et ignore les valeurs non-objet', () => {
    const instance = {
      configuration_json: {
        capabilityConfig: {
          [LLMCapability.ImageGeneration]: { aspectRatio: '16:9' },
          [LLMCapability.VideoGeneration]: 'pas-un-objet',
        },
      },
    };
    expect(readCapabilityConfig(instance, LLMCapability.ImageGeneration)).toEqual({ aspectRatio: '16:9' });
    expect(readCapabilityConfig(instance, LLMCapability.VideoGeneration)).toEqual({});
  });

  it('readCapabilityConfigMap filtre les clés hors enum LLMCapability', () => {
    const instance = {
      configuration_json: {
        capabilityConfig: {
          [LLMCapability.MapsGrounding]: { units: 'imperial' },
          'Chat bidon': { x: 1 },
        },
      },
    };
    expect(readCapabilityConfigMap(instance)).toEqual({ [LLMCapability.MapsGrounding]: { units: 'imperial' } });
    expect(readCapabilityConfigMap({ configuration_json: { capabilityConfig: [1, 2] } })).toEqual({});
  });
});

describe('US-J9-15 capabilityConfig — formulaires par modèle (descripteur)', () => {
  it('image Gemini : aspectRatio + imageSize (pas size/quality OpenAI)', () => {
    const fields = capabilityFormFields(descriptor({ family: 'gemini' }), LLMCapability.ImageGeneration);
    expect(fields.map((f) => f.name)).toEqual(['aspectRatio', 'imageSize']);
    expect(capabilityFormDefaults(descriptor({ family: 'gemini' }), LLMCapability.ImageGeneration)).toEqual({
      aspectRatio: '1:1',
      imageSize: '1K',
    });
  });

  it('image OpenAI (gpt/dall-e) : size + quality', () => {
    const fields = capabilityFormFields(descriptor({ family: 'gpt', id: 'gpt-image-1' }), LLMCapability.ImageGeneration);
    expect(fields.map((f) => f.name)).toEqual(['size', 'quality']);
    expect(capabilityFormDefaults(descriptor({ family: 'dall-e' }), LLMCapability.ImageModification)).toEqual({
      size: '1024x1024',
      quality: 'standard',
    });
  });

  it('image famille inconnue : aspectRatio générique', () => {
    const fields = capabilityFormFields(descriptor({ family: 'llama' }), LLMCapability.ImageGeneration);
    expect(fields.map((f) => f.name)).toEqual(['aspectRatio']);
  });

  it('vidéo / maps / web : champs et défauts attendus', () => {
    expect(capabilityFormDefaults(descriptor(), LLMCapability.VideoGeneration)).toEqual({
      resolution: '1080p',
      aspectRatio: '16:9',
    });
    expect(capabilityFormDefaults(descriptor(), LLMCapability.MapsGrounding)).toEqual({
      units: 'metric',
      defaultLatitude: '48.8566',
      defaultLongitude: '2.3522',
    });
    expect(capabilityFormDefaults(descriptor(), LLMCapability.WebSearchGrounding)).toEqual({
      maxResults: '5',
      language: 'auto',
    });
  });

  it('descripteur null : défauts génériques image, pas de crash', () => {
    expect(capabilityFormDefaults(null, LLMCapability.ImageGeneration)).toEqual({ aspectRatio: '1:1' });
    expect(capabilityFormDefaults(undefined, LLMCapability.Chat)).toEqual({});
  });
});

describe('US-J9-15 capabilityConfig — fusion + patch', () => {
  it('resolveCapabilityOptions : défauts descripteur surchargés par le stocké, clés inconnues filtrées', () => {
    const stored = { aspectRatio: '9:16', pirate: 'x' };
    expect(resolveCapabilityOptions(descriptor({ family: 'gemini' }), stored, LLMCapability.ImageGeneration)).toEqual({
      aspectRatio: '9:16',
      imageSize: '1K',
    });
  });

  it('resolveCapabilityOptions sans stocké = défauts', () => {
    expect(resolveCapabilityOptions(descriptor(), null, LLMCapability.VideoGeneration)).toEqual({
      resolution: '1080p',
      aspectRatio: '16:9',
    });
  });

  it('pickKnownKeys : filtre sur les clés autorisées', () => {
    expect(pickKnownKeys({ web_engine: 'bing.com', hacker: true }, ['web_engine', 'max_uses'])).toEqual({
      web_engine: 'bing.com',
    });
    expect(pickKnownKeys(null, ['web_engine'])).toEqual({});
  });

  it('buildCapabilityConfigPatch : merge la map courante et écrase la capability visée', () => {
    const instance = {
      configuration_json: {
        capabilityConfig: { [LLMCapability.MapsGrounding]: { units: 'imperial' } },
      },
    };
    const patch = buildCapabilityConfigPatch(instance, LLMCapability.VideoGeneration, { resolution: '1080p' });
    expect(patch).toEqual({
      capabilityConfig: {
        [LLMCapability.MapsGrounding]: { units: 'imperial' },
        [LLMCapability.VideoGeneration]: { resolution: '1080p' },
      },
    });
    expect(buildCapabilityConfigPatch(null, LLMCapability.Chat, { a: 1 })).toEqual({
      capabilityConfig: { [LLMCapability.Chat]: { a: 1 } },
    });
  });
});
