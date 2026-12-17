import type {
  AgentHumanContract,
  AgentLlmResult,
  AgentToolCall,
  AgentToolResult,
  AgentTurnEffect,
  AgentTurnEffectHandlers,
  AgentTurnEvent,
  AgentTranscriptMessage,
} from '../../domain/agentTurn/agentTurnStateMachine';

import type { UnifiedChatMessage, UnifiedChatRequest } from '../../domain/llm/unifiedChat.types';

import { LLMProxyErrorCode, LlmProxyError } from '../../domain/llm/llmProxyErrors';

import { checkWebFetchUrl, createDefaultWebFetcher, isWebFetchGuardError, WEB_FETCH_HTTP_ERROR, type WebFetchPort } from './webFetchGuard';

import { isRunWorkspacePathEscapeError, type RunWorkspace } from './runWorkspace';
import type { ArtifactRef } from '../../domain/workflow/artifactRef.contract';

import { logger } from '../logger';

/**
 * Adaptateurs d'effets RÉELS (US-J10-05, Phase 3 — tranche verticale) :
 * remplacent le stub borné US-J10-03/04 par de vrais appels :
 *
 * - `callLlm` → proxy BFF `LLMOrchestrationProxy.complete()` (vault côté serveur,
 *   jamais de secret exposé) ; le transcript J9 `AgentTranscriptMessage[]` est
 *   converti en `UnifiedChatMessage[]` ;
 * - `runTool` → 1 seul outil supporté en tranche verticale : `web_fetch`
 *   sandboxé (US-J10-06 : allowlist d'hôtes AU NIVEAU RUN — sans allowlist le
 *   tool est refusé `WEB_FETCH_NOT_ALLOWED` avant tout appel réseau ; `validateUrl`
 *   + allowlist + blocage IP privée/loopback ; fetch borné par `WebFetchPort`,
 *   résultat persisté comme artefact RunWorkspace, jamais de chemin absolu) ;
 * - `requestHuman` / `emitFinal` → persistés en trace (événements re-dispatchés
 *   par le runner).
 *
 * Déduplication externe sur `runEffectIdempotencyKey` (insight-04) : le runner
 * ne ré-exécute jamais un effet déjà persisté (clé dans la trace Mongo).
 */

export interface RealEffectHandlers {
  handlers: AgentTurnEffectHandlers;
  events: AgentTurnEvent[];
  executedEffectKeys: string[];
  knownTools: readonly string[];
}

/** Port LLM injecté — typiquement `LLMOrchestrationProxy.complete()`. */
export interface LlmCallerPort {
  complete(userId: string, req: UnifiedChatRequest, signal: AbortSignal): Promise<LlmCompleteResponse>;
}

export interface LlmCompleteResponse {
  provider: string;
  model: string;
  finishReason: string;
  text: string;
  toolCalls: { id: string; name: string; arguments: Record<string, unknown> }[];
  usage?: { provider: string; model: string; tokensIn: number; tokensOut: number };
}

export interface RealEffectHandlersOptions {
  runId: string;
  ownerUserId: string;
  provider: string;
  model: string;
  workspace?: RunWorkspace;
  llmCaller: LlmCallerPort;
  /** Outil autorisé en tranche verticale (défaut : `web_fetch`). */
  allowedTool?: string;
  abortSignal?: AbortSignal;
  /**
   * US-J10-06 : allowlist d'hôtes web_fetch AU NIVEAU RUN (résolue par le worker
   * depuis le snapshot de release ou la config du run). Vide = aucun fetch
   * autorisé (`WEB_FETCH_NOT_ALLOWED`).
   */
  allowedHosts?: readonly string[];
  /** Port fetch borné injectable (défaut : `createDefaultWebFetcher(allowedHosts)`). */
  fetcher?: WebFetchPort;
  /** US-J10-21 (C2) : `agentInstanceId` du nœud — porté dans la requête BFF (plafonds d'usage), jamais un secret. */
  agentInstanceId?: string;
}

/** US-J10-21 (C2) : aperçu textuel borné du contenu web_fetch renvoyé au modèle comme résultat d'outil. */
export const WEB_FETCH_CONTENT_PREVIEW_MAX_CHARS = 8_000;

export function webFetchContentPreview(data: Buffer, contentType: string): string {
  if (
    !contentType.startsWith('text/') &&
    contentType !== 'application/json' &&
    !contentType.endsWith('+json') &&
    !contentType.endsWith('+xml')
  ) {
    return '';
  }
  const text = data.toString('utf-8');
  return text.length > WEB_FETCH_CONTENT_PREVIEW_MAX_CHARS ? `${text.slice(0, WEB_FETCH_CONTENT_PREVIEW_MAX_CHARS)}…[tronqué]` : text;
}

/** Convertit un transcript J9 `AgentTranscriptMessage[]` en `UnifiedChatMessage[]`. */
export function transcriptToUnifiedMessages(transcript: AgentTranscriptMessage[]): UnifiedChatMessage[] {
  return transcript.map((msg) => {
    const unified: UnifiedChatMessage = {
      role: msg.role === 'human' ? 'user' : msg.role,
      content: msg.content,
    };
    if (msg.toolCalls && msg.toolCalls.length > 0) {
      unified.toolCalls = msg.toolCalls.map((tc) => ({ id: tc.id, name: tc.name, arguments: tc.arguments }));
    }
    if (msg.toolCallId !== undefined) unified.toolCallId = msg.toolCallId;
    if (msg.name !== undefined) unified.name = msg.name;
    return unified;
  });
}

export function effectKeyOf(effect: AgentTurnEffect): string {
  switch (effect.kind) {
    case 'call_llm':
      return `call_llm#${effect.turn}`;
    case 'run_tool':
      return `run_tool#${effect.toolCall.toolCallId}`;
    case 'request_human':
      return `request_human#${effect.contract.stepId}`;
    case 'emit_final':
      return `emit_final#${effect.turn}`;
  }
}

export function createRealAgentTurnEffectHandlers(options: RealEffectHandlersOptions): RealEffectHandlers {
  const events: AgentTurnEvent[] = [];
  const executedEffectKeys: string[] = [];
  const allowedTool = options.allowedTool ?? 'web_fetch';

  const record = (effectKey: string | undefined, event: AgentTurnEvent): void => {
    if (effectKey !== undefined) executedEffectKeys.push(effectKey);
    events.push(event);
  };

  const handlers: AgentTurnEffectHandlers = {
    callLlm: async (effect) => {
      const messages = transcriptToUnifiedMessages(effect.transcript);
      const req: UnifiedChatRequest = {
        provider: options.provider,
        model: options.model,
        messages,
        stream: false,
        runId: options.runId,
        ...(options.agentInstanceId !== undefined ? { agentInstanceId: options.agentInstanceId } : {}),
      };
      try {
        const response = await options.llmCaller.complete(options.ownerUserId, req, options.abortSignal ?? new AbortController().signal);
        let result: AgentLlmResult;
        if (response.toolCalls.length > 0) {
          result = {
            kind: 'tool_calls',
            toolCalls: response.toolCalls.map((tc) => ({
              toolCallId: tc.id,
              name: tc.name,
              arguments: tc.arguments,
            })),
          };
        } else {
          result = { kind: 'final', text: response.text };
        }
        record(effectKeyOf(effect), { type: 'llm_result', result });
        return result;
      } catch (error) {
        if (error instanceof LlmProxyError && error.code === LLMProxyErrorCode.LLM_NOT_CONFIGURED) {
          record(effectKeyOf(effect), {
            type: 'fail',
            errorClass: 'provider',
            message: `LLM_NOT_CONFIGURED: provider '${options.provider}' non configuré ou désactivé`,
          });
          return { kind: 'error', errorClass: 'provider', message: error.message };
        }
        const message = error instanceof Error ? error.message : String(error);
        record(effectKeyOf(effect), {
          type: 'fail',
          errorClass: 'provider',
          message: `call_llm failed: ${message}`,
        });
        return { kind: 'error', errorClass: 'provider', message };
      }
    },

    runTool: async (effect) => {
      const toolCall: AgentToolCall = effect.toolCall;
      if (toolCall.name !== allowedTool) {
        const result: AgentToolResult = {
          toolCallId: toolCall.toolCallId,
          status: 'error',
          errorClass: 'protocol',
          message: `Outil '${toolCall.name}' non autorisé en tranche verticale (seul '${allowedTool}' est supporté)`,
        };
        record(effectKeyOf(effect), { type: 'tool_result', result });
        return result;
      }

      if (toolCall.name === 'web_fetch') {
        const url = typeof toolCall.arguments.url === 'string' ? toolCall.arguments.url : '';
        if (!url) {
          const result: AgentToolResult = {
            toolCallId: toolCall.toolCallId,
            status: 'error',
            errorClass: 'tool',
            message: 'Argument url requis pour web_fetch',
          };
          record(effectKeyOf(effect), { type: 'tool_result', result });
          return result;
        }

        // US-J10-06 : garde-fou AU NIVEAU RUN, avant tout appel réseau —
        // allowlist d'hôtes du run (release ou config run) ; sans allowlist →
        // WEB_FETCH_NOT_ALLOWED ; validateUrl + allowlist + blocage IP
        // privée/loopback (réseau) via checkWebFetchUrl.
        const allowedHosts = options.allowedHosts ?? [];
        const guard = checkWebFetchUrl(url, allowedHosts);
        if (!guard.ok) {
          const result: AgentToolResult = {
            toolCallId: toolCall.toolCallId,
            status: 'error',
            errorClass: 'protocol',
            message: `web_fetch refusé (${guard.code}): ${guard.reason}`,
            output: { code: guard.code, url },
          };
          record(effectKeyOf(effect), { type: 'tool_result', result });
          return result;
        }

        // Fetch borné (taille max, content-type allowlisté, timeout, redirections
        // re-validées) via le port injecté — aucun appel réseau hors allowlist.
        const fetcher = options.fetcher ?? createDefaultWebFetcher(allowedHosts);
        let fetched;
        try {
          fetched = await fetcher(url, options.abortSignal ?? new AbortController().signal);
        } catch (fetchError) {
          const code = isWebFetchGuardError(fetchError) ? fetchError.code : 'WEB_FETCH_FAILED';
          const result: AgentToolResult = {
            toolCallId: toolCall.toolCallId,
            status: 'error',
            errorClass: 'tool',
            message: `web_fetch a échoué (${code}): ${fetchError instanceof Error ? fetchError.message : String(fetchError)}`,
            output: { code, url },
          };
          record(effectKeyOf(effect), { type: 'tool_result', result });
          return result;
        }
        if (fetched.status >= 400) {
          const result: AgentToolResult = {
            toolCallId: toolCall.toolCallId,
            status: 'error',
            errorClass: 'tool',
            message: `web_fetch: statut HTTP ${fetched.status} pour ${url}`,
            output: { code: WEB_FETCH_HTTP_ERROR, url, httpStatus: fetched.status },
          };
          record(effectKeyOf(effect), { type: 'tool_result', result });
          return result;
        }

        // Résultat borné persisté comme artefacts RunWorkspace (références
        // relatives uniquement, jamais de chemin absolu exposé).
        const metaPath = `output/web_fetch/${toolCall.toolCallId}.json`;
        const bodyPath = `output/web_fetch/${toolCall.toolCallId}.body`;
        let artifactRef: string | undefined;
        let bodyArtifactRef: string | undefined;
        let artifactContract: ArtifactRef | undefined;
        let bodyArtifactContract: ArtifactRef | undefined;
        if (options.workspace) {
          try {
            const writtenMeta = await options.workspace.writeArtifact(
              options.runId,
              metaPath,
              JSON.stringify({
                url,
                finalUrl: fetched.finalUrl,
                httpStatus: fetched.status,
                contentType: fetched.contentType,
                sizeBytes: fetched.data.length,
                truncated: fetched.truncated,
                fetchedAt: new Date().toISOString(),
              }),
              'application/json',
            );
            artifactRef = writtenMeta.metadata.relativePath;
            artifactContract = writtenMeta.ref;
            const writtenBody = await options.workspace.writeArtifact(options.runId, bodyPath, fetched.data, fetched.contentType);
            bodyArtifactRef = writtenBody.metadata.relativePath;
            bodyArtifactContract = writtenBody.ref;
          } catch (error) {
            if (isRunWorkspacePathEscapeError(error)) {
              const result: AgentToolResult = {
                toolCallId: toolCall.toolCallId,
                status: 'error',
                errorClass: 'protocol',
                message: `PATH_ESCAPE: ${error.code}`,
              };
              record(effectKeyOf(effect), { type: 'tool_result', result });
              return result;
            }
            throw error;
          }
        }
        const result: AgentToolResult = {
          toolCallId: toolCall.toolCallId,
          status: 'success',
          output: {
            url,
            finalUrl: fetched.finalUrl,
            httpStatus: fetched.status,
            contentType: fetched.contentType,
            sizeBytes: fetched.data.length,
            truncated: fetched.truncated,
            // US-J10-21 (C2) : le CONTENU borné est renvoyé au modèle comme
            // résultat d'outil (la state machine le place dans le transcript) —
            // jamais de chemin absolu serveur.
            content: webFetchContentPreview(fetched.data, fetched.contentType),
            ...(artifactRef !== undefined ? { artifact: artifactRef } : {}),
            ...(bodyArtifactRef !== undefined ? { bodyArtifact: bodyArtifactRef } : {}),
            ...(artifactContract !== undefined ? { artifactRef: artifactContract } : {}),
            ...(bodyArtifactContract !== undefined ? { bodyArtifactRef: bodyArtifactContract } : {}),
          },
        };
        record(effectKeyOf(effect), { type: 'tool_result', result });
        return result;
      }

      const result: AgentToolResult = {
        toolCallId: toolCall.toolCallId,
        status: 'error',
        errorClass: 'protocol',
        message: `Outil inconnu: ${toolCall.name}`,
      };
      record(effectKeyOf(effect), { type: 'tool_result', result });
      return result;
    },

    requestHuman: (effect) => {
      const contract: AgentHumanContract = effect.contract;
      record(effectKeyOf(effect), {
        type: 'human_required',
        contract,
      });
      logger.info('[J10 real handlers] request_human émis', { runId: options.runId, stepId: contract.stepId });
    },

    emitFinal: (effect) => {
      record(effectKeyOf(effect), { type: 'complete', text: effect.text });
    },
  };

  return { handlers, events, executedEffectKeys, knownTools: [allowedTool] };
}
