import { AGENT_TURN_FIXTURES } from '../../../types/agentTurn/agentTurnFixtures';
import { createAgentTurnStateMachine, formatTrace, replayAgentTurn } from '../../../types/agentTurn/agentTurnStateMachine';

/**
 * Parité des fixtures communes (US-J10-02, critère ARC-1 #23) — côté FRONT.
 * Rejoue les MÊMES fixtures que le backend (miroir byte-à-byte types/agentTurn,
 * gate guard-agent-turn-isolation) et compare les traces : toute divergence
 * front/back casse ce test (et le test back jumeau).
 */
describe('AgentTurnStateMachine — fixtures communes rejouées (front)', () => {
  it('les fixtures front sont identiques au package back (miroir)', () => {
    expect(AGENT_TURN_FIXTURES.length).toBeGreaterThanOrEqual(10);
  });

  it.each(AGENT_TURN_FIXTURES.map((fixture) => [fixture.name, fixture] as const))(
    'fixture %s produit la trace attendue',
    (_name, fixture) => {
      const machine = createAgentTurnStateMachine(fixture.config, fixture.initialTranscript ?? []);
      const { machine: final, trace } = replayAgentTurn(machine, fixture.events);
      expect(final.state).toBe(fixture.expectedState);
      expect(formatTrace(trace)).toEqual(fixture.expectedTrace);
    },
  );
});
