import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * US-EZIM-G2-05 — Preuve de sortie Gate 2 : un opérateur identifie en MOINS D'UNE
 * MINUTE le workflow, la release, le trigger, le nœud et l'erreur d'un run
 * historique. Spec E2E 100 % UI sur les vraies surfaces livrées (G2-01/02/03/04).
 *
 * Projet Playwright `chromium-gate2-preuve` (job CI `j10-e2e-gate2-preuve`) :
 * backend wired + faux provider LLM « protocole » (hook J10_E2E_FAKE_LLM_BASE_URL).
 * Vidéo `video: 'on'` sur ce projet — artefacts CI `j10-gate2-preuve-artifacts`.
 *
 * Scénario :
 *   1. Setup API déterministe (autorisé §1) : compte frais + workflow + prototype
 *      (`llmModel: 'fake-fail-model'`) + instance agent + credential vault de test
 *      + trigger CRON `* * * * *` + edge trigger→agent + release publiée + activation.
 *   2. Le faux provider LLM retourne 500 pour tout model contenant « fail »
 *      (US-EZIM-G2-05, fake-llm-server.cjs) → le run CRON autonome passe en
 *      `failed` avec l'erreur connue `fake llm HTTP 500` sur le nœud agent.
 *   3. Désactivation du deployment (API) → le run devient « historique » (release
 *      non active) → le badge de supervision affiche le hash court de la release.
 *   4. PARCOURS UI CHRONOMÉTRÉ (< 60 s, timer asserté) depuis la page d'accueil :
 *      ouvrir le workflow → mode Historique → ouvrir le run → release (hash) →
 *      trigger (triggerKey) → nœud en erreur + message.
 *
 * Correctif UX mineur (§2 de l'US, documenté dans insight-39) : le triggerKey est
 * affiché dans l'item historique (`j10-run-history-trigger-<runId>`) — l'origin
 * seul (« cron ») ne permettait pas d'identifier LE trigger.
 *
 * Invariants : 0 mutation API hors setup ; la preuve de lecture est 100 % UI ;
 * 0 erreur console ; 0 secret côté navigateur.
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/;
const PROOF_BUDGET_MS = 60_000;
// Message d'erreur court persisté par le worker pour un échec LLM du faux
// provider (US-EZIM-G2-05) — court pour ne pas trigger le scan « sensitive data ».
const SIMULATED_ERROR = 'fake llm HTTP 500';

/** Clé vault factice « protocole » — jamais un vrai secret, jamais stockée côté navigateur. */
const FAKE_VAULT_API_KEY = 'ci-gate2-fake-key-not-a-real-secret-0123456789';
const AGENT_NAME = 'Agent E2E Gate 2';
const FAIL_MODEL = 'fake-fail-model';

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
  const res = await api<{ nodes: GraphNode[]; edges: Array<{ source?: string; target?: string }> }>(
    request,
    'GET',
    `/api/workflows/${workflowId}/v2/graph`,
    { token: session.token },
  );
  expect(res.status).toBe(200);
  return res.body;
}

interface TriggerSummary {
  triggerKey: string;
  armed: boolean;
}

interface RunSummary {
  runId: string;
  origin: string;
  triggerKey: string | null;
  status?: string;
}

async function listRuns(request: APIRequestContext, session: Session, workflowId: string): Promise<RunSummary[]> {
  const res = await api<{ runs: RunSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/runs?limit=100`, {
    token: session.token,
  });
  expect(res.status).toBe(200);
  return res.body.runs;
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

  // Prototype avec model « fail » : le faux provider LLM retourne 500 pour ce model.
  const prototypeRes = await api<{ _id?: string; id?: string }>(request, 'POST', '/api/agent-prototypes', {
    token: session.token,
    body: { name: 'Proto Gate 2 E2E', llmProvider: 'openai', llmModel: FAIL_MODEL, robotId: 'AR_001' },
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
      configuration_json: { llmProvider: 'openai', llmModel: FAIL_MODEL },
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

  // Edge trigger → agent (route V2 canonique US-J10-15).
  const graphAfterTrigger = await getGraph(request, session, workflowId);
  const agentNode = graphAfterTrigger.nodes.find((node) => node.type === 'agent');
  const triggerNode = graphAfterTrigger.nodes.find((node) => node.data?.triggerKey === triggerKey);
  expect(agentNode).toBeTruthy();
  expect(triggerNode).toBeTruthy();
  const edgeRes = await api(request, 'POST', `/api/workflows/${workflowId}/v2/edges`, {
    token: session.token,
    body: { source: triggerNode!.id, target: agentNode!.id },
  });
  expect(edgeRes.status).toBe(201);

  // Assert wired AVANT la preuve (comme Gate 1).
  const runtimeStatus = await api<{ runtimeReady: boolean }>(request, 'GET', '/api/j10/runtime/status', {
    token: session.token,
  });
  expect(runtimeStatus.status).toBe(200);
  if (runtimeStatus.body.runtimeReady !== true) {
    throw new Error('preuve refusée en mode stub — runtimeReady !== true (J10_EFFECT_HANDLERS=wired requis)');
  }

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
  const releaseHash = activated.release!.contentHash;
  expect(releaseHash).toMatch(SHA256_RE);

  // S'assurer que le trigger est armé.
  const triggersRes = await api<{ triggers: TriggerSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/triggers`, {
    token: session.token,
  });
  expect(triggersRes.status).toBe(200);
  const cronTrigger = triggersRes.body.triggers.find((t) => t.triggerKey === triggerKey);
  if (cronTrigger && !cronTrigger.armed) {
    const armRes = await api(request, 'POST', `/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}/arm`, {
      token: session.token,
    });
    expect([200, 201]).toContain(armRes.status);
  }

  // --- Attendre le run CRON autonome EN ÉCHEC (erreur connue sur le nœud agent) ---
  let failedRun: RunSummary | undefined;
  await expect
    .poll(
      async () => {
        const runs = (await listRuns(request, session, workflowId)).filter((run) => run.origin === 'cron');
        for (const run of runs) {
          const detail = await api<{ status: string }>(request, 'GET', `/api/j10/runs/${run.runId}`, { token: session.token });
          if (detail.status === 200 && detail.body.status === 'failed') {
            failedRun = run;
            return true;
          }
        }
        return false;
      },
      { timeout: 180_000, intervals: [3_000] },
    )
    .toBe(true);
  const failedRunId = failedRun!.runId;

  // Vérifier l'erreur connue via l'API de contrôle (la preuve UI viendra après).
  const failedDetail = await api<{ status: string; events?: Array<{ type: string; payload?: Record<string, unknown> }> }>(
    request,
    'GET',
    `/api/j10/runs/${failedRunId}`,
    { token: session.token },
  );
  expect(failedDetail.status).toBe(200);
  const detailText = JSON.stringify(failedDetail.body);
  expect(detailText).toContain(SIMULATED_ERROR);

  // nœud en erreur : récupérer le nodeId du nœud agent en échec depuis la trace.
  const traceRes = await api<{ nodes?: Array<{ nodeId: string; status: string; error?: { message?: string } }> }>(
    request,
    'GET',
    `/api/j10/runs/${failedRunId}/trace`,
    { token: session.token },
  );
  expect(traceRes.status).toBe(200);
  const failedNode = (traceRes.body.nodes ?? []).find((node) => node.status === 'failed');
  expect(failedNode).toBeTruthy();
  const failedNodeId = failedNode!.nodeId;

  // --- Désactiver le deployment → le run devient « historique » (badge avec hash). ---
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
  const historyItem = page.getByTestId(`j10-run-history-item-${failedRunId}`);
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
  const triggerBadge = page.getByTestId(`j10-run-history-trigger-${failedRunId}`);
  await expect(triggerBadge).toBeVisible({ timeout: 30_000 });
  await expect(triggerBadge).toContainText(triggerKey);

  // 6. Nœud en erreur + message lisible.
  await page.getByTestId('j10-run-nodes-toggle').click();
  const nodeError = page.getByTestId(`j10-run-node-error-${failedNodeId}`);
  await expect(nodeError).toBeVisible({ timeout: 30_000 });
  await expect(nodeError).toContainText(SIMULATED_ERROR);

  const elapsedMs = Date.now() - proofStart;
  test.info().attach('gate2-proof-timer.json', {
    contentType: 'application/json',
    body: JSON.stringify({ elapsedMs, budgetMs: PROOF_BUDGET_MS, failedRunId, triggerKey, releaseHash: releaseHash.slice(0, 8) }),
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
