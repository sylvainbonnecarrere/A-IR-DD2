import { isJ10EffectHandlersWired, j10EffectHandlersEnvWired, setJ10EffectHandlersWired } from '../services/j10/effectHandlersWiring';

import { getJ10RuntimeStatus } from '../services/j10/runtimeStatus.service';

/**
 * US-EZIM-G1-04 (Gate 1) — PREUVE CI « runtime réel câblé » : le parcours E2E
 * Gate 1 (US-EZIM-G1-05) est REFUSÉ en mode stub.
 *
 * Ce fichier vit dans le glob `*.e2e.spec.ts` (hors suite par défaut) et n'est
 * exécuté QUE par le job CI `j10-e2e-gate1-parcours` via la config dédiée
 * `jest.gate1.config.js` (script `npm run test:j10:gate1`), qui positionne
 * `J10_EFFECT_HANDLERS=wired` + `J10_STORAGE_ROOT` writable + Mongo >= 7.0.
 * Il est explicitement EXCLU de `jest.j10e2e.config.js` (job `j10-e2e-real-llm`,
 * qui ne positionne pas `wired`).
 *
 * Sans `wired`, le test échoue avec « preuve refusée en mode stub » — aucun
 * succès partiel : c'est l'assert CI exigé par l'US (§9) avant tout parcours.
 */

describe('US-EZIM-G1-04 — preuve Gate 1 : runtime réel câblé exigé', () => {
  it('J10_EFFECT_HANDLERS=wired au boot (sinon « preuve refusée en mode stub »)', () => {
    const envWired = j10EffectHandlersEnvWired();
    if (!envWired) {
      throw new Error(
        `preuve refusée en mode stub — J10_EFFECT_HANDLERS=${process.env.J10_EFFECT_HANDLERS ?? '(absent)'} (wired requis pour le Gate 1)`,
      );
    }
    // Même câblage qu'au boot serveur (server.ts / j10WorkerMain.ts).
    setJ10EffectHandlersWired(envWired);
    expect(isJ10EffectHandlersWired()).toBe(true);
  });

  it('statut agrégé RÉEL (sondes par défaut) : runtimeReady === true, label « Runtime prêt »', async () => {
    setJ10EffectHandlersWired(j10EffectHandlersEnvWired());

    const status = await getJ10RuntimeStatus();

    expect(status.effectHandlers).toBe('wired');
    expect(status.runtimeReady).toBe(true);
    expect(status.status).toBe('ready');
    expect(status.label).toBe('Runtime prêt');
    expect(status.causes).toEqual([]);
    expect(status.storageWritable).toBe(true);
    expect(typeof status.mongoVersion).toBe('string');
    const major = Number.parseInt((status.mongoVersion as string).split('.')[0] ?? '', 10);
    expect(major).toBeGreaterThanOrEqual(7);
  });
});
