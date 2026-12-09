import {
  buildTriggerRunIdempotencyKey,
  buildWorkflowTrigger,
  countMissedOccurrences,
  isValidCronExpression,
  nextCronFire,
  parseCronExpression,
} from '../../../domain/workflow/workflowTrigger.contract';

/**
 * US-J10-08 — tests du contrat pur des triggers : parser CRON (5 champs, UTC),
 * prochaine occurrence, occurrences manquées (missedRuns), clés d'idempotence.
 */

describe('US-J10-08 — contrat trigger : parser CRON (UTC)', () => {
  it('valide une expression 5 champs standard', () => {
    expect(isValidCronExpression('0 8 * * *')).toBe(true);
    expect(isValidCronExpression('*/15 0-23 1,15 * 1-5')).toBe(true);
    expect(isValidCronExpression('30 4 1 1 0')).toBe(true);
  });

  it('rejette les expressions invalides (nombre de champs, plages, pas)', () => {
    expect(isValidCronExpression('0 8 * *')).toBe(false); // 4 champs
    expect(isValidCronExpression('0 8 * * * *')).toBe(false); // 6 champs
    expect(isValidCronExpression('61 * * * *')).toBe(false); // minute > 59
    expect(isValidCronExpression('* 25 * * *')).toBe(false); // heure > 23
    expect(isValidCronExpression('* * 0 * *')).toBe(false); // jour du mois < 1
    expect(isValidCronExpression('* * * 13 *')).toBe(false); // mois > 12
    expect(isValidCronExpression('*/0 * * * *')).toBe(false); // pas 0
    expect(isValidCronExpression('a * * * *')).toBe(false); // non numérique
    expect(isValidCronExpression('5-1 * * * *')).toBe(false); // range inversée
  });

  it('nextCronFire calcule la prochaine occurrence en UTC (timezone explicite)', () => {
    // 0 8 * * * → 08:00 UTC suivant.
    expect(nextCronFire('0 8 * * *', '2026-12-08T10:00:00.000Z')).toBe('2026-12-09T08:00:00.000Z');
    expect(nextCronFire('0 8 * * *', '2026-12-08T07:59:59.000Z')).toBe('2026-12-08T08:00:00.000Z');
    // */15 * * * * → quart d'heure suivant.
    expect(nextCronFire('*/15 * * * *', '2026-12-08T10:07:00.000Z')).toBe('2026-12-08T10:15:00.000Z');
    // jour de semaine : 2026-12-08 est un mardi (2) → vendredi = 5.
    expect(nextCronFire('0 9 * * 5', '2026-12-08T10:00:00.000Z')).toBe('2026-12-11T09:00:00.000Z');
    // 7 = dimanche (alias de 0).
    expect(nextCronFire('0 9 * * 7', '2026-12-08T10:00:00.000Z')).toBe('2026-12-13T09:00:00.000Z');
    // liste de minutes.
    expect(nextCronFire('10,40 * * * *', '2026-12-08T10:11:00.000Z')).toBe('2026-12-08T10:40:00.000Z');
  });

  it('nextCronFire jette sur expression invalide ou date invalide', () => {
    expect(() => nextCronFire('pas un cron', '2026-12-08T10:00:00.000Z')).toThrow();
    expect(() => nextCronFire('0 8 * * *', 'not-a-date')).toThrow();
  });

  it('countMissedOccurrences compte les exécutions manquées (scheduler down)', () => {
    // cadence toutes les 15 min ; fire prévu à 10:00, now = 10:45 → 10:15, 10:30, 10:45 manquées = 3.
    expect(countMissedOccurrences('*/15 * * * *', '2026-12-08T10:00:00.000Z', '2026-12-08T10:45:00.000Z')).toBe(3);
    // à l'heure : 0 manquée.
    expect(countMissedOccurrences('*/15 * * * *', '2026-12-08T10:00:00.000Z', '2026-12-08T10:05:00.000Z')).toBe(0);
  });

  it("clé d'idempotence : même fireTime → même clé (double tick = 1 run)", () => {
    const a = buildTriggerRunIdempotencyKey('cron', 'daily', '2026-12-08T08:00:00.000Z');
    const b = buildTriggerRunIdempotencyKey('cron', 'daily', '2026-12-08T08:00:00.000Z');
    const c = buildTriggerRunIdempotencyKey('cron', 'daily', '2026-12-09T08:00:00.000Z');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBe('cron:daily:2026-12-08T08:00:00.000Z');
  });

  it('contrat trigger : cron exige un schedule valide, webhook interdit le schedule', () => {
    expect(() =>
      buildWorkflowTrigger({
        triggerId: '64b2f0c1a2b3c4d5e6f70850',
        workflowId: '64b2f0c1a2b3c4d5e6f70800',
        deploymentId: '64b2f0c1a2b3c4d5e6f70840',
        nodeId: 'node-2',
        triggerKey: 'cron:daily',
        kind: 'cron',
      }),
    ).toThrow(/schedule/);
    expect(
      buildWorkflowTrigger({
        triggerId: '64b2f0c1a2b3c4d5e6f70850',
        workflowId: '64b2f0c1a2b3c4d5e6f70800',
        deploymentId: '64b2f0c1a2b3c4d5e6f70840',
        nodeId: 'node-2',
        triggerKey: 'cron:daily',
        kind: 'cron',
        schedule: '0 8 * * *',
        nextRunAt: '2026-12-09T08:00:00.000Z',
      }).kind,
    ).toBe('cron');
    expect(() =>
      buildWorkflowTrigger({
        triggerId: '64b2f0c1a2b3c4d5e6f70850',
        workflowId: '64b2f0c1a2b3c4d5e6f70800',
        deploymentId: '64b2f0c1a2b3c4d5e6f70840',
        nodeId: 'node-2',
        triggerKey: 'hook-1',
        kind: 'webhook',
        schedule: '0 8 * * *',
        webhookSecretRef: 'vault://credentials/webhook-main',
      }),
    ).toThrow(/schedule/);
    // webhookSecretRef doit être une référence vault:// — jamais la valeur.
    expect(() =>
      buildWorkflowTrigger({
        triggerId: '64b2f0c1a2b3c4d5e6f70850',
        workflowId: '64b2f0c1a2b3c4d5e6f70800',
        deploymentId: '64b2f0c1a2b3c4d5e6f70840',
        nodeId: 'node-2',
        triggerKey: 'hook-1',
        kind: 'webhook',
        webhookSecretRef: 'super-secret-value',
      }),
    ).toThrow(/vault:\/\//);
  });

  it('parseCronExpression : 7 = dimanche (alias 0)', () => {
    const parsed = parseCronExpression('0 9 * * 7');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.expression.dayOfWeek.values.has(0)).toBe(true);
    }
  });
});
