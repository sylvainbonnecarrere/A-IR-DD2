/**
 * @file qwen.adapter.ts
 * @description Adapter Qwen (Alibaba/DashScope) du proxy LLM unifié (J8-SEC /
 * US-SEC-04) via `OpenAICompatibleAdapter` avec quirks de transport propres à
 * DashScope (wrapper testé, on ne force pas le format OpenAI) — LIFT & SHIFT
 * fidèle de `services/qwenService.ts` (front) :
 * - endpoint natif `POST https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation`
 *   (et PAS le mode `compatible-mode` de la spec §8 : le front utilise l'endpoint natif) ;
 * - header `X-DashScope-SSE: enable` en streaming, Bearer ;
 * - body enveloppe `{ model, input: { messages }, parameters: { stream: true, result_format: 'message', tools?, tool_choice } }` ;
 * - parsing `chunk.output.choices[0].message` (content / tool_calls complets),
 *   lignes `data:{...}` (sans espace), pas de `data: [DONE]` (fin au end du stream),
 *   usage `input_tokens`/`output_tokens`.
 *
 * Note : la spec §8 listait `https://dashscope.aliyuncs.com/compatible-mode/v1`
 * pour Qwen ; le code front appelle l'endpoint natif ci-dessus — lift & shift
 * strict = on reproduit le code (divergence documentée dans l'insight US-SEC-04).
 *
 * RÉGLE ZERO-SECRET : la clé ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée/loggée.
 */
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import {
  createOpenAICompatibleAdapter,
  defaultFormatTools,
  type OpenAICompatibleAdapter,
  type OpenAICompatibleChunkContext,
  type OpenAICompatibleMessage,
} from './openaiCompatible.adapter';

export const QWEN_PROVIDER_ID = 'qwen';
export const QWEN_BASE_URL = 'https://dashscope.aliyuncs.com/api/v1';
export const QWEN_GENERATION_PATH = '/services/aigc/text-generation/generation';

/** Lift & shift du body DashScope (front) : enveloppe `input`/`parameters`. */
export function qwenBuildBody(req: UnifiedChatRequest, messages: OpenAICompatibleMessage[]): Record<string, unknown> {
  const tools = defaultFormatTools(req);
  return {
    model: req.model,
    input: { messages },
    parameters: {
      stream: true,
      result_format: 'message',
      ...(tools && { tools, tool_choice: 'auto' }),
    },
  };
}

/** Lift & shift du parsing DashScope (front) : `output.choices[0].message`. */
export function qwenParseChunk(chunk: Record<string, unknown>, ctx: OpenAICompatibleChunkContext): void {
  const output = chunk.output as Record<string, unknown> | undefined;
  const choices = output?.choices as Array<Record<string, unknown>> | undefined;
  const choice = choices && choices.length > 0 ? choices[0] : undefined;
  const message = choice?.message as Record<string, unknown> | undefined;

  if (message && typeof message.content === 'string' && message.content) {
    ctx.emit({ type: 'delta', text: message.content });
  }
  if (message && Array.isArray(message.tool_calls)) {
    for (const rawTc of message.tool_calls as Array<Record<string, unknown>>) {
      const fn = rawTc.function as Record<string, unknown> | undefined;
      const id = typeof rawTc.id === 'string' ? rawTc.id : `tool-call-${ctx.state.toolCalls.length}`;
      const name = fn && typeof fn.name === 'string' ? fn.name : '';
      const argsRaw = fn && typeof fn.arguments === 'string' ? fn.arguments : '{}';
      ctx.state.toolCalls.push({ id, name, arguments: argsRaw, started: true });
      ctx.emit({ type: 'tool_call_start', id, name });
      ctx.emit({ type: 'tool_call_delta', id, argumentsDelta: argsRaw });
    }
  }
  if (choice && typeof choice.finish_reason === 'string' && choice.finish_reason) {
    ctx.state.finishReason = choice.finish_reason;
  }
}

/** Usage DashScope : `input_tokens` / `output_tokens` (et non prompt/completion). */
export function qwenExtractUsage(chunk: Record<string, unknown>): { tokensIn: number; tokensOut: number } | undefined {
  const usage = chunk.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') return undefined;
  return {
    tokensIn: typeof usage.input_tokens === 'number' ? usage.input_tokens : 0,
    tokensOut: typeof usage.output_tokens === 'number' ? usage.output_tokens : 0,
  };
}

export function createQwenProviderAdapter(): OpenAICompatibleAdapter {
  return createOpenAICompatibleAdapter({
    provider: QWEN_PROVIDER_ID,
    label: 'Qwen',
    baseURL: QWEN_BASE_URL,
    chatPath: QWEN_GENERATION_PATH,
    modelsUrl: `${QWEN_BASE_URL}/models`,
    streamHeaders: { 'X-DashScope-SSE': 'enable' },
    capabilities: ['chat', 'stream', 'tools', 'vision'],
    // Pas de mode JSON natif côté front Qwen : wrap dans le system prompt pour tout format.
    jsonMode: 'system_prompt',
    buildBody: qwenBuildBody,
    parseChunk: qwenParseChunk,
    extractUsage: qwenExtractUsage,
  });
}
