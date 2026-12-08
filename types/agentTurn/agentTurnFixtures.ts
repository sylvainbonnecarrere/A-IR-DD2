/**
 * Fixtures COMMUNES de transitions AgentTurnStateMachine (US-J10-02 + correctif
 * US-J10-13, critère ARC-1 #23) : rejouées à l'identique côté backend
 * (backend/src/domain/agentTurn/__tests__) et côté front
 * (tests/unitaires/agentTurn/) via le miroir types/agentTurn/ — les deux côtés
 * doivent produire exactement expectedTrace / expectedState (ou lever
 * expectedError pour les fixtures négatives).
 *
 * Fichier volontairement autonome (miroir byte-à-byte côté front, sans import croisé).
 */

import type { AgentTranscriptMessage, AgentTurnEvent, AgentTurnMachineConfig, AgentTurnState } from './agentTurnStateMachine';

export interface AgentTurnFixture {
  name: string;
  config: AgentTurnMachineConfig;
  initialTranscript?: AgentTranscriptMessage[];
  events: AgentTurnEvent[];
  expectedState?: AgentTurnState;
  /** Trace attendue (formatTrace) — identique des deux côtés (ARC-1 #23). */
  expectedTrace?: string[];
  /** Fixture négative : le replay doit lever une erreur contenant ce texte. */
  expectedError?: string;
}

export const AGENT_TURN_FIXTURES: readonly AgentTurnFixture[] = [
  {
    name: 'final_answer_first_turn',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'La réponse est 42.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: ['#1 start: pending->running [call_llm#1]', '#2 llm_result: running->done [emit_final]'],
  },
  {
    name: 'tool_call_then_final',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'météo',
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc1',
          status: 'success',
          output: {
            answer: 'soleil',
          },
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Il fait soleil.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->tool_call [run_tool web_search(tc1)]',
      '#3 tool_result: tool_call->running [call_llm#2]',
      '#4 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'tool_error_then_recovery',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'x',
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc1',
          status: 'error',
          errorClass: 'tool',
          message: 'timeout sandbox',
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Outil indisponible, réponse dégradée.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->tool_call [run_tool web_search(tc1)]',
      '#3 tool_result: tool_call->running [call_llm#2]',
      '#4 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'consecutive_tool_errors_exceed_limit',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 2, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'a',
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc1',
          status: 'error',
          errorClass: 'tool',
          message: 'e1',
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc2',
              name: 'web_search',
              arguments: {
                q: 'b',
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc2',
          status: 'error',
          errorClass: 'tool',
          message: 'e2',
        },
      },
    ],
    expectedState: 'error',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->tool_call [run_tool web_search(tc1)]',
      '#3 tool_result: tool_call->running [call_llm#2]',
      '#4 llm_result: running->tool_call [run_tool web_search(tc2)]',
      '#5 tool_result: tool_call->error',
    ],
  },
  {
    name: 'provider_error_is_terminal',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'error',
          errorClass: 'provider',
          message: 'HTTP 529 overloaded',
        },
      },
    ],
    expectedState: 'error',
    expectedTrace: ['#1 start: pending->running [call_llm#1]', '#2 llm_result: running->error'],
  },
  {
    name: 'waiting_human_approval_executes_tool',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: ['send_email'] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc9',
              name: 'send_email',
              arguments: {
                to: 'a@b.c',
              },
            },
          ],
        },
      },
      {
        type: 'human_input',
        input: { decision: 'approve' },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc9',
          status: 'success',
          output: {
            sent: true,
          },
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Mail envoyé.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->waiting_human [request_human human-turn-2]',
      '#3 human_input: waiting_human->tool_call [run_tool send_email(tc9)]',
      '#4 tool_result: tool_call->running [call_llm#2]',
      '#5 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'human_required_then_input_resumes_llm',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    initialTranscript: [{ role: 'user', content: 'Valide mon brouillon' }],
    events: [
      {
        type: 'start',
      },
      {
        type: 'human_required',
        contract: {
          stepId: 'step-7',
          question: 'Confirmer la publication ?',
          expectedShape: "decision 'approve' | 'reject'",
        },
      },
      {
        type: 'human_input',
        input: { decision: 'approve', input: 'oui, publie' },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Publié.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 human_required: running->waiting_human [request_human step-7]',
      '#3 human_input: waiting_human->running [call_llm#2]',
      '#4 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'block_unblock_resume_without_new_turn',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'block',
        reason: 'budget atteint, pause',
      },
      {
        type: 'unblock',
      },
      {
        type: 'complete',
        text: 'terminé après reprise',
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 block: running->blocked',
      '#3 unblock: blocked->running',
      '#4 complete: running->done [emit_final]',
    ],
  },
  {
    name: 'turn_limit_exceeded',
    config: { maxTurns: 2, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'a',
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc1',
          status: 'success',
          output: {},
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc2',
              name: 'web_search',
              arguments: {
                q: 'b',
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc2',
          status: 'success',
          output: {},
        },
      },
    ],
    expectedState: 'error',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->tool_call [run_tool web_search(tc1)]',
      '#3 tool_result: tool_call->running [call_llm#2]',
      '#4 llm_result: running->tool_call [run_tool web_search(tc2)]',
      '#5 tool_result: tool_call->error',
    ],
  },
  {
    name: 'recalled_tool_call_id_is_deduplicated',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'a',
              },
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc1',
          status: 'success',
          output: {
            r: 1,
          },
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'a',
              },
            },
          ],
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'ok',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->tool_call [run_tool web_search(tc1)]',
      '#3 tool_result: tool_call->running [call_llm#2]',
      '#4 llm_result: running->running [call_llm#3]',
      '#5 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'unknown_tool_is_protocol_violation_fed_back',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc7',
              name: 'delete_database',
              arguments: {},
            },
          ],
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Outil inconnu ignoré.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->running [call_llm#2]',
      '#3 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'fail_from_waiting_human',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'human_required',
        contract: {
          stepId: 'step-3',
          question: 'Approuver ?',
        },
      },
      {
        type: 'fail',
        errorClass: 'provider',
        message: 'LLM indisponible pendant waiting_human',
      },
    ],
    expectedState: 'error',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 human_required: running->waiting_human [request_human step-3]',
      '#3 fail: waiting_human->error',
    ],
  },
  {
    name: 'human_reject_refuses_tool_call',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search', 'send_email'], requireHumanForTools: ['send_email'] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc9',
              name: 'send_email',
              arguments: {
                to: 'a@b.c',
              },
            },
          ],
        },
      },
      {
        type: 'human_input',
        input: { decision: 'reject', input: 'ne pas envoyer' },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Refus pris en compte.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->waiting_human [request_human human-turn-2]',
      '#3 human_input: waiting_human->running [call_llm#2]',
      '#4 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'human_approve_targets_single_tool_call_id',
    config: {
      maxTurns: 8,
      maxConsecutiveToolErrors: 3,
      knownTools: ['web_search', 'send_email'],
      requireHumanForTools: ['send_email', 'web_search'],
    },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tcA',
              name: 'send_email',
              arguments: {
                to: 'a@b.c',
              },
            },
            {
              toolCallId: 'tcB',
              name: 'web_search',
              arguments: {
                q: 'actu',
              },
            },
          ],
        },
      },
      {
        type: 'human_input',
        input: { decision: 'approve', toolCallId: 'tcA' },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tcA',
          status: 'success',
          output: {
            sent: true,
          },
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Mail envoyé, recherche refusée.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->waiting_human [request_human human-turn-2]',
      '#3 human_input: waiting_human->tool_call [run_tool send_email(tcA)]',
      '#4 tool_result: tool_call->running [call_llm#2]',
      '#5 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'mixed_known_and_unknown_tools_same_turn',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'météo',
              },
            },
            {
              toolCallId: 'tc2',
              name: 'delete_database',
              arguments: {},
            },
          ],
        },
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc1',
          status: 'success',
          output: {
            answer: 'soleil',
          },
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'Recherche faite, outil inconnu signalé.',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->tool_call [run_tool web_search(tc1)]',
      '#3 tool_result: tool_call->running [call_llm#2]',
      '#4 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'block_from_tool_call_then_unblock_reemits_run_tool',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'llm_result',
        result: {
          kind: 'tool_calls',
          toolCalls: [
            {
              toolCallId: 'tc1',
              name: 'web_search',
              arguments: {
                q: 'a',
              },
            },
          ],
        },
      },
      {
        type: 'block',
        reason: 'pause opérateur',
      },
      {
        type: 'unblock',
      },
      {
        type: 'tool_result',
        result: {
          toolCallId: 'tc1',
          status: 'success',
          output: {
            r: 1,
          },
        },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'repris après unblock',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 llm_result: running->tool_call [run_tool web_search(tc1)]',
      '#3 block: tool_call->blocked',
      '#4 unblock: blocked->tool_call [run_tool web_search(tc1)]',
      '#5 tool_result: tool_call->running [call_llm#2]',
      '#6 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'block_from_waiting_human_then_unblock_restores',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'human_required',
        contract: {
          stepId: 'step-5',
          question: 'Approuver ?',
        },
      },
      {
        type: 'block',
        reason: 'pause opérateur',
      },
      {
        type: 'unblock',
      },
      {
        type: 'human_input',
        input: { decision: 'approve' },
      },
      {
        type: 'llm_result',
        result: {
          kind: 'final',
          text: 'ok',
        },
      },
    ],
    expectedState: 'done',
    expectedTrace: [
      '#1 start: pending->running [call_llm#1]',
      '#2 human_required: running->waiting_human [request_human step-5]',
      '#3 block: waiting_human->blocked',
      '#4 unblock: blocked->waiting_human [request_human step-5]',
      '#5 human_input: waiting_human->running [call_llm#2]',
      '#6 llm_result: running->done [emit_final]',
    ],
  },
  {
    name: 'invalid_transition_is_rejected',
    config: { maxTurns: 8, maxConsecutiveToolErrors: 3, knownTools: ['web_search'], requireHumanForTools: [] },
    events: [
      {
        type: 'start',
      },
      {
        type: 'start',
      },
    ],
    expectedError: 'Invalid AgentTurn transition: running --start-->',
  },
];
