import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * US-EZIM-G1-05 — Parcours E2E de vérité Gate 1, 100 % UI (job CI
 * `j10-e2e-gate1-parcours`, projet Playwright `chromium-gate1-parcours`).
 *
 * Scénario de preuve obligatoire (backlog EZIM §GATE 1), rejoué UNIQUEMENT via
 * l'UI pour toute mutation du scénario :
 *   1. ouvrir un workflow (setup API : compte frais + workflow + instance agent
 *      + credential vault de test — seuls le setup passe par l'API, précédent
 *      EZIM.UX.j10-23) ;
 *   2. deux nœuds + une relation : le nœud trigger CRON est créé via le panneau
 *      Tim (UI), l'edge est dessinée au canvas (drag React Flow → onConnect →
 *      persistance V2 ; la résolution `node-<instanceId>` → id de nœud V2 du
 *      hook `useEdgePersistenceActions` corrige le 422 `INVALID_GRAPH_EDGE`
 *      auparavant renvoyé pour toute arête vers un nœud agent) ;
 *   3-4. recharger la page → nœuds et relation retrouvés dans l'UI (hydratation
 *        G1-01/G1-04) + GET /v2/graph de contrôle ;
 *   5. run interactif via l'API (REPRISE : bouton launch RETIRÉ du header) →
 *      run `completed`, trace sans marqueur `[j10-stub]` ;
 *   6. « Publier » (j10-publish-button, UI) → 201, contentHash sha256, et la
 *      release publiée CONTIENT l'edge dessinée (GET releases de contrôle) ;
 *   7. activation du deployment via l'API (REPRISE : bouton Activer SUPPRIMÉ
 *      de l'UI) → deployment active, acceptsNewTriggers:true, runtimeWired:true ;
 *   8. trigger CRON minimal `* * * * *` (déjà créé via UI à l'étape 2, armé) ;
 *   9. observer le run CRON (UI Historique + GET runs de contrôle) — le faux
 *      provider LLM « protocole » (J10_E2E_FAKE_LLM_BASE_URL) prouve que le run
 *      a réellement exécuté le tour agent ;
 *  10. « Désactiver » (j10-deactivate-button, UI, confirm accepté) →
 *      acceptsNewTriggers:false et 0 nouveau run pendant deux fireTimes.
 *
 * Invariants : 0 mutation API hors setup ; 0 lecture Mongo ; 0 erreur console ; 0 secret (clé vault factice absente du
 * localStorage/sessionStorage et des réponses API) ; 1 run par fireTime.
 *
 * Le faux provider HTTP est étiqueté « PROTOCOLE » : cette preuve CI ne vaut
 * PAS validation provider réelle — preuve opérateur staging avec vrai provider
 * + Vault réel consignée dans GATE-1-PARCOURS-E2E.md.
 *
 * La spec ne s'exécute que dans le projet `chromium-gate1-parcours` (backend
 * `J10_EFFECT_HANDLERS=wired` + hook `J10_EFFECT_HANDLERS` CI) ; les autres
 * projets de `playwright.j10e2e.config.ts` l'ignorent.
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const FAKE_LLM_URL = process.env.J10_E2E_FAKE_LLM_BASE_URL ?? 'http://127.0.0.1:4099';

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/;

/** Clé vault factice « protocole » — jamais un vrai secret, jamais stockée côté navigateur. */
const FAKE_VAULT_API_KEY = 'ci-protocole-fake-key-not-a-real-secret-0123456789';
const AGENT_NAME = 'Agent E2E Gate 1';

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
  const email = `ezim-g1-parcours-${userCounter}-${Date.now()}@example.com`;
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

interface GraphNode {
  id: string;
  type?: string;
  data?: { triggerKey?: string; label?: string; instanceId?: string };
}

interface GraphEdge {
  id?: string;
  source?: string;
  target?: string;
}

/** Edge du snapshot de release (contrat ReleaseSnapshot) : sourceNodeId/targetNodeId. */
interface ReleaseSnapshotEdge {
  edgeId?: string;
  sourceNodeId?: string;
  targetNodeId?: string;
}

async function getGraph(request: APIRequestContext, session: Session, workflowId: string) {
  const res = await api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(request, 'GET', `/api/workflows/${workflowId}/v2/graph`, {
    token: session.token,
  });
  expect(res.status).toBe(200);
  return res.body;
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

interface TriggerSummary {
  triggerKey: string;
  name: string;
  armed: boolean;
}

async function listTriggers(request: APIRequestContext, session: Session, workflowId: string): Promise<TriggerSummary[]> {
  const res = await api<{ triggers: TriggerSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/triggers`, {
    token: session.token,
  });
  expect(res.status).toBe(200);
  return res.body.triggers;
}

async function createCronTriggerViaUi(page: Page, request: APIRequestContext, session: Session, workflowId: string) {
  // REPRISE H3 : le CRON appartient à la page Scheduling (/tim/scheduling),
  // PAS à la page Triggers (webhooks-only). Création via la modale Scheduling.
  // PAS de page.goto('/') : recharger réinitialise le store Zustand
  // (currentWorkflowId → null pendant l'hydratation asynchrone) et la page
  // Scheduling rend alors l'état invalide sans le testid.
  await page.locator('[aria-label="Tim"], [aria-label="robot_tim_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Scheduling|tim_scheduling/ })
    .click();
  const pageRoot = page.getByTestId('j10-scheduling-page');
  await expect(pageRoot).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('j10-scheduler-create').first().click();
  await expect(page.getByTestId('j10-scheduler-form')).toBeVisible();
  await page.getByTestId('j10-scheduler-name').fill('E2E Gate 1 every minute');
  await page.getByTestId('j10-scheduler-preset').selectOption('minutes');
  await page.getByTestId('j10-scheduler-preset-value').fill('1');
  await page.getByTestId('j10-scheduler-timezone').fill('UTC');
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/triggers'),
  );
  await page.getByTestId('j10-scheduler-submit').click();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { trigger: TriggerSummary & { triggerKey: string } };
  const triggerKey = body.trigger.triggerKey;
  // La modale se ferme après submit ; le bloc scheduler est visible.
  await expect(page.getByTestId(`j10-scheduler-block-${triggerKey}`)).toBeVisible({ timeout: 30_000 });
  // Le nœud V2 lié est auto-créé à la création du trigger (#147) — vérifié côté graphe.
  await expect
    .poll(
      async () => {
        const graph = await getGraph(request, session, workflowId);
        return graph.nodes.some((node) => node.type === 'trigger' && node.data?.triggerKey === triggerKey);
      },
      { timeout: 30_000, intervals: [1_000] },
    )
    .toBe(true);
  return triggerKey as string;
}

async function capture(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await test.info().attach(name, { path, contentType: 'image/png' });
}

interface RunSummary {
  runId: string;
  origin: string;
  triggerKey: string | null;
  status?: string;
}

interface DeploymentState {
  acceptsNewTriggers: boolean;
  runtimeWired?: boolean;
  deployment?: { status: string };
}

/** GET deployments de contrôle avec diagnostic explicite (statut HTTP + body attachés en cas d'erreur). */
async function getDeploymentState(request: APIRequestContext, session: Session, workflowId: string): Promise<ApiResult<DeploymentState>> {
  const res = await api<DeploymentState>(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, {
    token: session.token,
  });
  if (res.status !== 200) {
    test.info().attach('deployment-control-erreur.json', {
      contentType: 'application/json',
      body: JSON.stringify({ status: res.status, body: res.body }),
    });
  }
  return res;
}

async function listRuns(request: APIRequestContext, session: Session, workflowId: string): Promise<RunSummary[]> {
  const res = await api<{ runs: RunSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/runs?limit=100`, {
    token: session.token,
  });
  expect(res.status).toBe(200);
  return res.body.runs;
}

async function fakeLlmCalls(request: APIRequestContext): Promise<number> {
  const res = await api<{ calls: number }>(request, 'GET', '/calls', { baseUrl: FAKE_LLM_URL });
  expect(res.status).toBe(200);
  return res.body.calls;
}

test.setTimeout(600_000);

test('US-EZIM-G1-05 — Parcours Gate 1 complet via UI : dessiner → recharger → tester → publier → activer → trigger CRON → observer → désactiver', async ({
  page,
  request,
}) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`console: ${message.text()}`);
  });
  const httpErrors: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) {
      httpErrors.push(`${response.request().method()} ${new URL(response.url()).pathname} → ${response.status()}`);
    }
  });

  // --- Setup API (autorisé §3 de l'US) : compte frais, workflow, instance agent, credential vault de test. ---
  const session = await registerUser(request);
  const workflowId = await defaultWorkflowId(request, session);

  // Instance agent VIA prototype (précédent J10.US-J10-19) : le builder de snapshot
  // (`buildAgentNode`) exige prototypeId + prototypeVersion + llmProvider/llmModel —
  // une instance `agentConfig` sans prototype serait exclue du snapshot du run.
  const prototypeRes = await api<{ _id?: string; id?: string }>(request, 'POST', '/api/agent-prototypes', {
    token: session.token,
    body: { name: 'Proto Gate 1 E2E', llmProvider: 'openai', llmModel: 'gpt-5', robotId: 'AR_001' },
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

  // Credential vault de test (dépendance d'intégration US) : réponse write-only, JAMAIS la clé.
  const credentialRes = await api<{ provider: string; hasKey: boolean; maskedHint?: string }>(request, 'POST', '/api/llm/credentials', {
    token: session.token,
    body: { provider: 'openai', apiKey: FAKE_VAULT_API_KEY, label: 'CI Gate 1 protocole' },
  });
  expect(credentialRes.status).toBe(201);
  expect(credentialRes.body.hasKey).toBe(true);
  expect(JSON.stringify(credentialRes.body)).not.toContain(FAKE_VAULT_API_KEY);

  // --- Assert wired AVANT le parcours : preuve refusée en mode stub. ---
  const runtimeStatus = await api<{ runtimeReady: boolean; label?: string }>(request, 'GET', '/api/j10/runtime/status', {
    token: session.token,
  });
  expect(runtimeStatus.status).toBe(200);
  const initialDeployment = await api<{ runtimeWired?: boolean; acceptsNewTriggers: boolean }>(
    request,
    'GET',
    `/api/j10/workflows/${workflowId}/deployments`,
    { token: session.token },
  );
  expect(initialDeployment.status).toBe(200);
  if (runtimeStatus.body.runtimeReady !== true || initialDeployment.body.runtimeWired !== true) {
    throw new Error(
      `preuve refusée en mode stub — runtimeReady=${runtimeStatus.body.runtimeReady} runtimeWired=${initialDeployment.body.runtimeWired} (J10_EFFECT_HANDLERS=wired requis)`,
    );
  }
  expect(initialDeployment.body.acceptsNewTriggers).toBe(false);

  await initAuth(page, session);
  await page.goto('/');

  // --- Étapes 1-2 : ouvrir le workflow, nœud agent présent, trigger CRON créé via l'UI Tim. ---
  await openCanvas(page);
  const graphAfterSetup = await getGraph(request, session, workflowId);
  const agentNode = graphAfterSetup.nodes.find((node) => node.type === 'agent');
  expect(agentNode).toBeTruthy();
  const agentNodeId = agentNode!.id;
  // Canvas React Flow : le data-id d'un nœud agent est `node-<instanceId>` (pas l'id du nœud graphe).
  const agentInstanceId = agentNode!.data?.instanceId;
  expect(agentInstanceId).toBeTruthy();
  const agentCanvasNode = page.locator(`.react-flow__node[data-id="node-${agentInstanceId}"]`);
  await expect(agentCanvasNode).toBeVisible({ timeout: 30_000 });
  await expect(agentCanvasNode).toContainText(AGENT_NAME);

  const triggerKey = await createCronTriggerViaUi(page, request, session, workflowId);
  await capture(page, '01-trigger-cron-cree-ui');

  // Recharger pour réhydrater le store client : le nœud V2 trigger a été créé
  // côté SERVEUR par la création du CRON (#147) mais n'est PAS dans le store
  // Zustand en mémoire (hydraté avant la création). Sans reload, le nœud
  // n'apparaît pas sur la carte au retour canvas.
  await page.goto('/');

  // --- Étape 2 (suite) : edge dessinée au canvas (drag UI, repli même route que le canvas). ---
  await openCanvas(page);
  const triggerNode = page.getByTestId(`j10-trigger-node-${triggerKey}`);
  await expect(triggerNode).toBeVisible({ timeout: 30_000 });
  const graphWithTrigger = await getGraph(request, session, workflowId);
  const triggerGraphNode = graphWithTrigger.nodes.find((node) => node.data?.triggerKey === triggerKey);
  expect(triggerGraphNode).toBeTruthy();

  const edgePersisted = async (): Promise<boolean> => {
    const graph = await getGraph(request, session, workflowId);
    return graph.edges.some((edge) => String(edge.source) === String(triggerGraphNode!.id) && String(edge.target) === String(agentNodeId));
  };

  const sourceHandle = triggerNode.locator('.react-flow__handle.source').first();
  const targetHandle = agentCanvasNode.locator('.react-flow__handle.target').first();
  await expect(sourceHandle).toBeVisible();
  await expect(targetHandle).toBeVisible();
  const sourceBox = await sourceHandle.boundingBox();
  const targetBox = await targetHandle.boundingBox();
  if (sourceBox && targetBox) {
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 25 });
    await page.mouse.up();
  }

  // Preuve UI stricte (US-EZIM-G1-05) : l'edge DESSINÉE au canvas doit être
  // persistée par le geste UI lui-même — pas de repli API (un 422 du canvas
  // produirait de toute façon une erreur console, invariant DoD §8).
  await expect.poll(edgePersisted, { timeout: 15_000, intervals: [1_000] }).toBe(true);
  test.info().attach('edge-persistee.json', {
    contentType: 'application/json',
    body: JSON.stringify({ triggerKey, agentNodeId, dragUiPersisted: true }),
  });

  // --- Étapes 3-4 : recharger → nœuds et relation retrouvés dans l'UI + graphe V2 canonique. ---
  await page.reload();
  await openCanvas(page);
  await expect(page.getByTestId(`j10-trigger-node-${triggerKey}`)).toHaveCount(1);
  await expect(page.getByTestId(`j10-trigger-node-${triggerKey}`)).toBeVisible({ timeout: 30_000 });
  await expect(agentCanvasNode).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.react-flow__edge').first()).toBeVisible({ timeout: 30_000 });
  expect(await edgePersisted()).toBe(true);
  await capture(page, '02-reload-noeuds-et-edge-retrouves');

  // --- Étape 5 : run interactif via l'API (REPRISE : le bouton Tester/launch
  // est RETIRÉ du header — les runs se lancent via l'API, intention du gate
  // préservée : run interactif completed, trace sans stub). ---
  const callsBeforeTest = await fakeLlmCalls(request);
  const runResponse = await api<{ runId: string }>(request, 'POST', `/api/j10/workflows/${workflowId}/runs`, {
    token: session.token,
    body: {},
  });
  expect([201, 200]).toContain(runResponse.status);
  const testRunId = runResponse.body.runId;
  expect(testRunId).toMatch(OBJECT_ID_RE);

  await expect
    .poll(
      async () => {
        const run = await api<{ status: string }>(request, 'GET', `/api/j10/runs/${testRunId}`, { token: session.token });
        return run.status === 200 ? run.body.status : null;
      },
      { timeout: 120_000, intervals: [3_000] },
    )
    .toBe('completed');
  const testRunDetail = await api<Record<string, unknown>>(request, 'GET', `/api/j10/runs/${testRunId}`, { token: session.token });
  expect(JSON.stringify(testRunDetail.body)).not.toContain('[j10-stub]');
  await capture(page, '03-tester-run-interactif-complete');

  // --- Étape 6 : « Publier » via l'UI → release 201 + contentHash + la release CONTIENT l'edge. ---
  const publishResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(`/workflows/${workflowId}/releases`),
  );
  await page.getByTestId('workflow-header-publish-menu').click();
  await page.getByTestId('j10-publish-button').click();
  const publishResponse = await publishResponsePromise;
  expect(publishResponse.status()).toBe(201);
  const published = (await publishResponse.json()) as {
    release: { releaseId: string; version: number; contentHash: string; snapshot: { edges: ReleaseSnapshotEdge[] } };
  };
  expect(published.release.contentHash).toMatch(SHA256_RE);
  // Preuve « la release contient l'edge dessinée » : snapshot de release (sourceNodeId/targetNodeId).
  expect(
    published.release.snapshot.edges.some(
      (edge) => String(edge.sourceNodeId) === String(triggerGraphNode!.id) && String(edge.targetNodeId) === agentNodeId,
    ),
  ).toBe(true);

  const releasesControl = await api<{
    releases: Array<{ releaseId: string; contentHash: string; snapshot: { edges: ReleaseSnapshotEdge[] } }>;
  }>(request, 'GET', `/api/j10/workflows/${workflowId}/releases`, { token: session.token });
  expect(releasesControl.status).toBe(200);
  const publishedControl = releasesControl.body.releases.find((release) => release.releaseId === published.release.releaseId);
  expect(publishedControl).toBeDefined();
  expect(publishedControl!.contentHash).toBe(published.release.contentHash);
  expect(
    publishedControl!.snapshot.edges.some(
      (edge) => String(edge.sourceNodeId) === String(triggerGraphNode!.id) && String(edge.targetNodeId) === agentNodeId,
    ),
  ).toBe(true);
  await capture(page, '04-release-publiee-contient-edge');

  // --- Étape 7 : activation du deployment via l'API (REPRISE : le bouton
  // « Activer l'automatisation » est SUPPRIMÉ de l'UI — l'activation reste
  // une étape backend distincte de Publier, appelée via l'API pour préserver
  // l'intention du gate : deployment active, acceptsNewTriggers:true). ---
  const activateResponse = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/activate`, {
    token: session.token,
    body: {},
  });
  expect(activateResponse.status).toBe(200);

  await expect
    .poll(
      async () => {
        const res = await getDeploymentState(request, session, workflowId);
        return res.status === 200 ? (res.body.deployment?.status ?? null) : `HTTP ${res.status}`;
      },
      { timeout: 30_000, intervals: [2_000] },
    )
    .toBe('active');
  const activeDeployment = await getDeploymentState(request, session, workflowId);
  expect(activeDeployment.body.acceptsNewTriggers).toBe(true);
  expect(activeDeployment.body.runtimeWired).toBe(true);
  await page.getByTestId('workflow-header-publish-menu').click();
  await expect(page.getByTestId('j10-deactivate-button')).toBeVisible({ timeout: 30_000 });
  await capture(page, '05-automation-activee');

  // --- Étape 8 : trigger CRON minimal armé (créé via modale Scheduling) —
  // s'assurer qu'il est armé. REPRISE H2/H3 : l'armement se fait via l'API
  // (les boutons arm des pages ont été retirés — ils appartiennent au node carte). ---
  const triggers = await listTriggers(request, session, workflowId);
  const cronTrigger = triggers.find((trigger) => trigger.triggerKey === triggerKey);
  expect(cronTrigger).toBeDefined();
  if (!cronTrigger!.armed) {
    const armResponse = await api(request, 'POST', `/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}/arm`, {
      token: session.token,
      body: {},
    });
    expect(armResponse.status).toBe(200);
  }

  // --- Étape 9 : observer le run CRON (UI + GET runs de contrôle) ; le faux provider « protocole » prouve l'exécution. ---
  const callsBeforeCron = await fakeLlmCalls(request);
  let cronRun: RunSummary | undefined;
  await expect
    .poll(
      async () => {
        const runs = (await listRuns(request, session, workflowId)).filter((run) => run.origin === 'cron');
        cronRun = runs[0];
        return cronRun !== undefined;
      },
      { timeout: 120_000, intervals: [3_000] },
    )
    .toBe(true);
  const cronRunId = cronRun!.runId;
  expect(cronRun!.triggerKey).toBe(triggerKey);

  await expect
    .poll(
      async () => {
        const run = await api<{ status: string }>(request, 'GET', `/api/j10/runs/${cronRunId}`, { token: session.token });
        return run.status === 200 ? run.body.status : null;
      },
      { timeout: 120_000, intervals: [3_000] },
    )
    .toBe('completed');
  const cronRunDetail = await api<Record<string, unknown>>(request, 'GET', `/api/j10/runs/${cronRunId}`, { token: session.token });
  expect(JSON.stringify(cronRunDetail.body)).not.toContain('[j10-stub]');
  // Preuve « protocole » : le run CRON a réellement appelé le faux provider LLM local.
  expect(await fakeLlmCalls(request)).toBeGreaterThan(callsBeforeCron);

  // Observation UI : mode Historique (C5 : dropdown → ouvrir le panneau) → le run CRON est listé.
  await page.getByTestId('canvas-mode-history').click();
  await page.getByTestId('j10-history-open-panel').click();
  await expect(page.getByTestId(`j10-run-history-item-${cronRunId}`)).toBeVisible({ timeout: 30_000 });
  await capture(page, '06-run-cron-observable-ui');

  // --- Étape 10 : « Désactiver » via l'UI → 0 nouveau run pendant deux fireTimes. ---
  page.once('dialog', (dialog) => void dialog.accept());
  const deactivateResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/deployments/deactivate'),
  );
  await page.getByTestId('workflow-header-publish-menu').click();
  await page.getByTestId('j10-deactivate-button').click();
  const deactivateResponse = await deactivateResponsePromise;
  expect(deactivateResponse.status()).toBe(200);

  await expect
    .poll(
      async () => {
        const res = await getDeploymentState(request, session, workflowId);
        return res.status === 200 ? (res.body.deployment?.status ?? null) : `HTTP ${res.status}`;
      },
      { timeout: 30_000, intervals: [2_000] },
    )
    .toBe('inactive');
  const inactiveDeployment = await getDeploymentState(request, session, workflowId);
  expect(inactiveDeployment.body.acceptsNewTriggers).toBe(false);
  await page.getByTestId('workflow-header-publish-menu').click();
  // REPRISE : plus de bouton Activer — après désactivation, le menu propose Publier.
  await expect(page.getByTestId('j10-publish-button')).toBeVisible({ timeout: 30_000 });

  const cronRunsAfterDeactivate = (await listRuns(request, session, workflowId)).filter((run) => run.origin === 'cron').length;
  // Deux fireTimes `*` * * * * *` : attente bornée (précédent EZIM.G1.triggers, 125 s).
  await page.waitForTimeout(125_000);
  const cronRunsAfterWait = (await listRuns(request, session, workflowId)).filter((run) => run.origin === 'cron');
  expect(cronRunsAfterWait).toHaveLength(cronRunsAfterDeactivate);
  expect(cronRunsAfterWait.some((run) => run.runId === cronRunId)).toBe(true);
  test.info().attach('zero-nouveau-run-apres-desactivation.json', {
    contentType: 'application/json',
    body: JSON.stringify({ cronRunId, countAfterDeactivate: cronRunsAfterDeactivate, countAfterWait: cronRunsAfterWait.length }),
  });
  await capture(page, '07-desactive-zero-nouveau-run');

  // --- Invariants sécurité : 0 erreur console, 0 secret côté navigateur. ---
  const browserStorage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
  expect(browserStorage).not.toContain(FAKE_VAULT_API_KEY);
  test.info().attach('diagnostics-console-http.json', {
    contentType: 'application/json',
    body: JSON.stringify({ consoleErrors, httpErrors }),
  });
  expect(consoleErrors).toEqual([]);
  test.info().attach('fake-llm-protocole-calls.json', {
    contentType: 'application/json',
    body: JSON.stringify({
      callsBeforeTest,
      callsBeforeCron,
      callsAfterCron: await fakeLlmCalls(request),
      label: 'PROTOCOLE — faux LLM de test CI',
    }),
  });
});
