/**
 * @file openai.adapter.ts
 * @description Adapter OpenAI du proxy LLM unifié (J8-SEC / US-SEC-04, pilote 2)
 * via le **SDK officiel `openai` côté serveur**. LIFT & SHIFT fidèle de
 * `services/openAIService.ts` (front) : mêmes messages (system en tête, assistant
 * `content: null` + `tool_calls`, rôle `tool`), même body (`stream: true`,
 * `tools`/`tool_choice: 'auto'`, `response_format` json), même accumulation des
 * `delta.tool_calls` indexés — seul le mapping de sortie change (chunks
 * `UnifiedStreamChunk` au lieu de `{ response } | { error }`).
 *
 * Déviation documentée : `stream_options: { include_usage: true }` est ajouté
 * pour alimenter le chunk `usage` (audit d'usage du proxy, comme le pilote
 * Anthropic) — aucun nouveau modèle ni tool.
 *
 * RÉGLE ZERO-SECRET : la clé n'est reçue que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` (elle n'est passée
 * qu'au constructeur du client SDK, jamais stockée dans l'adapter, jamais loggée).
 */
import OpenAI, { APIError } from 'openai';

import type { ILLMProviderAdapter, ValidateKeyResult } from '../../../domain/llm/llmProviderRegistry.types';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import { LLMProxyErrorCode, LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import type { ModelDescriptor } from '../../../domain/llm/modelDescriptor';
import type { NormalizeRequestResult } from '../../../domain/llm/normalization.contract';
import { normalizeUnifiedRequest } from '../../../domain/llm/normalization.contract';
import { resolveModelDescriptor } from '../../../domain/llm/modelRegistry.curated';
import { UpstreamHttpError } from './upstreamHttpError';
import { logger } from '../../logger';
import {
  applyDefaultOpenAIChunk,
  defaultBuildBody,
  defaultExtractUsage,
  defaultFormatMessages,
  finalizeOpenAIStream,
  resolveSystemPrompt,
  type OpenAICompatibleMessage,
  type OpenAICompatibleStreamState,
} from './openaiCompatible.adapter';

const OPENAI_BASE_URL = 'https://api.openai.com/v1';

export const OPENAI_PROVIDER_ID = 'openai';

/** Forme structurelle minimale du chunk de stream SDK utilisée par l'adapter. */
export interface OpenAIStreamChunkLike {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
    };
    finish_reason?: string | null;
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

/**
 * Port du client SDK (permet d'injecter un fake en test sans mocker le module).
 * Le vrai client `openai` y est conforme structurellement.
 */
export interface OpenAISdkClientLike {
  chat: {
    completions: {
      create(body: Record<string, unknown>, options?: { signal?: AbortSignal | null }): Promise<AsyncIterable<OpenAIStreamChunkLike>>;
    };
  };
  models: {
    list(options?: { signal?: AbortSignal | null }): Promise<unknown>;
  };
}

export interface OpenAIProviderAdapterDeps {
  createClient?: (apiKey: string) => OpenAISdkClientLike;
}

/** Client réel : SDK officiel, baseURL OpenAI, retries 429 du SDK (x3, comme le `fetchWithRetry` du front). */
function createOpenAIClient(apiKey: string): OpenAISdkClientLike {
  const client = new OpenAI({ apiKey, baseURL: OPENAI_BASE_URL, maxRetries: 3 });
  return client as unknown as OpenAISdkClientLike;
}

/** Mappe une erreur SDK vers `UpstreamHttpError(status, message)` (mappée par le proxy). */
function mapSdkError(error: unknown): Error {
  if (error instanceof APIError) {
    const body = error.error as { error?: { message?: unknown } } | undefined;
    const detail = body?.error?.message;
    const message = typeof detail === 'string' && detail.length > 0 ? detail : error.message;
    return new UpstreamHttpError(error.status ?? 502, `OpenAI API error: ${error.status} - ${message}`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

/** Lift & shift du body du front + `stream_options.include_usage` (chunk `usage` du contrat). */
function buildBody(req: UnifiedChatRequest, messages: OpenAICompatibleMessage[]): Record<string, unknown> {
  const body = defaultBuildBody(req, messages, 'response_format');
  body.stream_options = { include_usage: true };
  // US-J9-05 : reasoning natif des modèles gpt-5.x — `reasoning_effort` transmis
  // tel quel ('none' = aucun champ émis, comportement par défaut inchangé).
  if (req.outputConfig?.reasoningEffort && req.outputConfig.reasoningEffort !== 'none') {
    body.reasoning_effort = req.outputConfig.reasoningEffort;
  }
  return body;
}

export class OpenAIProviderAdapter implements ILLMProviderAdapter {
  readonly provider = OPENAI_PROVIDER_ID;
  readonly capabilities = ['chat', 'stream', 'tools', 'vision'];

  constructor(private readonly deps: OpenAIProviderAdapterDeps = {}) {}

  /**
   * US-J9-04 : normalisation de la requête AVANT l'appel HTTP sortant, pilotée
   * par le descripteur (règles `checkCompatibility`/`disables`). Ajustements
   * retournés pour être émis en chunk `normalization_adjustments` (jamais en
   * silence).
   */
  normalizeRequest(req: UnifiedChatRequest, descriptor: ModelDescriptor): NormalizeRequestResult {
    return normalizeUnifiedRequest(descriptor, req);
  }

  async *streamChat(req: UnifiedChatRequest, apiKey: string, signal: AbortSignal): AsyncIterable<UnifiedStreamChunk> {
    if (!apiKey) throw new LlmProxyError(LLMProxyErrorCode.PROVIDER_KEY_INVALID, 'API Key for OpenAI is missing.');

    // US-J9-04 : normalisation jamais silencieuse — ajustements loggés (champs
    // + règles uniquement, jamais de valeur de secret) puis émis en 1er chunk.
    const { request: nReq, adjustments } = this.normalizeRequest(req, resolveModelDescriptor(this.provider, req.model));
    if (adjustments.length > 0) {
      logger.info('[OpenAIAdapter] normalizeRequest : ajustements appliqués et remontés', {
        model: req.model,
        fields: adjustments.map((a) => a.field),
        rules: adjustments.map((a) => a.rule),
      });
      yield { type: 'normalization_adjustments', model: req.model, adjustments };
    }

    const createClient = this.deps.createClient ?? createOpenAIClient;
    const client = createClient(apiKey);

    const systemPrompt = resolveSystemPrompt(nReq, {});
    const messages = defaultFormatMessages({ ...nReq, systemPrompt });
    const body = buildBody(nReq, messages);

    let stream: AsyncIterable<OpenAIStreamChunkLike>;
    try {
      stream = await client.chat.completions.create(body, { signal });
    } catch (error) {
      if (signal.aborted) return;
      throw mapSdkError(error);
    }

    const state: OpenAICompatibleStreamState = { toolCalls: [] };

    try {
      for await (const rawChunk of stream) {
        if (signal.aborted) return;
        const chunk = rawChunk as unknown as Record<string, unknown>;
        const pending: UnifiedStreamChunk[] = [];
        applyDefaultOpenAIChunk(chunk, { emit: (c) => pending.push(c), state, provider: this.provider, model: req.model });
        const usage = defaultExtractUsage(chunk);
        if (usage) state.usage = usage;
        for (const c of pending.splice(0, pending.length)) yield c;
      }
    } catch (error) {
      if (signal.aborted) return;
      throw mapSdkError(error);
    }

    if (signal.aborted) return;
    for (const chunk of finalizeOpenAIStream(state, this.provider, req.model)) yield chunk;
  }

  /**
   * Validation réelle de la clé côté serveur via le SDK (`models.list`) ;
   * succès → valide + capabilities, erreur (401…) → `{ valid: false }`. Jamais de log de la clé.
   */
  async validateKey(apiKey: string): Promise<ValidateKeyResult> {
    if (!apiKey) return { valid: false };
    try {
      const createClient = this.deps.createClient ?? createOpenAIClient;
      await createClient(apiKey).models.list();
      return { valid: true, capabilities: [...this.capabilities] };
    } catch {
      return { valid: false };
    }
  }
}

export function createOpenAIProviderAdapter(deps?: OpenAIProviderAdapterDeps): OpenAIProviderAdapter {
  return new OpenAIProviderAdapter(deps);
}
