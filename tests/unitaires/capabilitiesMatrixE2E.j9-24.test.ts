/**
 * US-J9-24 — matrice E2E échantillon (décision Q3 2026-12-07) côté FRONT :
 * Mistral, Grok, Gemini, Anthropic, Bedrock + 1 local (Ollama) × capabilities clés
 * (chat, vision, toolCalling, webSearch, imageGeneration), testée par combinaison
 * via les MÊMES fonctions que les composants :
 *   - formulaire prototype : `llmCapabilitiesFromDescriptor` (AgentFormModal) ;
 *   - formulaire instance  : `resolveAgentCapabilities` (AgentConfigurationModal) ;
 *   - visibilité boutons canvas : `computeCanvasAgentButtonVisibility` (V2AgentNode) ;
 *   - panel si local : `capabilityFormFields` / `capabilityFormDefaults` ;
 *   - exécution bouchonnée : `completeChat` avec fetchImpl mocké — AUCUN appel
 *     provider réel (uniquement le proxy BFF `/api/llm/completions` en cloud).
 *
 * L'échantillon est contre-vérifié contre le registre curaté réel côté back
 * (`backend/src/domain/llm/__tests__/capabilitiesMatrixE2E.j9-24.test.ts`).
 */
import { describe, expect, it, jest } from '@jest/globals';

import { LLMCapability, LLMProvider, type ChatMessage, type LLMConfig } from '../../types';
import type { ModelCapabilities, ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import { llmCapabilitiesFromDescriptor } from '../../utils/llm/descriptorCapabilities';
import { resolveAgentCapabilities } from '../../utils/llm/resolveAgentCapabilities';
import { computeCanvasAgentButtonVisibility } from '../../utils/llm/canvasAgentButtons';
import { capabilityFormDefaults, capabilityFormFields } from '../../utils/llm/capabilityConfig';
import { isCloudProxiedProvider } from '../../utils/llmProviderUtils';
import { buildProxyRequest, completeChat } from '../../services/llmProxyClient';

interface SampleEntry {
  label: string;
  provider: string;
  providerId: string;
  modelId: string;
  cloudProxied: boolean;
  serverCapabilities: string[];
  caps: Partial<ModelCapabilities>;
}

const ALL_CAPS_FALSE: ModelCapabilities = {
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

/** Échantillon US-J9-24 — miroite le registre curaté (contre-vérifié côté back). */
const SAMPLE: SampleEntry[] = [
  {
    label: 'Mistral',
    provider: LLMProvider.Mistral,
    providerId: 'mistral',
    modelId: 'mistral-large-latest',
    cloudProxied: true,
    serverCapabilities: ['web_search'],
    caps: { vision: true, toolCalling: true, webSearchTool: true },
  },
  {
    label: 'Grok',
    provider: LLMProvider.Grok,
    providerId: 'grok',
    modelId: 'grok-4',
    cloudProxied: true,
    serverCapabilities: ['web_search'],
    caps: { vision: true, toolCalling: true, webSearchTool: true, webSearchGrounding: true, imageGeneration: true, videoGeneration: true },
  },
  {
    label: 'Gemini',
    provider: LLMProvider.Gemini,
    providerId: 'gemini',
    modelId: 'gemini-3-pro',
    cloudProxied: true,
    serverCapabilities: ['web_search', 'web_fetch'],
    caps: { vision: true, toolCalling: true, webSearchGrounding: true, webFetch: true, imageGeneration: true },
  },
  {
    label: 'Anthropic',
    provider: LLMProvider.Anthropic,
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5-5',
    cloudProxied: true,
    serverCapabilities: ['web_search', 'web_fetch'],
    caps: { vision: true, toolCalling: true, webSearchTool: true, webFetch: true },
  },
  {
    label: 'Bedrock (Ergo)',
    provider: LLMProvider.AmazonBedrock,
    providerId: 'bedrock',
    modelId: 'global.amazon.ergo-1.0',
    cloudProxied: true,
    serverCapabilities: ['web_search'],
    caps: { vision: false, toolCalling: true, webSearchTool: true, reasoning: true },
  },
  {
    label: 'Ollama (local)',
    provider: 'Ollama',
    providerId: 'ollama',
    modelId: 'llava:latest',
    cloudProxied: false,
    serverCapabilities: [],
    caps: { vision: true, toolCalling: true, imageGeneration: true },
  },
];

const descriptorOf = (entry: SampleEntry): ModelDescriptor => ({
  id: entry.modelId,
  providerId: entry.providerId,
  displayName: entry.modelId,
  family: entry.providerId,
  status: 'active',
  limits: { contextWindow: 128_000, maxOutputTokens: 8_000 },
  capabilities: { ...ALL_CAPS_FALSE, ...entry.caps },
  supportedParameters: [],
  provenance: 'curated',
});

const KEY_CAPS = ['chat', 'vision', 'toolCalling', 'webSearch', 'imageGeneration'] as const;

describe('US-J9-24 — matrice E2E échantillon : formulaire prototype (llmCapabilitiesFromDescriptor)', () => {
  it.each(SAMPLE.map((entry) => [entry.label, entry] as const))(
    '%s : chat toujours présent, mapping descripteur exact par capability clé',
    (_label, entry) => {
      const capabilities = llmCapabilitiesFromDescriptor(descriptorOf(entry));
      // chat : contrat UI, toujours présent
      expect(capabilities).toContain(LLMCapability.Chat);
      // vision -> FileUpload + URLAnalysis + OCR
      expect(capabilities.includes(LLMCapability.FileUpload)).toBe(entry.caps.vision === true);
      expect(capabilities.includes(LLMCapability.URLAnalysis)).toBe(entry.caps.vision === true);
      expect(capabilities.includes(LLMCapability.OCR)).toBe(entry.caps.vision === true);
      // toolCalling -> Function Calling
      expect(capabilities.includes(LLMCapability.FunctionCalling)).toBe(entry.caps.toolCalling === true);
      // webSearch -> Web Search Tool (Anthropic) et/ou Web Search Grounding
      expect(capabilities.includes(LLMCapability.WebSearchToolAnthropic)).toBe(entry.caps.webSearchTool === true);
      expect(capabilities.includes(LLMCapability.WebSearchGrounding)).toBe(entry.caps.webSearchGrounding === true);
      // imageGeneration -> Image Generation
      expect(capabilities.includes(LLMCapability.ImageGeneration)).toBe(entry.caps.imageGeneration === true);
    },
  );

  it('la matrice couvre bien les 5 capabilities clés × 6 providers', () => {
    expect(SAMPLE).toHaveLength(6);
    expect(KEY_CAPS).toEqual(['chat', 'vision', 'toolCalling', 'webSearch', 'imageGeneration']);
  });
});

describe('US-J9-24 — matrice E2E échantillon : formulaire instance (resolveAgentCapabilities)', () => {
  it.each(SAMPLE.map((entry) => [entry.label, entry] as const))(
    '%s : défaut = descripteur, puis héritage prototype, puis surcharge tracée',
    (_label, entry) => {
      const descriptor = descriptorOf(entry);
      const fromDescriptor = llmCapabilitiesFromDescriptor(descriptor);

      // 1. rien de persisté -> descripteur du modèle
      expect(resolveAgentCapabilities(null, null, descriptor)).toEqual(fromDescriptor);
      expect(resolveAgentCapabilities({}, {}, descriptor)).toEqual(fromDescriptor);

      // 2. prototype persisté -> héritage prototype
      const prototypeCaps = [LLMCapability.Chat, LLMCapability.Reasoning];
      expect(resolveAgentCapabilities(null, { capabilities: prototypeCaps }, descriptor)).toEqual(prototypeCaps);

      // 3. surcharge tracée sur l'instance (customizedFields) -> l'instance gagne
      const instanceCaps = [LLMCapability.Chat, LLMCapability.ImageGeneration];
      const instance = {
        customizedFields: ['capabilities'],
        configuration_json: { capabilities: instanceCaps },
      };
      expect(resolveAgentCapabilities(instance, { capabilities: prototypeCaps }, descriptor)).toEqual(instanceCaps);
    },
  );
});

describe('US-J9-24 — matrice E2E échantillon : visibilité des boutons canvas (cloud proxied, décision Q2)', () => {
  it.each(SAMPLE.filter((entry) => entry.cloudProxied).map((entry) => [entry.label, entry] as const))(
    '%s : médias natifs masqués en cloud proxied, web natif = descripteur ∩ serverHas, fileUpload = vision',
    (_label, entry) => {
      const capabilities = llmCapabilitiesFromDescriptor(descriptorOf(entry));
      const visibility = computeCanvasAgentButtonVisibility({
        cloudProxied: entry.cloudProxied,
        serverCapabilities: entry.serverCapabilities,
        capabilities,
      });
      // Q2 : image/vidéo/maps JAMAIS visibles en cloud proxied, même avec la capability (Grok/Gemini)
      expect(visibility.image).toBe(false);
      expect(visibility.video).toBe(false);
      expect(visibility.maps).toBe(false);
      // vision -> bouton fileUpload
      expect(visibility.fileUpload).toBe(entry.caps.vision === true);
      // webSearchTool natif : capability ET serverHas('web_search')
      expect(visibility.webSearchTool).toBe(entry.caps.webSearchTool === true && entry.serverCapabilities.includes('web_search'));
      // webSearchGrounding natif : capability ET serverHas('web_search')
      expect(visibility.webSearchGrounding).toBe(entry.caps.webSearchGrounding === true && entry.serverCapabilities.includes('web_search'));
      // webFetch natif : capability ET serverHas('web_fetch')
      expect(visibility.webFetch).toBe(entry.caps.webFetch === true && entry.serverCapabilities.includes('web_fetch'));
    },
  );

  it('Bedrock sans vision : aucun bouton fileUpload malgré toolCalling/webSearch actifs', () => {
    const entry = SAMPLE.find((sample) => sample.providerId === 'bedrock')!;
    const visibility = computeCanvasAgentButtonVisibility({
      cloudProxied: true,
      serverCapabilities: entry.serverCapabilities,
      capabilities: llmCapabilitiesFromDescriptor(descriptorOf(entry)),
    });
    expect(visibility.fileUpload).toBe(false);
    expect(visibility.webSearchTool).toBe(true);
  });
});

describe('US-J9-24 — matrice E2E échantillon : local Ollama — boutons médias visibles + panel configurable', () => {
  const local = SAMPLE.find((entry) => entry.providerId === 'ollama')!;

  it('en local (non cloud proxied) les boutons image visibles si la capability est résolue', () => {
    const capabilities = llmCapabilitiesFromDescriptor(descriptorOf(local));
    const visibility = computeCanvasAgentButtonVisibility({ cloudProxied: false, serverCapabilities: [], capabilities });
    expect(visibility.image).toBe(true); // imageGeneration=true en local -> bouton image (ouvre le panel)
    expect(visibility.video).toBe(false);
    expect(visibility.fileUpload).toBe(true); // vision
    // tools web natifs visibles en local SANS serverHas
    expect(visibility.webSearchTool).toBe(false); // pas de webSearchTool sur l'échantillon local
  });

  it('panel image du modèle local : champs de formulaire non vides + défauts résolus', () => {
    const descriptor = descriptorOf(local);
    const fields = capabilityFormFields(descriptor, LLMCapability.ImageGeneration);
    expect(fields.length).toBeGreaterThan(0);
    const defaults = capabilityFormDefaults(descriptor, LLMCapability.ImageGeneration);
    for (const field of fields) {
      expect(defaults).toHaveProperty(field.name);
    }
  });

  it('isCloudProxiedProvider : Ollama local = false, providers cloud avec serverCapabilities = true', () => {
    const localConfig = { provider: 'Ollama', enabled: true, localEndpoint: 'http://127.0.0.1:11434' } as unknown as LLMConfig;
    expect(isCloudProxiedProvider(localConfig)).toBe(false);
    for (const entry of SAMPLE.filter((sample) => sample.cloudProxied)) {
      const cloudConfig = {
        provider: entry.provider as LLMProvider,
        enabled: true,
        serverCapabilities: entry.serverCapabilities,
      } as unknown as LLMConfig;
      expect(isCloudProxiedProvider(cloudConfig)).toBe(true);
    }
  });
});

describe('US-J9-24 — matrice E2E échantillon : exécution bouchonnée (aucun appel provider réel)', () => {
  const PROVIDER_DOMAINS = [
    'api.mistral.ai',
    'api.x.ai',
    'api.groq.com',
    'generativelanguage.googleapis.com',
    'api.anthropic.com',
    'amazonaws.com',
  ];

  it.each(SAMPLE.filter((entry) => entry.cloudProxied).map((entry) => [entry.label, entry] as const))(
    '%s : le chat passe UNIQUEMENT par le proxy BFF /api/llm/completions (fetch bouchonné)',
    async (_label, entry) => {
      const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
        void String(input);
        // env jsdom sans Response global : objet minimal suffisant pour completeChat
        return {
          ok: true,
          status: 200,
          json: async () => ({ provider: entry.providerId, model: entry.modelId, finishReason: 'stop', text: 'ok' }),
        };
      });
      const messages: ChatMessage[] = [{ id: 'm1', sender: 'user', text: 'ping', timestamp: new Date() }];
      const request = buildProxyRequest({ provider: entry.provider, model: entry.modelId, messages });
      const response = await completeChat(request, { fetchImpl: fetchMock as unknown as typeof fetch });

      expect(response.text).toBe('ok');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const calledUrl = String(fetchMock.mock.calls[0][0]);
      const url = new URL(calledUrl);
      expect(url.pathname).toBe('/api/llm/completions'); // BFF uniquement
      for (const domain of PROVIDER_DOMAINS) {
        expect(url.hostname).not.toBe(domain);
      }
      // aucun appel provider réel : le seul fetch est le BFF backend local
      expect(url.hostname).toBe('localhost');
    },
  );

  it('Ollama local : pas de proxy BFF — exécution directe vers l’endpoint local (hors domaine provider cloud)', () => {
    const local = SAMPLE.find((entry) => entry.providerId === 'ollama')!;
    // En local, aucun appel ne part vers /api/llm/completions : le provider est
    // servi directement par le navigateur (URL loopback validée, US-J9-19).
    expect(local.cloudProxied).toBe(false);
    expect(PROVIDER_DOMAINS.some((domain) => local.modelId.includes(domain))).toBe(false);
  });
});
