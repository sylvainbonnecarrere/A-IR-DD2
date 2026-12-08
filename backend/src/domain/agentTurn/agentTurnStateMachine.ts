/**
 * AgentTurnStateMachine — machine à états PURE et partagée du tour agentique
 * (US-J10-02, J10-RUNTIME Phase 1 ; RAPPORT-ARC-1 §3.3-A, §15 arbitrage 8,
 * critère ARC-1 #23).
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

export type AgentLlmResult =
  | { kind: 'final'; text: string }
  | { kind: 'tool_calls'; toolCalls: AgentToolCall[] }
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

export type AgentTurnEvent =
  | { type: 'start' }
  | { type: 'llm_result'; result: AgentLlmResult }
  | { type: 'tool_result'; result: AgentToolResult }
  | { type: 'human_required'; contract: AgentHumanContract }
  | { type: 'human_input'; input: string }
  | { type: 'block'; reason: string }
  | { type: 'unblock' }
  | { type: 'complete'; text: string }
  | { type: 'fail'; errorClass: AgentTurnErrorClass; message: string };

export interface AgentTranscriptMessage {
  role: 'system' | 'user' | 'assistant' | 'tool' | 'human';
  content: string;
  toolCallId?: string;
  name?: string;
}

export type AgentTurnEffect =
  | { kind: 'call_llm'; turn: number; transcript: AgentTranscriptMessage[] }
  | { kind: 'run_tool'; toolCall: AgentToolCall }
  | { kind: 'request_human'; contract: AgentHumanContract }
  | { kind: 'emit_final'; turn: number; text: string };

/** Adaptateurs d'effets INJECTÉS par le runner (serveur ou navigateur) — jamais importés ici. */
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
  /** Clés des tool calls déjà exécutés (déduplication). */
  executedToolCallKeys: string[];
  consecutiveToolErrors: number;
  blockedReason?: string;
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

/** Table des transitions autorisées : états terminaux sans aucune sortie. */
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

/** Clé de déduplication d'un tool call (nom + arguments, ordre des clés indifférent). */
export function agentToolCallKey(toolCall: Pick<AgentToolCall, 'name' | 'arguments'>): string {
  return `${toolCall.name}(${stableStringify(toolCall.arguments)})`;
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
    executedToolCallKeys: [],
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

/**
 * Transition PURE (aucun I/O) : consomme un événement, produit le nouvel état
 * immuable + les effets (ports) à exécuter par les adaptateurs injectés.
 * Lève une erreur sur transition interdite.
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
      next = { ...machine, state: 'done', transcript: [...machine.transcript, { role: 'assistant' as const, content: result.text }] };
      effects = [{ kind: 'emit_final', turn: machine.turn, text: result.text }];
    } else if (result.kind === 'error') {
      next = { ...machine, state: 'error', lastError: { errorClass: result.errorClass, message: result.message } };
    } else {
      const unknown = result.toolCalls.filter((toolCall) => !machine.config.knownTools.includes(toolCall.name));
      if (unknown.length > 0) {
        const transcript = [
          ...machine.transcript,
          { role: 'assistant' as const, content: `tool_calls: ${result.toolCalls.map((toolCall) => toolCall.name).join(',')}` },
          ...unknown.map((toolCall) => toolMessage(toolCall.toolCallId, toolCall.name, `protocol error: unknown tool '${toolCall.name}'`)),
        ];
        const consecutiveToolErrors = machine.consecutiveToolErrors + 1;
        if (consecutiveToolErrors >= machine.config.maxConsecutiveToolErrors) {
          next = {
            ...machine,
            state: 'error',
            transcript,
            consecutiveToolErrors,
            lastError: { errorClass: 'protocol', message: 'unknown tool call (protocol violation)' },
          };
        } else {
          const r = enterLlmTurn({ ...machine, transcript, consecutiveToolErrors }, transcript);
          next = { ...machine, state: r.state, turn: r.turn, transcript, consecutiveToolErrors, lastError: r.lastError };
          effects = r.effects;
        }
      } else if (result.toolCalls.some((toolCall) => machine.config.requireHumanForTools.includes(toolCall.name))) {
        const contract: AgentHumanContract = {
          stepId: `human-turn-${machine.turn + 1}`,
          question: `Approve tool call(s): ${result.toolCalls.map((toolCall) => toolCall.name).join(', ')} ?`,
          expectedShape: 'approve | reject | input',
        };
        next = {
          ...machine,
          state: 'waiting_human',
          pendingToolCalls: result.toolCalls,
          humanContract: contract,
          transcript: [
            ...machine.transcript,
            { role: 'assistant' as const, content: `tool_calls: ${result.toolCalls.map((toolCall) => toolCall.name).join(',')}` },
          ],
        };
        effects = [{ kind: 'request_human', contract }];
      } else {
        const toRun = result.toolCalls.filter((toolCall) => !machine.executedToolCallKeys.includes(agentToolCallKey(toolCall)));
        const transcript = [
          ...machine.transcript,
          {
            role: 'assistant' as const,
            content: `tool_calls: ${result.toolCalls.map((toolCall) => `${toolCall.name}(${agentToolCallKey(toolCall)})`).join(',')}`,
          },
        ];
        if (toRun.length === 0) {
          const r = enterLlmTurn({ ...machine, transcript }, transcript);
          next = { ...machine, state: r.state, turn: r.turn, transcript, lastError: r.lastError };
          effects = r.effects;
        } else {
          next = { ...machine, state: 'tool_call', pendingToolCalls: toRun, transcript };
          effects = toRun.map((toolCall) => ({ kind: 'run_tool', toolCall }) as AgentTurnEffect);
        }
      }
    }
  } else if (from === 'running' && event.type === 'human_required') {
    next = { ...machine, state: 'waiting_human', humanContract: event.contract };
    effects = [{ kind: 'request_human', contract: event.contract }];
  } else if (from === 'running' && event.type === 'block') {
    next = { ...machine, state: 'blocked', blockedReason: event.reason };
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
    } else if (result.status === 'success') {
      const transcript = [...machine.transcript, toolMessage(call.toolCallId, call.name, stableStringify(result.output ?? {}))];
      const executedToolCallKeys = [...machine.executedToolCallKeys, agentToolCallKey(call)];
      if (pendingToolCalls.length === 0) {
        const r = enterLlmTurn({ ...machine, transcript, pendingToolCalls, executedToolCallKeys, consecutiveToolErrors: 0 }, transcript);
        next = {
          ...machine,
          state: r.state,
          turn: r.turn,
          transcript,
          pendingToolCalls,
          executedToolCallKeys,
          consecutiveToolErrors: 0,
          lastError: r.lastError,
        };
        effects = r.effects;
      } else {
        next = { ...machine, state: 'tool_call', transcript, pendingToolCalls, executedToolCallKeys, consecutiveToolErrors: 0 };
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
          consecutiveToolErrors,
          lastError: { errorClass, message: result.message ?? 'tool failed' },
        };
      } else if (pendingToolCalls.length === 0) {
        const r = enterLlmTurn({ ...machine, transcript, pendingToolCalls, consecutiveToolErrors }, transcript);
        next = { ...machine, state: r.state, turn: r.turn, transcript, pendingToolCalls, consecutiveToolErrors, lastError: r.lastError };
        effects = r.effects;
      } else {
        next = { ...machine, state: 'tool_call', transcript, pendingToolCalls, consecutiveToolErrors };
      }
    }
  } else if (from === 'waiting_human' && event.type === 'human_input') {
    const transcript = [...machine.transcript, { role: 'human' as const, content: event.input }];
    if (machine.pendingToolCalls.length > 0) {
      next = { ...machine, state: 'tool_call', transcript, humanContract: undefined };
      effects = machine.pendingToolCalls.map((toolCall) => ({ kind: 'run_tool', toolCall }) as AgentTurnEffect);
    } else {
      const r = enterLlmTurn({ ...machine, transcript, humanContract: undefined }, transcript);
      next = { ...machine, state: r.state, turn: r.turn, transcript, humanContract: undefined, lastError: r.lastError };
      effects = r.effects;
    }
  } else if (from === 'blocked' && event.type === 'unblock') {
    next = { ...machine, state: 'running', blockedReason: undefined };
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

/** Exécute les effets via les adaptateurs INJECTÉS (jamais importés dans ce package). */
export function executeAgentTurnEffects(effects: readonly AgentTurnEffect[], handlers: AgentTurnEffectHandlers): void {
  for (const effect of effects) {
    if (effect.kind === 'call_llm') handlers.callLlm(effect);
    else if (effect.kind === 'run_tool') handlers.runTool(effect);
    else if (effect.kind === 'request_human') handlers.requestHuman(effect);
    else handlers.emitFinal(effect);
  }
}
