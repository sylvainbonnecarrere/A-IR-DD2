/**
 * Mode du worker J10 (décision 2026-12-08, US-J10-03) :
 * - `embedded` : le worker tourne DANS le process API (dev) — boucle async,
 *   jamais bloquante pour Express, erreurs isolées par job ;
 * - `dedicated` : process séparé (prod), lancé via `src/scripts/j10WorkerMain.ts`.
 *
 * `J10_WORKER_MODE=embedded|dedicated` ; défaut `embedded` hors production,
 * `dedicated` en production (le worker embedded ne doit pas tourner en prod).
 */

export const J10_WORKER_MODE_VALUES = ['embedded', 'dedicated'] as const;
export type J10WorkerMode = (typeof J10_WORKER_MODE_VALUES)[number];

export function resolveJ10WorkerMode(env: NodeJS.ProcessEnv = process.env): J10WorkerMode {
  const raw = env.J10_WORKER_MODE?.trim().toLowerCase();
  if (raw === undefined || raw === '') {
    return env.NODE_ENV === 'production' ? 'dedicated' : 'embedded';
  }
  if ((J10_WORKER_MODE_VALUES as readonly string[]).includes(raw)) {
    return raw as J10WorkerMode;
  }
  throw new Error(`J10_WORKER_MODE must be one of ${J10_WORKER_MODE_VALUES.join('|')}, got '${raw}'`);
}
