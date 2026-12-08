// services/llmService.ts
// Dispatcher LLM (J8-SEC / US-SEC-05, zero-secret browser) :
// - providers CLOUD → thin mapper vers `services/llmProxyClient.ts`
//   (`POST /api/llm/completions`, SSE) : aucune clé API côté client, seul le JWT
//   de session est envoyé. Le paramètre `apiKey` est conservé pour compatibilité
//   de signature mais IGNORÉ pour les cloud (jamais lu, jamais transmis) ;
// - provider LOCAL (LMStudio) → appel direct navigateur inchangé (US-SEC-06),
//   sans clé, via `lmStudioService` ;
// - Arc-LLM (mock) → `arcLLMService`, sans clé.

import { LLMProvider, Tool, ChatMessage, OutputConfig } from '../types';
import * as lmStudioService from './lmStudioService';
import * as arcLLMService from './arcLLMService';
import {
  buildProxyRequest,
  completeChat,
  streamChat,
  LlmProxyClientError,
  type ProxyStreamHandle,
  type NormalizationAdjustment,
} from './llmProxyClient';
import type { VideoGenerationOptions, VideoGenerationStatus, MapsGroundingResponse, WebSearchGroundingResponse, ToolCall } from '../types';

/** Forme des chunks émis par les streams des providers (consommés via chunk.response / chunk.error). */
export interface LLMStreamChunk {
  response?: {
    text?: string;
    toolCalls?: ToolCall[];
    thinking?: string;
    /** US-J9-08 : thinking signé (US-J9-03) — la signature n'est jamais réémise dans `text`. */
    thinkingSignature?: string;
  };
  error?: string;
  /** US-J9-04 : ajustements de normalisation appliqués côté serveur (remontés, jamais silencieux). */
  normalizationAdjustments?: {
    model: string;
    adjustments: NormalizationAdjustment[];
  };
}

const isCloudProvider = (provider: LLMProvider): boolean => provider !== LLMProvider.LMStudio && provider !== LLMProvider.ArcLLM;

/**
 * Mappe le flux unifié du proxy vers le contrat de chunks existant (`LLMStreamChunk`).
 * - `delta` → texte ; `thinking` → ignoré par défaut (affichage étendu en J9-LLM) ;
 * - `tool_call_*` → `ToolCall[]` (arguments sérialisés en string JSON, comme avant) ;
 * - `error` → `chunk.error` puis fin ; `done`/fin de stream → fin propre (Qwen : pas de `[DONE]`).
 */
async function* proxyStreamToLlmChunks(handle: ProxyStreamHandle): AsyncIterable<LLMStreamChunk> {
  const pending = new Map<string, { id: string; name: string; argsDelta: string }>();
  const toolCalls: ToolCall[] = [];

  const flushToolCall = (entry: { id: string; name: string; argsDelta: string }, finalArgs?: Record<string, unknown>) => {
    const argsString = finalArgs ? JSON.stringify(finalArgs) : entry.argsDelta;
    toolCalls.push({ id: entry.id, name: entry.name, arguments: argsString });
  };

  try {
    for await (const chunk of handle.stream) {
      switch (chunk.type) {
        case 'delta':
          if (chunk.text) yield { response: { text: chunk.text } };
          break;
        case 'thinking':
          // handler par défaut = ignorer (J9-LLM)
          break;
        case 'thinking_signed':
          // US-J9-08 : l'UI affiche le thinking signé (chunk US-J9-03) — signature conservée à part.
          if (chunk.text) yield { response: { thinking: chunk.text, thinkingSignature: chunk.signature } };
          break;
        case 'content_part':
          // US-J9-08 : contentParts rendus en flux ; seule la part texte alimente le texte courant.
          if (chunk.part.type === 'text' && chunk.part.text) yield { response: { text: chunk.part.text } };
          break;
        case 'tool_call_start':
          pending.set(chunk.id, { id: chunk.id, name: chunk.name, argsDelta: '' });
          break;
        case 'tool_call_delta': {
          const entry = pending.get(chunk.id);
          if (entry) entry.argsDelta += chunk.argumentsDelta;
          break;
        }
        case 'tool_call_end': {
          const entry = pending.get(chunk.id) ?? { id: chunk.id, name: '', argsDelta: '' };
          pending.delete(chunk.id);
          flushToolCall(entry, chunk.arguments);
          yield { response: { toolCalls: [...toolCalls] } };
          break;
        }
        case 'usage':
          break;
        case 'normalization_adjustments':
          // US-J9-04 : remonté tel quel pour affichage (toast « ajusté pour le modèle X »).
          yield { normalizationAdjustments: { model: chunk.model, adjustments: chunk.adjustments } };
          break;
        case 'error':
          yield { error: `[${chunk.code}] ${chunk.message}` };
          return;
        case 'done':
          break;
      }
      if (chunk.type === 'done') break;
    }
  } catch (error) {
    if (error instanceof LlmProxyClientError && error.code === 'STREAM_ABORTED') return;
    throw error;
  }

  // Fin de stream sans `tool_call_end` (providers incrémentaux) : flush des tool calls en attente
  for (const entry of pending.values()) {
    flushToolCall(entry);
  }
  if (toolCalls.length > 0) {
    yield { response: { toolCalls: [...toolCalls] } };
  }
}

const toProxyErrorMessage = (error: unknown): string => {
  if (error instanceof LlmProxyClientError) {
    return `[${error.code}] ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
};

/**
 * Stream de complétion chat.
 * - cloud → proxy SSE (aucune clé envoyée) ;
 * - LMStudio → direct navigateur (endpoint local, sans clé) ;
 * - ArcLLM → non supporté (voir generateVideo / generateContentWithMaps / generateContentWithWebSearch).
 */
export const generateContentStream = async function* (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré pour les cloud (zero-secret) ; inutilisé pour les locaux (pas de clé)
  model: string,
  systemInstruction?: string,
  history?: ChatMessage[],
  tools?: Tool[],
  outputConfig?: OutputConfig,
  endpoint?: string, // For LMStudio local endpoint
  nativeToolsConfig?: { webFetch?: boolean; webSearch?: boolean }, // For Anthropic native tools
  authToken?: string,
  signal?: AbortSignal,
  agentInstanceId?: string, // US-J9-25 : plafonds par instance (US-J9-16) — transmis au proxy uniquement si ObjectId valide
): AsyncIterable<LLMStreamChunk> {
  if (provider === LLMProvider.ArcLLM) {
    throw new Error(
      'ArcLLM does not support generateContentStream. Use generateVideo, generateContentWithMaps, or generateContentWithWebSearch.',
    );
  }

  if (provider === LLMProvider.LMStudio) {
    // Local inchangé (US-SEC-06) : direct navigateur, sans clé
    yield* lmStudioService.generateContentStream(
      endpoint || 'http://localhost:3928',
      model,
      systemInstruction,
      history,
      tools,
      outputConfig,
      '',
      authToken,
    );
    return;
  }

  // US-J9-25 (audit externe J10 2026-12-08) : le chat canvas transmet l'id de l'instance
  // d'agent afin que le proxy applique les plafonds US-J9-16 (`maxCostUsd`/`maxTokens`).
  // Uniquement si ObjectId Mongo valide (24 hex) — sinon le proxy dégraderait en fail-open.
  const safeAgentInstanceId = agentInstanceId && /^[0-9a-f]{24}$/i.test(agentInstanceId) ? agentInstanceId : undefined;

  const request = buildProxyRequest({
    provider,
    model,
    systemPrompt: systemInstruction,
    messages: history ?? [],
    tools,
    outputConfig,
    nativeToolsConfig: provider === LLMProvider.Anthropic ? nativeToolsConfig : undefined,
    stream: true,
    agentInstanceId: safeAgentInstanceId,
  });

  const handle = await streamChat(request, { signal });
  yield* proxyStreamToLlmChunks(handle);
};

export const generateContent = (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré pour les cloud (zero-secret)
  model: string,
  systemInstruction?: string,
  history?: ChatMessage[],
  tools?: Tool[],
  outputConfig?: OutputConfig,
  endpoint?: string, // For LMStudio local endpoint
  authToken?: string,
): Promise<{ text: string }> => {
  if (provider === LLMProvider.ArcLLM) {
    throw new Error(
      'ArcLLM does not support generateContent. Use generateVideo, generateContentWithMaps, or generateContentWithWebSearch.',
    );
  }

  if (provider === LLMProvider.LMStudio) {
    return lmStudioService.generateContent(
      endpoint || 'http://localhost:3928',
      model,
      systemInstruction,
      history,
      tools,
      outputConfig,
      '',
      authToken,
    );
  }

  const request = buildProxyRequest({
    provider,
    model,
    systemPrompt: systemInstruction,
    messages: history ?? [],
    tools,
    outputConfig,
    stream: false,
  });

  return completeChat(request).then((response) => ({ text: response.text }));
};

/**
 * Recherche web (grounding) : via le proxy pour les cloud (contrat text-only :
 * pas de canal citations → `citations: []`, grounding natif en J9-LLM).
 */
export const generateContentWithSearch = async (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré pour les cloud
  model: string,
  prompt: string,
  systemInstruction?: string,
): Promise<{ text: string; citations: { title: string; uri: string }[] }> => {
  if (provider === LLMProvider.ArcLLM) {
    throw new Error('ArcLLM does not support generateContentWithSearch. Use generateContentWithWebSearch instead.');
  }

  if (!isCloudProvider(provider)) {
    return { text: `Error: ${provider} does not support Web Search.`, citations: [] };
  }

  const request = buildProxyRequest({
    provider,
    model,
    systemPrompt: systemInstruction,
    messages: [{ id: `search-${Date.now()}`, sender: 'user', text: prompt, timestamp: new Date() }],
    stream: false,
  });

  try {
    const response = await completeChat(request);
    return { text: response.text, citations: [] };
  } catch (error) {
    return { text: `Error: ${toProxyErrorMessage(error)}`, citations: [] };
  }
};

/**
 * Génération d'image : NON représentable dans le contrat du proxy (multimodal →
 * J9-LLM). Les cloud passent par le proxy text-only → erreur claire ; LMStudio
 * (local) et Arc-LLM (mock) conservent leur chemin.
 */
export const generateImage = (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré pour les cloud
  _prompt: string,
  _model?: string,
): Promise<{ image: string; error?: undefined } | { error: string; image?: undefined }> => {
  if (isCloudProvider(provider)) {
    return Promise.resolve({
      error: `Génération d'image non disponible via le proxy LLM pour ${provider} (multimodal reporté en J9-LLM).`,
    });
  }
  return Promise.resolve({ error: `Image generation is not supported by ${provider}.` });
};

// ===========================
// ARC-LLM SPECIFIC FUNCTIONS (mock, sans clé)
// ===========================

export const generateVideo = (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré (mock Arc-LLM sans clé ; cloud non supporté)
  options: VideoGenerationOptions,
  _model?: string, // inutilisé : le mock Arc-LLM ne prend pas de modèle ; cloud non supporté via proxy
): Promise<VideoGenerationStatus> => {
  if (provider === LLMProvider.ArcLLM) {
    return arcLLMService.generateVideo('', options);
  }
  if (isCloudProvider(provider)) {
    return Promise.resolve({
      operationId: '',
      status: 'FAILED',
      error: `Génération vidéo non disponible via le proxy LLM pour ${provider} (reporté en J9-LLM).`,
    });
  }
  return Promise.resolve({
    operationId: '',
    status: 'FAILED',
    error: `Video generation is not supported by ${provider}.`,
  });
};

export const pollVideoOperation = (provider: LLMProvider, _apiKey: string, operationId: string): Promise<VideoGenerationStatus> => {
  if (provider === LLMProvider.ArcLLM) {
    return arcLLMService.pollVideoStatus('', operationId);
  }
  if (isCloudProvider(provider)) {
    return Promise.resolve({
      operationId,
      status: 'FAILED',
      error: `Video polling not available via the proxy LLM for ${provider}.`,
    });
  }
  return Promise.resolve({
    operationId,
    status: 'FAILED',
    error: `Video polling not supported by ${provider}.`,
  });
};

/**
 * Maps Grounding : cloud → complétion texte via le proxy (pas de canal mapSources
 * dans le contrat → `mapSources: []`, grounding natif J9-LLM) ; Arc-LLM mock inchangé.
 */
export const generateContentWithMaps = async (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré pour les cloud
  model: string,
  prompt: string,
  systemInstruction?: string,
  userLocation?: { lat: number; lng: number },
): Promise<MapsGroundingResponse> => {
  if (provider === LLMProvider.ArcLLM) {
    return arcLLMService.generateContentWithMaps('', model, prompt, systemInstruction, userLocation);
  }

  if (isCloudProvider(provider)) {
    const request = buildProxyRequest({
      provider,
      model,
      systemPrompt: systemInstruction,
      messages: [{ id: `maps-${Date.now()}`, sender: 'user', text: prompt, timestamp: new Date() }],
      stream: false,
    });
    try {
      const response = await completeChat(request);
      return { text: response.text, mapSources: [] };
    } catch (error) {
      return { text: `Error: ${toProxyErrorMessage(error)}`, mapSources: [] };
    }
  }

  return Promise.resolve({
    text: `Error: Maps Grounding not supported by ${provider}`,
    mapSources: [],
  });
};

/**
 * Web Search Grounding : cloud → complétion texte via le proxy (`webSources: []`,
 * pas de canal sources dans le contrat → J9-LLM) ; Arc-LLM mock inchangé.
 */
export const generateContentWithWebSearchGrounding = async (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré pour les cloud
  model: string,
  prompt: string,
  systemInstruction?: string,
): Promise<WebSearchGroundingResponse> => {
  if (provider === LLMProvider.ArcLLM) {
    return arcLLMService.generateContentWithWebSearch('', model, prompt, systemInstruction);
  }

  if (isCloudProvider(provider)) {
    const request = buildProxyRequest({
      provider,
      model,
      systemPrompt: systemInstruction,
      messages: [{ id: `websearch-${Date.now()}`, sender: 'user', text: prompt, timestamp: new Date() }],
      stream: false,
    });
    try {
      const response = await completeChat(request);
      return { text: response.text, webSources: [] };
    } catch (error) {
      return { text: `Error: ${toProxyErrorMessage(error)}`, webSources: [] };
    }
  }

  return Promise.resolve({
    text: `Error: Web Search Grounding not supported by ${provider}`,
    webSources: [],
  });
};

export const getUserLocation = (): Promise<{ lat: number; lng: number }> => {
  return arcLLMService.getUserLocation();
};

export const editImage = (
  provider: LLMProvider,
  _apiKey: string, // J8-SEC : ignoré pour les cloud
  _prompt: string,
  _image: { mimeType: string; data: string },
): Promise<{ image?: string; text?: string; error?: string }> => {
  if (isCloudProvider(provider)) {
    return Promise.resolve({
      error: `Modification d'image non disponible via le proxy LLM pour ${provider} (multimodal reporté en J9-LLM).`,
    });
  }
  return Promise.resolve({ error: `Image modification is not supported by ${provider}.` });
};
