import { evaluateJ10Alerts, J10_ALERT_THRESHOLDS, type J10AlertInput } from '../j10Alerts.service';

/**
 * US-J10-11 — alertes à seuils : test unitaire PURE du calcul de seuils
 * (aucune dépendance Mongo — `evaluateJ10Alerts` est déterministe).
 */

const NOW = new Date('2026-12-11T12:00:00.000Z');

function inputOf(overrides: Partial<J10AlertInput> = {}): J10AlertInput {
  return {
    queue: {
      jobs: { pending: 0, locked: 0, failed: 0, completed: 0, staleLocked: 0 },
      oldestPendingAgeMs: null,
    },
    runsWindow: { finished: 0, failed: 0, windowMs: J10_ALERT_THRESHOLDS.runFailureWindowMs },
    now: NOW,
    ...overrides,
  };
}

describe('US-J10-11 — evaluateJ10Alerts (calcul de seuils, pur)', () => {
  it('aucune alerte quand tout est nominal', () => {
    const alerts = evaluateJ10Alerts(
      inputOf({
        queue: { jobs: { pending: 2, locked: 1, failed: 0, completed: 10, staleLocked: 0 }, oldestPendingAgeMs: 5_000 },
        runsWindow: { finished: 10, failed: 1, windowMs: 300_000 },
      }),
    );
    expect(alerts).toEqual([]);
  });

  it('queue_backlog déclenché quand le plus vieux job pending dépasse 10 min (seuil franchi, pas égal)', () => {
    const justeEnDessous = evaluateJ10Alerts(
      inputOf({
        queue: {
          jobs: { pending: 1, locked: 0, failed: 0, completed: 0, staleLocked: 0 },
          oldestPendingAgeMs: J10_ALERT_THRESHOLDS.oldestPendingJobMs,
        },
      }),
    );
    expect(justeEnDessous.filter((a) => a.code === 'queue_backlog')).toHaveLength(0);

    const alerts = evaluateJ10Alerts(
      inputOf({
        queue: {
          jobs: { pending: 3, locked: 0, failed: 0, completed: 0, staleLocked: 0 },
          oldestPendingAgeMs: J10_ALERT_THRESHOLDS.oldestPendingJobMs + 1,
        },
      }),
    );
    const backlog = alerts.find((a) => a.code === 'queue_backlog');
    expect(backlog).toBeDefined();
    expect(backlog?.severity).toBe('critical');
    expect(backlog?.details.oldestPendingAgeMs).toBe(J10_ALERT_THRESHOLDS.oldestPendingJobMs + 1);
    expect(backlog?.triggeredAt).toBe(NOW.toISOString());
  });

  it('run_failure_rate déclenché au-delà de 20 % sur 5 min, uniquement avec échantillon >= 5 runs terminés', () => {
    // 4 runs terminés, 4 échoués (100 %) → PAS d'alerte (échantillon < 5).
    const petitEchantillon = evaluateJ10Alerts(inputOf({ runsWindow: { finished: 4, failed: 4, windowMs: 300_000 } }));
    expect(petitEchantillon.filter((a) => a.code === 'run_failure_rate')).toHaveLength(0);

    // 5 terminés dont 1 failed (20 %, seuil non franchi) → pas d'alerte.
    const auSeuil = evaluateJ10Alerts(inputOf({ runsWindow: { finished: 5, failed: 1, windowMs: 300_000 } }));
    expect(auSeuil.filter((a) => a.code === 'run_failure_rate')).toHaveLength(0);

    // 5 terminés dont 2 failed (40 % > 20 %) → alerte.
    const alerts = evaluateJ10Alerts(inputOf({ runsWindow: { finished: 5, failed: 2, windowMs: 300_000 } }));
    const failure = alerts.find((a) => a.code === 'run_failure_rate');
    expect(failure).toBeDefined();
    expect(failure?.details.rate).toBeCloseTo(0.4);
    expect(failure?.details.finished).toBe(5);
  });

  it("lease_expired_unreclaimed déclenché dès qu'un job a un lease expiré depuis > 60 s", () => {
    const alerts = evaluateJ10Alerts(
      inputOf({ queue: { jobs: { pending: 0, locked: 2, failed: 0, completed: 0, staleLocked: 1 }, oldestPendingAgeMs: null } }),
    );
    const lease = alerts.find((a) => a.code === 'lease_expired_unreclaimed');
    expect(lease).toBeDefined();
    expect(lease?.severity).toBe('warning');
    expect(lease?.details.staleLocked).toBe(1);
  });

  it('plusieurs alertes peuvent se cumuler ; les détails ne contiennent ni secret ni chemin', () => {
    const alerts = evaluateJ10Alerts(
      inputOf({
        queue: { jobs: { pending: 9, locked: 1, failed: 3, completed: 4, staleLocked: 2 }, oldestPendingAgeMs: 700_000 },
        runsWindow: { finished: 10, failed: 5, windowMs: 300_000 },
      }),
    );
    expect(alerts.map((a) => a.code).sort()).toEqual(['lease_expired_unreclaimed', 'queue_backlog', 'run_failure_rate']);
    for (const alert of alerts) {
      expect(alert.message).not.toMatch(/\//); // aucun chemin
      for (const value of Object.values(alert.details)) {
        expect(typeof value === 'string' || typeof value === 'number' || value === null).toBe(true);
      }
    }
  });

  it('seuils surjectables (thresholds en paramètre)', () => {
    const alerts = evaluateJ10Alerts(
      inputOf({ queue: { jobs: { pending: 1, locked: 0, failed: 0, completed: 0, staleLocked: 0 }, oldestPendingAgeMs: 30_000 } }),
      { ...J10_ALERT_THRESHOLDS, oldestPendingJobMs: 60_000 },
    );
    expect(alerts).toEqual([]);
  });
});
