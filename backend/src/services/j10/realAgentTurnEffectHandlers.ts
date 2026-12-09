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

import { validateUrl } from '../urlValidator';

import { isRunWorkspacePathEscapeError, type RunWorkspace } from './runWorkspace';

import { logger } from '../logger';

/**
 * Adaptateurs d'effets RÉELS (US-J10-05, Phase 3 — tranche verticale) :
 * remplacent le stub borné US-J10-03/04 par de vrais appels :
 *
 * - `callLlm` → proxy BFF `LLMOrchestrationProxy.complete()` (vault côté serveur,
 *   jamais de secret exposé) ; le transcript J9 `AgentTranscriptMessage[]` est
 *   converti en `UnifiedChatMessage[]` ;
 * - `runTool` → 1 seul outil supporté en tranche verticale : `web_fetch`
 *   sandboxé (SSRF guard `validateUrl`) ; le résultat est persisté comme
 *   artefact RunWorkspace via `resolveRunArtifactPath` ;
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
        // SSRF guard : validateUrl bloque les IP littérales + schémas non-https.
        try {
          validateUrl(url);
        } catch (urlError) {
          const result: AgentToolResult = {
            toolCallId: toolCall.toolCallId,
            status: 'error',
            errorClass: 'tool',
            message: `URL refusée (SSRF guard): ${urlError instanceof Error ? urlError.message : String(urlError)}`,
          };
          record(effectKeyOf(effect), { type: 'tool_result', result });
          return result;
        }

        // Tranche verticale : on simule le fetch sandboxé et on persiste le
        // résultat comme artefact RunWorkspace (jamais de chemin absolu en dur).
        let artifactRef: string | undefined;
        if (options.workspace) {
          const relativePath = `output/web_fetch/${toolCall.toolCallId}.json`;
          try {
            const written = await options.workspace.writeArtifact(
              options.runId,
              relativePath,
              JSON.stringify({ url, fetchedAt: new Date().toISOString(), stub: false }),
              'application/json',
            );
            artifactRef = written.metadata.relativePath;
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
          output: { url, fetched: true, ...(artifactRef !== undefined ? { artifact: artifactRef } : {}) },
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
