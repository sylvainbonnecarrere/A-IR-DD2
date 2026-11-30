/**
 * @file perplexity.adapter.ts
 * @description Adapter Perplexity du proxy LLM unifié (J8-SEC / US-SEC-04) via
 * `OpenAICompatibleAdapter` paramètreé. LIFT & SHIFT fidèle de
 * `services/perplexityService.ts` (front) : `POST https://api.perplexity.ai/chat/completions`,
 * Bearer, body/parsing SSE standard. Quirk : Perplexity n'a pas de mode JSON
 * natif — le front wrappe l'instruction de format dans le system prompt pour
 * TOUT format (json compris), sans `response_format` (`jsonMode: 'system_prompt'`).
 *
 * RÉGLE ZERO-SECRET : la clé ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée/loggée.
 */
import { createOpenAICompatibleAdapter, type OpenAICompatibleAdapter } from './openaiCompatible.adapter';

export const PERPLEXITY_PROVIDER_ID = 'perplexity';
export const PERPLEXITY_BASE_URL = 'https://api.perplexity.ai';

export function createPerplexityProviderAdapter(): OpenAICompatibleAdapter {
  return createOpenAICompatibleAdapter({
    provider: PERPLEXITY_PROVIDER_ID,
    label: 'Perplexity',
    baseURL: PERPLEXITY_BASE_URL,
    capabilities: ['chat', 'stream', 'tools', 'web_search'],
    jsonMode: 'system_prompt',
  });
}
