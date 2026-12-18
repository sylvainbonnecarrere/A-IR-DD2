/** Config Jest dédiée au glob E2E US-J10-21 : `*.e2e.spec.ts` (job CI `j10-e2e-real-llm`). */
const base = require('./jest.config.js');

module.exports = {
  ...base,
  testMatch: ['**/*.e2e.spec.ts'],
  // US-EZIM-G1-04 : la preuve Gate 1 (« preuve refusée en mode stub » si
  // J10_EFFECT_HANDLERS != wired) a son propre job/config (`jest.gate1.config.js`,
  // job CI `j10-e2e-gate1-parcours`) — ne pas la rejouer ici : le job
  // `j10-e2e-real-llm` ne positionne pas J10_EFFECT_HANDLERS=wired et câble
  // le flag lui-même dans sa spec.
  testPathIgnorePatterns: ['j10-gate1-runtime-wired\\.e2e\\.spec\\.ts$'],
  verbose: true,
};
