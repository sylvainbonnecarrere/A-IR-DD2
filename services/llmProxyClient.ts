/**
 * @file services/llmProxyClient.ts
 * @description Client front UNIQUE du proxy LLM (J8-SEC / US-SEC-05, zero-secret
 * browser) : toutes les requêtes LLM cloud passent par `POST /api/llm/completions`
 * (SSE `text/event-stream`, contrat `UnifiedStreamChunk`) ou en JSON agrégé
 * (`stream: false`). AUCUNE clé API fournisseur n'entre ici : seul le JWT de
 * session (Bearer) est attaché, la clé reste chiffrée côté serveur.
 *
 * - SSE : `fetch` + `ReadableStream`, parsing frame par frame (`event:`/`data:`),
 *   terminaison propre sur chunk `done`/`error` OU sur fin de stream (Qwen n'envoie
 *   pas de `[DONE]`).
 * - Abort : `AbortController` interne relié au signal appelant — `abort()` fait
 *   `reader.cancel()` + abort du fetch : la socket se ferme, le serveur détecte
 *   `res.on('close')` et coupe le flux amont (bouton Stop = stop facturation).
 * - 401 : refresh du token de session une fois, puis erreur claire
 *   `UNAUTHENTICATED` (pas de retry infini).
 * - Erreurs mappées en `{ code, retryable }` (contrat `llmProxyErrors`).
 * - Fallback `stream: false` : réponse JSON agrégée `UnifiedChatResponse`.
 * - Credentials write-only : `POST /api/llm/credentials` (jamais renvoyée),
 *   `POST /api/llm/credentials/test`, `GET /api/llm/credentials/status`
 *   (`maskedHint`/`capabilities`), `DELETE /api/llm/credentials/:provider`.
 *
 * Ce fichier est le SEUL endroit du front autorisé à parler à `/api/llm/*` pour
 * les providers cloud (garde-fou CI `scripts/ci/guard-no-provider-fetch.mjs` :
 * aucun `fetch` vers un domaine fournisseur hors ce fichier et hors la règle
 * locaux loopback).
 */

import { buildBackendUrl } from '../config/api.config';
import { readStoredAuthDataForSession, refreshStoredSessionAccessToken } from '../utils/authSessionService';
import type { ChatMessage, LLMProvider, OutputConfig, Tool } from '../types';
import type { ToolRegistryReadModel } from '../types/function.types';
import type { ILLMAdapter, LLMRequest, LLMResponse } from './adapters/ILLMAdapter';
import type { ParsedToolCall } from './llm/ToolCallParser';

// ── Contrat unifié (miroir front du contrat figé backend/src/domain/llm/) ──

export type UnifiedRole = 'system' | 'user' | 'assistant' | 'tool';

export interface UnifiedToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface UnifiedChatMessage {
  role: UnifiedRole;
  content?: string;
  toolCalls?: UnifiedToolCall[];
  toolCallId?: string;
  name?: string;
}

export interface UnifiedTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export type UnifiedOutputFormat = 'text' | 'json' | 'xml' | 'yaml' | 'markdown' | 'html' | 'code';

export interface UnifiedOutputConfig {
  format?: UnifiedOutputFormat;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  stopSequences?: string[];
  // US-J9-04 (ajouts rétrocompatibles) : champs legacy — la normalisation
  // serveur s'appuie dessus (ex. temperature retirée si reasoningEffort réglé).
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  thinkingBudgetTokens?: number;
}

/**
 * US-J9-04 : ajustement de normalisation appliqué côté serveur par l'adapter
 * avant l'appel provider (champ, ancienne→nouvelle valeur, raison) — remonté
 * pour être affiché à l'utilisateur, JAMAIS appliqué en silence. Valeurs de
 * configuration uniquement, jamais de secret.
 */
export interface NormalizationAdjustment {
  field: string;
  rule: string;
  reason: string;
  previousValue?: unknown;
  newValue?: unknown;
}

export interface ProxyCompletionRequest {
  provider: string;
  model: string;
  messages: UnifiedChatMessage[];
  tools?: UnifiedTool[];
  systemPrompt?: string;
  outputConfig?: UnifiedOutputConfig;
  stream?: boolean;
  requestId?: string;
  runId?: string;
  workspaceId?: string;
  agentInstanceId?: string;
}

/** Source média d'une part multimodale (miroir de `UnifiedMediaSource` backend, US-J9-03). */
export interface UnifiedMediaSource {
  kind: 'base64' | 'url';
  data?: string;
  url?: string;
  mimeType?: string;
}

/** Part de contenu multimodal (miroir de `UnifiedContentPart` backend, US-J9-03). */
export type UnifiedContentPart =
  | { type: 'text'; text: string; metadata?: Record<string, unknown> }
  | { type: 'image' | 'pdf' | 'audio'; source: UnifiedMediaSource; metadata?: Record<string, unknown> };

export type UnifiedStreamChunk =
  | { type: 'delta'; text: string }
  | { type: 'thinking'; text: string }
  // US-J9-03/08 : thinking signé (signature conservée, jamais réémise dans un `delta`).
  | { type: 'thinking_signed'; text: string; signature: string }
  // US-J9-03/08 : part de contenu multimodal émise en flux.
  | { type: 'content_part'; part: UnifiedContentPart }
  | { type: 'tool_call_start'; id: string; name: string }
  | { type: 'tool_call_delta'; id: string; argumentsDelta: string }
  | { type: 'tool_call_end'; id: string; arguments: Record<string, unknown> }
  | { type: 'usage'; provider: string; model: string; tokensIn: number; tokensOut: number }
  // US-J9-04 : premier chunk émis quand l'adapter a normalisé la requête.
  | { type: 'normalization_adjustments'; model: string; adjustments: NormalizationAdjustment[] }
  | { type: 'error'; code: string; message: string; retryable: boolean }
  // US-J9-16 : `budget_exceeded` = run stoppé par le proxy au dépassement du plafond de l'instance.
  | { type: 'done'; finishReason: 'stop' | 'tool_calls' | 'length' | 'error' | 'aborted' | 'budget_exceeded' };

export interface UnifiedUsage {
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
}

export interface UnifiedChatResponse {
  provider: string;
  model: string;
  // US-J9-16 : miroir du contrat backend `UnifiedFinishReasonSchema` (ajout `budget_exceeded`).
  finishReason: 'stop' | 'tool_calls' | 'length' | 'error' | 'aborted' | 'budget_exceeded';
  text: string;
  toolCalls: UnifiedToolCall[];
  usage?: UnifiedUsage;
  // US-J9-04 : ajustements de normalisation remontés en mode non-stream.
  normalizationAdjustments?: NormalizationAdjustment[];
}

// ── Erreurs proxy : codes stables + retryable (miroir llmProxyErrors.ts) ──

export const LLM_PROXY_ERROR_CODES = [
  'INVALID_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'PROVIDER_NOT_CONFIGURED',
  'PROVIDER_KEY_INVALID',
  'RATE_LIMITED',
  'PROVIDER_UPSTREAM_ERROR',
  'STREAM_ABORTED',
  'CREDENTIALS_ENDPOINT_REMOVED',
] as const;
export type LlmProxyErrorCode = (typeof LLM_PROXY_ERROR_CODES)[number];

const RETRYABLE_CODES: ReadonlySet<string> = new Set(['RATE_LIMITED', 'PROVIDER_UPSTREAM_ERROR']);

export class LlmProxyClientError extends Error {
  readonly code: LlmProxyErrorCode | string;
  readonly retryable: boolean;
  readonly httpStatus?: number;

  constructor(code: LlmProxyErrorCode | string, message: string, opts?: { retryable?: boolean; httpStatus?: number }) {
    super(message);
    this.name = 'LlmProxyClientError';
    this.code = code;
    this.retryable = opts?.retryable ?? RETRYABLE_CODES.has(code);
    this.httpStatus = opts?.httpStatus;
  }
}

// ── Credentials write-only (contrat credentials.contract.ts) ──

export interface CredentialStatus {
  provider: string;
  hasKey: boolean;
  maskedHint?: string;
  isValid?: boolean;
  capabilities?: string[];
  updatedAt?: string;
}

export interface CreateCredentialResult {
  provider: string;
  hasKey: true;
  maskedHint: string;
  updatedAt: string;
}

export interface TestCredentialResult {
  valid: boolean;
  provider: string;
  maskedHint?: string;
  capabilities?: string[];
}

// ── Mapping front → contrat unifié ──

/** Id logique du provider côté registre backend (normalisé en minuscules + alias). */
export function toProxyProviderId(provider: string): string {
  return provider.trim().toLowerCase();
}

function parseToolCallArguments(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : { raw };
  } catch {
    return { raw };
  }
}

/**
 * ChatMessage front → UnifiedChatMessage (contrat text-only) :
 * - sender `user`/`agent`/`tool`/`tool_result` → role `user`/`assistant`/`tool` ;
 * - `toolCalls[].arguments` (string JSON) → objet parsé ;
 * - préambule `fileContent` (Mistral) fusionné dans `content` (insight-03 US-SEC-04 §6) ;
 * - image/documents : multimodal hors contrat (J9-LLM) → marqueur textuel, jamais de base64.
 */
export function chatMessageToUnified(message: ChatMessage): UnifiedChatMessage {
  const role: UnifiedRole = message.sender === 'user' ? 'user' : message.sender === 'agent' ? 'assistant' : 'tool';
  let content = message.text ?? '';

  if (message.fileContent) {
    const header = `[Fichier: ${message.filename ?? 'document'}]`;
    content = content ? `${content}\n\n${header}\n${message.fileContent}` : `${header}\n${message.fileContent}`;
  } else if (message.image) {
    content = content
      ? `${content}\n\n[Image jointe: ${message.filename ?? 'image'} — non transmise, multimodal J9-LLM]`
      : `[Image jointe: ${message.filename ?? 'image'} — non transmise, multimodal J9-LLM]`;
  } else if (message.document) {
    content = content
      ? `${content}\n\n[Document joint: ${message.filename ?? 'document'} — non transmis, multimodal J9-LLM]`
      : `[Document joint: ${message.filename ?? 'document'} — non transmis, multimodal J9-LLM]`;
  }

  const unified: UnifiedChatMessage = { role, content };
  if (role === 'tool') {
    if (message.toolCallId) unified.toolCallId = message.toolCallId;
    if (message.toolName) unified.name = message.toolName;
  }
  if (message.toolCalls && message.toolCalls.length > 0) {
    unified.toolCalls = message.toolCalls.map((toolCall) => ({
      id: toolCall.id,
      name: toolCall.name,
      arguments: parseToolCallArguments(toolCall.arguments),
    }));
  }
  return unified;
}

export function toUnifiedMessages(messages: ChatMessage[] | undefined): UnifiedChatMessage[] {
  return (messages ?? []).map(chatMessageToUnified);
}

export function toolToUnifiedTool(tool: Tool): UnifiedTool {
  return { name: tool.name, description: tool.description, inputSchema: (tool.parameters ?? {}) as Record<string, unknown> };
}

export function toolRegistryToUnifiedTool(tool: ToolRegistryReadModel): UnifiedTool {
  return { name: tool.name, description: tool.description, inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown> };
}

const OUTPUT_FORMAT_MAP: Record<string, UnifiedOutputFormat> = {
  text: 'text',
  json: 'json',
  xml: 'xml',
  yaml: 'yaml',
  markdown: 'markdown',
  html: 'html',
  shell: 'code',
  powershell: 'code',
  python: 'code',
  css: 'code',
  javascript: 'code',
  typescript: 'code',
  php: 'code',
  sql: 'code',
  mysql: 'code',
  mongodb: 'code',
};

/** OutputConfig front → UnifiedOutputConfig ; `useCodestralCompletion` non représentable (J9-LLM). */
export function outputConfigToUnified(outputConfig?: OutputConfig): UnifiedOutputConfig | undefined {
  if (!outputConfig?.enabled) return undefined;
  const unified: UnifiedOutputConfig = { format: OUTPUT_FORMAT_MAP[outputConfig.format] ?? 'text' };
  if (outputConfig.schema) unified.jsonSchema = outputConfig.schema as Record<string, unknown>;
  return unified;
}

/**
 * Tools natifs Anthropic (ex-`nativeToolsConfig`) : entrées `tools` nommées
 * `web_search` / `web_fetch`, traduites nativement par l'adapter serveur.
 */
export function buildNativeSearchTools(nativeToolsConfig?: { webFetch?: boolean; webSearch?: boolean }): UnifiedTool[] {
  const tools: UnifiedTool[] = [];
  if (nativeToolsConfig?.webSearch) {
    tools.push({
      name: 'web_search',
      description: 'Recherche web native (outil natif du fournisseur)',
      inputSchema: { type: 'object', properties: {} },
    });
  }
  if (nativeToolsConfig?.webFetch) {
    tools.push({
      name: 'web_fetch',
      description: 'Récupération de contenu web native (outil natif du fournisseur)',
      inputSchema: { type: 'object', properties: {} },
    });
  }
  return tools;
}

export interface BuildProxyRequestInput {
  provider: string;
  model: string;
  systemPrompt?: string;
  messages: ChatMessage[];
  tools?: Tool[];
  functions?: ToolRegistryReadModel[];
  outputConfig?: OutputConfig;
  nativeToolsConfig?: { webFetch?: boolean; webSearch?: boolean };
  stream?: boolean;
  requestId?: string;
  runId?: string;
  workspaceId?: string;
  agentInstanceId?: string;
}

export function buildProxyRequest(input: BuildProxyRequestInput): ProxyCompletionRequest {
  const tools: UnifiedTool[] = [
    ...(input.tools ?? []).map(toolToUnifiedTool),
    ...(input.functions ?? []).map(toolRegistryToUnifiedTool),
    ...buildNativeSearchTools(input.nativeToolsConfig),
  ];
  return {
    provider: toProxyProviderId(input.provider),
    model: input.model,
    messages: toUnifiedMessages(input.messages),
    ...(tools.length > 0 ? { tools } : {}),
    ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
    ...(outputConfigToUnified(input.outputConfig) ? { outputConfig: outputConfigToUnified(input.outputConfig) } : {}),
    stream: input.stream ?? true,
    ...(input.requestId ? { requestId: input.requestId } : {}),
    ...(input.runId ? { runId: input.runId } : {}),
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    ...(input.agentInstanceId ? { agentInstanceId: input.agentInstanceId } : {}),
  };
}

// ── HTTP interne : auth Bearer + mapping erreurs + refresh 401 ──

interface FetchProxyOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

function authHeader(): Record<string, string> {
  const authData = readStoredAuthDataForSession();
  return authData?.accessToken ? { Authorization: `Bearer ${authData.accessToken}` } : {};
}

async function parseErrorBody(response: Response): Promise<LlmProxyClientError> {
  let code: string = 'PROVIDER_UPSTREAM_ERROR';
  let message = `Erreur proxy LLM (HTTP ${response.status})`;
  let retryable: boolean | undefined;
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object') {
      const payload = body as { code?: unknown; message?: unknown; retryable?: unknown; details?: unknown; error?: unknown };
      if (typeof payload.code === 'string' && payload.code.length > 0) code = payload.code;
      if (typeof payload.message === 'string' && payload.message.length > 0) message = payload.message;
      if (typeof payload.retryable === 'boolean') retryable = payload.retryable;
      // QA 2026-12-03 : erreur de validation Zod (400) — exposer le détail du champ pour que
      // l'UI affiche la vraie cause (ex. « apiKey : min 8 caractères ») au lieu d'un 400 opaque.
      const details = (payload.details ?? payload.error) as unknown;
      if (Array.isArray(details) && details.length > 0) {
        const first = details[0] as { field?: unknown; message?: unknown };
        const field = typeof first.field === 'string' ? first.field : undefined;
        const msg = typeof first.message === 'string' ? first.message : undefined;
        if (msg) message = `${message} — ${field ? `${field}: ` : ''}${msg}`;
      }
    }
  } catch {
    // body non JSON : garder le défaut
  }
  if (response.status === 401) code = 'UNAUTHENTICATED';
  return new LlmProxyClientError(code, message, { retryable, httpStatus: response.status });
}

/**
 * POST /api/llm/completions avec gestion 401 : un refresh de token de session,
 * puis une seule reprise ; sinon erreur claire `UNAUTHENTICATED` (jamais de retry infini).
 */
async function fetchProxyCompletions(body: ProxyCompletionRequest, options: FetchProxyOptions = {}): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const doFetch = async (): Promise<Response> =>
    fetchImpl(buildBackendUrl('/api/llm/completions'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader() },
      body: JSON.stringify(body),
      signal: options.signal,
    });

  let response = await doFetch();
  if (response.status === 401) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      response = await doFetch();
    }
  }
  if (!response.ok) {
    throw await parseErrorBody(response);
  }
  return response;
}

/** Un seul refresh de token de session, puis reprise unique (jamais de retry infini). */
async function refreshSessionOnce(): Promise<boolean> {
  try {
    await refreshStoredSessionAccessToken();
  } catch {
    return false;
  }
  return !!readStoredAuthDataForSession()?.accessToken;
}

// ── Parsing SSE ──

function isUnifiedStreamChunk(value: unknown): value is UnifiedStreamChunk {
  if (!value || typeof value !== 'object') return false;
  const type = (value as { type?: unknown }).type;
  return (
    typeof type === 'string' &&
    [
      'delta',
      'thinking',
      'thinking_signed',
      'content_part',
      'tool_call_start',
      'tool_call_delta',
      'tool_call_end',
      'usage',
      'normalization_adjustments',
      'error',
      'done',
    ].includes(type)
  );
}

/** Parse une frame SSE (`event: <type>\ndata: <json>\n`) → chunk, ou null (`[DONE]`, commentaire, vide). */
export function parseSseFrame(frame: string): UnifiedStreamChunk | null {
  const dataLines: string[] = [];
  for (const line of frame.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).startsWith(' ') ? line.slice(6) : line.slice(5));
    }
  }
  if (dataLines.length === 0) return null;
  const data = dataLines.join('\n');
  if (data === '[DONE]') return null;
  try {
    const parsed: unknown = JSON.parse(data);
    return isUnifiedStreamChunk(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export interface ProxyStreamHandle {
  /** Flux de chunks unifiés (terminé par `done`/`error` ou fin de stream). */
  readonly stream: AsyncIterable<UnifiedStreamChunk>;
  /** Abort : `reader.cancel()` + abort du fetch → coupe le flux amont côté serveur. */
  abort: () => void;
}

/**
 * Client SSE du proxy : démarre le POST, mappe les erreurs (`{code, retryable}`),
 * retourne un handle `{ stream, abort }`. Le chunk `thinking` est émis tel quel
 * (handler par défaut des consommateurs = ignorer, affichage étendu en J9-LLM).
 */
export async function streamChat(request: ProxyCompletionRequest, options: FetchProxyOptions = {}): Promise<ProxyStreamHandle> {
  const controller = new AbortController();
  const callerSignal = options.signal;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const response = await fetchProxyCompletions(
    { ...request, provider: toProxyProviderId(request.provider), stream: true },
    { signal: controller.signal, fetchImpl: options.fetchImpl },
  ).catch((error: unknown) => {
    if (controller.signal.aborted) {
      throw new LlmProxyClientError('STREAM_ABORTED', 'Flux LLM interrompu (abort client)', { retryable: false });
    }
    throw error;
  });

  const body = response.body;
  if (!body) {
    throw new LlmProxyClientError('PROVIDER_UPSTREAM_ERROR', 'Réponse SSE sans body', { httpStatus: response.status });
  }

  const abort = () => {
    controller.abort();
  };

  const stream: AsyncIterable<UnifiedStreamChunk> = {
    async *[Symbol.asyncIterator]() {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (true) {
          if (controller.signal.aborted) {
            await reader.cancel().catch(() => undefined);
            return;
          }
          let readResult: ReadableStreamReadResult<Uint8Array>;
          try {
            readResult = await reader.read();
          } catch (error) {
            if (controller.signal.aborted) return;
            throw new LlmProxyClientError('PROVIDER_UPSTREAM_ERROR', error instanceof Error ? error.message : String(error), {
              retryable: true,
            });
          }
          if (readResult.done) break;
          buffer += decoder.decode(readResult.value, { stream: true });
          let frameEnd: number;
          while ((frameEnd = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, frameEnd);
            buffer = buffer.slice(frameEnd + 2);
            const chunk = parseSseFrame(frame);
            if (chunk) {
              yield chunk;
              if (chunk.type === 'done' || chunk.type === 'error') return;
            }
          }
        }
        buffer += decoder.decode();
        const tail = parseSseFrame(buffer);
        if (tail) yield tail;
      } finally {
        if (controller.signal.aborted) {
          await reader.cancel().catch(() => undefined);
        }
        reader.releaseLock?.();
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
      }
    },
  };

  return { stream, abort };
}

/** Fallback `stream: false` : réponse JSON agrégée (SSE bloqué par certains environnements). */
export async function completeChat(request: ProxyCompletionRequest, options: FetchProxyOptions = {}): Promise<UnifiedChatResponse> {
  const response = await fetchProxyCompletions({ ...request, provider: toProxyProviderId(request.provider), stream: false }, options);
  const body: unknown = await response.json();
  if (!body || typeof body !== 'object') {
    throw new LlmProxyClientError('PROVIDER_UPSTREAM_ERROR', 'Réponse proxy invalide (non JSON)');
  }
  const payload = body as Partial<UnifiedChatResponse>;
  return {
    provider: typeof payload.provider === 'string' ? payload.provider : request.provider,
    model: typeof payload.model === 'string' ? payload.model : request.model,
    finishReason: payload.finishReason ?? 'stop',
    text: typeof payload.text === 'string' ? payload.text : '',
    toolCalls: Array.isArray(payload.toolCalls) ? (payload.toolCalls as UnifiedToolCall[]) : [],
    ...(payload.usage ? { usage: payload.usage } : {}),
    ...(Array.isArray(payload.normalizationAdjustments) ? { normalizationAdjustments: payload.normalizationAdjustments } : {}),
  };
}

// ── Credentials write-only ──

async function fetchCredentialsApi<T>(endpoint: string, init: { method: string; body?: unknown }, fetchImpl?: typeof fetch): Promise<T> {
  const doFetch = async (): Promise<Response> =>
    (fetchImpl ?? fetch)(buildBackendUrl(endpoint), {
      method: init.method,
      headers: { 'Content-Type': 'application/json', ...authHeader() },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });

  let response = await doFetch();
  if (response.status === 401) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) response = await doFetch();
  }
  if (response.status === 204) {
    return undefined as T;
  }
  if (!response.ok) {
    throw await parseErrorBody(response);
  }
  return (await response.json()) as T;
}

/** Write-only : la clé part en POST et n'est JAMAIS renvoyée ni stockée côté front. */
export function saveCredential(
  provider: string,
  apiKey: string,
  label?: string,
  fetchImpl?: typeof fetch,
): Promise<CreateCredentialResult> {
  return fetchCredentialsApi<CreateCredentialResult>(
    '/api/llm/credentials',
    { method: 'POST', body: { provider: toProxyProviderId(provider), apiKey, ...(label ? { label } : {}) } },
    fetchImpl,
  );
}

/** Test serveur de la clé (fournie ou déjà stockée). Ne renvoie jamais la clé. */
export function testCredential(provider: string, apiKey?: string, fetchImpl?: typeof fetch): Promise<TestCredentialResult> {
  return fetchCredentialsApi<TestCredentialResult>(
    '/api/llm/credentials/test',
    { method: 'POST', body: { provider: toProxyProviderId(provider), ...(apiKey ? { apiKey } : {}) } },
    fetchImpl,
  );
}

/** Statut masqué de tous les providers (`maskedHint`, `capabilities`) — aucune clé. */
export function getCredentialStatuses(fetchImpl?: typeof fetch): Promise<CredentialStatus[]> {
  return fetchCredentialsApi<CredentialStatus[]>('/api/llm/credentials/status', { method: 'GET' }, fetchImpl);
}

export function deleteCredential(provider: string, fetchImpl?: typeof fetch): Promise<void> {
  return fetchCredentialsApi<void>(
    '/api/llm/credentials/' + encodeURIComponent(toProxyProviderId(provider)),
    { method: 'DELETE' },
    fetchImpl,
  );
}

// ── Métriques usage read-only (US-SEC-09/10, route GET /api/llm/usage/summary) ──

export interface LlmUsageSummaryItem {
  date: string; // YYYY-MM-DD
  provider: string; // id logique normalisé (openai, anthropic…)
  model: string;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  calls: number;
}

export interface LlmUsageSummaryTotals {
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  calls: number;
}

export interface LlmUsageSummary {
  userId: string;
  days: number;
  since: string;
  totals: LlmUsageSummaryTotals;
  items: LlmUsageSummaryItem[];
}

/**
 * GET /api/llm/usage/summary?days=N (requireAuth, scopé userId) — compteurs par
 * jour/provider/model + totaux. Réponse = compteurs UNIQUEMENT : jamais de
 * contenu de prompt, jamais de `cost` (le coût est calculé côté client à partir
 * de `usage` + grille tarifaire — insight-09 §4, panneau Bos US-SEC-10).
 */
export function getUsageSummary(days = 30, fetchImpl?: typeof fetch): Promise<LlmUsageSummary> {
  // Même sémantique que `resolveDays` backend : <= 0 ou non fini -> 30, sinon clamp 1..90.
  const parsed = Math.trunc(days);
  const clamped = !Number.isFinite(parsed) || parsed <= 0 ? 30 : Math.min(parsed, 90);
  return fetchCredentialsApi<LlmUsageSummary>(`/api/llm/usage/summary?days=${clamped}`, { method: 'GET' }, fetchImpl);
}

// ── Adapter ILLMAdapter (contrat AgentLoop) consommant le proxy ──

export interface ProxyLLMAdapterOptions {
  model: string;
  authToken?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Adapter `ILLMAdapter` pour providers cloud via le proxy : `complete()` fait un
 * appel non-stream (`stream: false`) et mappe la réponse unifiée. Utilisable par
 * `AgentLoop`/`useAgentChat` ; les locaux restent sur `LocalLLMAdapter` (US-SEC-06).
 */
export class ProxyLLMAdapter implements ILLMAdapter {
  readonly supportsNativeToolCalling = true;
  readonly provider: LLMProvider;

  private readonly model: string;
  private readonly fetchImpl?: typeof fetch;

  constructor(provider: LLMProvider, options: ProxyLLMAdapterOptions) {
    this.provider = provider;
    this.model = options.model;
    this.fetchImpl = options.fetchImpl;
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const proxyRequest = buildProxyRequest({
      provider: this.provider,
      model: this.model,
      systemPrompt: request.systemPrompt,
      messages: request.messages,
      functions: request.functions,
      outputConfig: request.outputConfig,
      stream: false,
    });

    try {
      const response = await completeChat(proxyRequest, { fetchImpl: this.fetchImpl });
      const toolCalls: ParsedToolCall[] = response.toolCalls.map((toolCall) => ({
        id: toolCall.id,
        name: toolCall.name,
        arguments: toolCall.arguments,
        raw: JSON.stringify(toolCall.arguments),
        confidence: 1,
      }));
      return {
        content: response.text,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason:
          response.finishReason === 'tool_calls'
            ? 'tool_calls'
            : response.finishReason === 'stop'
              ? 'stop'
              : response.finishReason === 'length'
                ? 'length'
                : 'error',
        rawContent: response.text,
      };
    } catch (error) {
      if (error instanceof LlmProxyClientError) {
        return {
          content: '',
          finishReason: 'error',
          rawContent: error.message,
          terminalError: {
            code: String(error.code),
            message: error.message,
            retryable: error.retryable,
            provider: this.provider,
            model: this.model,
          },
        };
      }
      throw error;
    }
  }
}

export function createProxyAdapter(provider: LLMProvider, options: ProxyLLMAdapterOptions): ProxyLLMAdapter {
  return new ProxyLLMAdapter(provider, options);
}
