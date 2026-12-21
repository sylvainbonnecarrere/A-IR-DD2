import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { createRequire } from 'node:module';

/**
 * US-EZIM-G2-05 — Preuve de sortie Gate 2 : un opérateur identifie en MOINS D'UNE
 * MINUTE le workflow, la release, le trigger, le nœud et l'erreur d'un run
 * historique. Spec E2E 100 % UI sur les vraies surfaces livrées (G2-01/02/03/04).
 *
 * Projet Playwright `chromium-gate2-preuve` (job CI `j10-e2e-gate2-preuve`) :
 * backend wired + Mongo réel. Vidéo `video: 'on'` — artefacts CI
 * `j10-gate2-preuve-artifacts`.
 *
 * Scénario :
 *   1. Setup API (autorisé §1) : compte frais + workflow + instance agent +
 *      trigger CRON + release publiée + activation (releaseId valide).
 *   2. FIXTURE Mongo déterministe : le run autonome est seedé directement en base
 *      avec statut `failed` + events `step:failed` (nœud agent, erreur connue
 *      `fake llm HTTP 500`) + `run:failed`. Cela évite de dépendre du worker pour
 *      produire un run en échec (les erreurs LLM du worker sont hors scope G2-05).
 *   3. PARCOURS UI CHRONOMÉTRÉ (< 60 s, timer asserté) depuis la page d'accueil :
 *      ouvrir le workflow → mode Historique → ouvrir le run → release (hash) →
 *      trigger (triggerKey) → nœud en erreur + message.
 *
 * Correctif UX mineur (§2 de l'US, documenté dans insight-39) : le triggerKey est
 * affiché dans l'item historique (`j10-run-history-trigger-<runId>`).
 *
 * Invariants : la preuve de lecture est 100 % UI ; 0 erreur console ; 0 secret
 * côté navigateur.
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const MONGODB_URI = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27018/irdd-j10-gate2';

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/;
const PROOF_BUDGET_MS = 60_000;
const SIMULATED_ERROR = 'fake llm HTTP 500';

/** Clé vault factice « protocole » — jamais un vrai secret, jamais stockée côté navigateur. */
const FAKE_VAULT_API_KEY = 'ci-gate2-fake-key-not-a-real-secret-0123456789';
const AGENT_NAME = 'Agent E2E Gate 2';

// Driver MongoDB du backend (déjà installé en CI via `npm --prefix backend ci`).
// Types minimaux locaux — le package `mongodb` n'est pas une dep du root.
interface MongoCollection {
  insertOne(doc: Record<string, unknown>): Promise<unknown>;
  insertMany(docs: Record<string, unknown>[]): Promise<unknown>;
}
interface MongoDb {
  collection(name: string): MongoCollection;
}
interface MongoClient {
  connect(): Promise<void>;
  db(): MongoDb;
  close(): Promise<void>;
}
interface ObjectIdConstructor {
  new (id?: string): { toHexString(): string };
}
const require = createRequire(__filename);
const mongoDriver = require('../../backend/node_modules/mongodb') as {
  MongoClient: new (uri: string) => MongoClient;
  ObjectId: ObjectIdConstructor;
};
const { MongoClient, ObjectId } = mongoDriver;

interface ApiResult<T> {
  status: number;
  body: T;
}

async function api<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST',
  path: string,
  opts: { token?: string; body?: unknown; baseUrl?: string } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const base = opts.baseUrl ?? BACKEND;
  const response = await request.fetch(`${base}${path}`, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { data: opts.body }),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status(), body: body as T };
}

interface Session {
  token: string;
  refreshToken: string;
  userId: string;
  email: string;
}

let userCounter = 0;

async function registerUser(request: APIRequestContext): Promise<Session> {
  userCounter += 1;
  const email = `ezim-g2-preuve-${userCounter}-${Date.now()}@example.com`;
  const res = await api<{ accessToken: string; refreshToken: string; user: { id: string; email?: string } }>(
    request,
    'POST',
    '/api/auth/register',
    { body: { email, password: 'Test1234' } },
  );
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken,
    refreshToken: res.body.refreshToken,
    userId: res.body.user.id,
    email: res.body.user.email ?? email,
  };
}

async function createWorkflow(request: APIRequestContext, token: string, name: string): Promise<string> {
  const res = await api(request, 'POST', '/api/workflows', { token, body: { name } });
  expect(res.status).toBe(201);
  const workflow = res.body as { _id?: string; id?: string };
  const id = String(workflow._id ?? workflow.id);
  expect(id).toMatch(OBJECT_ID_RE);
  return id;
}

async function initAuth(page: Page, session: Session): Promise<void> {
  await page.addInitScript((auth) => {
    localStorage.setItem(
      'auth_data_v1',
      JSON.stringify({
        user: { id: auth.userId, email: auth.email },
        accessToken: auth.token,
        refreshToken: auth.refreshToken,
      }),
    );
  }, session);
}

async function openCanvas(page: Page): Promise<void> {
  await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Carte du workflow|nav_dashboard/ })
    .click();
  const toolbar = page.getByTestId('workflow-toolbar');
  await expect(toolbar).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toMatch(OBJECT_ID_RE);
}

interface GraphNode {
  id: string;
  type?: string;
  data?: { triggerKey?: string; label?: string; instanceId?: string };
}

async function getGraph(request: APIRequestContext, session: Session, workflowId: string) {
  const res = await api<{ nodes: GraphNode[] }>(request, 'GET', `/api/workflows/${workflowId}/v2/graph`, {
    token: session.token,
  });
  expect(res.status).toBe(200);
  return res.body;
}

test.setTimeout(600_000);

test("US-EZIM-G2-05 — Preuve Gate 2 : identifier en < 60 s workflow, release, trigger, nœud et erreur d'un run historique", async ({
  page,
  request,
}) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`console: ${message.text()}`);
  });

  // --- Setup API déterministe (autorisé §1 de l'US) ---
  const session = await registerUser(request);
  const workflowId = await createWorkflow(request, session.token, 'WF EZIM G2-05 preuve');

  const prototypeRes = await api<{ _id?: string; id?: string }>(request, 'POST', '/api/agent-prototypes', {
    token: session.token,
    body: { name: 'Proto Gate 2 E2E', llmProvider: 'openai', llmModel: 'gpt-5', robotId: 'AR_001' },
  });
  expect(prototypeRes.status).toBe(201);
  const prototypeId = String(prototypeRes.body._id ?? prototypeRes.body.id);
  expect(prototypeId).toMatch(OBJECT_ID_RE);

  const instanceRes = await api(request, 'POST', `/api/workflows/${workflowId}/instances/from-prototype`, {
    token: session.token,
    body: {
      prototypeId,
      position: { x: 640, y: 320 },
      name: AGENT_NAME,
      configuration_json: { llmProvider: 'openai', llmModel: 'gpt-5' },
    },
  });
  expect([201, 200]).toContain(instanceRes.status);

  const credentialRes = await api(request, 'POST', '/api/llm/credentials', {
    token: session.token,
    body: { provider: 'openai', apiKey: FAKE_VAULT_API_KEY, label: 'CI Gate 2 protocole' },
  });
  expect(credentialRes.status).toBe(201);

  // Trigger CRON via API — le nœud V2 trigger est auto-créé (#147).
  const triggerRes = await api<{ trigger: { triggerKey: string } }>(request, 'POST', `/api/j10/workflows/${workflowId}/triggers`, {
    token: session.token,
    body: { kind: 'cron', cronExpression: '* * * * *', timezone: 'UTC', missedRuns: 'skip', name: 'E2E Gate 2 every minute' },
  });
  expect(triggerRes.status).toBe(201);
  const triggerKey = triggerRes.body.trigger.triggerKey;

  // Release publiée + activation atomique (crée la release depuis le brouillon).
  const activateRes = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/activate`, {
    token: session.token,
    body: {},
  });
  expect(activateRes.status).toBe(200);
  const activated = activateRes.body as {
    deployment: { status: string; activeReleaseId: string };
    release?: { releaseId: string; version: number; contentHash: string };
  };
  expect(activated.deployment.status).toBe('active');
  const releaseId = activated.deployment.activeReleaseId;
  const releaseHash = activated.release!.contentHash;
  expect(releaseHash).toMatch(SHA256_RE);

  // nœud agent V2 (pour l'event step:failed).
  const graph = await getGraph(request, session, workflowId);
  const agentNode = graph.nodes.find((node) => node.type === 'agent');
  expect(agentNode).toBeTruthy();
  const agentNodeId = agentNode!.id;

  // --- FIXTURE Mongo : seed du run autonome EN ÉCHEC + events (déterministe). ---
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  const db = client.db();
  const now = new Date();
  const runObjectId = new ObjectId();
  const runId = runObjectId.toHexString();
  const budget = { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60_000 };
  await db.collection('workflow_runs').insertOne({
    _id: runObjectId,
    runId: runObjectId,
    workflowId: new ObjectId(workflowId),
    ownerUserId: new ObjectId(session.userId),
    releaseId: new ObjectId(releaseId),
    draftRevision: null,
    origin: 'cron',
    triggerKey,
    idempotencyKey: `g2-05-proof-${runId}`,
    mode: 'production',
    executionLocus: 'server',
    status: 'failed',
    budget,
    seq: 3,
    queuedAt: now,
    startedAt: now,
    finishedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  const eventBase = { runId: runObjectId, workflowId: new ObjectId(workflowId) };
  await db.collection('workflow_run_events').insertMany([
    { ...eventBase, eventId: `evt-${runId}-1`, seq: 1, type: 'run:queued', occurredAt: now, payload: { message: 'run en file' } },
    {
      ...eventBase,
      eventId: `evt-${runId}-2`,
      seq: 2,
      type: 'step:failed',
      nodeId: agentNodeId,
      occurredAt: now,
      payload: { message: SIMULATED_ERROR, errorClass: 'unknown' },
    },
    {
      ...eventBase,
      eventId: `evt-${runId}-3`,
      seq: 3,
      type: 'run:failed',
      occurredAt: now,
      payload: { message: SIMULATED_ERROR, errorClass: 'unknown' },
    },
  ]);
  await client.close();

  // --- Désactiver le deployment → le run seedé est « historique » (badge avec hash). ---
  const deactivateRes = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/deactivate`, {
    token: session.token,
    body: { reason: 'G2-05 : run historique pour la preuve' },
  });
  expect(deactivateRes.status).toBe(200);

  // --- PARCOURS UI CHRONOMÉTRÉ (< 60 s) depuis la page d'accueil ---
  await initAuth(page, session);
  await page.goto('/');
  const proofStart = Date.now();

  // 1. Ouvrir le workflow.
  await openCanvas(page);

  // 2. Mode Historique.
  await page.getByTestId('canvas-mode-history').click();
  const historyItem = page.getByTestId(`j10-run-history-item-${runId}`);
  await expect(historyItem).toBeVisible({ timeout: 30_000 });

  // 3. Ouvrir le run en échec → le panneau de supervision s'affiche.
  await historyItem.click();
  const supervisionPanel = page.getByTestId('j10-run-supervision-panel');
  await expect(supervisionPanel).toBeVisible({ timeout: 30_000 });

  // 4. Release (hash court) — le run est historique (deployment désactivé).
  const releaseBadge = page.getByTestId('j10-run-release-badge');
  await expect(releaseBadge).toBeVisible({ timeout: 30_000 });
  await expect(releaseBadge).toContainText(releaseHash.slice(0, 8));

  // 5. Trigger (triggerKey) — correctif UX mineur G2-05 dans l'item historique.
  const triggerBadge = page.getByTestId(`j10-run-history-trigger-${runId}`);
  await expect(triggerBadge).toBeVisible({ timeout: 30_000 });
  await expect(triggerBadge).toContainText(triggerKey);

  // 6. Nœud en erreur + message lisible.
  await page.getByTestId('j10-run-nodes-toggle').click();
  const nodeError = page.getByTestId(`j10-run-node-error-${agentNodeId}`);
  await expect(nodeError).toBeVisible({ timeout: 30_000 });
  await expect(nodeError).toContainText(SIMULATED_ERROR);

  const elapsedMs = Date.now() - proofStart;
  test.info().attach('gate2-proof-timer.json', {
    contentType: 'application/json',
    body: JSON.stringify({ elapsedMs, budgetMs: PROOF_BUDGET_MS, runId, triggerKey, releaseHash: releaseHash.slice(0, 8) }),
  });
  expect(elapsedMs).toBeLessThan(PROOF_BUDGET_MS);

  // --- Invariants sécurité ---
  const browserStorage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
  expect(browserStorage).not.toContain(FAKE_VAULT_API_KEY);
  test.info().attach('diagnostics-console.json', {
    contentType: 'application/json',
    body: JSON.stringify({ consoleErrors }),
  });
  expect(consoleErrors).toEqual([]);
});
