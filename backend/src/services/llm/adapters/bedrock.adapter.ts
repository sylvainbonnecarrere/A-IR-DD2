/**
 * @file bedrock.adapter.ts
 * @description Adapter Amazon Bedrock (US-J9-20) du proxy LLM unifié — API
 * **Converse** native : `POST https://bedrock-runtime.<region>.amazonaws.com/model/<modelId>/converse-stream`
 * (réponse binaire Amazon EventStream, décodée ici), auth **AWS Signature V4**
 * native (`sigv4.ts`, aucune dépendance SDK ajoutée) avec la credential vault.
 *
 * La credential Bedrock stockée dans le vault (champ unique `apiKey`, chiffré
 * AES-256-GCM) est un JSON : `{ accessKeyId, secretAccessKey, sessionToken?,
 * region? }` — parsé UNIQUEMENT côté backend (`parseBedrockCredential`).
 *
 * RÈGLE ZERO-SECRET : la credential ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée
 * dans l'adapter, jamais loggée. AUCUN appel Bedrock depuis le navigateur :
 * cloud = proxy BFF uniquement (garde-fou `guard-no-provider-fetch`, domaine
 * `amazonaws.com` déclaré).
 */
import type { ILLMProviderAdapter, ValidateKeyResult } from '../../../domain/llm/llmProviderRegistry.types';
import type { UnifiedChatRequest, UnifiedContentPart, UnifiedTranscriptBlock } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedFinishReason, UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import { LLMProxyErrorCode, LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import type { ModelDescriptor } from '../../../domain/llm/modelDescriptor';
import type { NormalizeRequestResult } from '../../../domain/llm/normalization.contract';
import { normalizeUnifiedRequest } from '../../../domain/llm/normalization.contract';
import { resolveModelDescriptor } from '../../../domain/llm/modelRegistry.curated';
import { UpstreamHttpError } from './upstreamHttpError';
import { defaultWrapInstruction } from './openaiCompatible.adapter';
import {
  bedrockConverseStreamUrl,
  bedrockListModelsUrl,
  decodeEventStreamFrames,
  parseBedrockCredential,
  signRequest,
  type BedrockCredential,
} from './sigv4';
import { logger } from '../../logger';

export const BEDROCK_PROVIDER_ID = 'bedrock';

// ---------------------------------------------------------------------------
// Mapping contrat unifié -> corps Converse
// ---------------------------------------------------------------------------

type ConverseBlock = Record<string, unknown>;
interface ConverseMessage {
  role: 'user' | 'assistant';
  content: ConverseBlock[];
}

function mediaTypeToFormat(mediaType: string, kind: 'image' | 'document'): string {
  const subtype = mediaType.split('/')[1]?.toLowerCase() ?? '';
  if (kind === 'image') {
    return ['png', 'jpeg', 'gif', 'webp'].includes(subtype) ? subtype : 'png';
  }
  return ['pdf', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'html', 'txt', 'md'].includes(subtype) ? subtype : 'pdf';
}

/** US-J9-03 : `contentPart` multimodal -> bloc Converse (base64 -> bytes ; URL -> marqueur texte conservateur, AUCUN fetch serveur d'URL arbitraire). */
export function mapContentPartToConverse(part: UnifiedContentPart): ConverseBlock {
  switch (part.type) {
    case 'text':
      return { text: part.text };
    case 'image':
      if (part.source.type === 'base64') {
        return {
          image: {
            format: mediaTypeToFormat(part.source.mediaType, 'image'),
            source: { bytes: Buffer.from(part.source.data, 'base64') },
          },
        };
      }
      return { text: `[image: ${part.source.url}]` };
    case 'pdf':
      if (part.source.type === 'base64') {
        const name = typeof part.metadata?.filename === 'string' ? part.metadata.filename : 'document.pdf';
        return {
          document: {
            format: mediaTypeToFormat(part.source.mediaType, 'document'),
            name,
            source: { bytes: Buffer.from(part.source.data, 'base64') },
          },
        };
      }
      return { text: `[document: ${part.source.url}]` };
    case 'audio':
      // Converse n'accepte pas d'entrée audio : marqueur texte conservateur.
      return { text: `[audio: ${part.source.type === 'base64' ? part.source.mediaType : part.source.url}]` };
  }
}

function transcriptBlockToConverse(block: UnifiedTranscriptBlock): ConverseBlock | null {
  if (block.type === 'thinking') {
    return { reasoningContent: { reasoningText: { text: block.thinking, signature: block.signature } } };
  }
  if (block.type === 'tool_result') {
    return {
      toolResult: {
        toolUseId: block.toolUseId,
        content: [{ text: typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '') }],
        ...(block.isError !== undefined ? { status: block.isError ? 'error' : 'success' } : {}),
      },
    };
  }
  // `server_tool_use` / `web_search_tool_result` : pas d'équivalent Converse en
  // entrée de message — ignorés conservateurment (jamais de contenu chiffré décodé).
  return null;
}

/** Messages Converse + blocs `system` à partir du contrat unifié. */
export function bedrockFormatMessages(req: UnifiedChatRequest): { system: ConverseBlock[]; messages: ConverseMessage[] } {
  const system: ConverseBlock[] = [];
  const messages: ConverseMessage[] = [];

  // Converse n'a pas de `response_format` : format non-text -> instruction de
  // wrap dans le system prompt (comme le mode `system_prompt` OpenAI-compatible).
  const format = req.outputConfig?.format;
  let effectiveSystem = req.systemPrompt ?? '';
  if (format !== undefined && format !== 'text') {
    const target = req.outputConfig?.jsonSchema !== undefined ? JSON.stringify(req.outputConfig.jsonSchema) : format;
    effectiveSystem = `${effectiveSystem}\n\n${defaultWrapInstruction(target)}`;
  }
  if (effectiveSystem.trim().length > 0) system.push({ text: effectiveSystem });

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      if (msg.content) system.push({ text: msg.content });
      continue;
    }
    const blocks: ConverseBlock[] = [];
    if (msg.content) blocks.push({ text: msg.content });
    if (msg.contentParts) blocks.push(...msg.contentParts.map(mapContentPartToConverse));
    if (msg.blocks) {
      for (const block of msg.blocks) {
        const mapped = transcriptBlockToConverse(block);
        if (mapped) blocks.push(mapped);
      }
    }
    if (msg.role === 'assistant' && msg.toolCalls) {
      for (const tc of msg.toolCalls) {
        blocks.push({ toolUse: { toolUseId: tc.id, name: tc.name, input: tc.arguments } });
      }
    }
    if (msg.role === 'tool') {
      messages.push({
        role: 'user',
        content: [
          {
            toolResult: {
              toolUseId: msg.toolCallId ?? '',
              content: [{ text: msg.content }],
            },
          },
        ],
      });
      continue;
    }
    if (blocks.length > 0) messages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: blocks });
  }

  return { system, messages };
}

/**
 * Corps `ConverseStream` complet depuis la requête unifiée (fonction pure,
 * testée en golden). `reasoningEffort` -> `additionalModelRequestFields.reasoningConfig`
 * (Converse) ; `thinkingBudgetTokens` -> `budgetTokens`. Aucun champ émis si absent.
 */
export function bedrockBuildBody(req: UnifiedChatRequest): Record<string, unknown> {
  const { system, messages } = bedrockFormatMessages(req);
  const body: Record<string, unknown> = { modelId: req.model, messages };
  if (system.length > 0) body.system = system;

  const inferenceConfig: Record<string, unknown> = {};
  if (req.outputConfig?.maxTokens !== undefined) inferenceConfig.maxTokens = req.outputConfig.maxTokens;
  if (req.outputConfig?.temperature !== undefined) inferenceConfig.temperature = req.outputConfig.temperature;
  if (req.outputConfig?.stopSequences && req.outputConfig.stopSequences.length > 0)
    inferenceConfig.stopSequences = req.outputConfig.stopSequences;
  if (Object.keys(inferenceConfig).length > 0) body.inferenceConfig = inferenceConfig;

  if (req.tools && req.tools.length > 0) {
    body.toolConfig = {
      tools: req.tools.map((tool) => ({
        toolSpec: { name: tool.name, description: tool.description, inputSchema: { json: tool.inputSchema } },
      })),
      toolChoice: { auto: {} },
    };
  }

  const reasoningEffort = req.outputConfig?.reasoningEffort;
  const thinkingBudgetTokens = req.outputConfig?.thinkingBudgetTokens;
  if ((reasoningEffort !== undefined && reasoningEffort !== 'none') || thinkingBudgetTokens !== undefined) {
    const reasoningConfig: Record<string, unknown> = { type: 'enabled' };
    if (thinkingBudgetTokens !== undefined) reasoningConfig.budgetTokens = thinkingBudgetTokens;
    body.additionalModelRequestFields = { reasoningConfig };
  }

  return body;
}

// ---------------------------------------------------------------------------
// Parsing des événements ConverseStream -> UnifiedStreamChunk
// ---------------------------------------------------------------------------

export interface BedrockStreamState {
  toolUses: Map<number, { id: string; name: string; input: string }>;
  finishReason?: UnifiedFinishReason;
  usage?: { tokensIn: number; tokensOut: number };
}

const CONVERSE_STOP_REASON_MAP: Record<string, UnifiedFinishReason> = {
  end_turn: 'stop',
  stop_sequence: 'stop',
  max_tokens: 'length',
  tool_use: 'tool_calls',
  content_filtered: 'error',
  guardrail_intervened: 'error',
};

/** Mappe un événement ConverseStream brut vers des chunks unifiés (fonction pure testable). */
export function bedrockParseEvent(
  event: Record<string, unknown>,
  state: BedrockStreamState,
  emit: (chunk: UnifiedStreamChunk) => void,
  model: string,
): void {
  if (event.contentBlockStart && typeof event.contentBlockStart === 'object') {
    const startRecord = event.contentBlockStart as Record<string, unknown>;
    const start = startRecord.start as Record<string, unknown> | undefined;
    const rawIndex = startRecord.contentBlockIndex;
    const index = typeof rawIndex === 'number' ? rawIndex : 0;
    const toolUse = start?.toolUse as Record<string, unknown> | undefined;
    if (toolUse && typeof toolUse.toolUseId === 'string' && typeof toolUse.name === 'string') {
      state.toolUses.set(index, { id: toolUse.toolUseId, name: toolUse.name, input: '' });
      emit({ type: 'tool_call_start', id: toolUse.toolUseId, name: toolUse.name });
    }
    return;
  }
  if (event.contentBlockDelta && typeof event.contentBlockDelta === 'object') {
    const record = event.contentBlockDelta as Record<string, unknown>;
    const rawIndex = record.contentBlockIndex;
    const index = typeof rawIndex === 'number' ? rawIndex : 0;
    const delta = record.delta as Record<string, unknown> | undefined;
    if (!delta) return;
    if (typeof delta.text === 'string' && delta.text) emit({ type: 'delta', text: delta.text });
    const reasoning = delta.reasoningContent as Record<string, unknown> | undefined;
    if (reasoning) {
      if (typeof reasoning.text === 'string' && reasoning.text) emit({ type: 'thinking', text: reasoning.text });
      if (typeof reasoning.signature === 'string' && reasoning.signature) {
        emit({ type: 'thinking_signed', text: '', signature: reasoning.signature });
      }
    }
    const toolUse = delta.toolUse as Record<string, unknown> | undefined;
    if (toolUse && typeof toolUse.input === 'string' && toolUse.input) {
      const pending = state.toolUses.get(index);
      if (pending) {
        pending.input += toolUse.input;
        emit({ type: 'tool_call_delta', id: pending.id, argumentsDelta: toolUse.input });
      }
    }
    return;
  }
  if (event.contentBlockStop && typeof event.contentBlockStop === 'object') {
    const stopRecord = event.contentBlockStop as Record<string, unknown>;
    const rawIndex = stopRecord.contentBlockIndex;
    const index = typeof rawIndex === 'number' ? rawIndex : 0;
    const pending = state.toolUses.get(index);
    if (pending) {
      state.toolUses.delete(index);
      let args: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(pending.input || '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
      } catch {
        args = {};
      }
      emit({ type: 'tool_call_end', id: pending.id, arguments: args });
    }
    return;
  }
  if (event.messageStop && typeof event.messageStop === 'object') {
    const stopReason = (event.messageStop as Record<string, unknown>).stopReason;
    if (typeof stopReason === 'string') {
      state.finishReason = CONVERSE_STOP_REASON_MAP[stopReason] ?? 'stop';
    }
    return;
  }
  if (event.metadata && typeof event.metadata === 'object') {
    const usage = (event.metadata as Record<string, unknown>).usage as Record<string, unknown> | undefined;
    if (usage && typeof usage.inputTokens === 'number' && typeof usage.outputTokens === 'number') {
      state.usage = { tokensIn: usage.inputTokens, tokensOut: usage.outputTokens };
      emit({ type: 'usage', provider: BEDROCK_PROVIDER_ID, model, tokensIn: usage.inputTokens, tokensOut: usage.outputTokens });
    }
    return;
  }
  // Événements d'exception amont (throttlingException, validationException, …)
  const exceptionKey = Object.keys(event).find((key) => key.endsWith('Exception'));
  if (exceptionKey) {
    const detail = event[exceptionKey];
    const message =
      detail && typeof detail === 'object' && typeof (detail as Record<string, unknown>).message === 'string'
        ? (detail as Record<string, unknown>).message
        : exceptionKey;
    throw new UpstreamHttpError(400, `Amazon Bedrock API error: ${message}`);
  }
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

async function readUpstreamErrorMessage(response: Response): Promise<string> {
  const errorBody = await response.text().catch(() => '');
  if (!errorBody) return 'Unknown error';
  try {
    const data: unknown = JSON.parse(errorBody);
    if (data && typeof data === 'object') {
      const message = (data as Record<string, unknown>).message ?? (data as Record<string, unknown>).Message;
      if (typeof message === 'string' && message.length > 0) return message;
      const err = (data as Record<string, unknown>).error;
      if (err && typeof err === 'object' && typeof (err as Record<string, unknown>).message === 'string')
        return (err as Record<string, unknown>).message as string;
    }
    return String(data);
  } catch {
    return errorBody;
  }
}

export class BedrockProviderAdapter implements ILLMProviderAdapter {
  readonly provider = BEDROCK_PROVIDER_ID;
  readonly capabilities = ['chat', 'stream', 'tools', 'vision', 'reasoning', 'json_schema'];

  /**
   * US-J9-04 : normalisation pilotée par le descripteur du modèle (règles
   * `checkCompatibility`/`disables`) — déléguée au contrat, jamais de règle en dur.
   */
  normalizeRequest(req: UnifiedChatRequest, descriptor: ModelDescriptor): NormalizeRequestResult {
    return normalizeUnifiedRequest(descriptor, req);
  }

  async *streamChat(req: UnifiedChatRequest, credentialValue: string, signal: AbortSignal): AsyncIterable<UnifiedStreamChunk> {
    if (!credentialValue) throw new LlmProxyError(LLMProxyErrorCode.PROVIDER_KEY_INVALID, 'Credential Amazon Bedrock manquante.');
    const credential = parseBedrockCredential(credentialValue);

    // US-J9-04 : normalisation jamais silencieuse — ajustements émis en 1er chunk.
    const { request: nReq, adjustments } = this.normalizeRequest(req, resolveModelDescriptor(this.provider, req.model));
    if (adjustments.length > 0) {
      logger.info('[BedrockAdapter] normalizeRequest : ajustements appliqués et remontés', {
        model: req.model,
        fields: adjustments.map((a) => a.field),
        rules: adjustments.map((a) => a.rule),
      });
      yield { type: 'normalization_adjustments', model: req.model, adjustments };
    }

    const body = JSON.stringify(bedrockBuildBody(nReq));
    const url = bedrockConverseStreamUrl(credential.region, nReq.model);
    const signed = signRequest({
      method: 'POST',
      url,
      headers: { 'Content-Type': 'application/json', Accept: 'application/vnd.amazon.eventstream' },
      body,
      service: 'bedrock-runtime',
      region: credential.region,
      credentials: credential,
    });

    let response: Response;
    try {
      response = await fetch(signed.url, { method: 'POST', headers: signed.headers, body, signal });
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    }
    if (!response.ok) {
      const message = await readUpstreamErrorMessage(response);
      throw new UpstreamHttpError(response.status, `Amazon Bedrock API error: ${response.status} - ${message}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('Could not get reader from response body.');

    const state: BedrockStreamState = { toolUses: new Map() };
    let buffer = Buffer.alloc(0);

    const flushEvents = function* (events: Record<string, unknown>[]): Generator<UnifiedStreamChunk> {
      for (const event of events) {
        const pending: UnifiedStreamChunk[] = [];
        bedrockParseEvent(event, state, (c) => pending.push(c), req.model);
        yield* pending;
      }
    };

    try {
      while (true) {
        if (signal.aborted) return;
        const { done, value } = await reader.read();
        if (done) break;
        buffer = Buffer.concat([buffer, Buffer.from(value)]);
        const { events, consumed } = decodeEventStreamFrames(buffer);
        buffer = buffer.subarray(consumed);
        for (const chunk of flushEvents(events)) yield chunk;
      }
      if (signal.aborted) return;
      if (buffer.length > 0) {
        const { events } = decodeEventStreamFrames(buffer);
        for (const chunk of flushEvents(events)) yield chunk;
      }
      for (const pending of state.toolUses.values()) {
        let args: Record<string, unknown> = {};
        try {
          const parsed: unknown = JSON.parse(pending.input || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
        } catch {
          args = {};
        }
        yield { type: 'tool_call_end', id: pending.id, arguments: args };
      }
      yield { type: 'done', finishReason: state.finishReason ?? (state.toolUses.size > 0 ? 'tool_calls' : 'stop') };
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
   * Validation réelle côté serveur : `ListFoundationModels` (plan de contrôle
   * `bedrock.<region>.amazonaws.com`, service SigV4 `bedrock`) signé avec la
   * credential vault. 200 -> valide + capabilities ; sinon `{ valid: false }`.
   * Jamais de log de la credential.
   */
  async validateKey(credentialValue: string): Promise<ValidateKeyResult> {
    if (!credentialValue) return { valid: false };
    let credential: BedrockCredential;
    try {
      credential = parseBedrockCredential(credentialValue);
    } catch {
      return { valid: false };
    }
    try {
      const signed = signRequest({
        method: 'GET',
        url: bedrockListModelsUrl(credential.region),
        headers: { Accept: 'application/json' },
        body: '',
        service: 'bedrock',
        region: credential.region,
        credentials: credential,
      });
      const response = await fetch(signed.url, { method: 'GET', headers: signed.headers });
      if (!response.ok) return { valid: false };
      return { valid: true, capabilities: [...this.capabilities] };
    } catch {
      return { valid: false };
    }
  }
}

export function createBedrockProviderAdapter(): BedrockProviderAdapter {
  return new BedrockProviderAdapter();
}
