/**
 * @file mistral.adapter.ts
 * @description Adapter Mistral du proxy LLM unifié (J8-SEC / US-SEC-04) via
 * `OpenAICompatibleAdapter` paramètreé. LIFT & SHIFT fidèle de
 * `services/mistralService.ts` (front) : `POST https://api.mistral.ai/v1/chat/completions`,
 * Bearer, retry 429 x5 (backoff 1500 ms), et le `formatMessages` spécifique Mistral
 * (tool_result natif uniquement s'il répond à un tool_call en attente, sinon
 * émulé en message user `[TOOL RESULT: ...]` ; les blocs UI `tool` sans tool_call
 * correspondant ne sont pas des messages natifs Mistral).
 *
 * Hors contrat unifié (figé, US-SEC-00) donc non représentable ici : le préambule
 * de fichier Mistral (`fileContent`) et le mode Codestral
 * (`useCodestralCompletion`) — à traiter côté front (US-SEC-05) ou J9-LLM.
 *
 * RÉGLE ZERO-SECRET : la clé ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée/loggée.
 */
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import {
  createOpenAICompatibleAdapter,
  defaultWrapInstruction,
  type OpenAICompatibleAdapter,
  type OpenAICompatibleMessage,
} from './openaiCompatible.adapter';

export const MISTRAL_PROVIDER_ID = 'mistral';
export const MISTRAL_BASE_URL = 'https://api.mistral.ai/v1';

/** Lift & shift du `formatMessages` Mistral (front) : pendingToolCallIds + tool_result émulé. */
export function mistralFormatMessages(req: UnifiedChatRequest): OpenAICompatibleMessage[] {
  const messages: OpenAICompatibleMessage[] = [];
  const pendingToolCallIds = new Set<string>();

  if (req.systemPrompt) messages.push({ role: 'system', content: req.systemPrompt });

  for (const msg of req.messages) {
    if (msg.role === 'user') {
      pendingToolCallIds.clear();
      messages.push({ role: 'user', content: msg.content || '' });
    } else if (msg.role === 'assistant' && (!msg.toolCalls || msg.toolCalls.length === 0)) {
      pendingToolCallIds.clear();
      messages.push({ role: 'assistant', content: msg.content });
    } else if (msg.role === 'assistant' && msg.toolCalls) {
      // content: null requis pour les tool_calls sur les API OpenAI-compatible (fix 422 du front).
      pendingToolCallIds.clear();
      messages.push({
        role: 'assistant',
        content: null,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
        })),
      });
      for (const toolCall of msg.toolCalls) {
        if (toolCall.id) pendingToolCallIds.add(toolCall.id);
      }
    } else if (msg.role === 'tool') {
      if (msg.toolCallId && pendingToolCallIds.has(msg.toolCallId)) {
        messages.push({ role: 'tool', tool_call_id: msg.toolCallId, name: msg.name, content: msg.content });
        pendingToolCallIds.delete(msg.toolCallId);
      } else {
        pendingToolCallIds.clear();
        const toolLabel = msg.name || msg.toolCallId || 'tool';
        messages.push({ role: 'user', content: `[TOOL RESULT: ${toolLabel}]\n${msg.content}` });
      }
    }
  }

  return messages;
}

export function createMistralProviderAdapter(): OpenAICompatibleAdapter {
  return createOpenAICompatibleAdapter({
    provider: MISTRAL_PROVIDER_ID,
    label: 'Mistral',
    baseURL: MISTRAL_BASE_URL,
    capabilities: ['chat', 'stream', 'tools'],
    retryOn429: { maxRetries: 5, initialDelayMs: 1500 },
    wrapInstruction: defaultWrapInstruction,
    formatMessages: mistralFormatMessages,
  });
}
