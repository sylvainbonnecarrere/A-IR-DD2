/**
 * @file gemini.adapter.ts
 * @description Adapter Gemini du proxy LLM unifié (J8-SEC / US-SEC-04, pilote 3)
 * via le SDK **`@google/genai` côté serveur** (dernière version stable). LIFT &
 * SHIFT fidèle de `services/geminiService.ts` (front, `generateContentStream`) :
 * même mapping history -> `Content[]` (user/model/function), même config
 * (`systemInstruction` avec wrap par format, `responseMimeType` json,
 * `tools: [{ functionDeclarations }]`, `thinkingLevel: 'high'` pour les modèles
 * `gemini-3`), mêmes functionCalls (id généré côté client comme le front).
 *
 * Mapping de sortie : les parts `text` non-`thought` -> chunks `delta` (identique
 * au getter `text` du SDK, donc au texte vu par le front) ; les parts `thought`
 * -> chunk `thinking` (canal optionnel US-SEC-03b, ignoré par défaut côté front).
 *
 * RÉGLE ZERO-SECRET : la clé n'est reçue que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` (passée au constructeur
 * du client SDK uniquement) — jamais stockée dans l'adapter, jamais loggée.
 */
// `@google/genai` v3 est un package ESM ("type": "module") : chargement par
// import dynamique (le backend est CommonJS). Les types du SDK sont décrits
// localement (structurellement équivalents) pour rester indépendant de la
// résolution ESM/CJS.
interface GenaiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { name?: string; args?: Record<string, unknown> };
  functionResponse?: { name?: string; response?: Record<string, unknown> };
}
interface GenaiContent {
  role?: string;
  parts?: GenaiPart[];
}
interface GenaiFunctionDeclaration {
  name?: string;
  description?: string;
  parameters?: unknown;
}
interface GenaiConfig {
  systemInstruction?: string;
  responseMimeType?: string;
  tools?: Array<{ functionDeclarations?: GenaiFunctionDeclaration[] }>;
  thinkingLevel?: string;
}

import type { ILLMProviderAdapter, ValidateKeyResult } from '../../../domain/llm/llmProviderRegistry.types';
import type { UnifiedChatMessage, UnifiedChatRequest, UnifiedTool } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedFinishReason, UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import { LLMProxyErrorCode, LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import type { ModelDescriptor } from '../../../domain/llm/modelDescriptor';
import type { NormalizeRequestResult } from '../../../domain/llm/normalization.contract';
import { normalizeUnifiedRequest } from '../../../domain/llm/normalization.contract';
import { resolveModelDescriptor } from '../../../domain/llm/modelRegistry.curated';
import { UpstreamHttpError } from './upstreamHttpError';
import { logger } from '../../logger';
import { mapFinishReason, safeParseToolArguments } from './openaiCompatible.adapter';

export const GEMINI_PROVIDER_ID = 'gemini';

/** Wording de l'instruction de wrap spécifique au front Gemini (différent d'OpenAI). */
const GEMINI_WRAP_INSTRUCTION = (format: string): string =>
  `IMPORTANT: You MUST format your entire response as valid ${format}. Do not include any text, code fences, or explanations before or after the content.`;

/** Forme structurelle minimale des chunks `GenerateContentResponse` utilisée par l'adapter. */
export interface GeminiStreamChunkLike {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    finishReason?: string;
  }>;
  functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export interface GeminiClientLike {
  models: {
    generateContentStream(params: {
      model: string;
      contents: GenaiContent[];
      config?: GenaiConfig;
    }): Promise<AsyncGenerator<GeminiStreamChunkLike>>;
    list(): Promise<unknown>;
  };
}

export interface GeminiProviderAdapterDeps {
  createClient?: (apiKey: string) => GeminiClientLike | Promise<GeminiClientLike>;
}

async function createGeminiClient(apiKey: string): Promise<GeminiClientLike> {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey });
  return ai as unknown as GeminiClientLike;
}

/** Lift & shift de `formatTools` (front) : tools -> `{ functionDeclarations }`. */
const formatTools = (tools?: UnifiedTool[]): { functionDeclarations: GenaiFunctionDeclaration[] } | undefined => {
  if (!tools || tools.length === 0) return undefined;
  return {
    functionDeclarations: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    })),
  };
};

const safeParseJsonObject = (raw: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // Repli résilient : le front faisait JSON.parse (échec global du flux) sur un
    // résultat d'outil invalide ; on retombe sur `{ text }` (comportement normal identique).
  }
  return { text: raw };
};

/**
 * Lift & shift de `formatHistory` (front) depuis `UnifiedChatMessage[]` :
 * - `system` -> fusionné dans le systemInstruction (jamais dans contents) ;
 * - `user` -> `{ role: 'user', parts: [{ text }] }` (multimodal hors contrat, J9-LLM) ;
 * - `assistant` avec toolCalls -> `role: 'model'` + parts `functionCall` (args = arguments parsés) ;
 * - `assistant` sinon -> `role: 'model'` + part text (ignoré si vide, idem front) ;
 * - `tool` -> `role: 'function'` + part `functionResponse`.
 */
const formatHistory = (messages: UnifiedChatMessage[], systemParts: string[]): GenaiContent[] => {
  const contents: GenaiContent[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      if (msg.content) systemParts.push(msg.content);
      continue;
    }
    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.content }] });
    } else if (msg.role === 'assistant') {
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        contents.push({
          role: 'model',
          parts: msg.toolCalls.map((tc) => ({ functionCall: { name: tc.name, args: tc.arguments } })),
        });
      } else if (msg.content) {
        contents.push({ role: 'model', parts: [{ text: msg.content }] });
      }
    } else if (msg.role === 'tool') {
      contents.push({
        role: 'function',
        parts: [{ functionResponse: { name: msg.name ?? '', response: safeParseJsonObject(msg.content) } }],
      });
    }
  }

  return contents;
};

/** Lift & shift du bloc config du front (systemInstruction wrap, json, tools, thinkingLevel gemini-3). */
const buildConfig = (
  req: UnifiedChatRequest,
  systemParts: string[],
  formattedTools: { functionDeclarations: GenaiFunctionDeclaration[] } | undefined,
): GenaiConfig => {
  let finalSystemInstruction = systemParts.join('\n\n');
  if (req.outputConfig?.format && req.outputConfig.format !== 'json') {
    finalSystemInstruction =
      (finalSystemInstruction ? `${finalSystemInstruction}\n\n` : '') + GEMINI_WRAP_INSTRUCTION(req.outputConfig.format);
  }

  const config: GenaiConfig = {};
  if (finalSystemInstruction) config.systemInstruction = finalSystemInstruction;
  if (req.outputConfig?.format === 'json') config.responseMimeType = 'application/json';
  if (formattedTools) config.tools = [formattedTools];
  // Gemini 3 specific: thinking_level for reasoning models (idem front)
  if (req.model.includes('gemini-3')) config.thinkingLevel = 'high';
  return config;
};

/** Mappe une erreur SDK GenAI vers `UpstreamHttpError(status, message)` quand un statut est disponible. */
function mapSdkError(error: unknown): Error {
  const status = (error as { status?: unknown }).status ?? (error as { error?: { code?: unknown } }).error?.code ?? undefined;
  if (typeof status === 'number') {
    const message = error instanceof Error ? error.message : String(error);
    return new UpstreamHttpError(status, `Gemini API error: ${status} - ${message}`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

const FINISH_REASON_GEMINI_MAP: Record<string, UnifiedFinishReason> = {
  STOP: 'stop',
  MAX_TOKENS: 'length',
  TOOL_CALLS: 'tool_calls',
  FUNCTION_CALL: 'tool_calls',
  SAFETY: 'error',
  RECITATION: 'error',
  BLOCKLIST: 'error',
  PROHIBITED_CONTENT: 'error',
  MALFORMED_FUNCTION_CALL: 'error',
};

export class GeminiProviderAdapter implements ILLMProviderAdapter {
  readonly provider = GEMINI_PROVIDER_ID;
  readonly capabilities = ['chat', 'stream', 'tools', 'vision', 'web_search'];

  constructor(private readonly deps: GeminiProviderAdapterDeps = {}) {}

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
    if (!apiKey) throw new LlmProxyError(LLMProxyErrorCode.PROVIDER_KEY_INVALID, 'API key is required for Gemini service');

    // US-J9-04 : normalisation jamais silencieuse — ajustements loggés (champs
    // + règles uniquement, jamais de valeur de secret) puis émis en 1er chunk.
    const { request: nReq, adjustments } = this.normalizeRequest(req, resolveModelDescriptor(this.provider, req.model));
    if (adjustments.length > 0) {
      logger.info('[GeminiAdapter] normalizeRequest : ajustements appliqués et remontés', {
        model: req.model,
        fields: adjustments.map((a) => a.field),
        rules: adjustments.map((a) => a.rule),
      });
      yield { type: 'normalization_adjustments', model: req.model, adjustments };
    }

    const createClient = this.deps.createClient ?? createGeminiClient;
    const client = await createClient(apiKey);

    const systemParts: string[] = [];
    if (nReq.systemPrompt) systemParts.push(nReq.systemPrompt);
    const contents = formatHistory(nReq.messages, systemParts);
    const config = buildConfig(nReq, systemParts, formatTools(nReq.tools));

    let stream: AsyncGenerator<GeminiStreamChunkLike>;
    try {
      stream = await client.models.generateContentStream({
        model: req.model,
        contents,
        ...(Object.keys(config).length > 0 && { config }),
      });
    } catch (error) {
      if (signal.aborted) return;
      throw mapSdkError(error);
    }

    let finishReason: string | undefined;
    let usage: { tokensIn: number; tokensOut: number } | undefined;

    try {
      for await (const chunk of stream) {
        if (signal.aborted) return;

        if (chunk.functionCalls && chunk.functionCalls.length > 0) {
          // Lift & shift : le front émet les toolCalls complets puis termine le flux.
          for (const fc of chunk.functionCalls) {
            // Gemini SDK does not provide an ID for streaming tool calls yet (idem front).
            const id = fc.id ?? `tool-call-${Date.now()}-${Math.random()}`;
            const argsRaw = JSON.stringify(fc.args ?? {});
            yield { type: 'tool_call_start', id, name: fc.name ?? '' };
            yield { type: 'tool_call_delta', id, argumentsDelta: argsRaw };
            yield { type: 'tool_call_end', id, arguments: safeParseToolArguments(argsRaw) };
          }
          const um = chunk.usageMetadata;
          if (um) {
            yield {
              type: 'usage',
              provider: this.provider,
              model: req.model,
              tokensIn: um.promptTokenCount ?? 0,
              tokensOut: um.candidatesTokenCount ?? 0,
            };
          }
          yield { type: 'done', finishReason: 'tool_calls' };
          return;
        }

        const parts = chunk.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          if (typeof part.text === 'string' && part.text) {
            if (part.thought === true) {
              yield { type: 'thinking', text: part.text };
            } else {
              yield { type: 'delta', text: part.text };
            }
          }
        }
        const reason = chunk.candidates?.[0]?.finishReason;
        if (typeof reason === 'string' && reason) finishReason = reason;
        const um = chunk.usageMetadata;
        if (um) usage = { tokensIn: um.promptTokenCount ?? 0, tokensOut: um.candidatesTokenCount ?? 0 };
      }
    } catch (error) {
      if (signal.aborted) return;
      throw mapSdkError(error);
    }

    if (signal.aborted) return;
    if (usage) {
      yield { type: 'usage', provider: this.provider, model: req.model, tokensIn: usage.tokensIn, tokensOut: usage.tokensOut };
    }
    let finish: UnifiedFinishReason = 'stop';
    if (finishReason) {
      finish = FINISH_REASON_GEMINI_MAP[finishReason.toUpperCase()] ?? mapFinishReason(finishReason.toLowerCase(), false);
    }
    yield { type: 'done', finishReason: finish };
  }

  /**
   * Validation réelle de la clé côté serveur via le SDK (`models.list`) ;
   * succès → valide + capabilities, erreur → `{ valid: false }`. Jamais de log de la clé.
   */
  async validateKey(apiKey: string): Promise<ValidateKeyResult> {
    if (!apiKey) return { valid: false };
    try {
      const createClient = this.deps.createClient ?? createGeminiClient;
      const client = await createClient(apiKey);
      await client.models.list();
      return { valid: true, capabilities: [...this.capabilities] };
    } catch {
      return { valid: false };
    }
  }
}

export function createGeminiProviderAdapter(deps?: GeminiProviderAdapterDeps): GeminiProviderAdapter {
  return new GeminiProviderAdapter(deps);
}
