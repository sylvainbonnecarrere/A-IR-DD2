import { z } from 'zod';

import { ReleaseObjectIdSchema } from './workflowRelease.contract';
import { isValidTimezone, TRIGGER_TIMEZONE, WorkflowTriggerTimezoneSchema } from './workflowTimezone.contract';

export { isValidTimezone, TRIGGER_TIMEZONE } from './workflowTimezone.contract';

/**
 * Contrat domaine pur (US-J10-08, Phase 5 — Tim) : `WorkflowTrigger` — état
 * persisté d'un trigger (CRON ou webhook) d'un déploiement actif, + parser CRON
 * pur, calcul de prochaine occurrence IANA + clés d'idempotence des runs déclenchés.
 *
 * Règles encodées ici :
 * - un trigger appartient à UN déploiement (`deploymentId`) et UN nœud
 *   `kind: 'trigger'` du snapshot de la release active (`nodeId`, `triggerKey`) ;
 * - CRON : `schedule` (expression 5 champs) + timezone IANA explicite (UTC par défaut) +
 *   `nextRunAt` / `lastRunAt` + `missedRuns: 'skip' | 'runOnce'` (défaut
 *   `skip`, terminologie.md §5) ; le claim du scheduler est atomique côté
 *   persistance (`findOneAndUpdate` sur `nextRunAt`) ;
 * - webhook : `webhookSecretRef` = référence `vault://` UNIQUEMENT (jamais la
 *   valeur du secret, lu côté serveur par le resolver injecté) ; le payload reçu
 *   n'est JAMAIS persisté (rétention décision 2026-12-08, US-J10-20) — seule une
 *   empreinte sha256 peut transiter ;
 * - circuit breaker : `consecutiveFailures` par trigger ; au-delà du seuil, le
 *   déploiement passe `paused_error` (state machine §4.2) + audit ;
 * - clé d'idempotence d'un run de trigger = `kind:triggerKey:fireTime` (ou
 *   empreinte webhook) : un double tick / un webhook rejoué ne crée jamais un
 *   second run (index unique `(workflowId, idempotencyKey)` côté run).
 *
 * Package pur : uniquement `zod` + contrats domaine locaux — aucun `node:crypto`,
 * aucun DOM (le HMAC vit dans le service, pas dans le domaine).
 */

export const WORKFLOW_TRIGGER_KIND_VALUES = ['cron', 'webhook'] as const;
export type WorkflowTriggerKind = (typeof WORKFLOW_TRIGGER_KIND_VALUES)[number];

export const MISSED_RUNS_VALUES = ['skip', 'runOnce'] as const;
export type MissedRunsPolicy = (typeof MISSED_RUNS_VALUES)[number];

export function isTriggerArmed(trigger: Pick<WorkflowTrigger, 'armed'>): boolean {
  return trigger.armed !== false;
}

/** Seuil du circuit breaker (US-J10-08 §1.4) : 5 échecs consécutifs par défaut. */
export const DEFAULT_CIRCUIT_BREAKER_THRESHOLD = 5;

export const WorkflowTriggerKindSchema = z.enum(WORKFLOW_TRIGGER_KIND_VALUES);
export const MissedRunsPolicySchema = z.enum(MISSED_RUNS_VALUES);

const VAULT_REF_RE = /^vault:\/\/[A-Za-z0-9._/-]{1,199}$/;

export const WorkflowTriggerSchema = z
  .object({
    triggerId: ReleaseObjectIdSchema,
    workflowId: ReleaseObjectIdSchema,
    deploymentId: ReleaseObjectIdSchema,
    nodeId: z.string().trim().min(1).max(160),
    triggerKey: z.string().trim().min(1).max(300),
    kind: WorkflowTriggerKindSchema,
    name: z.string().trim().min(1).max(120).optional(),
    armed: z.boolean().optional(),
    // CRON uniquement : expression 5 champs + timezone explicite + planification.
    schedule: z.string().trim().min(1).max(120).optional(),
    timezone: WorkflowTriggerTimezoneSchema,
    nextRunAt: z.string().datetime().optional(),
    lastRunAt: z.string().datetime().optional(),
    missedRuns: MissedRunsPolicySchema.default('skip'),
    // Webhook uniquement : référence vault:// du secret HMAC (jamais la valeur).
    webhookSecretRef: z
      .string()
      .trim()
      .regex(VAULT_REF_RE, 'webhookSecretRef must be a vault:// reference, never the secret value')
      .optional(),
    // Circuit breaker : échecs consécutifs du trigger (reset sur succès).
    consecutiveFailures: z.number().int().min(0).default(0),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict()
  .superRefine((trigger, ctx) => {
    if (trigger.kind === 'cron') {
      if (trigger.schedule === undefined) {
        ctx.addIssue({ code: 'custom', path: ['schedule'], message: "kind 'cron' requires a schedule (cron expression)" });
      } else {
        const parsed = parseCronExpression(trigger.schedule);
        if (!parsed.ok) {
          ctx.addIssue({ code: 'custom', path: ['schedule'], message: `invalid cron expression: ${parsed.error}` });
        }
      }
      if (trigger.webhookSecretRef !== undefined) {
        ctx.addIssue({ code: 'custom', path: ['webhookSecretRef'], message: "kind 'cron' must not carry a webhookSecretRef" });
      }
    }
    if (trigger.kind === 'webhook' && trigger.schedule !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['schedule'], message: "kind 'webhook' must not carry a schedule" });
    }
  });

export type WorkflowTrigger = z.infer<typeof WorkflowTriggerSchema>;

export interface BuildWorkflowTriggerInput {
  triggerId: string;
  workflowId: string;
  deploymentId: string;
  nodeId: string;
  triggerKey: string;
  kind: WorkflowTriggerKind;
  name?: string;
  armed?: boolean;
  schedule?: string;
  timezone?: string;
  nextRunAt?: string | Date;
  lastRunAt?: string | Date;
  missedRuns?: MissedRunsPolicy;
  webhookSecretRef?: string;
  consecutiveFailures?: number;
  now?: string | Date;
}

export function buildWorkflowTrigger(input: BuildWorkflowTriggerInput): WorkflowTrigger {
  const now = input.now instanceof Date ? input.now.toISOString() : (input.now ?? new Date().toISOString());
  const candidate = {
    triggerId: input.triggerId,
    workflowId: input.workflowId,
    deploymentId: input.deploymentId,
    nodeId: input.nodeId,
    triggerKey: input.triggerKey,
    kind: input.kind,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.armed !== undefined ? { armed: input.armed } : {}),
    ...(input.schedule !== undefined ? { schedule: input.schedule } : {}),
    timezone: input.timezone ?? TRIGGER_TIMEZONE,
    ...(input.nextRunAt !== undefined
      ? { nextRunAt: input.nextRunAt instanceof Date ? input.nextRunAt.toISOString() : input.nextRunAt }
      : {}),
    ...(input.lastRunAt !== undefined
      ? { lastRunAt: input.lastRunAt instanceof Date ? input.lastRunAt.toISOString() : input.lastRunAt }
      : {}),
    missedRuns: input.missedRuns ?? 'skip',
    ...(input.webhookSecretRef !== undefined ? { webhookSecretRef: input.webhookSecretRef } : {}),
    consecutiveFailures: input.consecutiveFailures ?? 0,
    createdAt: now,
    updatedAt: now,
  };
  const parsed = WorkflowTriggerSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new Error(`Invalid WorkflowTrigger: ${parsed.error.message}`);
  }
  return parsed.data;
}

/** Origine de run induite par le kind de trigger (contrat run, US-J10-14). */
export const TRIGGER_ORIGIN_BY_KIND: Readonly<Record<WorkflowTriggerKind, 'cron' | 'webhook'>> = {
  cron: 'cron',
  webhook: 'webhook',
};

/**
 * Clé d'idempotence d'un run de trigger : un double tick CRON (même `fireTime`)
 * ou un webhook rejoué (même empreinte) produit la MÊME clé → un seul run
 * (index unique `(workflowId, idempotencyKey)`).
 */
export function buildTriggerRunIdempotencyKey(kind: WorkflowTriggerKind, triggerKey: string, fireKey: string): string {
  return `${kind}:${triggerKey}:${fireKey}`.slice(0, 300);
}

// ---------------------------------------------------------------------------
// Parser CRON pur (5 champs) et timezones IANA — terminologie.md §5
// ---------------------------------------------------------------------------

export interface CronFieldSpec {
  min: number;
  max: number;
  values: Set<number>;
}

export interface ParsedCronExpression {
  minute: CronFieldSpec;
  hour: CronFieldSpec;
  dayOfMonth: CronFieldSpec;
  month: CronFieldSpec;
  dayOfWeek: CronFieldSpec;
}

export type CronParseResult = { ok: true; expression: ParsedCronExpression } | { ok: false; error: string };

const CRON_FIELD_RANGES: ReadonlyArray<{ min: number; max: number; allowSevenAsSunday?: boolean }> = [
  { min: 0, max: 59 }, // minute
  { min: 0, max: 23 }, // heure
  { min: 1, max: 31 }, // jour du mois
  { min: 1, max: 12 }, // mois
  { min: 0, max: 7, allowSevenAsSunday: true }, // jour de semaine (0 et 7 = dimanche)
];

function parseCronField(field: string, index: number): { ok: true; spec: CronFieldSpec } | { ok: false; error: string } {
  const { min, max, allowSevenAsSunday } = CRON_FIELD_RANGES[index];
  const values = new Set<number>();
  const parts = field.split(',');
  if (parts.some((part) => part.trim() === '')) {
    return { ok: false, error: `field ${index + 1} ('${field}') contains an empty list entry` };
  }
  for (const part of parts) {
    const stepMatch = /^(\*|\?|[\d-]+)(?:\/(\d+))?$/.exec(part);
    if (!stepMatch) {
      return { ok: false, error: `field ${index + 1} ('${part}') is not a valid cron token` };
    }
    const rangePart = stepMatch[1] === '?' ? '*' : stepMatch[1];
    const stepRaw = stepMatch[2];
    const step = stepRaw === undefined ? 1 : Number.parseInt(stepRaw, 10);
    if (!Number.isSafeInteger(step) || step < 1) {
      return { ok: false, error: `field ${index + 1} ('${part}') has an invalid step '${stepRaw ?? ''}'` };
    }
    let rangeMin = min;
    let rangeMax = max;
    if (rangePart !== '*') {
      const rangeMatch = /^(\d+)(?:-(\d+))?$/.exec(rangePart);
      if (!rangeMatch) {
        return { ok: false, error: `field ${index + 1} ('${part}') has an invalid range '${rangePart}'` };
      }
      rangeMin = Number.parseInt(rangeMatch[1], 10);
      rangeMax = rangeMatch[2] !== undefined ? Number.parseInt(rangeMatch[2], 10) : rangeMin;
      if (rangeMin < min || rangeMax > max || rangeMin > rangeMax) {
        return { ok: false, error: `field ${index + 1} ('${part}') range [${rangeMin}, ${rangeMax}] out of [${min}, ${max}]` };
      }
    }
    for (let value = rangeMin; value <= rangeMax; value += step) {
      const normalized = allowSevenAsSunday && value === 7 ? 0 : value;
      values.add(normalized);
    }
  }
  if (values.size === 0) {
    return { ok: false, error: `field ${index + 1} ('${field}') matches no value` };
  }
  return { ok: true, spec: { min, max, values } };
}

/**
 * Valide une expression CRON 5 champs (minute heure jourDuMois mois jourSemaine).
 * Supporte `*`, `?`, `a`, `a-b`, `a-b/n`, `*` avec pas `/n`, et les listes `a,b,c`.
 * Les noms (JAN, MON…) ne sont PAS supportés — numériques uniquement.
 */
export function parseCronExpression(expression: string): CronParseResult {
  const trimmed = expression.trim();
  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    return { ok: false, error: `expected 5 fields (minute hour dayOfMonth month dayOfWeek), got ${fields.length}` };
  }
  const specs: CronFieldSpec[] = [];
  for (let i = 0; i < 5; i += 1) {
    const parsed = parseCronField(fields[i], i);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    specs.push(parsed.spec);
  }
  return {
    ok: true,
    expression: {
      minute: specs[0],
      hour: specs[1],
      dayOfMonth: specs[2],
      month: specs[3],
      dayOfWeek: specs[4],
    },
  };
}

export function isValidCronExpression(expression: string): boolean {
  return parseCronExpression(expression).ok;
}

const MS_PER_MINUTE = 60_000;

function matchesCronField(spec: CronFieldSpec, value: number): boolean {
  return spec.values.has(value);
}

/**
 * Prochaine occurrence strictement APRÈS `after` dans UTC, chemin optimisé du
 * fuseau par défaut. Avance minute par minute
 * (borne de sécurité : 366 jours) — déterministe et sans dépendance externe.
 */
function nextCronFireUtc(expression: string, after: string | Date): string {
  const parsed = parseCronExpression(expression);
  if (!parsed.ok) {
    throw new Error(`nextCronFire: ${parsed.error}`);
  }
  const afterDate = after instanceof Date ? after : new Date(after);
  if (Number.isNaN(afterDate.getTime())) {
    throw new Error('nextCronFire: invalid after date');
  }
  const { expression: cron } = parsed;
  // On part de la minute suivante (arrondi au-dessus).
  let cursor = new Date(Math.floor(afterDate.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE + MS_PER_MINUTE);
  const limit = new Date(afterDate.getTime() + 366 * 24 * 60 * MS_PER_MINUTE);
  while (cursor.getTime() <= limit.getTime()) {
    if (!matchesCronField(cron.month, cursor.getUTCMonth() + 1)) {
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1, 0, 0, 0, 0));
      continue;
    }
    const domMatch = matchesCronField(cron.dayOfMonth, cursor.getUTCDate());
    const dowMatch = matchesCronField(cron.dayOfWeek, cursor.getUTCDay());
    // Règle CRON standard : si les deux champs jour sont restreints (non '*'),
    // l'occurrence correspond si L'UN des deux matche ; sinon les deux doivent matcher.
    const domRestricted = cron.dayOfMonth.values.size !== cron.dayOfMonth.max - cron.dayOfMonth.min + 1;
    const dowRestricted = cron.dayOfWeek.values.size !== 7;
    const dayMatch = domRestricted && dowRestricted ? domMatch || dowMatch : domMatch && dowMatch;
    if (!dayMatch) {
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate() + 1, 0, 0, 0, 0));
      continue;
    }
    if (!matchesCronField(cron.hour, cursor.getUTCHours())) {
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(), cursor.getUTCHours() + 1, 0, 0, 0));
      continue;
    }
    if (!matchesCronField(cron.minute, cursor.getUTCMinutes())) {
      cursor = new Date(cursor.getTime() + MS_PER_MINUTE);
      continue;
    }
    return cursor.toISOString();
  }
  throw new Error(`nextCronFire: no occurrence within 366 days for '${expression}'`);
}

interface ZonedCronParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function readZonedCronParts(formatter: Intl.DateTimeFormat, date: Date): ZonedCronParts {
  const values: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type === 'year' || part.type === 'month' || part.type === 'day' || part.type === 'hour' || part.type === 'minute') {
      values[part.type] = Number.parseInt(part.value, 10);
    }
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 0,
    day: values.day ?? 0,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
  };
}

function matchesZonedCron(expression: ParsedCronExpression, parts: ZonedCronParts): boolean {
  const dayOfWeek = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  const domMatch = matchesCronField(expression.dayOfMonth, parts.day);
  const dowMatch = matchesCronField(expression.dayOfWeek, dayOfWeek);
  const domRestricted = expression.dayOfMonth.values.size !== expression.dayOfMonth.max - expression.dayOfMonth.min + 1;
  const dowRestricted = expression.dayOfWeek.values.size !== 7;
  const dayMatch = domRestricted && dowRestricted ? domMatch || dowMatch : domMatch && dowMatch;
  return (
    dayMatch &&
    matchesCronField(expression.month, parts.month) &&
    matchesCronField(expression.hour, parts.hour) &&
    matchesCronField(expression.minute, parts.minute)
  );
}

function nextCronFireInTimezone(expression: string, after: string | Date, timezone: string): string {
  const parsed = parseCronExpression(expression);
  if (!parsed.ok) {
    throw new Error(`nextCronFire: ${parsed.error}`);
  }
  if (!isValidTimezone(timezone)) {
    throw new Error(`nextCronFire: invalid timezone '${timezone}'`);
  }
  const afterDate = after instanceof Date ? after : new Date(after);
  if (Number.isNaN(afterDate.getTime())) {
    throw new Error('nextCronFire: invalid after date');
  }
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  let cursor = new Date(Math.floor(afterDate.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE + MS_PER_MINUTE);
  const limit = afterDate.getTime() + 366 * 24 * 60 * MS_PER_MINUTE;
  while (cursor.getTime() <= limit) {
    if (matchesZonedCron(parsed.expression, readZonedCronParts(formatter, cursor))) {
      return cursor.toISOString();
    }
    cursor = new Date(cursor.getTime() + MS_PER_MINUTE);
  }
  throw new Error(`nextCronFire: no occurrence within 366 days for '${expression}' in '${timezone}'`);
}

export function nextCronFire(expression: string, after: string | Date, timezone: string = TRIGGER_TIMEZONE): string {
  return timezone === TRIGGER_TIMEZONE ? nextCronFireUtc(expression, after) : nextCronFireInTimezone(expression, after, timezone);
}

/**
 * Nombre d'occurrences manquées entre `scheduledFire` (inclus) et `now` :
 * 0 = le fire est à l'heure (ou en avance), >= 1 = exécutions manquées
 * (scheduler down) — politique `missedRuns` (terminologie.md §5).
 */
export function countMissedOccurrences(
  expression: string,
  scheduledFire: string | Date,
  now: string | Date,
  timezone: string = TRIGGER_TIMEZONE,
): number {
  const fire = scheduledFire instanceof Date ? scheduledFire : new Date(scheduledFire);
  const at = now instanceof Date ? now : new Date(now);
  let cursor = fire;
  let missed = 0;
  // Borne : on avance occurrence par occurrence, au plus 366 jours.
  const limit = at.getTime() + 366 * 24 * 60 * MS_PER_MINUTE;
  for (;;) {
    const next = new Date(nextCronFire(expression, cursor, timezone));
    if (next.getTime() > at.getTime() || next.getTime() > limit) break;
    missed += 1;
    cursor = next;
  }
  return missed;
}
