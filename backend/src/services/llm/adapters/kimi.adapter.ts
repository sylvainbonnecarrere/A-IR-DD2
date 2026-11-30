/**
 * @file kimi.adapter.ts
 * @description Adapter Kimi (K2 / Moonshot) du proxy LLM unifié (J8-SEC /
 * US-SEC-04) via `OpenAICompatibleAdapter` paramètreé. LIFT & SHIFT fidèle de
 * `services/kimiService.ts` (front) : `POST https://kimi-k2.ai/api/v1/chat/completions`,
 * Bearer, body/parsing SSE standard, `response_format` json quand format=json.
 *
 * Note : la spec §8 listait `https://api.moonshot.ai/v1` pour Kimi ; le code
 * front appelle `https://kimi-k2.ai/api/v1` — lift & shift strict = on
 * reproduit le code (divergence documentée dans l'insight US-SEC-04).
 *
 * RÉGLE ZERO-SECRET : la clé ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée/loggée.
 */
import { createOpenAICompatibleAdapter, type OpenAICompatibleAdapter } from './openaiCompatible.adapter';

export const KIMI_PROVIDER_ID = 'kimi';
export const KIMI_BASE_URL = 'https://kimi-k2.ai/api/v1';

export function createKimiProviderAdapter(): OpenAICompatibleAdapter {
  return createOpenAICompatibleAdapter({
    provider: KIMI_PROVIDER_ID,
    label: 'Kimi',
    baseURL: KIMI_BASE_URL,
    capabilities: ['chat', 'stream', 'tools'],
  });
}
