import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';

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
 *   1. Setup API (autorisé §1) : compte frais + workflow par défaut + instance
 *      agent + trigger CRON + release publiée (SANS activation — activeReleaseId
 *      reste null pour que le badge du run seedé affiche le hash, règle G2-01).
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

interface WorkflowSummary {
  _id?: string;
  id?: string;
  isActive?: boolean;
  isDefault?: boolean;
}

/** Workflow viser par l'UI : même priorité que le self-healing serveur (isDefault → isActive → premier). */
async function defaultWorkflowId(request: APIRequestContext, session: Session): Promise<string> {
  const res = await api<{ workflows: WorkflowSummary[] }>(request, 'GET', '/api/workflows', { token: session.token });
  expect(res.status).toBe(200);
  const workflow =
    res.body.workflows.find((candidate) => candidate.isDefault) ??
    res.body.workflows.find((candidate) => candidate.isActive) ??
    res.body.workflows[0];
  const id = String(workflow?._id ?? workflow?.id);
  expect(id).toMatch(OBJECT_ID_RE);
  return id;
}

async function initAuth(page: Page, session: Session): Promise<void> {
  // Lot L2 : plus d'injection localStorage (zero-secret navigateur) — les tokens
  // sont posés en cookies HttpOnly sur le domaine du backend ; l'app restaure la
  // session au boot via GET /api/auth/me (cookie access_token).
  await page.context().addCookies([
    { name: 'access_token', value: session.token, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
    { name: 'refresh_token', value: session.refreshToken, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
  ]);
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
  const workflowId = await defaultWorkflowId(request, session);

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

  // Release publiée SANS activation — activeReleaseId reste null, donc le run
  // seedé (releaseId = cette release) est « historique » : le badge affiche le
  // hash court (règle du badge G2-01 : hash seulement si release non active).
  const publishRes = await api<{ release: { releaseId: string; version: number; contentHash: string } }>(
    request,
    'POST',
    `/api/j10/workflows/${workflowId}/releases`,
    { token: session.token, body: {} },
  );
  expect(publishRes.status).toBe(201);
  const releaseId = publishRes.body.release.releaseId;
  const releaseHash = publishRes.body.release.contentHash;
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

  // --- PARCOURS UI CHRONOMÉTRÉ (< 60 s) depuis la page d'accueil ---
  await initAuth(page, session);
  await page.goto('/');
  const proofStart = Date.now();

  // 1. Ouvrir le workflow.
  await openCanvas(page);

  // 2. Mode Historique (C5 : dropdown → ouvrir le panneau).
  await page.getByTestId('canvas-mode-history').click();
  await page.getByTestId('j10-history-open-panel').click();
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
