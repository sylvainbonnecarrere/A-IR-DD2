import {
  canDispatchAgentTurn,
  createAgentTurnStateMachine,
  dispatchAgentTurn,
  agentToolCallKey,
} from '../../../types/agentTurn/agentTurnStateMachine';

const CONFIG = { maxTurns: 4, maxConsecutiveToolErrors: 2, knownTools: ['web_search'], requireHumanForTools: [] };

describe('AgentTurnStateMachine — miroir front (US-J10-02)', () => {
  it('tourne dans le bundle navigateur (pas de dépendance DOM/Node)', () => {
    const machine = createAgentTurnStateMachine(CONFIG, [{ role: 'user', content: 'salut' }]);
    const started = dispatchAgentTurn(machine, { type: 'start' }).machine;
    expect(started.state).toBe('running');
    expect(started.turn).toBe(1);
    const done = dispatchAgentTurn(started, { type: 'llm_result', result: { kind: 'final', text: 'bonjour' } }).machine;
    expect(done.state).toBe('done');
    expect(done.transcript.at(-1)).toEqual({ role: 'assistant', content: 'bonjour' });
  });

  it('garde les mêmes règles de transition que le back', () => {
    const machine = createAgentTurnStateMachine(CONFIG);
    expect(canDispatchAgentTurn(machine, 'start')).toBe(true);
    expect(canDispatchAgentTurn(machine, 'fail')).toBe(false);
    expect(() => dispatchAgentTurn(machine, { type: 'unblock' })).toThrow('Invalid AgentTurn transition: pending --unblock-->');
  });

  it('dédup key identique au back (ordre des clés indifférent)', () => {
    expect(agentToolCallKey({ name: 'web_search', arguments: { q: 'a', lang: 'fr' } })).toBe(
      agentToolCallKey({ name: 'web_search', arguments: { lang: 'fr', q: 'a' } }),
    );
  });
});
