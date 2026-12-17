import { defineConfig, devices } from '@playwright/test';

/**
 * US-J10-19 — Batterie E2E Playwright phase 3 (QA complète post-US-J10-06).
 *
 * Différence avec `playwright.config.ts` (semi-E2E, front seul avec mocks) :
 * ici le backend RÉEL est buildé (`npm --prefix backend run build`), la
 * migrations 010 et 013 (index J10 + artefacts) sont appliquées, puis le serveur démarre contre
 * un Mongo réel (service CI `mongo:8.0`, `MONGODB_URI` env). Le worker J10
 * embedded tourne dans le process API (stub d'effets borné, aucun Docker).
 *
 * Les specs `*.e2e.spec.ts` ne sont PAS reprises par le job semi-e2e existant
 * (qui ne matche que `*.semi-e2e.spec.ts` avec mocks) : aucun test existant
 * n'est impacté.
 */

const frontendPort = 4173;
const backendPort = 3001;
const frontendUrl = `http://127.0.0.1:${frontendPort}`;
const backendUrl = process.env.J10_E2E_BACKEND_URL ?? `http://127.0.0.1:${backendPort}`;

export default defineConfig({
  testDir: './tests/fonctionnels',
  testMatch: '**/*.e2e.spec.ts',
  timeout: 120_000,
  expect: {
    timeout: 30_000,
  },
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: frontendUrl,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: [
    {
      // Backend buildé + migrations 010/013 + serveur. Le build tsc peut
      // prendre ~1 min : timeout large. `reuseExistingServer: false` :
      // on ne veut JAMAIS hériter d'un serveur local à la mauvaise env.
      command:
        'npm --prefix backend run build && node backend/dist/src/migrations/010_j10_runtime_persistence.js up && node backend/dist/src/migrations/013_artifact_publication_indexes.js up && node backend/dist/src/server.js',
      url: `${backendUrl}/api/health`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        ...process.env,
        PORT: String(backendPort),
        NODE_ENV: 'development',
        J10_WORKER_MODE: 'embedded',
        MONGODB_URI: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/irdd-j10-e2e',
        JWT_SECRET: process.env.JWT_SECRET ?? 'j10-e2e-jwt-secret-not-for-production',
        REFRESH_TOKEN_SECRET: process.env.REFRESH_TOKEN_SECRET ?? 'j10-e2e-refresh-secret-not-for-production',
        ENCRYPTION_KEY: process.env.ENCRYPTION_KEY ?? 'j10-e2e-master-encryption-key-32chars-min',
        J10_STORAGE_ROOT: process.env.J10_STORAGE_ROOT ?? '/tmp/j10-e2e-storage',
      },
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${frontendPort} --strictPort`,
      url: frontendUrl,
      reuseExistingServer: true,
      timeout: 120_000,
      env: { ...process.env, VITE_API_URL: backendUrl },
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
});
