import {
  AGENT_TURN_ALLOWED_TRANSITIONS,
  agentToolCallKey,
  canDispatchAgentTurn,
  createAgentTurnStateMachine,
  dispatchAgentTurn,
  executeAgentTurnEffects,
  formatTrace,
  isAgentTurnTerminal,
  replayAgentTurn,
  type AgentTurnEffect,
  type AgentTurnMachine,
} from '../agentTurnStateMachine';

const CONFIG = { maxTurns: 4, maxConsecutiveToolErrors: 2, knownTools: ['web_search', 'send_email'], requireHumanForTools: ['send_email'] };

const start = { type: 'start' } as const;
const finalAnswer = (text: string) => ({ type: 'llm_result', result: { kind: 'final', text } }) as const;
const toolCalls = (toolCalls: { toolCallId: string; name: string; arguments: Record<string, unknown> }[]) =>
  ({ type: 'llm_result', result: { kind: 'tool_calls', toolCalls } }) as const;
const toolOk = (toolCallId: string, output: Record<string, unknown> = {}) =>
  ({ type: 'tool_result', result: { toolCallId, status: 'success', output } }) as const;

describe('AgentTurnStateMachine (US-J10-02) — transitions pures', () => {
  it('état initial pending, états terminaux done/error sans sortie', () => {
    const machine = createAgentTurnStateMachine(CONFIG);
    expect(machine.state).toBe('pending');
    expect(machine.turn).toBe(0);
    expect(isAgentTurnTerminal('done')).toBe(true);
    expect(isAgentTurnTerminal('error')).toBe(true);
    expect(AGENT_TURN_ALLOWED_TRANSITIONS.done).toEqual([]);
    expect(AGENT_TURN_ALLOWED_TRANSITIONS.error).toEqual([]);
  });

  it('start : pending -> running avec effet call_llm (port, pas d I/O)', () => {
    const machine = createAgentTurnStateMachine(CONFIG);
    const { machine: next, entry } = dispatchAgentTurn(machine, start);
    expect(next.state).toBe('running');
    expect(next.turn).toBe(1);
    expect(entry.effects).toEqual([{ kind: 'call_llm', turn: 1, transcript: [] }]);
  });

  it('réponse finale : running -> done avec emit_final et transcript enrichi', () => {
    let machine = createAgentTurnStateMachine(CONFIG);
    machine = dispatchAgentTurn(machine, start).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, finalAnswer('42'));
    expect(next.state).toBe('done');
    expect(entry.effects).toEqual([{ kind: 'emit_final', turn: 1, text: '42' }]);
    expect(next.transcript).toEqual([{ role: 'assistant', content: '42' }]);
  });

  it('tool call valide : running -> tool_call avec effet run_tool', () => {
    const machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    const { machine: next, entry } = dispatchAgentTurn(
      machine,
      toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }]),
    );
    expect(next.state).toBe('tool_call');
    expect(entry.effects).toEqual([{ kind: 'run_tool', toolCall: { toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } } }]);
    expect(next.pendingToolCalls).toHaveLength(1);
  });

  it('tool_result succès : tool_call -> running (nouveau tour LLM) et dédup via executedToolCallKeys', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }])).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, toolOk('tc1', { r: 1 }));
    expect(next.state).toBe('running');
    expect(next.turn).toBe(2);
    expect(entry.effects[0].kind).toBe('call_llm');
    expect(next.executedToolCallKeys).toEqual([agentToolCallKey({ name: 'web_search', arguments: { q: 'a' } })]);
    expect(next.consecutiveToolErrors).toBe(0);
  });

  it('outil inconnu = violation de protocole, non exécuté, renvoyé au LLM', () => {
    const machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc7', name: 'delete_database', arguments: {} }]));
    expect(next.state).toBe('running');
    expect(next.consecutiveToolErrors).toBe(1);
    expect(entry.effects[0].kind).toBe('call_llm');
    expect(next.transcript.some((m) => m.role === 'tool' && m.content.includes('unknown tool'))).toBe(true);
  });

  it('erreurs outil consécutives >= max -> error (classification outil)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }])).machine;
    machine = dispatchAgentTurn(machine, {
      type: 'tool_result',
      result: { toolCallId: 'tc1', status: 'error', errorClass: 'tool', message: 'e1' },
    }).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc2', name: 'web_search', arguments: { q: 'b' } }])).machine;
    const { machine: next } = dispatchAgentTurn(machine, {
      type: 'tool_result',
      result: { toolCallId: 'tc2', status: 'error', errorClass: 'tool', message: 'e2' },
    });
    expect(next.state).toBe('error');
    expect(next.lastError?.errorClass).toBe('tool');
  });

  it('erreur provider : running -> error terminal (classe provider distincte)', () => {
    const machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, {
      type: 'llm_result',
      result: { kind: 'error', errorClass: 'provider', message: 'HTTP 529' },
    });
    expect(next.state).toBe('error');
    expect(next.lastError).toEqual({ errorClass: 'provider', message: 'HTTP 529' });
    expect(entry.effects).toEqual([]);
  });

  it('outil exigeant un humain : running -> waiting_human -> human_input -> tool_call', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc9', name: 'send_email', arguments: { to: 'a@b.c' } }])).machine;
    expect(machine.state).toBe('waiting_human');
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'human_input', input: 'approve' });
    expect(next.state).toBe('tool_call');
    expect(entry.effects).toEqual([{ kind: 'run_tool', toolCall: { toolCallId: 'tc9', name: 'send_email', arguments: { to: 'a@b.c' } } }]);
  });

  it('block/unblock : running -> blocked -> running sans nouveau tour LLM', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, { type: 'block', reason: 'pause' }).machine;
    expect(machine.state).toBe('blocked');
    expect(machine.blockedReason).toBe('pause');
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'unblock' });
    expect(next.state).toBe('running');
    expect(next.turn).toBe(1);
    expect(entry.effects).toEqual([]);
  });

  it('limite de tours : start au-delà de maxTurns -> error protocol', () => {
    const machine = createAgentTurnStateMachine({ ...CONFIG, maxTurns: 0 });
    const { machine: next } = dispatchAgentTurn(machine, start);
    expect(next.state).toBe('error');
    expect(next.lastError?.errorClass).toBe('protocol');
  });

  it('déduplication : même tool call rejoué -> aucun run_tool, retour direct au LLM', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }])).machine;
    machine = dispatchAgentTurn(machine, toolOk('tc1')).machine;
    const { machine: next, entry } = dispatchAgentTurn(
      machine,
      toolCalls([{ toolCallId: 'tc1bis', name: 'web_search', arguments: { q: 'a' } }]),
    );
    expect(next.state).toBe('running');
    expect(entry.effects.map((e) => e.kind)).toEqual(['call_llm']);
  });

  it('transition interdite : lève une erreur (pas de mutation)', () => {
    const machine = createAgentTurnStateMachine(CONFIG);
    expect(canDispatchAgentTurn(machine, 'llm_result')).toBe(false);
    expect(() => dispatchAgentTurn(machine, finalAnswer('x'))).toThrow('Invalid AgentTurn transition: pending --llm_result-->');
  });

  it('fail depuis waiting_human -> error', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, { type: 'human_required', contract: { stepId: 's1', question: 'ok ?' } }).machine;
    const { machine: next } = dispatchAgentTurn(machine, { type: 'fail', errorClass: 'provider', message: 'indisponible' });
    expect(next.state).toBe('error');
    expect(next.lastError?.errorClass).toBe('provider');
  });

  it('replayAgentTurn produit une trace seq ordonnée 1..n', () => {
    const { machine, trace } = replayAgentTurn(createAgentTurnStateMachine(CONFIG), [start, finalAnswer('ok')]);
    expect(machine.state).toBe('done');
    expect(trace.map((t) => t.seq)).toEqual([1, 2]);
    expect(formatTrace(trace)).toEqual(['#1 start: pending->running [call_llm#1]', '#2 llm_result: running->done [emit_final]']);
  });

  it('executeAgentTurnEffects invoque uniquement les adaptateurs injectés', () => {
    const seen: string[] = [];
    const handlers = {
      callLlm: (e: Extract<AgentTurnEffect, { kind: 'call_llm' }>) => seen.push(`call_llm#${e.turn}`),
      runTool: (e: Extract<AgentTurnEffect, { kind: 'run_tool' }>) => seen.push(`run_tool:${e.toolCall.name}`),
      requestHuman: () => seen.push('request_human'),
      emitFinal: () => seen.push('emit_final'),
    };
    executeAgentTurnEffects(
      [
        { kind: 'call_llm', turn: 1, transcript: [] },
        { kind: 'emit_final', turn: 1, text: 'x' },
      ],
      handlers,
    );
    expect(seen).toEqual(['call_llm#1', 'emit_final']);
  });

  it('la machine reste immuable : dispatch ne mute pas l état d entrée', () => {
    const machine: AgentTurnMachine = createAgentTurnStateMachine(CONFIG);
    dispatchAgentTurn(machine, start);
    expect(machine.state).toBe('pending');
    expect(machine.turn).toBe(0);
  });
});
