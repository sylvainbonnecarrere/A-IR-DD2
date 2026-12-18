/**
 * Config Jest dédiée à la preuve Gate 1 (US-EZIM-G1-04, job CI
 * `j10-e2e-gate1-parcours`) : la spec `j10-gate1-runtime-wired.e2e.spec.ts`
 * (assert « preuve refusée en mode stub » si J10_EFFECT_HANDLERS != wired)
 * + les tests du endpoint/statut runtime de l'US.
 *
 * Le job positionne J10_EFFECT_HANDLERS=wired + J10_STORAGE_ROOT writable +
 * Mongo >= 7.0 AVANT de lancer `npm run test:j10:gate1`.
 */
const base = require('./jest.config.js');

module.exports = {
  ...base,
  testMatch: [
    '**/__tests__/j10-gate1-runtime-wired.e2e.spec.ts',
    '**/routes/__tests__/j10RuntimeStatus.routes.test.ts',
    '**/services/j10/__tests__/runtimeStatus.service.test.ts',
  ],
  testPathIgnorePatterns: [],
  verbose: true,
};
