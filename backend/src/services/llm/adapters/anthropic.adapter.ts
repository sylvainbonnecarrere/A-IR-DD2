/**
 * @file anthropic.adapter.ts
 * @description Adapter pilote Anthropic du proxy LLM unifié (J8-SEC / US-SEC-03).
 * LIFT & SHIFT FIDÈLE de `services/anthropicService.ts` (front) : mêmes endpoints,
 * mêmes headers, mêmes payloads, même parsing du stream SSE — seul le mapping de
 * sortie change (chunks `UnifiedStreamChunk` au lieu de `{ response } | { error }`).
 *
 * RÈGLE ZERO-SECRET : la clé n'est reçue que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` ; elle n'est JAMAIS
 * stockée dans l'adapter, JAMAIS loggée (les logs ne prennent que provider/model).
 *
 * Notes de mapping (US-SEC-03b) : les `thinking_delta` sont parsés et accumulés
 * comme dans le front, puis émis à `content_block_stop` via le chunk optionnel
 * `thinking` du contrat unifié (jamais dans `delta`, qui porte le texte de
 * réponse). Les tools natifs
 * `web_search` / `web_fetch` (ex-`nativeToolsConfig`) arrivent en entrée sous
 * forme d'entrées `tools` nommées `web_search` / `web_fetch` et sont traduits
 * en définitions natives Anthropic identiques au front.
 */
import type { ILLMProviderAdapter, ValidateKeyResult } from '../../../domain/llm/llmProviderRegistry.types';
import type {
  UnifiedChatMessage,
  UnifiedChatRequest,
  UnifiedContentPart,
  UnifiedOutputConfig,
  UnifiedTool,
  UnifiedTranscriptBlock,
} from '../../../domain/llm/unifiedChat.types';
import type { UnifiedFinishReason, UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import { LLMProxyErrorCode, LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import type { ModelDescriptor } from '../../../domain/llm/modelDescriptor';
import type { NormalizeRequestResult } from '../../../domain/llm/normalization.contract';
import { normalizeUnifiedRequest } from '../../../domain/llm/normalization.contract';
import { resolveModelDescriptor } from '../../../domain/llm/modelRegistry.curated';
import { UpstreamHttpError } from './upstreamHttpError';
import { logger } from '../../logger';

const ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1';
const ANTHROPIC_API_URL = `${ANTHROPIC_BASE_URL}/messages`;
const ANTHROPIC_MODELS_URL = `${ANTHROPIC_BASE_URL}/models`;
const ANTHROPIC_VERSION = '2023-06-01';
const ANTHROPIC_BETA = 'tool-use,extended-thinking-2025-01-31,web-fetch-2025-01-31,web-search-2025-01-31';
const DEFAULT_MAX_TOKENS = 4096;

export const ANTHROPIC_PROVIDER_ID = 'anthropic';

// Native Anthropic tools (executed by Anthropic API, not client) — idem front.
// US-J9-05 (correctifs revue archis) : types d'outils serveur à jour —
// `web_search_20250305` / `web_fetch_20250910` (variantes _20260209/_20260318
// possibles selon la version d'API) au lieu de `computer_2025_01` (qui reste le
// type de l'outil computer, non concerné ici). Depuis `_20260209`,
// `allowed_callers` vaut par défaut `code_execution` (exige un modèle
// compatible) : pour un appel direct, on déclare explicitement `["direct"]`.
const ANTHROPIC_NATIVE_TOOLS = {
  web_fetch: {
    type: 'web_fetch_20250910' as const,
    name: 'web_fetch',
    description: 'Fetches content from a URL and returns the text content',
    allowed_callers: ['direct'] as const,
  },
  web_search: {
    type: 'web_search_20250305' as const,
    name: 'web_search',
    description: 'Searches the web and returns relevant results',
    allowed_callers: ['direct'] as const,
  },
} as const;

const NATIVE_TOOL_NAMES = new Set<string>(Object.values(ANTHROPIC_NATIVE_TOOLS).map((tool) => tool.name));

interface AnthropicToolDefinition {
  name: string;
  description: string;
  input_schema?: Record<string, unknown>;
  type?: string;
  [key: string]: unknown;
}

interface AnthropicContentPart {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  [key: string]: unknown;
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentPart[];
}

const getHeaders = (apiKey: string): Record<string, string> => {
  if (!apiKey) throw new LlmProxyError(LLMProxyErrorCode.PROVIDER_KEY_INVALID, 'API Key for Anthropic is missing.');
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-beta': ANTHROPIC_BETA,
  };
};

/**
 * Lift & shift de `formatTools` (front) : les tools utilisateur →
 * `{ name, description, input_schema }` ; les entrées nommées `web_search` /
 * `web_fetch` → définitions natives Anthropic (ex-flags `nativeToolsConfig`).
 */
const formatTools = (tools?: UnifiedTool[]): AnthropicToolDefinition[] | undefined => {
  const formattedTools: AnthropicToolDefinition[] = [];

  if (tools && tools.length > 0) {
    for (const tool of tools) {
      if (NATIVE_TOOL_NAMES.has(tool.name)) {
        formattedTools.push({ ...ANTHROPIC_NATIVE_TOOLS[tool.name as keyof typeof ANTHROPIC_NATIVE_TOOLS] });
      } else {
        formattedTools.push({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema,
        });
      }
    }
  }

  return formattedTools.length > 0 ? formattedTools : undefined;
};

/**
 * US-J9-03 : mapping d'un `contentPart` multimodal vers un bloc de contenu
 * Anthropic (texte/image/document ; l'audio est transmis tel quel, les
 * providers qui le supportent le mapperont dans leur propre adapter).
 */
const mapContentPart = (part: UnifiedContentPart): AnthropicContentPart => {
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'image':
      return part.source.type === 'base64'
        ? { type: 'image', source: { type: 'base64', media_type: part.source.mediaType, data: part.source.data } }
        : { type: 'image', source: { type: 'url', url: part.source.url } };
    case 'pdf':
      return part.source.type === 'base64'
        ? { type: 'document', source: { type: 'base64', media_type: part.source.mediaType, data: part.source.data } }
        : { type: 'document', source: { type: 'url', url: part.source.url } };
    case 'audio':
      return part.source.type === 'base64'
        ? { type: 'audio', source: { type: 'base64', media_type: part.source.mediaType, data: part.source.data } }
        : { type: 'audio', source: { type: 'url', url: part.source.url } };
  }
};

/** US-J9-03 : bloc `tool_result` / `web_search_tool_result` du transcript. */
const mapToolResultBlock = (block: UnifiedTranscriptBlock): AnthropicContentPart | undefined => {
  if (block.type === 'tool_result') {
    return {
      type: 'tool_result',
      tool_use_id: block.toolUseId,
      ...(block.content !== undefined && { content: block.content }),
      ...(block.isError && { is_error: true }),
    };
  }
  if (block.type === 'web_search_tool_result') {
    // `encrypted_content` renvoyé TEL QUEL en multi-tours (exigé par la doc provider).
    return {
      type: 'web_search_tool_result',
      tool_use_id: block.toolUseId,
      encrypted_content: block.encryptedContent,
      ...(block.content && { content: block.content }),
    };
  }
  return undefined;
};

/**
 * Lift & shift de `formatMessages` (front) depuis `UnifiedChatMessage[]`, avec
 * le round-trip complet US-J9-03 :
 * - role `system` → fusionné dans le `system` du body (jamais dans messages) ;
 * - `user` → content = parts `[{ type: 'text', text }]`, ou les `contentParts`
 *   multimodaux mappés quand présents (le `content` texte reste en tête) ;
 * - `assistant` avec toolCalls → **conserve son texte** (part `text` en tête)
 *   + blocs `thinking` signés renvoyés avec les `tool_use` + blocs
 *   `server_tool_use` ; les blocs `tool_result` / `web_search_tool_result`
 *   suivent dans un message `user` (avec `encrypted_content` tel quel) ;
 * - `tool` → `{ role: 'user', content: [{ type: 'tool_result', ... }] }`.
 */
const formatMessages = (messages: UnifiedChatMessage[]): { systemParts: string[]; messages: AnthropicMessage[] } => {
  const systemParts: string[] = [];
  const formatted: AnthropicMessage[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      if (msg.content) systemParts.push(msg.content);
      continue;
    }
    if (msg.role === 'user') {
      const toolResultParts = (msg.blocks ?? []).map(mapToolResultBlock).filter((p) => p !== undefined);
      if ((msg.contentParts && msg.contentParts.length > 0) || toolResultParts.length > 0) {
        const parts: AnthropicContentPart[] = [];
        if (msg.content) parts.push({ type: 'text', text: msg.content });
        if (msg.contentParts) parts.push(...msg.contentParts.map(mapContentPart));
        parts.push(...toolResultParts);
        formatted.push({ role: 'user', content: parts });
      } else {
        formatted.push({ role: 'user', content: [{ type: 'text', text: msg.content }] });
      }
    } else if (msg.role === 'assistant') {
      const hasToolCalls = !!msg.toolCalls && msg.toolCalls.length > 0;
      const assistantBlocks = msg.blocks ?? [];
      const thinkingAndServerParts: AnthropicContentPart[] = [];
      for (const block of assistantBlocks) {
        if (block.type === 'thinking') {
          thinkingAndServerParts.push({ type: 'thinking', thinking: block.thinking, signature: block.signature });
        } else if (block.type === 'server_tool_use') {
          thinkingAndServerParts.push({ type: 'server_tool_use', id: block.id, name: block.name, input: block.input ?? {} });
        }
      }
      if (hasToolCalls || thinkingAndServerParts.length > 0) {
        // Round-trip : le texte de l'assistant est conservé en tête des parts.
        const parts: AnthropicContentPart[] = [];
        if (msg.content) parts.push({ type: 'text', text: msg.content });
        parts.push(...thinkingAndServerParts);
        for (const tc of msg.toolCalls ?? []) {
          parts.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.arguments });
        }
        formatted.push({ role: 'assistant', content: parts });
        const toolResultParts = assistantBlocks.map(mapToolResultBlock).filter((p) => p !== undefined);
        if (toolResultParts.length > 0) {
          formatted.push({ role: 'user', content: toolResultParts });
        }
      } else {
        formatted.push({ role: 'assistant', content: msg.content });
      }
    } else if (msg.role === 'tool') {
      const parts: AnthropicContentPart[] = [{ type: 'tool_result', tool_use_id: msg.toolCallId ?? '', content: msg.content }];
      parts.push(...(msg.blocks ?? []).map(mapToolResultBlock).filter((p) => p !== undefined));
      formatted.push({ role: 'user', content: parts });
    }
  }

  return { systemParts, messages: formatted };
};

/**
 * Lift & shift du bloc Structured Outputs du front + US-J9-05 (correctif revue
 * archis) : `output_config.format` (doc Anthropic) au lieu de `response_format`.
 * Sans `jsonSchema`, un `format` texte (ex. json) reste une instruction XML dans
 * le system (comportement historique inchangé).
 */
const applyOutputConfig = (
  systemParts: string[],
  outputConfig?: UnifiedOutputConfig,
): { system: string | undefined; outputConfig?: { format: { type: 'json_schema'; schema: unknown } } } => {
  let finalSystem = systemParts.join('\n\n');
  let outputConfigBody: { format: { type: 'json_schema'; schema: unknown } } | undefined;

  if (outputConfig?.jsonSchema) {
    outputConfigBody = { format: { type: 'json_schema', schema: outputConfig.jsonSchema } };
  } else if (outputConfig?.format) {
    const format = outputConfig.format;
    finalSystem =
      (finalSystem ? `${finalSystem}\n\n` : '') +
      `IMPORTANT: You MUST wrap your entire response in <${format}>...</${format}> tags. Do not add any text, explanations, or code fences before or after these tags.`;
  }

  return { system: finalSystem.length > 0 ? finalSystem : undefined, outputConfig: outputConfigBody };
};

const safeParseToolArguments = (raw: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
};

const FINISH_REASON_BY_STOP_REASON: Record<string, UnifiedFinishReason> = {
  end_turn: 'stop',
  stop_sequence: 'stop',
  max_tokens: 'length',
  tool_use: 'tool_calls',
};

interface UpstreamToolCall {
  id: string;
  name: string;
  arguments: string;
}

export class AnthropicProviderAdapter implements ILLMProviderAdapter {
  readonly provider = ANTHROPIC_PROVIDER_ID;
  readonly capabilities = ['chat', 'stream', 'tools', 'vision', 'web_search', 'web_fetch', 'json_schema'];

  /**
   * US-J9-04 : normalisation de la requête AVANT l'appel HTTP sortant, pilotée
   * par le descripteur (règles `checkCompatibility`/`disables`). Les
   * ajustements sont retournés pour être émis en chunk `normalization_adjustments`
   * (jamais appliqués en silence).
   */
  normalizeRequest(req: UnifiedChatRequest, descriptor: ModelDescriptor): NormalizeRequestResult {
    return normalizeUnifiedRequest(descriptor, req);
  }

  async *streamChat(req: UnifiedChatRequest, apiKey: string, signal: AbortSignal): AsyncIterable<UnifiedStreamChunk> {
    // US-J9-04 : normalisation jamais silencieuse — ajustements loggés (champs
    // + règles uniquement, jamais de valeur de secret) puis émis en 1er chunk.
    const { request: nReq, adjustments } = this.normalizeRequest(req, resolveModelDescriptor(this.provider, req.model));
    if (adjustments.length > 0) {
      logger.info('[AnthropicAdapter] normalizeRequest : ajustements appliqués et remontés', {
        model: req.model,
        fields: adjustments.map((a) => a.field),
        rules: adjustments.map((a) => a.rule),
      });
      yield { type: 'normalization_adjustments', model: req.model, adjustments };
    }

    const headers = getHeaders(apiKey);
    const formattedTools = formatTools(nReq.tools);
    const { systemParts, messages } = formatMessages(nReq.messages);
    if (nReq.systemPrompt) systemParts.unshift(nReq.systemPrompt);
    const { system, outputConfig: outputConfigBody } = applyOutputConfig(systemParts, nReq.outputConfig);

    // US-J9-05 : `max_tokens` configurable (défaut 4096 = comportement actuel) ;
    // thinking natif via `thinkingBudgetTokens` ; prompt caching explicite via
    // `cache_control` ephemeral sur le system (défaut = aucun, inchangé).
    const systemWithCaching =
      nReq.outputConfig?.enablePromptCaching && system
        ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }]
        : system;

    const body = JSON.stringify({
      model: nReq.model,
      system: systemWithCaching,
      messages,
      max_tokens: nReq.outputConfig?.maxTokens ?? DEFAULT_MAX_TOKENS,
      stream: true,
      ...(formattedTools && { tools: formattedTools }),
      ...(outputConfigBody && { output_config: outputConfigBody }),
      ...(nReq.outputConfig?.thinkingBudgetTokens !== undefined && {
        thinking: { type: 'enabled', budget_tokens: nReq.outputConfig.thinkingBudgetTokens },
      }),
      ...(nReq.outputConfig?.temperature !== undefined && { temperature: nReq.outputConfig.temperature }),
      ...(nReq.outputConfig?.stopSequences &&
        nReq.outputConfig.stopSequences.length > 0 && { stop_sequences: nReq.outputConfig.stopSequences }),
    });

    let response: Response;
    try {
      response = await fetch(ANTHROPIC_API_URL, { method: 'POST', headers, body, signal });
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    }
    if (!response.ok) {
      const errorData: unknown = await response.json().catch(() => undefined);
      const upstreamMessage =
        typeof errorData === 'object' && errorData !== null && 'error' in errorData
          ? String((errorData as { error?: { message?: unknown } }).error?.message ?? 'Unknown error')
          : 'Unknown error';
      throw new UpstreamHttpError(response.status, `Anthropic API error: ${response.status} - ${upstreamMessage}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('Could not get reader from response body.');

    const decoder = new TextDecoder();
    let buffer = '';
    const currentToolCalls: UpstreamToolCall[] = [];
    let currentToolInput = '';
    let thinkingContent = '';
    let thinkingSignature = '';
    let tokensIn = 0;
    let tokensOut = 0;
    let stopReason: string | undefined;

    try {
      while (true) {
        if (signal.aborted) return;
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.substring(6);
          let chunk: Record<string, unknown>;
          try {
            chunk = JSON.parse(jsonStr) as Record<string, unknown>;
          } catch {
            logger.warn('[AnthropicAdapter] upstream stream chunk illisible (ignoré)', { model: req.model });
            continue;
          }

          if (chunk.type === 'message_start') {
            const usage = (chunk.message as { usage?: { input_tokens?: number; output_tokens?: number } } | undefined)?.usage;
            tokensIn = usage?.input_tokens ?? 0;
            tokensOut = usage?.output_tokens ?? 0;
          }
          if (chunk.type === 'content_block_delta' && (chunk.delta as { type?: string } | undefined)?.type === 'text_delta') {
            yield { type: 'delta', text: String((chunk.delta as { text?: unknown }).text ?? '') };
          }
          if (chunk.type === 'content_block_start' && (chunk.content_block as { type?: string } | undefined)?.type === 'thinking') {
            thinkingContent = '';
            thinkingSignature = '';
          }
          if (chunk.type === 'content_block_delta' && (chunk.delta as { type?: string } | undefined)?.type === 'thinking_delta') {
            thinkingContent += String((chunk.delta as { thinking?: unknown }).thinking ?? '');
          }
          if (chunk.type === 'content_block_delta' && (chunk.delta as { type?: string } | undefined)?.type === 'signature_delta') {
            thinkingSignature += String((chunk.delta as { signature?: unknown }).signature ?? '');
          }
          if (chunk.type === 'content_block_stop' && thinkingContent) {
            // US-J9-03 : thinking signé → chunk `thinking_signed` (signature jointe,
            // renvoyable telle quelle en multi-tour) ; sinon chunk `thinking` historique.
            if (thinkingSignature) {
              yield { type: 'thinking_signed', text: thinkingContent, signature: thinkingSignature };
            } else {
              yield { type: 'thinking', text: thinkingContent };
            }
            thinkingContent = '';
            thinkingSignature = '';
          }
          if (chunk.type === 'content_block_start' && (chunk.content_block as { type?: string } | undefined)?.type === 'tool_use') {
            const block = chunk.content_block as { id: string; name: string };
            currentToolCalls.push({ id: block.id, name: block.name, arguments: '' });
            yield { type: 'tool_call_start', id: block.id, name: block.name };
          }
          if (chunk.type === 'content_block_start' && (chunk.content_block as { type?: string } | undefined)?.type === 'server_tool_use') {
            // US-J9-05 : bloc `server_tool_use` (outil exécuté côté provider, ex.
            // web_search natif) exposé comme un tool call unifié — le tour de boucle
            // tool_call → tool_result fonctionne de bout en bout.
            const block = chunk.content_block as { id: string; name: string };
            currentToolCalls.push({ id: block.id, name: block.name, arguments: '' });
            yield { type: 'tool_call_start', id: block.id, name: block.name };
          }
          if (chunk.type === 'content_block_delta' && (chunk.delta as { type?: string } | undefined)?.type === 'input_json_delta') {
            const partial = String((chunk.delta as { partial_json?: unknown }).partial_json ?? '');
            currentToolInput += partial;
            const lastTool = currentToolCalls[currentToolCalls.length - 1];
            if (lastTool) {
              yield { type: 'tool_call_delta', id: lastTool.id, argumentsDelta: partial };
            }
          }
          if (chunk.type === 'content_block_stop') {
            if (currentToolCalls.length > 0) {
              const lastTool = currentToolCalls[currentToolCalls.length - 1];
              if (lastTool && lastTool.arguments === '') {
                lastTool.arguments = currentToolInput;
                currentToolInput = '';
              }
            }
          }
          if (chunk.type === 'message_delta') {
            const usage = (chunk.usage as { output_tokens?: number } | undefined)?.output_tokens;
            if (typeof usage === 'number') tokensOut = usage;
            const reason = (chunk.delta as { stop_reason?: unknown } | undefined)?.stop_reason;
            if (typeof reason === 'string') stopReason = reason;
          }
          if (chunk.type === 'message_stop') {
            for (const toolCall of currentToolCalls) {
              yield { type: 'tool_call_end', id: toolCall.id, arguments: safeParseToolArguments(toolCall.arguments) };
            }
            yield { type: 'usage', provider: this.provider, model: req.model, tokensIn, tokensOut };
            const mappedReason = stopReason ? FINISH_REASON_BY_STOP_REASON[stopReason] : undefined;
            const finishReason: UnifiedFinishReason = mappedReason ?? (currentToolCalls.length > 0 ? 'tool_calls' : 'stop');
            yield { type: 'done', finishReason };
          }
        }
      }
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
   * Validation réelle de la clé côté serveur : appel léger `GET /v1/models?limit=1`
   * (remplace le check de format US-SEC-02 via le port KeyValidator). Jamais de log
   * de la clé ; toute erreur réseau/statut → `{ valid: false }`.
   */
  async validateKey(apiKey: string): Promise<ValidateKeyResult> {
    if (!apiKey) return { valid: false };
    try {
      const response = await fetch(`${ANTHROPIC_MODELS_URL}?limit=1`, {
        method: 'GET',
        headers: getHeaders(apiKey),
      });
      if (!response.ok) return { valid: false };
      return { valid: true, capabilities: [...this.capabilities] };
    } catch {
      return { valid: false };
    }
  }
}

export function createAnthropicProviderAdapter(): AnthropicProviderAdapter {
  return new AnthropicProviderAdapter();
}
