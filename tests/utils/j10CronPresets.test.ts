/**
 * Tests US-J10-23 — presets CRON simplifiés (page TIM « Scheduling ») :
 * génération de l'expression cron 5 champs + libellé lisible, et lecture
 * lisible des expressions existantes (blocs Scheduling, node CRON).
 */
import { buildCronFromPreset, describeCronExpression } from '../../utils/j10CronPresets';

describe('buildCronFromPreset (US-J10-23)', () => {
  it('minutes : */N * * * * + libellé lisible', () => {
    expect(buildCronFromPreset('minutes', 15)).toEqual({
      ok: true,
      expression: '*/15 * * * *',
      lisible: 'toutes les 15 minutes',
    });
  });

  it('minutes : 1 → tous les minutes', () => {
    expect(buildCronFromPreset('minutes', 1)).toEqual({ ok: true, expression: '* * * * *', lisible: 'toutes les minutes' });
  });

  it('minutes : hors bornes → erreur', () => {
    expect(buildCronFromPreset('minutes', 0).ok).toBe(false);
    expect(buildCronFromPreset('minutes', 60).ok).toBe(false);
    expect(buildCronFromPreset('minutes', 1.5).ok).toBe(false);
  });

  it('heures : 0 */N * * * + libellé lisible', () => {
    expect(buildCronFromPreset('heures', 6)).toEqual({
      ok: true,
      expression: '0 */6 * * *',
      lisible: 'toutes les 6 heures',
    });
    expect(buildCronFromPreset('heures', 1)).toEqual({ ok: true, expression: '0 * * * *', lisible: 'toutes les heures' });
  });

  it('heures : hors bornes → erreur', () => {
    expect(buildCronFromPreset('heures', 0).ok).toBe(false);
    expect(buildCronFromPreset('heures', 24).ok).toBe(false);
  });

  it('secondes : multiple de 60 converti en minutes (cron 5 champs, pas de précision seconde)', () => {
    expect(buildCronFromPreset('secondes', 900)).toEqual({
      ok: true,
      expression: '*/15 * * * *',
      lisible: 'toutes les 15 minutes',
    });
    expect(buildCronFromPreset('secondes', 60)).toEqual({ ok: true, expression: '* * * * *', lisible: 'toutes les minutes' });
  });

  it('secondes : précision seconde non supportée → erreur explicite', () => {
    const result = buildCronFromPreset('secondes', 30);
    expect(result.ok).toBe(false);
    if (result.ok === false) expect(result.error).toBe('secondes_precision_not_supported');
  });

  it('fixe : datetime-local → cron M H J Mo * + libellé lisible', () => {
    expect(buildCronFromPreset('fixe', 0, '2026-12-20T09:30')).toEqual({
      ok: true,
      expression: '30 9 20 12 *',
      lisible: 'le 20/12 à 09:30',
    });
  });

  it('fixe : datetime invalide → erreur', () => {
    expect(buildCronFromPreset('fixe', 0, 'pas-une-date').ok).toBe(false);
    expect(buildCronFromPreset('fixe', 0, undefined).ok).toBe(false);
  });
});

describe('describeCronExpression (US-J10-23 — blocs Scheduling + node CRON)', () => {
  it('reconnaît les motifs générés par les presets', () => {
    expect(describeCronExpression('* * * * *')).toBe('toutes les minutes');
    expect(describeCronExpression('*/15 * * * *')).toBe('toutes les 15 minutes');
    expect(describeCronExpression('0 * * * *')).toBe('toutes les heures');
    expect(describeCronExpression('0 */6 * * *')).toBe('toutes les 6 heures');
    expect(describeCronExpression('30 9 * * *')).toBe('tous les jours à 09:30');
    expect(describeCronExpression('30 9 20 12 *')).toBe('le 20/12 à 09:30');
  });

  it('retourne l’expression brute pour les motifs non reconnus', () => {
    expect(describeCronExpression('0 8 * * 1-5')).toBe('0 8 * * 1-5');
    expect(describeCronExpression('')).toBe('');
    expect(describeCronExpression(undefined)).toBe('');
    expect(describeCronExpression('0 8 * *')).toBe('0 8 * *');
  });
});
