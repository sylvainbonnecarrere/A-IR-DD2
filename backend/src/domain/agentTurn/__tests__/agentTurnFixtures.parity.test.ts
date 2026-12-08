import { AGENT_TURN_FIXTURES } from '../agentTurnFixtures';
import { createAgentTurnStateMachine, formatTrace, replayAgentTurn } from '../agentTurnStateMachine';

/**
 * Parité des fixtures communes (US-J10-02 + US-J10-13, critère ARC-1 #23) — côté BACKEND.
 * Les MÊMES fixtures sont rejouées côté front (tests/unitaires/agentTurn/) via le miroir
 * types/agentTurn/ : chaque côté doit produire exactement expectedTrace / expectedState,
 * ou lever expectedError pour les fixtures négatives.
 */
describe('AgentTurnStateMachine — fixtures communes rejouées (back)', () => {
  it('au moins 10 fixtures communes couvre les transitions (positives + négatives)', () => {
    expect(AGENT_TURN_FIXTURES.length).toBeGreaterThanOrEqual(10);
    expect(AGENT_TURN_FIXTURES.some((fixture) => fixture.expectedError !== undefined)).toBe(true);
  });

  it.each(AGENT_TURN_FIXTURES.map((fixture) => [fixture.name, fixture] as const))(
    'fixture %s produit la trace attendue',
    (_name, fixture) => {
      const machine = createAgentTurnStateMachine(fixture.config, fixture.initialTranscript ?? []);
      if (fixture.expectedError !== undefined) {
        expect(() => replayAgentTurn(machine, fixture.events)).toThrow(fixture.expectedError);
        return;
      }
      const { machine: final, trace } = replayAgentTurn(machine, fixture.events);
      expect(final.state).toBe(fixture.expectedState);
      expect(formatTrace(trace)).toEqual(fixture.expectedTrace);
    },
  );
});
