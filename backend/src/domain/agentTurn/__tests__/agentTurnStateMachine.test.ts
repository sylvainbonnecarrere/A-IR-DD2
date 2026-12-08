import {
  AGENT_TURN_ALLOWED_TRANSITIONS,
  canDispatchAgentTurn,
  createAgentTurnStateMachine,
  dispatchAgentTurn,
  executeAgentTurnEffects,
  formatTrace,
  isAgentTurnTerminal,
  replayAgentTurn,
  type AgentTurnEffect,
  type AgentTurnEvent,
  type AgentTurnEventType,
  type AgentTurnMachine,
  type AgentTurnState,
} from '../agentTurnStateMachine';

const CONFIG = { maxTurns: 4, maxConsecutiveToolErrors: 2, knownTools: ['web_search', 'send_email'], requireHumanForTools: ['send_email'] };

const start = { type: 'start' } as const;
const finalAnswer = (text: string) => ({ type: 'llm_result', result: { kind: 'final', text } }) as const;
const toolCalls = (toolCalls: { toolCallId: string; name: string; arguments: Record<string, unknown> }[]) =>
  ({ type: 'llm_result', result: { kind: 'tool_calls', toolCalls } }) as const;
const toolOk = (toolCallId: string, output: Record<string, unknown> = {}) =>
  ({ type: 'tool_result', result: { toolCallId, status: 'success', output } }) as const;

describe('AgentTurnStateMachine (US-J10-02 + correctif US-J10-13) — transitions pures', () => {
  it('état initial pending, états terminaux done/error sans sortie', () => {
    const machine = createAgentTurnStateMachine(CONFIG);
    expect(machine.state).toBe('pending');
    expect(machine.turn).toBe(0);
    expect(isAgentTurnTerminal('done')).toBe(true);
    expect(isAgentTurnTerminal('error')).toBe(true);
    expect(AGENT_TURN_ALLOWED_TRANSITIONS.done).toEqual([]);
    expect(AGENT_TURN_ALLOWED_TRANSITIONS.error).toEqual([]);
  });

  it('cohérence table/dispatch : chaque paire (état, événement) de AGENT_TURN_ALLOWED_TRANSITIONS a une branche (US-J10-13)', () => {
    const base = createAgentTurnStateMachine(CONFIG);
    const pendingCall = { toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } };
    const machinesByState: Record<AgentTurnState, AgentTurnMachine> = {
      pending: base,
      running: { ...base, state: 'running', turn: 1 },
      tool_call: { ...base, state: 'tool_call', turn: 1, pendingToolCalls: [pendingCall] },
      waiting_human: {
        ...base,
        state: 'waiting_human',
        turn: 1,
        humanContract: { stepId: 's1', question: 'q ?' },
        pendingToolCalls: [pendingCall],
      },
      blocked: { ...base, state: 'blocked', turn: 1, blockedFrom: 'running', blockedReason: 'pause' },
      done: { ...base, state: 'done', turn: 1 },
      error: { ...base, state: 'error', turn: 1 },
    };
    const eventsByType: Record<AgentTurnEventType, AgentTurnEvent> = {
      start: { type: 'start' },
      llm_result: { type: 'llm_result', result: { kind: 'final', text: 'x' } },
      tool_result: { type: 'tool_result', result: { toolCallId: 'tc1', status: 'success', output: {} } },
      human_required: { type: 'human_required', contract: { stepId: 's1', question: 'q ?' } },
      human_input: { type: 'human_input', input: { decision: 'approve' } },
      block: { type: 'block', reason: 'pause' },
      unblock: { type: 'unblock' },
      complete: { type: 'complete', text: 'x' },
      fail: { type: 'fail', errorClass: 'protocol', message: 'm' },
    };
    for (const [state, allowed] of Object.entries(AGENT_TURN_ALLOWED_TRANSITIONS)) {
      for (const eventType of allowed) {
        expect(() => dispatchAgentTurn(machinesByState[state as AgentTurnState], eventsByType[eventType])).not.toThrow(
          `paire autorisée sans branche dispatch : ${state} --${eventType}-->`,
        );
      }
    }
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

  it('transcript au format J9 : assistant avec toolCalls {id,name,arguments} structurés, thinking signé conservé (US-J10-13)', () => {
    const thinking = [{ text: 'je réfléchis', signature: 'sig-abc' }];
    const machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    const { machine: next } = dispatchAgentTurn(machine, {
      type: 'llm_result',
      result: { kind: 'tool_calls', toolCalls: [{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }], thinking },
    });
    expect(next.transcript[next.transcript.length - 1]).toEqual({
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'tc1', name: 'web_search', arguments: { q: 'a' } }],
      thinking,
    });
  });

  it('tool_result succès : tool_call -> running (nouveau tour LLM) et dédup via executedToolCallIds', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }])).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, toolOk('tc1', { r: 1 }));
    expect(next.state).toBe('running');
    expect(next.turn).toBe(2);
    expect(entry.effects[0].kind).toBe('call_llm');
    expect(next.executedToolCallIds).toEqual(['tc1']);
    expect(next.consecutiveToolErrors).toBe(0);
    const toolMsg = next.transcript[next.transcript.length - 1];
    expect(toolMsg).toMatchObject({ role: 'tool', toolCallId: 'tc1', name: 'web_search' });
  });

  it('outil inconnu = violation de protocole, non exécuté, renvoyé au LLM', () => {
    const machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc7', name: 'delete_database', arguments: {} }]));
    expect(next.state).toBe('running');
    expect(next.consecutiveToolErrors).toBe(1);
    expect(entry.effects[0].kind).toBe('call_llm');
    expect(next.transcript.some((m) => m.role === 'tool' && m.toolCallId === 'tc7' && m.content.includes('unknown tool'))).toBe(true);
  });

  it('tour mixte connu/inconnu : le connu est exécuté, l inconnu reçoit un protocol error — un résultat par appel (US-J10-13)', () => {
    const machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    const { machine: next, entry } = dispatchAgentTurn(
      machine,
      toolCalls([
        { toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } },
        { toolCallId: 'tc2', name: 'delete_database', arguments: {} },
      ]),
    );
    expect(next.state).toBe('tool_call');
    expect(entry.effects).toEqual([{ kind: 'run_tool', toolCall: { toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } } }]);
    expect(next.pendingToolCalls.map((c) => c.toolCallId)).toEqual(['tc1']);
    expect(next.transcript.some((m) => m.role === 'tool' && m.toolCallId === 'tc2' && m.content.includes('unknown tool'))).toBe(true);
    expect(next.consecutiveToolErrors).toBe(1);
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

  it('outil exigeant un humain : running -> waiting_human -> human_input approve -> tool_call', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc9', name: 'send_email', arguments: { to: 'a@b.c' } }])).machine;
    expect(machine.state).toBe('waiting_human');
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'human_input', input: { decision: 'approve' } });
    expect(next.state).toBe('tool_call');
    expect(entry.effects).toEqual([{ kind: 'run_tool', toolCall: { toolCallId: 'tc9', name: 'send_email', arguments: { to: 'a@b.c' } } }]);
  });

  it('human_input reject : aucun run_tool, message tool de refus explicite par toolCallId, retour au LLM (US-J10-13, deny par défaut)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc9', name: 'send_email', arguments: { to: 'a@b.c' } }])).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'human_input', input: { decision: 'reject', input: 'non' } });
    expect(next.state).toBe('running');
    expect(entry.effects.map((e) => e.kind)).toEqual(['call_llm']);
    const refusal = next.transcript.find((m) => m.role === 'tool' && m.toolCallId === 'tc9');
    expect(refusal?.name).toBe('send_email');
    expect(refusal?.content).toContain('refused by human');
    expect(next.pendingToolCalls).toEqual([]);
  });

  it('approve avec toolCallId : seul cet appel est exécuté, les autres sont refusés (US-J10-13)', () => {
    const config = { ...CONFIG, requireHumanForTools: ['send_email', 'web_search'] };
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(config), start).machine;
    machine = dispatchAgentTurn(
      machine,
      toolCalls([
        { toolCallId: 'tcA', name: 'send_email', arguments: { to: 'a@b.c' } },
        { toolCallId: 'tcB', name: 'web_search', arguments: { q: 'x' } },
      ]),
    ).machine;
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'human_input', input: { decision: 'approve', toolCallId: 'tcA' } });
    expect(next.state).toBe('tool_call');
    expect(entry.effects).toEqual([{ kind: 'run_tool', toolCall: { toolCallId: 'tcA', name: 'send_email', arguments: { to: 'a@b.c' } } }]);
    expect(next.pendingToolCalls.map((c) => c.toolCallId)).toEqual(['tcA']);
    expect(next.transcript.some((m) => m.role === 'tool' && m.toolCallId === 'tcB' && m.content.includes('refused by human'))).toBe(true);
  });

  it('block/unblock depuis running : blocked -> running sans nouveau tour LLM', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, { type: 'block', reason: 'pause' }).machine;
    expect(machine.state).toBe('blocked');
    expect(machine.blockedReason).toBe('pause');
    expect(machine.blockedFrom).toBe('running');
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'unblock' });
    expect(next.state).toBe('running');
    expect(next.turn).toBe(1);
    expect(next.blockedFrom).toBeUndefined();
    expect(entry.effects).toEqual([]);
  });

  it('block depuis tool_call puis unblock : restaure tool_call avec pendingToolCalls et run_tool réémis (US-J10-13)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }])).machine;
    machine = dispatchAgentTurn(machine, { type: 'block', reason: 'pause' }).machine;
    expect(machine.state).toBe('blocked');
    expect(machine.blockedFrom).toBe('tool_call');
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'unblock' });
    expect(next.state).toBe('tool_call');
    expect(next.pendingToolCalls.map((c) => c.toolCallId)).toEqual(['tc1']);
    expect(entry.effects).toEqual([{ kind: 'run_tool', toolCall: { toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } } }]);
  });

  it('block depuis waiting_human puis unblock : restaure waiting_human et réémet request_human (US-J10-13)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, { type: 'human_required', contract: { stepId: 's1', question: 'ok ?' } }).machine;
    machine = dispatchAgentTurn(machine, { type: 'block', reason: 'pause' }).machine;
    expect(machine.blockedFrom).toBe('waiting_human');
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'unblock' });
    expect(next.state).toBe('waiting_human');
    expect(entry.effects).toEqual([{ kind: 'request_human', contract: { stepId: 's1', question: 'ok ?' } }]);
  });

  it('limite de tours : start au-delà de maxTurns -> error protocol', () => {
    const machine = createAgentTurnStateMachine({ ...CONFIG, maxTurns: 0 });
    const { machine: next } = dispatchAgentTurn(machine, start);
    expect(next.state).toBe('error');
    expect(next.lastError?.errorClass).toBe('protocol');
  });

  it('dédup par toolCallId : rappel du même id -> aucun run_tool, message tool `deduplicated` renvoyé au modèle (US-J10-13)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }])).machine;
    machine = dispatchAgentTurn(machine, toolOk('tc1')).machine;
    const { machine: next, entry } = dispatchAgentTurn(
      machine,
      toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }]),
    );
    expect(next.state).toBe('running');
    expect(entry.effects.map((e) => e.kind)).toEqual(['call_llm']);
    expect(next.transcript.some((m) => m.role === 'tool' && m.toolCallId === 'tc1' && m.content.includes('deduplicated'))).toBe(true);
  });

  it('même nom+args avec un NOUVEL id : exécuté normalement (la dédup ne porte plus sur nom+args, US-J10-13)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), start).machine;
    machine = dispatchAgentTurn(machine, toolCalls([{ toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a' } }])).machine;
    machine = dispatchAgentTurn(machine, toolOk('tc1')).machine;
    const { machine: next, entry } = dispatchAgentTurn(
      machine,
      toolCalls([{ toolCallId: 'tc1bis', name: 'web_search', arguments: { q: 'a' } }]),
    );
    expect(next.state).toBe('tool_call');
    expect(entry.effects).toEqual([{ kind: 'run_tool', toolCall: { toolCallId: 'tc1bis', name: 'web_search', arguments: { q: 'a' } } }]);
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

  it('executeAgentTurnEffects await les adaptateurs injectés et renvoie aucun fail sans erreur (US-J10-13, async)', async () => {
    const seen: string[] = [];
    const handlers = {
      callLlm: async (e: Extract<AgentTurnEffect, { kind: 'call_llm' }>) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        seen.push(`call_llm#${e.turn}`);
      },
      runTool: (e: Extract<AgentTurnEffect, { kind: 'run_tool' }>) => {
        seen.push(`run_tool:${e.toolCall.name}`);
      },
      requestHuman: () => {
        seen.push('request_human');
      },
      emitFinal: () => {
        seen.push('emit_final');
      },
    };
    const failEvents = await executeAgentTurnEffects(
      [
        { kind: 'call_llm', turn: 1, transcript: [] },
        { kind: 'emit_final', turn: 1, text: 'x' },
      ],
      handlers,
    );
    expect(seen).toEqual(['call_llm#1', 'emit_final']);
    expect(failEvents).toEqual([]);
  });

  it('executeAgentTurnEffects : handler qui rejette -> événement fail (errorClass protocol), arrêt, plus d unhandledRejection (US-J10-13)', async () => {
    const seen: string[] = [];
    const handlers = {
      callLlm: async () => {
        seen.push('call_llm');
      },
      runTool: () => Promise.reject(new Error('boom sandbox')),
      requestHuman: () => {
        seen.push('request_human');
      },
      emitFinal: () => {
        seen.push('emit_final');
      },
    };
    const failEvents = await executeAgentTurnEffects(
      [
        { kind: 'call_llm', turn: 1, transcript: [] },
        { kind: 'run_tool', toolCall: { toolCallId: 'tc1', name: 'web_search', arguments: {} } },
        { kind: 'emit_final', turn: 1, text: 'x' },
      ],
      handlers,
    );
    expect(seen).toEqual(['call_llm']);
    expect(failEvents).toEqual([{ type: 'fail', errorClass: 'protocol', message: 'effect run_tool failed: boom sandbox' }]);
  });

  it('la machine reste immuable : dispatch ne mute pas l état d entrée', () => {
    const machine: AgentTurnMachine = createAgentTurnStateMachine(CONFIG);
    dispatchAgentTurn(machine, start);
    expect(machine.state).toBe('pending');
    expect(machine.turn).toBe(0);
  });
});
