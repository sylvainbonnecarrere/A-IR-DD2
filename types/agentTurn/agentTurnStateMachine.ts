/**
 * AgentTurnStateMachine — machine à états PURE et partagée du tour agentique
 * (US-J10-02, J10-RUNTIME Phase 1 ; US-J10-13 correctif audit externe 2026-12-08,
 * triage `insight-audit-externe-j10-02-triage.md` §1 ; RAPPORT-ARC-1 §3.3-A,
 * §15 arbitrage 8, critère ARC-1 #23).
 *
 * Une seule machine de décision pour les tours agentiques, rejouée à l'identique
 * côté serveur (`backend/src/domain/agentTurn/`) et côté navigateur (miroir
 * `types/agentTurn/`, parité byte-à-byte imposée par le gate
 * `scripts/ci/guard-agent-turn-isolation.mjs`) :
 * - transitions pures, sans I/O : `dispatchAgentTurn` ne fait aucun appel LLM,
 *   outil, sandbox ou réseau ;
 * - les effets (appel LLM, outil, sandbox, demande humaine) sont décrits comme
 *   des PORTS (`AgentTurnEffect`) exécutés par des adaptateurs INJECTÉS
 *   (`AgentTurnEffectHandlers` + `executeAgentTurnEffects`), jamais importés ;
 * - zéro dépendance DOM/Node : pas de `fetch`, `node:*`, `window`, `document`,
 *   `process` — le package est rejouable des deux côtés.
 *
 * Correctifs US-J10-13 (audit externe) :
 * 1. décision humaine typée par `toolCallId` (`AgentHumanInput`), deny par défaut ;
 * 2. déduplication par `toolCallId` — tout tool call reçoit exactement un
 *    résultat (exécution, erreur, ou message `deduplicated`) ;
 * 3. tour mixte connu/inconnu : les outils connus s'exécutent normalement,
 *    les inconnus reçoivent un message `protocol error` + compteur ;
 * 4. cohérence table/dispatch : toute paire de `AGENT_TURN_ALLOWED_TRANSITIONS`
 *    a une branche dans `dispatchAgentTurn` ; `unblock` restaure l'état
 *    d'avant le `block` (`blockedFrom`) ;
 * 5. `executeAgentTurnEffects` est async : chaque handler est `await`, toute
 *    erreur est convertie en événement `fail` (`errorClass: 'protocol'`) renvoyé
 *    à l'appelant — plus d'`unhandledRejection` ;
 * 6. transcript au format J9 (`UnifiedChatMessage`) : `toolCalls:
 *    {id,name,arguments}[]` structurés, `toolCallId` + `name` sur les messages
 *    `tool`, blocs de raisonnement signés `thinking?: {text, signature}[]`.
 *
 * Décisions encodées (RAPPORT-ARC-1 §3.3-A) : réponse finale vs nouvel appel
 * d'outil, validation des tool calls, déduplication, construction du prochain
 * transcript, limite de tours, distinction erreur provider / protocole / outil,
 * classification terminale (`done`/`error`) ou continuation.
 */

export const AGENT_TURN_STATE_VALUES = ['pending', 'running', 'tool_call', 'waiting_human', 'blocked', 'done', 'error'] as const;
export type AgentTurnState = (typeof AGENT_TURN_STATE_VALUES)[number];

export const AGENT_TURN_TERMINAL_STATES: readonly AgentTurnState[] = ['done', 'error'];

export const AGENT_TURN_EVENT_VALUES = [
  'start',
  'llm_result',
  'tool_result',
  'human_required',
  'human_input',
  'block',
  'unblock',
  'complete',
  'fail',
] as const;
export type AgentTurnEventType = (typeof AGENT_TURN_EVENT_VALUES)[number];

export const AGENT_TURN_ERROR_CLASS_VALUES = ['provider', 'protocol', 'tool'] as const;
export type AgentTurnErrorClass = (typeof AGENT_TURN_ERROR_CLASS_VALUES)[number];

export const AGENT_TURN_EFFECT_KIND_VALUES = ['call_llm', 'run_tool', 'request_human', 'emit_final'] as const;
export type AgentTurnEffectKind = (typeof AGENT_TURN_EFFECT_KIND_VALUES)[number];

export interface AgentToolCall {
  toolCallId: string;
  name: string;
  arguments: Record<string, unknown>;
}

/** Bloc de raisonnement signé (J9 `thinking_signed`) — conservé tel quel, jamais aplati. */
export interface AgentThinkingBlock {
  text: string;
  signature: string;
}

export type AgentLlmResult =
  | { kind: 'final'; text: string; thinking?: AgentThinkingBlock[] }
  | { kind: 'tool_calls'; toolCalls: AgentToolCall[]; thinking?: AgentThinkingBlock[] }
  | { kind: 'error'; errorClass: 'provider' | 'protocol'; message: string };

export interface AgentToolResult {
  toolCallId: string;
  status: 'success' | 'error';
  output?: Record<string, unknown>;
  errorClass?: 'tool' | 'protocol';
  message?: string;
}

export interface AgentHumanContract {
  stepId: string;
  question: string;
  expectedShape?: string;
}

/**
 * Décision humaine TYPÉE (US-J10-13) : deny par défaut — seul un `approve`
 * explicite exécute des outils. `toolCallId` restreint la décision à un seul
 * appel ; sans `toolCallId`, la décision s'applique à tous les appels en attente.
 */
export interface AgentHumanInput {
  decision: 'approve' | 'reject';
  toolCallId?: string;
  input?: string;
}

export type AgentTurnEvent =
  | { type: 'start' }
  | { type: 'llm_result'; result: AgentLlmResult }
  | { type: 'tool_result'; result: AgentToolResult }
  | { type: 'human_required'; contract: AgentHumanContract }
  | { type: 'human_input'; input: AgentHumanInput }
  | { type: 'block'; reason: string }
  | { type: 'unblock' }
  | { type: 'complete'; text: string }
  | { type: 'fail'; errorClass: AgentTurnErrorClass; message: string };

/**
 * Message de transcript au format J9 `UnifiedChatMessage` (US-J10-13) :
 * - assistant avec `toolCalls: {id,name,arguments}[]` (jamais aplati en texte) ;
 * - tool avec `toolCallId` + `name` ;
 * - `thinking?: {text, signature}[]` optionnel (blocs signés conservés).
 */
export interface AgentTranscriptMessage {
  role: 'system' | 'user' | 'assistant' | 'tool' | 'human';
  content: string;
  toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
  toolCallId?: string;
  name?: string;
  thinking?: AgentThinkingBlock[];
}

export type AgentTurnEffect =
  | { kind: 'call_llm'; turn: number; transcript: AgentTranscriptMessage[] }
  | { kind: 'run_tool'; toolCall: AgentToolCall }
  | { kind: 'request_human'; contract: AgentHumanContract }
  | { kind: 'emit_final'; turn: number; text: string };

/** Adaptateurs d'effets INJECTÉS par le runner (serveur ou navigateur) — jamais importés ici. Peut renvoyer une promesse (`await`). */
export interface AgentTurnEffectHandlers {
  callLlm: (effect: Extract<AgentTurnEffect, { kind: 'call_llm' }>) => unknown;
  runTool: (effect: Extract<AgentTurnEffect, { kind: 'run_tool' }>) => unknown;
  requestHuman: (effect: Extract<AgentTurnEffect, { kind: 'request_human' }>) => unknown;
  emitFinal: (effect: Extract<AgentTurnEffect, { kind: 'emit_final' }>) => unknown;
}

export interface AgentTurnMachineConfig {
  /** Limite de tours LLM (RAPPORT-ARC-1 §3.3-A « limite de tours »). */
  maxTurns: number;
  /** Nombre max d'erreurs outil/protocole consécutives avant état `error`. */
  maxConsecutiveToolErrors: number;
  /** Outils connus : tout tool call hors de cette liste = violation de protocole. */
  knownTools: readonly string[];
  /** Outils exigeant une approbation humaine avant exécution (`waiting_human`). */
  requireHumanForTools: readonly string[];
}

export const DEFAULT_AGENT_TURN_CONFIG: AgentTurnMachineConfig = {
  maxTurns: 8,
  maxConsecutiveToolErrors: 3,
  knownTools: [],
  requireHumanForTools: [],
};

export interface AgentTurnMachine {
  state: AgentTurnState;
  /** Nombre de tours LLM demandés (effets `call_llm` émis). */
  turn: number;
  transcript: AgentTranscriptMessage[];
  pendingToolCalls: AgentToolCall[];
  /** `toolCallId` des tool calls déjà exécutés (déduplication par id, US-J10-13). */
  executedToolCallIds: string[];
  consecutiveToolErrors: number;
  blockedReason?: string;
  /** État à restaurer par `unblock` (US-J10-13 : `running` OU `tool_call` OU `waiting_human`). */
  blockedFrom?: AgentTurnState;
  humanContract?: AgentHumanContract;
  lastError?: { errorClass: AgentTurnErrorClass; message: string };
  config: AgentTurnMachineConfig;
}

export interface AgentTurnTraceEntry {
  seq: number;
  event: AgentTurnEventType;
  from: AgentTurnState;
  to: AgentTurnState;
  effects: AgentTurnEffect[];
}

/** Table des transitions autorisées : états terminaux sans aucune sortie. Toute paire (état, événement) de cette table DOIT avoir une branche dans `dispatchAgentTurn` (US-J10-13, test de cohérence). */
export const AGENT_TURN_ALLOWED_TRANSITIONS: Readonly<Record<AgentTurnState, readonly AgentTurnEventType[]>> = {
  pending: ['start'],
  running: ['llm_result', 'human_required', 'block', 'complete', 'fail'],
  tool_call: ['tool_result', 'block', 'fail'],
  waiting_human: ['human_input', 'block', 'fail'],
  blocked: ['unblock', 'fail'],
  done: [],
  error: [],
};

export function isAgentTurnTerminal(state: AgentTurnState): boolean {
  return (AGENT_TURN_TERMINAL_STATES as readonly string[]).includes(state);
}

export function canDispatchAgentTurn(machine: AgentTurnMachine, event: AgentTurnEventType): boolean {
  return AGENT_TURN_ALLOWED_TRANSITIONS[machine.state].includes(event);
}

/** Serialisation déterministe (clés triées) — copie locale volontaire : le package reste autonome (miroir front sans import croisé). */
function stableStringify(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, nested]) => nested !== undefined)
      .sort(([keyA], [keyB]) => (keyA < keyB ? -1 : keyA > keyB ? 1 : 0))
      .map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function createAgentTurnStateMachine(
  config?: Partial<AgentTurnMachineConfig>,
  initialTranscript: AgentTranscriptMessage[] = [],
): AgentTurnMachine {
  return {
    state: 'pending',
    turn: 0,
    transcript: [...initialTranscript],
    pendingToolCalls: [],
    executedToolCallIds: [],
    consecutiveToolErrors: 0,
    config: { ...DEFAULT_AGENT_TURN_CONFIG, ...config },
  };
}

function enterLlmTurn(
  machine: AgentTurnMachine,
  transcript: AgentTranscriptMessage[],
): { state: AgentTurnState; turn: number; effects: AgentTurnEffect[]; lastError?: { errorClass: AgentTurnErrorClass; message: string } } {
  const turn = machine.turn + 1;
  if (turn > machine.config.maxTurns) {
    return {
      state: 'error',
      turn: machine.turn,
      effects: [],
      lastError: { errorClass: 'protocol', message: `maxTurns exceeded (${machine.config.maxTurns})` },
    };
  }
  return { state: 'running', turn, effects: [{ kind: 'call_llm', turn, transcript }] };
}

function toolMessage(toolCallId: string, name: string, content: string): AgentTranscriptMessage {
  return { role: 'tool', toolCallId, name, content };
}

function assistantToolCallsMessage(result: Extract<AgentLlmResult, { kind: 'tool_calls' }>): AgentTranscriptMessage {
  return {
    role: 'assistant',
    content: '',
    toolCalls: result.toolCalls.map((toolCall) => ({ id: toolCall.toolCallId, name: toolCall.name, arguments: toolCall.arguments })),
    ...(result.thinking !== undefined ? { thinking: result.thinking } : {}),
  };
}

/**
 * Transition PURE (aucun I/O) : consomme un événement, produit le nouvel
 * état immuable + les effets (ports) à exécuter par les adaptateurs injectés.
 * Lève une erreur sur transition interdite. Toute paire de
 * `AGENT_TURN_ALLOWED_TRANSITIONS` est routée ici (cohérence table/dispatch,
 * US-J10-13).
 */
export function dispatchAgentTurn(
  machine: AgentTurnMachine,
  event: AgentTurnEvent,
): { machine: AgentTurnMachine; entry: AgentTurnTraceEntry } {
  const from = machine.state;
  if (!canDispatchAgentTurn(machine, event.type)) {
    throw new Error(`Invalid AgentTurn transition: ${from} --${event.type}-->`);
  }

  let next: AgentTurnMachine = machine;
  let effects: AgentTurnEffect[] = [];

  if (from === 'pending' && event.type === 'start') {
    const r = enterLlmTurn(machine, machine.transcript);
    next = { ...machine, state: r.state, turn: r.turn, lastError: r.lastError };
    effects = r.effects;
  } else if (from === 'running' && event.type === 'llm_result') {
    const result = event.result;
    if (result.kind === 'final') {
      next = {
        ...machine,
        state: 'done',
        transcript: [
          ...machine.transcript,
          { role: 'assistant' as const, content: result.text, ...(result.thinking !== undefined ? { thinking: result.thinking } : {}) },
        ],
      };
      effects = [{ kind: 'emit_final', turn: machine.turn, text: result.text }];
    } else if (result.kind === 'error') {
      next = { ...machine, state: 'error', lastError: { errorClass: result.errorClass, message: result.message } };
    } else {
      // Tour mixte (US-J10-13) : inconnus = message `protocol error` + compteur,
      // rappels = message `deduplicated`, connus frais exécutés normalement —
      // chaque tool call reçoit exactement un résultat.
      const unknown = result.toolCalls.filter((toolCall) => !machine.config.knownTools.includes(toolCall.name));
      const known = result.toolCalls.filter((toolCall) => machine.config.knownTools.includes(toolCall.name));
      const deduped = known.filter((toolCall) => machine.executedToolCallIds.includes(toolCall.toolCallId));
      const fresh = known.filter((toolCall) => !machine.executedToolCallIds.includes(toolCall.toolCallId));
      const transcript = [
        ...machine.transcript,
        assistantToolCallsMessage(result),
        ...unknown.map((toolCall) => toolMessage(toolCall.toolCallId, toolCall.name, `protocol error: unknown tool '${toolCall.name}'`)),
        ...deduped.map((toolCall) =>
          toolMessage(toolCall.toolCallId, toolCall.name, `deduplicated: toolCallId '${toolCall.toolCallId}' already executed`),
        ),
      ];
      const consecutiveToolErrors = machine.consecutiveToolErrors + (unknown.length > 0 ? 1 : 0);
      if (unknown.length > 0 && consecutiveToolErrors >= machine.config.maxConsecutiveToolErrors) {
        next = {
          ...machine,
          state: 'error',
          transcript,
          consecutiveToolErrors,
          lastError: { errorClass: 'protocol', message: 'unknown tool call (protocol violation)' },
        };
      } else if (fresh.some((toolCall) => machine.config.requireHumanForTools.includes(toolCall.name))) {
        const contract: AgentHumanContract = {
          stepId: `human-turn-${machine.turn + 1}`,
          question: `Approve tool call(s): ${fresh.map((toolCall) => toolCall.name).join(', ')} ?`,
          expectedShape: "decision 'approve' | 'reject', toolCallId? optionnel (deny par défaut)",
        };
        next = {
          ...machine,
          state: 'waiting_human',
          pendingToolCalls: fresh,
          humanContract: contract,
          transcript,
          consecutiveToolErrors,
        };
        effects = [{ kind: 'request_human', contract }];
      } else if (fresh.length > 0) {
        next = { ...machine, state: 'tool_call', pendingToolCalls: fresh, transcript, consecutiveToolErrors };
        effects = fresh.map((toolCall) => ({ kind: 'run_tool', toolCall }) as AgentTurnEffect);
      } else {
        const r = enterLlmTurn({ ...machine, transcript, consecutiveToolErrors }, transcript);
        next = { ...machine, state: r.state, turn: r.turn, transcript, consecutiveToolErrors, lastError: r.lastError };
        effects = r.effects;
      }
    }
  } else if (from === 'running' && event.type === 'human_required') {
    next = { ...machine, state: 'waiting_human', humanContract: event.contract };
    effects = [{ kind: 'request_human', contract: event.contract }];
  } else if (from === 'running' && event.type === 'block') {
    next = { ...machine, state: 'blocked', blockedReason: event.reason, blockedFrom: 'running' };
  } else if (from === 'tool_call' && event.type === 'block') {
    next = { ...machine, state: 'blocked', blockedReason: event.reason, blockedFrom: 'tool_call' };
  } else if (from === 'waiting_human' && event.type === 'block') {
    next = { ...machine, state: 'blocked', blockedReason: event.reason, blockedFrom: 'waiting_human' };
  } else if (from === 'running' && event.type === 'complete') {
    next = { ...machine, state: 'done', transcript: [...machine.transcript, { role: 'assistant' as const, content: event.text }] };
    effects = [{ kind: 'emit_final', turn: machine.turn, text: event.text }];
  } else if (from === 'tool_call' && event.type === 'tool_result') {
    const result = event.result;
    const call = machine.pendingToolCalls.find((pending) => pending.toolCallId === result.toolCallId);
    const pendingToolCalls = machine.pendingToolCalls.filter((pending) => pending.toolCallId !== result.toolCallId);
    if (call === undefined) {
      const transcript = [
        ...machine.transcript,
        toolMessage(result.toolCallId, 'unknown', `protocol error: unknown toolCallId '${result.toolCallId}'`),
      ];
      const consecutiveToolErrors = machine.consecutiveToolErrors + 1;
      if (consecutiveToolErrors >= machine.config.maxConsecutiveToolErrors) {
        next = {
          ...machine,
          state: 'error',
          transcript,
          pendingToolCalls,
          consecutiveToolErrors,
          lastError: { errorClass: 'protocol', message: 'tool_result for unknown toolCallId' },
        };
      } else if (pendingToolCalls.length === 0) {
        const r = enterLlmTurn({ ...machine, transcript, pendingToolCalls, consecutiveToolErrors }, transcript);
        next = { ...machine, state: r.state, turn: r.turn, transcript, pendingToolCalls, consecutiveToolErrors, lastError: r.lastError };
        effects = r.effects;
      } else {
        next = { ...machine, state: 'tool_call', transcript, pendingToolCalls, consecutiveToolErrors };
      }
    } else {
      // Tout tool call exécuté (succès OU erreur) reçoit exactement un résultat :
      // son `toolCallId` est enregistré pour la déduplication.
      const executedToolCallIds = [...machine.executedToolCallIds, call.toolCallId];
      if (result.status === 'success') {
        const transcript = [...machine.transcript, toolMessage(call.toolCallId, call.name, stableStringify(result.output ?? {}))];
        if (pendingToolCalls.length === 0) {
          const r = enterLlmTurn({ ...machine, transcript, pendingToolCalls, executedToolCallIds, consecutiveToolErrors: 0 }, transcript);
          next = {
            ...machine,
            state: r.state,
            turn: r.turn,
            transcript,
            pendingToolCalls,
            executedToolCallIds,
            consecutiveToolErrors: 0,
            lastError: r.lastError,
          };
          effects = r.effects;
        } else {
          next = { ...machine, state: 'tool_call', transcript, pendingToolCalls, executedToolCallIds, consecutiveToolErrors: 0 };
        }
      } else {
        const errorClass: AgentTurnErrorClass = result.errorClass ?? 'tool';
        const transcript = [
          ...machine.transcript,
          toolMessage(call.toolCallId, call.name, `${errorClass} error: ${result.message ?? 'tool failed'}`),
        ];
        const consecutiveToolErrors = machine.consecutiveToolErrors + 1;
        if (pendingToolCalls.length === 0 && consecutiveToolErrors >= machine.config.maxConsecutiveToolErrors) {
          next = {
            ...machine,
            state: 'error',
            transcript,
            pendingToolCalls,
            executedToolCallIds,
            consecutiveToolErrors,
            lastError: { errorClass, message: result.message ?? 'tool failed' },
          };
        } else if (pendingToolCalls.length === 0) {
          const r = enterLlmTurn({ ...machine, transcript, pendingToolCalls, executedToolCallIds, consecutiveToolErrors }, transcript);
          next = {
            ...machine,
            state: r.state,
            turn: r.turn,
            transcript,
            pendingToolCalls,
            executedToolCallIds,
            consecutiveToolErrors,
            lastError: r.lastError,
          };
          effects = r.effects;
        } else {
          next = { ...machine, state: 'tool_call', transcript, pendingToolCalls, executedToolCallIds, consecutiveToolErrors };
        }
      }
    }
  } else if (from === 'waiting_human' && event.type === 'human_input') {
    const input = event.input;
    const transcript = [...machine.transcript, { role: 'human' as const, content: input.input ?? `decision: ${input.decision}` }];
    if (machine.pendingToolCalls.length > 0) {
      // Deny par défaut (US-J10-13) : seuls les toolCallId explicitement approuvés
      // émettent un `run_tool` ; chaque appel refusé reçoit un message `tool` explicite.
      const approved =
        input.decision === 'approve'
          ? machine.pendingToolCalls.filter((toolCall) => input.toolCallId === undefined || toolCall.toolCallId === input.toolCallId)
          : [];
      const refused = machine.pendingToolCalls.filter((toolCall) => !approved.some((a) => a.toolCallId === toolCall.toolCallId));
      const transcriptWithRefusals = [
        ...transcript,
        ...refused.map((toolCall) =>
          toolMessage(
            toolCall.toolCallId,
            toolCall.name,
            `refused by human (decision=reject${input.toolCallId !== undefined ? `, toolCallId=${input.toolCallId}` : ''})`,
          ),
        ),
      ];
      if (approved.length === 0) {
        const r = enterLlmTurn({ ...machine, transcript: transcriptWithRefusals, humanContract: undefined }, transcriptWithRefusals);
        next = {
          ...machine,
          state: r.state,
          turn: r.turn,
          transcript: transcriptWithRefusals,
          pendingToolCalls: [],
          humanContract: undefined,
          lastError: r.lastError,
        };
        effects = r.effects;
      } else {
        next = { ...machine, state: 'tool_call', transcript: transcriptWithRefusals, pendingToolCalls: approved, humanContract: undefined };
        effects = approved.map((toolCall) => ({ kind: 'run_tool', toolCall }) as AgentTurnEffect);
      }
    } else {
      const r = enterLlmTurn({ ...machine, transcript, humanContract: undefined }, transcript);
      next = { ...machine, state: r.state, turn: r.turn, transcript, humanContract: undefined, lastError: r.lastError };
      effects = r.effects;
    }
  } else if (from === 'blocked' && event.type === 'unblock') {
    // US-J10-13 : restaure l'état d'avant le `block` (pas toujours `running`) ;
    // depuis `tool_call` les effets `run_tool` sont réémis, depuis
    // `waiting_human` la demande humaine est réémise.
    const restore = machine.blockedFrom ?? 'running';
    if (restore === 'tool_call') {
      next = { ...machine, state: 'tool_call', blockedReason: undefined, blockedFrom: undefined };
      effects = machine.pendingToolCalls.map((toolCall) => ({ kind: 'run_tool', toolCall }) as AgentTurnEffect);
    } else if (restore === 'waiting_human') {
      next = { ...machine, state: 'waiting_human', blockedReason: undefined, blockedFrom: undefined };
      effects = machine.humanContract !== undefined ? [{ kind: 'request_human', contract: machine.humanContract }] : [];
    } else {
      next = { ...machine, state: 'running', blockedReason: undefined, blockedFrom: undefined };
    }
  } else if (event.type === 'fail') {
    next = { ...machine, state: 'error', lastError: { errorClass: event.errorClass, message: event.message } };
  } else {
    throw new Error(`Unhandled AgentTurn transition: ${from} --${event.type}-->`);
  }

  const entry: AgentTurnTraceEntry = { seq: 0, event: event.type, from, to: next.state, effects };
  return { machine: next, entry };
}

/** Rejoue une séquence d'événements depuis une machine initiale ; trace ordonnée des transitions. */
export function replayAgentTurn(
  initial: AgentTurnMachine,
  events: readonly AgentTurnEvent[],
): { machine: AgentTurnMachine; trace: AgentTurnTraceEntry[] } {
  let machine = initial;
  const trace: AgentTurnTraceEntry[] = [];
  events.forEach((event, index) => {
    const dispatched = dispatchAgentTurn(machine, event);
    machine = dispatched.machine;
    trace.push({ ...dispatched.entry, seq: index + 1 });
  });
  return { machine, trace };
}

function formatEffect(effect: AgentTurnEffect): string {
  switch (effect.kind) {
    case 'call_llm':
      return `call_llm#${effect.turn}`;
    case 'run_tool':
      return `run_tool ${effect.toolCall.name}(${effect.toolCall.toolCallId})`;
    case 'request_human':
      return `request_human ${effect.contract.stepId}`;
    case 'emit_final':
      return 'emit_final';
  }
}

/** Trace déterministe (une ligne par transition) — c'est cette trace que les fixtures communes comparent des deux côtés. */
export function formatTraceEntry(entry: AgentTurnTraceEntry): string {
  const effects = entry.effects.length > 0 ? ` [${entry.effects.map(formatEffect).join(', ')}]` : '';
  return `#${entry.seq} ${entry.event}: ${entry.from}->${entry.to}${effects}`;
}

export function formatTrace(trace: readonly AgentTurnTraceEntry[]): string[] {
  return trace.map(formatTraceEntry);
}

/**
 * Exécute les effets via les adaptateurs INJECTÉS (jamais importés dans ce package).
 * US-J10-13 : async — chaque handler est `await` ; toute erreur (throw ou
 * promesse rejetée) est convertie en événement `fail` (`errorClass:
 * 'protocol'`) renvoyé dans le tableau de retour (à re-dispatcher par le
 * runner) : plus d'`unhandledRejection`. L'exécution s'arrête à la première
 * erreur.
 */
export async function executeAgentTurnEffects(
  effects: readonly AgentTurnEffect[],
  handlers: AgentTurnEffectHandlers,
): Promise<AgentTurnEvent[]> {
  const failEvents: AgentTurnEvent[] = [];
  for (const effect of effects) {
    try {
      if (effect.kind === 'call_llm') await handlers.callLlm(effect);
      else if (effect.kind === 'run_tool') await handlers.runTool(effect);
      else if (effect.kind === 'request_human') await handlers.requestHuman(effect);
      else await handlers.emitFinal(effect);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failEvents.push({ type: 'fail', errorClass: 'protocol', message: `effect ${effect.kind} failed: ${message}` });
      break;
    }
  }
  return failEvents;
}
