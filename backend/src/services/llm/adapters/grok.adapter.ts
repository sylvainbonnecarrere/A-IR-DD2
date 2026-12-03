/**
 * @file grok.adapter.ts
 * @description Adapter Grok (xAI) du proxy LLM unifié (J8-SEC / US-SEC-04) via
 * `OpenAICompatibleAdapter` paramètreé par baseURL. LIFT & SHIFT fidèle de
 * `services/grokService.ts` (front) : `POST https://api.x.ai/v1/chat/completions`,
 * Bearer, body standard (`stream`, `tools`/`tool_choice: 'auto'`,
 * `response_format` json, wrap par format dans le system), parsing SSE standard
 * `choices[0].delta`. Pas de retry 429 côté front pour Grok.
 *
 * RÉGLE ZERO-SECRET : la clé ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée/loggée.
 */
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import {
  createOpenAICompatibleAdapter,
  defaultBuildBody,
  type OpenAICompatibleAdapter,
  type OpenAICompatibleMessage,
} from './openaiCompatible.adapter';

export const GROK_PROVIDER_ID = 'grok';
export const GROK_BASE_URL = 'https://api.x.ai/v1';

/**
 * US-J9-06 : body Grok avec `reasoning_effort` natif des modèles grok-4
 * ('none' = aucun champ émis, défaut inchangé pour les autres modèles).
 */
export function grokBuildBody(req: UnifiedChatRequest, messages: OpenAICompatibleMessage[]): Record<string, unknown> {
  const body = defaultBuildBody(req, messages, 'response_format');
  if (req.model.startsWith('grok-4') && req.outputConfig?.reasoningEffort && req.outputConfig.reasoningEffort !== 'none') {
    body.reasoning_effort = req.outputConfig.reasoningEffort;
  }
  return body;
}

export function createGrokProviderAdapter(): OpenAICompatibleAdapter {
  return createOpenAICompatibleAdapter({
    provider: GROK_PROVIDER_ID,
    label: 'xAI Grok',
    baseURL: GROK_BASE_URL,
    capabilities: ['chat', 'stream', 'tools', 'vision', 'reasoning'],
    buildBody: grokBuildBody,
  });
}
