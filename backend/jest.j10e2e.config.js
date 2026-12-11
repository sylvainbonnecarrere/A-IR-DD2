/** Config Jest dédiée au glob E2E US-J10-21 : `*.e2e.spec.ts` (job CI `j10-e2e-real-llm`). */
const base = require('./jest.config.js');

module.exports = {
  ...base,
  testMatch: ['**/*.e2e.spec.ts'],
  testPathIgnorePatterns: [],
  verbose: true,
};
