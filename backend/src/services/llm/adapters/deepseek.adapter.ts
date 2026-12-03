/**
 * @file deepseek.adapter.ts
 * @description Adapter DeepSeek du proxy LLM unifié (J8-SEC / US-SEC-04) via
 * `OpenAICompatibleAdapter` avec quirks DeepSeek — LIFT & SHIFT fidèle de
 * `services/deepSeekService.ts` (front, chemin streaming) :
 * - `POST https://api.deepseek.com/chat/completions`, Bearer + `User-Agent: A-IR-DD2/1.0` ;
 * - retry 429 x3 (backoff 1000 ms, comme le `fetchWithRetry` du front) ;
 * - body : `temperature: 0.1`, `max_tokens` 32000 pour les modèles reasoning
 *   (`reasoner`/`reasoning` dans le nom) sinon 4000, `tools`/`tool_choice` UNIQUEMENT
 *   pour les modèles non-reasoning (doc DeepSeek) ;
 * - parsing SSE standard `choices[0].delta` ; US-J9-07 (report J8-SEC §10) :
 *   le `reasoning_content` des modèles reasoning est mappé sur le canal
 *   `thinking` du contrat (jamais dans `delta`) via `deepseekParseChunk`.
 *
 * Le chemin streaming du front ne reçoit pas d'`options.reasoning` (le
 * dispatcher `llmService.generateContentStream` ne le passe pas) : le modèle
 * demandé est utilisé tel quel.
 *
 * RÉGLE ZERO-SECRET : la clé ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée/loggée.
 */
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import {
  applyDefaultOpenAIChunk,
  createOpenAICompatibleAdapter,
  defaultFormatMessages,
  defaultFormatTools,
  type OpenAICompatibleAdapter,
  type OpenAICompatibleChunkContext,
  type OpenAICompatibleMessage,
} from './openaiCompatible.adapter';

export const DEEPSEEK_PROVIDER_ID = 'deepseek';
export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';

/** Lift & shift de `isReasoningModel` (front). */
export const isReasoningModel = (model: string): boolean => model.includes('reasoner') || model.includes('reasoning');

/** Lift & shift du body streaming DeepSeek (front) + options outputConfig du contrat. */
export function deepseekBuildBody(req: UnifiedChatRequest, messages: OpenAICompatibleMessage[]): Record<string, unknown> {
  const reasoning = isReasoningModel(req.model);
  const body: Record<string, unknown> = {
    model: req.model,
    messages,
    stream: true,
    temperature: req.outputConfig?.temperature ?? 0.1,
    max_tokens: req.outputConfig?.maxTokens ?? (reasoning ? 32000 : 4000),
  };
  // Tools uniquement pour les modèles non-reasoning (doc DeepSeek, idem front)
  const tools = defaultFormatTools(req);
  if (tools && !reasoning) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  if (req.outputConfig?.format === 'json') {
    body.response_format = { type: 'json_object' };
  }
  if (req.outputConfig?.stopSequences && req.outputConfig.stopSequences.length > 0) {
    body.stop = req.outputConfig.stopSequences;
  }
  return body;
}

/**
 * US-J9-07 (report J8-SEC §10) : le `reasoning_content` des modèles reasoning
 * DeepSeek est mappé sur le canal `thinking` du contrat unifié (jamais dans
 * `delta`, qui ne porte que le texte de réponse).
 */
export function deepseekParseChunk(chunk: Record<string, unknown>, ctx: OpenAICompatibleChunkContext): void {
  applyDefaultOpenAIChunk(chunk, ctx);
  const choices = chunk.choices;
  const choice = Array.isArray(choices) && choices.length > 0 ? (choices[0] as Record<string, unknown>) : undefined;
  const delta = choice?.delta as Record<string, unknown> | undefined;
  if (delta && typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
    ctx.emit({ type: 'thinking', text: delta.reasoning_content });
  }
}

export function createDeepSeekProviderAdapter(): OpenAICompatibleAdapter {
  return createOpenAICompatibleAdapter({
    provider: DEEPSEEK_PROVIDER_ID,
    label: 'DeepSeek',
    baseURL: DEEPSEEK_BASE_URL,
    staticHeaders: { 'User-Agent': 'A-IR-DD2/1.0' },
    capabilities: ['chat', 'stream', 'tools', 'reasoning'],
    retryOn429: { maxRetries: 3, initialDelayMs: 1000 },
    formatMessages: defaultFormatMessages,
    buildBody: deepseekBuildBody,
    parseChunk: deepseekParseChunk,
  });
}
