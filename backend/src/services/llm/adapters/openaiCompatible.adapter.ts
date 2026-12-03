/**
 * @file openaiCompatible.adapter.ts
 * @description Adapter générique « OpenAI-compatible » du proxy LLM unifié
 * (J8-SEC / US-SEC-04) : transport SSE `POST {baseURL}{chatPath}` avec auth
 * `Bearer`, parsé ligne par ligne (`data: {...}` / `data: [DONE]`), mapping des
 * chunks vers `UnifiedStreamChunk`. Paramétrable par provider (baseURL, chemins,
 * headers, retries 429, quirks de body/parsing) — lift & shift fidèle des
 * `services/{mistral,grok,qwen,perplexity,kimi,deepSeek}Service.ts` (front) :
 * mêmes endpoints, mêmes payloads, même parsing (un wrapper par quirk, testé).
 *
 * RÉGLE ZERO-SECRET : la clé n'est reçue que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` ; elle n'est JAMAIS
 * stockée dans l'adapter, JAMAIS loggée (les logs ne prennent que provider/model).
 */
import type { ILLMProviderAdapter, ValidateKeyResult } from '../../../domain/llm/llmProviderRegistry.types';
import type { UnifiedChatRequest, UnifiedContentPart } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedFinishReason, UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import { LLMProxyErrorCode, LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import type { ModelDescriptor } from '../../../domain/llm/modelDescriptor';
import type { NormalizeRequestResult } from '../../../domain/llm/normalization.contract';
import { normalizeUnifiedRequest } from '../../../domain/llm/normalization.contract';
import { resolveModelDescriptor } from '../../../domain/llm/modelRegistry.curated';
import { UpstreamHttpError } from './upstreamHttpError';
import { logger } from '../../logger';

export const OPENAI_COMPATIBLE_DEFAULT_CHAT_PATH = '/chat/completions';

export type OpenAICompatibleContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'file'; file: { filename?: string; file_data: string } }
  | { type: 'input_audio'; input_audio: { data: string; format: string } };

export interface OpenAICompatibleMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null | OpenAICompatibleContentPart[];
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
  name?: string;
}

export interface OpenAICompatibleToolCall {
  id: string;
  name: string;
  arguments: string;
  started: boolean;
}

export interface OpenAICompatibleStreamState {
  toolCalls: OpenAICompatibleToolCall[];
  finishReason?: string;
  usage?: { tokensIn: number; tokensOut: number };
}

export interface OpenAICompatibleChunkContext {
  emit(chunk: UnifiedStreamChunk): void;
  state: OpenAICompatibleStreamState;
  provider: string;
  model: string;
}

export type OpenAICompatibleJsonMode = 'response_format' | 'system_prompt';

export interface OpenAICompatibleRetryConfig {
  maxRetries: number;
  initialDelayMs: number;
}

export interface OpenAICompatibleAdapterConfig {
  provider: string;
  /** Libellé d'erreur amont (ex. 'Mistral') — jamais de clé dans le message. */
  label: string;
  baseURL: string;
  chatPath?: string;
  /** URL absolue du endpoint de listing des modèles (défaut `${baseURL}/models`). */
  modelsUrl?: string;
  staticHeaders?: Record<string, string>;
  /** Headers ajoutés uniquement sur la requête de stream (ex. Qwen `X-DashScope-SSE`). */
  streamHeaders?: Record<string, string>;
  capabilities?: string[];
  retryOn429?: OpenAICompatibleRetryConfig;
  /** Mode JSON : `response_format` (défaut) ou wrap dans le system prompt (Perplexity/Qwen). */
  jsonMode?: OpenAICompatibleJsonMode;
  /** Instruction de wrap par format — wording spécifique par provider (idem front). */
  wrapInstruction?: (format: string) => string;
  formatMessages?: (req: UnifiedChatRequest) => OpenAICompatibleMessage[];
  buildBody?: (req: UnifiedChatRequest, messages: OpenAICompatibleMessage[]) => Record<string, unknown>;
  parseChunk?: (chunk: Record<string, unknown>, ctx: OpenAICompatibleChunkContext) => void;
  extractUsage?: (chunk: Record<string, unknown>) => { tokensIn: number; tokensOut: number } | undefined;
}

export const defaultWrapInstruction = (format: string): string =>
  `IMPORTANT: You MUST format your entire response as valid ${format}. Ensure the output is a single, valid code block without any extraneous text, explanations, or code fences.`;

/** US-J9-03 : mapping d'un `contentPart` multimodal vers un bloc de contenu OpenAI-compatible. */
export function mapContentPartToOpenAI(part: UnifiedContentPart): OpenAICompatibleContentPart {
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'image':
      return {
        type: 'image_url',
        image_url: {
          url: part.source.type === 'base64' ? `data:${part.source.mediaType};base64,${part.source.data}` : part.source.url,
        },
      };
    case 'pdf': {
      const filename = typeof part.metadata?.filename === 'string' ? part.metadata.filename : 'document.pdf';
      return {
        type: 'file',
        file: {
          filename,
          file_data: part.source.type === 'base64' ? `data:${part.source.mediaType};base64,${part.source.data}` : part.source.url,
        },
      };
    }
    case 'audio':
      return {
        type: 'input_audio',
        input_audio: {
          data: part.source.type === 'base64' ? part.source.data : part.source.url,
          format: part.source.mediaType.replace(/^audio\//, ''),
        },
      };
  }
}

/** Lift & shift du `formatMessages` commun (OpenAI/Grok/Kimi/Perplexity/DeepSeek/Qwen, front). */
export function defaultFormatMessages(req: UnifiedChatRequest): OpenAICompatibleMessage[] {
  const messages: OpenAICompatibleMessage[] = [];
  if (req.systemPrompt) messages.push({ role: 'system', content: req.systemPrompt });

  for (const msg of req.messages) {
    if (msg.role === 'user') {
      if (msg.contentParts && msg.contentParts.length > 0) {
        // US-J9-03 : multimodal — le texte `content` reste en tête des parts.
        const parts: OpenAICompatibleContentPart[] = [];
        if (msg.content) parts.push({ type: 'text', text: msg.content });
        parts.push(...msg.contentParts.map(mapContentPartToOpenAI));
        messages.push({ role: 'user', content: parts });
      } else {
        messages.push({ role: 'user', content: msg.content });
      }
    } else if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      messages.push({
        role: 'assistant',
        // US-J9-03 (round-trip) : le texte de l'assistant est conservé avec les tool_calls.
        content: msg.content || null,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
        })),
      });
    } else if (msg.role === 'assistant') {
      messages.push({ role: 'assistant', content: msg.content });
    } else if (msg.role === 'tool') {
      messages.push({ role: 'tool', tool_call_id: msg.toolCallId ?? '', content: msg.content });
    }
  }

  return messages;
}

/** Lift & shift du mapping des tools (front) : `tools` -> `[{ type: 'function', function: {...} }]`. */
export function defaultFormatTools(req: UnifiedChatRequest): Array<{ type: 'function'; function: Record<string, unknown> }> | undefined {
  if (!req.tools || req.tools.length === 0) return undefined;
  return req.tools.map((tool) => ({
    type: 'function' as const,
    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
  }));
}

/** Lift & shift du `buildBody` standard (front) + options `outputConfig` du contrat unifié. */
export function defaultBuildBody(
  req: UnifiedChatRequest,
  messages: OpenAICompatibleMessage[],
  jsonMode: OpenAICompatibleJsonMode = 'response_format',
): Record<string, unknown> {
  const body: Record<string, unknown> = { model: req.model, messages, stream: true };
  const tools = defaultFormatTools(req);
  if (tools) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  if (req.outputConfig?.format === 'json' && jsonMode === 'response_format') {
    body.response_format = { type: 'json_object' };
  }
  if (req.outputConfig?.temperature !== undefined) body.temperature = req.outputConfig.temperature;
  if (req.outputConfig?.maxTokens !== undefined) body.max_tokens = req.outputConfig.maxTokens;
  if (req.outputConfig?.stopSequences && req.outputConfig.stopSequences.length > 0) body.stop = req.outputConfig.stopSequences;
  return body;
}

/**
 * Calcule le system prompt final (lift & shift du front) : instruction de wrap
 * quand `outputConfig.format` est présent (sauf mode JSON `response_format`).
 */
export function resolveSystemPrompt(
  req: UnifiedChatRequest,
  config: Pick<OpenAICompatibleAdapterConfig, 'jsonMode' | 'wrapInstruction'>,
): string | undefined {
  const format = req.outputConfig?.format;
  if (!format) return req.systemPrompt;
  const wrap = config.wrapInstruction ?? defaultWrapInstruction;
  const wrapNeeded = config.jsonMode === 'system_prompt' ? true : format !== 'json';
  if (!wrapNeeded) return req.systemPrompt;
  return (req.systemPrompt || '') + `\n\n${wrap(format)}`;
}

export const FINISH_REASON_MAP: Record<string, UnifiedFinishReason> = {
  stop: 'stop',
  end_turn: 'stop',
  length: 'length',
  max_tokens: 'length',
  tool_calls: 'tool_calls',
  function_call: 'tool_calls',
  content_filter: 'error',
};

export function mapFinishReason(reason: string | undefined, hasToolCalls: boolean): UnifiedFinishReason {
  if (hasToolCalls) return 'tool_calls';
  if (!reason) return 'stop';
  return FINISH_REASON_MAP[reason.toLowerCase()] ?? 'stop';
}

export function safeParseToolArguments(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

/**
 * Lift & shift du parsing standard des chunks SSE OpenAI-compatible
 * (`choices[0].delta.content` / `delta.tool_calls` / `finish_reason` / `usage`).
 * Réutilisé tel quel par l'adapter SDK OpenAI.
 */
export function applyDefaultOpenAIChunk(chunk: Record<string, unknown>, ctx: OpenAICompatibleChunkContext): void {
  const choices = chunk.choices;
  const choice = Array.isArray(choices) && choices.length > 0 ? (choices[0] as Record<string, unknown>) : undefined;
  const delta = choice?.delta as Record<string, unknown> | undefined;

  if (delta && typeof delta.content === 'string' && delta.content) {
    ctx.emit({ type: 'delta', text: delta.content });
  }

  if (delta && Array.isArray(delta.tool_calls)) {
    for (const rawTc of delta.tool_calls as Array<Record<string, unknown>>) {
      const tcIndex = typeof rawTc.index === 'number' ? rawTc.index : ctx.state.toolCalls.length;
      if (tcIndex >= ctx.state.toolCalls.length) {
        ctx.state.toolCalls.push({ id: '', name: '', arguments: '', started: false });
      }
      const pending = ctx.state.toolCalls[tcIndex];
      const fn = rawTc.function as Record<string, unknown> | undefined;
      if (typeof rawTc.id === 'string' && rawTc.id) pending.id = rawTc.id;
      if (fn && typeof fn.name === 'string' && fn.name) pending.name = fn.name;
      if (!pending.started && (pending.id || pending.name)) {
        pending.started = true;
        ctx.emit({ type: 'tool_call_start', id: pending.id, name: pending.name });
      }
      if (fn && typeof fn.arguments === 'string' && fn.arguments) {
        pending.arguments += fn.arguments;
        ctx.emit({ type: 'tool_call_delta', id: pending.id, argumentsDelta: fn.arguments });
      }
    }
  }

  if (choice && typeof choice.finish_reason === 'string' && choice.finish_reason) {
    ctx.state.finishReason = choice.finish_reason;
  }
}

export function defaultExtractUsage(chunk: Record<string, unknown>): { tokensIn: number; tokensOut: number } | undefined {
  const usage = chunk.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') return undefined;
  return {
    tokensIn: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0,
    tokensOut: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : 0,
  };
}

/**
 * Finalise le flux (à `data: [DONE]` ou fin du stream) : `tool_call_end` des
 * tool calls accumulés, `usage`, puis `done` — ordre identique au pilote Anthropic.
 */
export function finalizeOpenAIStream(state: OpenAICompatibleStreamState, provider: string, model: string): UnifiedStreamChunk[] {
  const out: UnifiedStreamChunk[] = [];
  for (const pending of state.toolCalls) {
    if (!pending.started) {
      pending.started = true;
      out.push({ type: 'tool_call_start', id: pending.id, name: pending.name });
    }
    out.push({ type: 'tool_call_end', id: pending.id, arguments: safeParseToolArguments(pending.arguments) });
  }
  if (state.usage) {
    out.push({ type: 'usage', provider, model, tokensIn: state.usage.tokensIn, tokensOut: state.usage.tokensOut });
  }
  out.push({ type: 'done', finishReason: mapFinishReason(state.finishReason, state.toolCalls.length > 0) });
  return out;
}

/** Erreur amont : parsing robuste du corps (message / error.message / JSON / texte brut) — idem front. */
async function readUpstreamErrorMessage(response: Response): Promise<string> {
  const errorBody = await response.text().catch(() => '');
  if (!errorBody) return 'Unknown error';
  try {
    const data: unknown = JSON.parse(errorBody);
    if (typeof data === 'string' && data.length > 0) return data;
    if (data && typeof data === 'object') {
      const err = (data as { error?: { message?: unknown } }).error;
      if (err && typeof err === 'object' && typeof err.message === 'string') return err.message;
      const message = (data as { message?: unknown }).message;
      if (typeof message === 'string' && message.length > 0) return message;
      return JSON.stringify(data);
    }
    return String(data);
  } catch {
    return errorBody;
  }
}

const delay = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });

/** Lift & shift du `fetchWithRetry` du front : retry uniquement sur 429, backoff exponentiel. */
async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retry: OpenAICompatibleRetryConfig | undefined,
  signal: AbortSignal,
): Promise<Response> {
  if (!retry) return fetch(url, options);
  for (let i = 0; i < retry.maxRetries; i++) {
    const response = await fetch(url, options);
    if (response.status !== 429) return response;
    if (i < retry.maxRetries - 1) await delay(retry.initialDelayMs * Math.pow(2, i), signal);
    else return response;
  }
  throw new Error('Request failed after multiple retries.');
}

export class OpenAICompatibleAdapter implements ILLMProviderAdapter {
  readonly provider: string;
  readonly capabilities: string[];
  private readonly config: OpenAICompatibleAdapterConfig;
  private readonly chatUrl: string;
  private readonly modelsUrl: string;

  constructor(config: OpenAICompatibleAdapterConfig) {
    this.config = config;
    this.provider = config.provider;
    this.capabilities = config.capabilities ?? ['chat', 'stream', 'tools'];
    this.chatUrl = `${config.baseURL}${config.chatPath ?? OPENAI_COMPATIBLE_DEFAULT_CHAT_PATH}`;
    this.modelsUrl = config.modelsUrl ?? `${config.baseURL}/models`;
  }

  /**
   * US-J9-04 : normalisation de la requête AVANT l'appel HTTP sortant, pilotée
   * par le descripteur (règles `checkCompatibility`/`disables`). Ajustements
   * retournés pour être émis en chunk `normalization_adjustments` (jamais en
   * silence). Couvre tous les adapters OpenAI-compatible paramétrés.
   */
  normalizeRequest(req: UnifiedChatRequest, descriptor: ModelDescriptor): NormalizeRequestResult {
    return normalizeUnifiedRequest(descriptor, req);
  }

  async *streamChat(req: UnifiedChatRequest, apiKey: string, signal: AbortSignal): AsyncIterable<UnifiedStreamChunk> {
    if (!apiKey) throw new LlmProxyError(LLMProxyErrorCode.PROVIDER_KEY_INVALID, `API Key for ${this.config.label} is missing.`);

    // US-J9-04 : normalisation jamais silencieuse — ajustements loggés (champs
    // + règles uniquement, jamais de valeur de secret) puis émis en 1er chunk.
    const { request: nReq, adjustments } = this.normalizeRequest(req, resolveModelDescriptor(this.provider, req.model));
    if (adjustments.length > 0) {
      logger.info(`[${this.config.label}Adapter] normalizeRequest : ajustements appliqués et remontés`, {
        model: req.model,
        fields: adjustments.map((a) => a.field),
        rules: adjustments.map((a) => a.rule),
      });
      yield { type: 'normalization_adjustments', model: req.model, adjustments };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...this.config.staticHeaders,
      ...this.config.streamHeaders,
    };

    const systemPrompt = resolveSystemPrompt(nReq, this.config);
    const formatMessages = this.config.formatMessages ?? defaultFormatMessages;
    const messages = formatMessages({ ...nReq, systemPrompt });
    const buildBody = this.config.buildBody ?? ((r, m) => defaultBuildBody(r, m, this.config.jsonMode ?? 'response_format'));
    const body = JSON.stringify(buildBody(nReq, messages));

    let response: Response;
    try {
      response = await fetchWithRetry(this.chatUrl, { method: 'POST', headers, body, signal }, this.config.retryOn429, signal);
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    }
    if (!response.ok) {
      const message = await readUpstreamErrorMessage(response);
      throw new UpstreamHttpError(response.status, `${this.config.label} API error: ${response.status} - ${message}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('Could not get reader from response body.');

    const decoder = new TextDecoder();
    let buffer = '';
    const state: OpenAICompatibleStreamState = { toolCalls: [] };
    const parseChunk = this.config.parseChunk ?? ((chunk, ctx) => applyDefaultOpenAIChunk(chunk, ctx));
    const extractUsage = this.config.extractUsage ?? defaultExtractUsage;

    const drain = (pending: UnifiedStreamChunk[]): UnifiedStreamChunk[] => pending.splice(0, pending.length);

    try {
      while (true) {
        if (signal.aborted) return;
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') {
            for (const chunk of finalizeOpenAIStream(state, this.provider, req.model)) yield chunk;
            return;
          }
          let chunk: Record<string, unknown>;
          try {
            chunk = JSON.parse(payload) as Record<string, unknown>;
          } catch {
            logger.warn(`[${this.config.label}Adapter] upstream stream chunk illisible (ignoré)`, { model: req.model });
            continue;
          }
          const pending: UnifiedStreamChunk[] = [];
          parseChunk(chunk, { emit: (c) => pending.push(c), state, provider: this.provider, model: req.model });
          const usage = extractUsage(chunk);
          if (usage) state.usage = usage;
          for (const c of drain(pending)) yield c;
        }
      }
      // Fin du stream sans [DONE] (ex. DashScope) : finalise proprement.
      if (signal.aborted) return;
      for (const chunk of finalizeOpenAIStream(state, this.provider, req.model)) yield chunk;
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    } finally {
      if (!response.bodyUsed) {
        await reader.cancel().catch(() => undefined);
      }
    }
  }

  /**
   * Validation réelle de la clé côté serveur : `GET {modelsUrl}` (léger) ;
   * 200 → valide + capabilities, autre statut/erreur réseau → `{ valid: false }`.
   * Jamais de log de la clé.
   */
  async validateKey(apiKey: string): Promise<ValidateKeyResult> {
    if (!apiKey) return { valid: false };
    try {
      const response = await fetch(this.modelsUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}`, ...this.config.staticHeaders },
      });
      if (!response.ok) return { valid: false };
      return { valid: true, capabilities: [...this.capabilities] };
    } catch {
      return { valid: false };
    }
  }
}

export function createOpenAICompatibleAdapter(config: OpenAICompatibleAdapterConfig): OpenAICompatibleAdapter {
  return new OpenAICompatibleAdapter(config);
}
