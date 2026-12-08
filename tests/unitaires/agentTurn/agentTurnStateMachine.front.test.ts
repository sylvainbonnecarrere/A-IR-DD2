import { canDispatchAgentTurn, createAgentTurnStateMachine, dispatchAgentTurn } from '../../../types/agentTurn/agentTurnStateMachine';

const CONFIG = { maxTurns: 4, maxConsecutiveToolErrors: 2, knownTools: ['web_search', 'send_email'], requireHumanForTools: ['send_email'] };

describe('AgentTurnStateMachine — miroir front (US-J10-02 + correctif US-J10-13)', () => {
  it('tourne dans le bundle navigateur (pas de dépendance DOM/Node)', () => {
    const machine = createAgentTurnStateMachine(CONFIG, [{ role: 'user', content: 'salut' }]);
    const started = dispatchAgentTurn(machine, { type: 'start' }).machine;
    expect(started.state).toBe('running');
    expect(started.turn).toBe(1);
    const done = dispatchAgentTurn(started, { type: 'llm_result', result: { kind: 'final', text: 'bonjour' } }).machine;
    expect(done.state).toBe('done');
    expect(done.transcript.at(-1)).toEqual({ role: 'assistant', content: 'bonjour' });
  });

  it('garde les mêmes règles de transition que le back (transition interdite = throw)', () => {
    const machine = createAgentTurnStateMachine(CONFIG);
    expect(canDispatchAgentTurn(machine, 'start')).toBe(true);
    expect(canDispatchAgentTurn(machine, 'fail')).toBe(false);
    expect(() => dispatchAgentTurn(machine, { type: 'unblock' })).toThrow('Invalid AgentTurn transition: pending --unblock-->');
  });

  it('dédup par toolCallId identique au back : rappel du même id -> deduplicated, nouvel id (mêmes args) -> run_tool (US-J10-13)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), { type: 'start' }).machine;
    const call = { toolCallId: 'tc1', name: 'web_search', arguments: { q: 'a', lang: 'fr' } };
    machine = dispatchAgentTurn(machine, { type: 'llm_result', result: { kind: 'tool_calls', toolCalls: [call] } }).machine;
    machine = dispatchAgentTurn(machine, { type: 'tool_result', result: { toolCallId: 'tc1', status: 'success', output: {} } }).machine;
    const recalled = dispatchAgentTurn(machine, {
      type: 'llm_result',
      result: { kind: 'tool_calls', toolCalls: [{ ...call }] },
    });
    expect(recalled.entry.effects.map((e) => e.kind)).toEqual(['call_llm']);
    expect(recalled.machine.transcript.some((m) => m.role === 'tool' && m.toolCallId === 'tc1' && m.content.includes('deduplicated'))).toBe(
      true,
    );
    const reissued = dispatchAgentTurn(recalled.machine, {
      type: 'llm_result',
      result: { kind: 'tool_calls', toolCalls: [{ ...call, toolCallId: 'tc1bis' }] },
    });
    expect(reissued.entry.effects).toEqual([{ kind: 'run_tool', toolCall: { ...call, toolCallId: 'tc1bis' } }]);
  });

  it('reject humain : aucun run_tool, refus explicite par toolCallId (US-J10-13, deny par défaut)', () => {
    let machine = dispatchAgentTurn(createAgentTurnStateMachine(CONFIG), { type: 'start' }).machine;
    machine = dispatchAgentTurn(machine, {
      type: 'llm_result',
      result: { kind: 'tool_calls', toolCalls: [{ toolCallId: 'tc9', name: 'send_email', arguments: { to: 'a@b.c' } }] },
    }).machine;
    expect(machine.state).toBe('waiting_human');
    const { machine: next, entry } = dispatchAgentTurn(machine, { type: 'human_input', input: { decision: 'reject' } });
    expect(next.state).toBe('running');
    expect(entry.effects.map((e) => e.kind)).toEqual(['call_llm']);
    expect(next.transcript.some((m) => m.role === 'tool' && m.toolCallId === 'tc9' && m.content.includes('refused by human'))).toBe(true);
  });
});
