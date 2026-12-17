import type {
  AgentHumanContract,
  AgentLlmResult,
  AgentToolCall,
  AgentToolResult,
  AgentTurnEffect,
  AgentTurnEffectHandlers,
  AgentTurnEvent,
} from '../../domain/agentTurn/agentTurnStateMachine';
import { isRunWorkspacePathEscapeError, type RunWorkspace } from './runWorkspace';
import type { ArtifactRef } from '../../domain/workflow/artifactRef.contract';

/**
 * STUB D'EFFETS — CLAIREMENT BORNÉ (US-J10-03, Phase 2).
 *
 * Le moteur agentique complet (adaptateurs LLM / outils / sandbox) arrive en
 * US-J10-05. Ici, le worker injecte UNIQUEMENT des adaptateurs de persistance
 * plus ce stub d'effets, borné et documenté :
 * - AUCUN appel réseau, AUCUN appel LLM, AUCUN outil réel, AUCUN sandbox ;
 * - déterministe : `call_llm` produit immédiatement une réponse finale
 *   `[j10-stub]`, `run_tool` réussit toujours, `request_human` ne bloque jamais
 *   (renvoie un `human_input` approve fictif via `humanDecision`), `emit_final`
 *   est un no-op ;
 * - chaque handler dépose dans `events` l'`AgentTurnEvent` à re-dispatcher
 *   (collecteur injecté par l'appelant — jamais d'état global) ;
 * - `executedEffects` trace les effets exécutés (clé = `runId#seq#effectKey`)
 *   pour permettre aux tests d'affirmer qu'un replay ne ré-exécute pas un effet
 *   déjà persisté.
 */

export interface StubEffectHandlers {
  handlers: AgentTurnEffectHandlers;
  events: AgentTurnEvent[];
  executedEffectKeys: string[];
  knownTools: readonly string[];
}

export function createStubAgentTurnEffectHandlers(options?: {
  finalText?: string;
  runId?: string;
  workspace?: RunWorkspace;
}): StubEffectHandlers {
  const events: AgentTurnEvent[] = [];
  const executedEffectKeys: string[] = [];
  const finalText = options?.finalText ?? '[j10-stub] final answer';
  const runId = options?.runId;
  const workspace = options?.workspace;

  const record = (effectKey: string | undefined, event: AgentTurnEvent): void => {
    if (effectKey !== undefined) executedEffectKeys.push(effectKey);
    events.push(event);
  };

  const handlers: AgentTurnEffectHandlers = {
    callLlm: (effect) => {
      const result: AgentLlmResult = { kind: 'final', text: `${finalText} (turn ${effect.turn})` };
      record(effectKeyOf(effect), { type: 'llm_result', result });
      return result;
    },
    runTool: async (effect) => {
      // US-J10-04 : le stub reste borne mais ecrit son artefact via le
      // resolveur unique du RunWorkspace (jamais de chemin absolu en dur).
      let artifactRef: string | undefined;
      let artifactContract: ArtifactRef | undefined;
      if (workspace && runId) {
        const relativePath = `output/run_tool/${effect.toolCall.toolCallId}.json`;
        try {
          const written = await workspace.writeArtifact(
            runId,
            relativePath,
            JSON.stringify({ stub: true, toolCallId: effect.toolCall.toolCallId }),
            'application/json',
          );
          artifactRef = written.metadata.relativePath;
          artifactContract = written.ref;
        } catch (error) {
          if (isRunWorkspacePathEscapeError(error)) {
            const result: AgentToolResult = {
              toolCallId: effect.toolCall.toolCallId,
              status: 'error',
              output: { code: error.code, stub: true },
            };
            record(effectKeyOf(effect), { type: 'tool_result', result });
            return result;
          }
          throw error;
        }
      }
      const result: AgentToolResult = {
        toolCallId: effect.toolCall.toolCallId,
        status: 'success',
        output: {
          stub: true,
          ...(artifactRef !== undefined ? { artifact: artifactRef } : {}),
          ...(artifactContract !== undefined ? { artifactRef: artifactContract } : {}),
        },
      };
      record(effectKeyOf(effect), { type: 'tool_result', result });
      return result;
    },
    requestHuman: (effect) => {
      const contract: AgentHumanContract = effect.contract;
      record(effectKeyOf(effect), {
        type: 'human_input',
        input: { decision: 'approve', input: `[j10-stub] auto-approve ${contract.stepId}` },
      });
    },
    emitFinal: (effect) => {
      record(effectKeyOf(effect), { type: 'complete', text: finalText });
    },
  };

  return { handlers, events, executedEffectKeys, knownTools: ['stub_tool'] };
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

export function stubToolCall(toolCallId: string, name = 'stub_tool'): AgentToolCall {
  return { toolCallId, name, arguments: {} };
}
