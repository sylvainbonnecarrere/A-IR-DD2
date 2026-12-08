import { AGENT_TURN_FIXTURES } from '../../../types/agentTurn/agentTurnFixtures';
import { createAgentTurnStateMachine, formatTrace, replayAgentTurn } from '../../../types/agentTurn/agentTurnStateMachine';

/**
 * Parité des fixtures communes (US-J10-02 + US-J10-13, critère ARC-1 #23) — côté FRONT.
 * Rejoue les MÊMES fixtures que le backend (miroir byte-à-byte types/agentTurn,
 * gate guard-agent-turn-isolation) et compare les traces : toute divergence
 * front/back casse ce test (et le test back jumeau). Les fixtures négatives
 * (expectedError) doivent lever la même erreur des deux côtés.
 */
describe('AgentTurnStateMachine — fixtures communes rejouées (front)', () => {
  it('les fixtures front sont identiques au package back (miroir), négatives comprises', () => {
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
