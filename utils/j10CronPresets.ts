/**
 * @file utils/j10CronPresets.ts
 * @description US-J10-23 (page TIM « Scheduling ») : saisie CRON simplifiée par
 * presets → expression cron 5 champs générée + affichage lisible.
 *
 * L'API J10 ne supporte que le cron 5 champs (`minute hour dayOfMonth month
 * dayOfWeek`, voir `parseCronExpression`) — PAS de champ secondes. Le preset
 * « toutes les XXX secondes » n'est donc accepté que lorsque XXX est un
 * multiple de 60 (converti en minutes) ; sinon erreur inline explicite.
 *
 * Package pur : aucune dépendance, aucune I/O.
 */

export type CronPresetKind = 'minutes' | 'heures' | 'secondes' | 'fixe';

export interface CronPresetSuccess {
  ok: true;
  /** Expression cron 5 champs acceptée par l'API. */
  expression: string;
  /** Libellé lisible (« toutes les 15 minutes », « tous les jours à 09:30 »…). */
  lisible: string;
}

export interface CronPresetError {
  ok: false;
  /** Clé i18n ou message lisible d'erreur de validation. */
  error: string;
}

export type CronPresetResult = CronPresetSuccess | CronPresetError;

const pad2 = (value: number): string => String(value).padStart(2, '0');

/**
 * Génère l'expression cron + le libellé lisible depuis un preset.
 * - minutes : XXX entier 1..59 → cron « every XXX minutes » (1 → every minute) ;
 * - heures : XXX entier 1..23 → cron « every XXX hours » (1 → every hour) ;
 * - secondes : XXX entier > 0, multiple de 60 uniquement → converti en minutes
 *   (l'API cron 5 champs n'a pas de précision seconde) ;
 * - fixe : datetimeLocal au format AAAA-MM-JJTHH:mm interprété comme heure
 *   locale du fuseau affiché → cron « M H J Mo * ».
 */
export function buildCronFromPreset(preset: CronPresetKind, value: number, datetimeLocal?: string): CronPresetResult {
  if (preset === 'minutes') {
    if (!Number.isInteger(value) || value < 1 || value > 59) {
      return { ok: false, error: 'minutes_out_of_range' };
    }
    if (value === 1) return { ok: true, expression: '* * * * *', lisible: 'toutes les minutes' };
    return { ok: true, expression: `*/${value} * * * *`, lisible: `toutes les ${value} minutes` };
  }
  if (preset === 'heures') {
    if (!Number.isInteger(value) || value < 1 || value > 23) {
      return { ok: false, error: 'heures_out_of_range' };
    }
    if (value === 1) return { ok: true, expression: '0 * * * *', lisible: 'toutes les heures' };
    return { ok: true, expression: `0 */${value} * * *`, lisible: `toutes les ${value} heures` };
  }
  if (preset === 'secondes') {
    if (!Number.isInteger(value) || value < 1) {
      return { ok: false, error: 'secondes_out_of_range' };
    }
    if (value % 60 !== 0) {
      // Cron 5 champs uniquement : pas de précision seconde côté API.
      return { ok: false, error: 'secondes_precision_not_supported' };
    }
    const minutes = value / 60;
    if (minutes === 1) return { ok: true, expression: '* * * * *', lisible: 'toutes les minutes' };
    if (minutes <= 59) return { ok: true, expression: `*/${minutes} * * * *`, lisible: `toutes les ${minutes} minutes` };
    const hours = minutes / 60;
    if (Number.isInteger(hours) && hours <= 23) {
      return { ok: true, expression: `0 */${hours} * * *`, lisible: `toutes les ${hours} heures` };
    }
    return { ok: false, error: 'secondes_out_of_range' };
  }
  // preset 'fixe'
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(datetimeLocal ?? '');
  if (!match) {
    return { ok: false, error: 'fixe_invalid_datetime' };
  }
  const [, year, month, day, hour, minute] = match;
  const monthNum = Number(month);
  const dayNum = Number(day);
  const hourNum = Number(hour);
  const minuteNum = Number(minute);
  if (monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31 || hourNum > 23 || minuteNum > 59) {
    return { ok: false, error: 'fixe_invalid_datetime' };
  }
  void year;
  return {
    ok: true,
    expression: `${minuteNum} ${hourNum} ${dayNum} ${monthNum} *`,
    lisible: `le ${day}/${month} à ${pad2(hourNum)}:${pad2(minuteNum)}`,
  };
}

/**
 * Libellé lisible d'une expression cron existante (blocs Scheduling, node
 * CRON) : reconnaît les motifs générés par `buildCronFromPreset` + les motifs
 * courants ; sinon retourne l'expression brute.
 */
export function describeCronExpression(expression: string | undefined | null): string {
  if (!expression) return '';
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return expression;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  if (expression.trim() === '* * * * *') return 'toutes les minutes';
  const everyMinutes = /^\*\/(\d+)$/.exec(minute);
  if (everyMinutes && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
    return `toutes les ${everyMinutes[1]} minutes`;
  }
  if (minute === '0' && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
    return 'toutes les heures';
  }
  const everyHours = /^0 \*\/(\d+)$/.exec(`${minute} ${hour}`);
  if (everyHours && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
    return `toutes les ${everyHours[1]} heures`;
  }
  if (dayOfMonth !== '*' && month !== '*' && dayOfWeek === '*' && /^\d+$/.test(minute) && /^\d+$/.test(hour)) {
    return `le ${dayOfMonth}/${month} à ${pad2(Number(hour))}:${pad2(Number(minute))}`;
  }
  if (dayOfMonth === '*' && month === '*' && dayOfWeek === '*' && /^\d+$/.test(minute) && /^\d+$/.test(hour)) {
    return `tous les jours à ${pad2(Number(hour))}:${pad2(Number(minute))}`;
  }
  return expression;
}
