import { defineConfig, devices } from '@playwright/test';

/**
 * US-J10-19 — Batterie E2E Playwright phase 3 (QA complète post-US-J10-06).
 *
 * Différence avec `playwright.config.ts` (semi-E2E, front seul avec mocks) :
 * ici le backend RÉEL est buildé (`npm --prefix backend run build`), la
 * migrations 010, 012, 013 et 014 (index J10 + artefacts + vault) sont appliquées, puis le serveur démarre contre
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
const triggersFrontendUrl = 'http://127.0.0.1:4174';
const triggersBackendUrl = process.env.J10_E2E_TRIGGERS_BACKEND_URL ?? 'http://127.0.0.1:3002';
// MongoDB 8.0 dédié pour E2E sur port 27018.
// Priorité : MONGODB_URI (fourni par la CI, sans auth) > J10_E2E_MONGODB_URI > défaut local sans auth.
// Les credentials sont fournis VIA ENV VARS uniquement — jamais hardcodés (GitGuardian).
const e2eMongoUri = process.env.MONGODB_URI ?? process.env.J10_E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27018/irdd-j10-e2e';
const triggersMongoUri = new URL(e2eMongoUri);
triggersMongoUri.pathname = '/irdd-j10-triggers-e2e';
process.env.J10_E2E_TRIGGERS_BACKEND_URL = triggersBackendUrl;
process.env.J10_E2E_TRIGGERS_MONGODB_URI = triggersMongoUri.toString();
// Chemins de storage E2E. Priorité : J10_STORAGE_ROOT (fourni par la CI, chemin Linux)
// > J10_E2E_STORAGE_ROOT > défaut Windows local.
const e2eStorageRoot = process.env.J10_STORAGE_ROOT ?? process.env.J10_E2E_STORAGE_ROOT ?? 'C:/tmp/j10-e2e-storage';
const triggersStorageRoot = process.env.J10_TRIGGERS_STORAGE_ROOT ?? process.env.J10_STORAGE_ROOT ?? 'C:/tmp/j10-triggers-e2e-storage';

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
      // Backend buildé + migrations 010/012/013/014 + serveur. Le build tsc peut
      // prendre ~1 min : timeout large. `reuseExistingServer: false` :
      // on ne veut JAMAIS hériter d'un serveur local à la mauvaise env.
      // Dossiers de storage créés à l'avance (Windows compatible)
      command:
        'npm --prefix backend run build && node backend/dist/src/migrations/010_j10_runtime_persistence.js up && node backend/dist/src/migrations/012_j10_triggers_persistence.js up && node backend/dist/src/migrations/013_artifact_publication_indexes.js up && node backend/dist/src/migrations/014_j10_webhook_secrets.js up && node backend/dist/src/server.js',
      url: `${backendUrl}/api/health`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        ...process.env,
        PORT: String(backendPort),
        HOST: '127.0.0.1',
        NODE_ENV: 'development',
        // US-EZIM-G2-01 (revue @09) : J10_EFFECT_HANDLERS / J10_E2E_FAKE_LLM_BASE_URL
        // ne sont PAS hardcodés ici — ils passent par `...process.env` : le job
        // `j10-e2e-gate1-parcours` les fournit (wired + faux provider démarré dans le
        // job), le job Phase 3 ne les fournit pas → env stub (comportement 7c992c3,
        // Phase 3 verte). Hardcoder 'wired' ici cassait Phase 3 (pas de faux serveur
        // LLM dans ce job → runs bloqués en `running` + attentes RUNTIME_NOT_WIRED).
        J10_WORKER_MODE: 'embedded',
        MONGODB_URI: e2eMongoUri,
        JWT_SECRET: process.env.JWT_SECRET ?? 'j10-e2e-jwt-secret-not-for-production',
        REFRESH_TOKEN_SECRET: process.env.REFRESH_TOKEN_SECRET ?? 'j10-e2e-refresh-secret-not-for-production',
        ENCRYPTION_KEY: process.env.ENCRYPTION_KEY ?? 'j10-e2e-master-encryption-key-32chars-min',
        J10_STORAGE_ROOT: e2eStorageRoot,
      },
    },
    {
      command: `node backend/dist/src/migrations/010_j10_runtime_persistence.js up && node backend/dist/src/migrations/012_j10_triggers_persistence.js up && node backend/dist/src/migrations/013_artifact_publication_indexes.js up && node backend/dist/src/migrations/014_j10_webhook_secrets.js up && node backend/dist/src/server.js`,
      url: `${triggersBackendUrl}/api/health`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        ...process.env,
        PORT: '3002',
        HOST: '127.0.0.1',
        NODE_ENV: 'development',
        J10_EFFECT_HANDLERS: 'wired',
        J10_WORKER_MODE: 'embedded',
        MONGODB_URI: triggersMongoUri.toString(),
        JWT_SECRET: process.env.JWT_SECRET ?? 'j10-e2e-jwt-secret-not-for-production',
        REFRESH_TOKEN_SECRET: process.env.REFRESH_TOKEN_SECRET ?? 'j10-e2e-refresh-secret-not-for-production',
        ENCRYPTION_KEY: process.env.ENCRYPTION_KEY ?? 'j10-e2e-master-encryption-key-32chars-min',
        J10_STORAGE_ROOT: triggersStorageRoot,
      },
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${frontendPort} --strictPort --bypass-lock`,
      url: frontendUrl,
      reuseExistingServer: true,
      timeout: 120_000,
      env: { ...process.env, VITE_API_URL: backendUrl },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 4174 --strictPort --bypass-lock',
      url: triggersFrontendUrl,
      reuseExistingServer: true,
      timeout: 120_000,
      env: { ...process.env, VITE_API_URL: triggersBackendUrl },
    },
  ],
  projects: [
    {
      name: 'chromium',
      testIgnore: [
        '**/EZIM.G1.triggers.e2e.spec.ts',
        '**/EZIM.Gate1.parcours.e2e.spec.ts',
        '**/EZIM.Gate2.preuve.e2e.spec.ts',
        '**/EZIM.Jalon5.replay-global.e2e.spec.ts',
      ],
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      name: 'chromium-triggers',
      testMatch: '**/EZIM.G1.triggers.e2e.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: triggersFrontendUrl,
      },
    },
    {
      // US-EZIM-G1-05 : parcours de vérité Gate 1, UNIQUEMENT dans le job CI
      // `j10-e2e-gate1-parcours` (backend J10_EFFECT_HANDLERS=wired + hook
      // J10_E2E_FAKE_LLM_BASE_URL « protocole »). Les autres jobs de cette
      // config l'excluent via --project / testIgnore : sans `wired`, la preuve
      // serait refusée (assert runtimeWired===true en tête de spec).
      name: 'chromium-gate1-parcours',
      testMatch: '**/EZIM.Gate1.parcours.e2e.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      // US-J10-E08 (Jalon 5 / E5) : replay global WF-01…WF-13, UNIQUEMENT dans
      // le job CI `j10-e2e-wf-replay-global`. Exclue du projet `chromium`
      // (testIgnore) pour ne pas doubler la durée de Phase 3 : le job dédié
      // tourne à chaque CI et constitue la preuve globale unique.
      name: 'chromium-wf-replay',
      testMatch: '**/EZIM.Jalon5.replay-global.e2e.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      // US-EZIM-G2-05 : preuve de sortie Gate 2 (< 60 s, timer asserté), UNIQUEMENT
      // dans le job CI `j10-e2e-gate2-preuve` (backend wired + faux provider LLM
      // « protocole » en mode fail sur model « fake-fail-model »). `video: 'on'`
      // pour la preuve filmée — artefacts CI `j10-gate2-preuve-artifacts`.
      name: 'chromium-gate2-preuve',
      testMatch: '**/EZIM.Gate2.preuve.e2e.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        video: 'on',
      },
    },
  ],
});
