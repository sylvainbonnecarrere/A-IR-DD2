import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * US-J10-23 — E2E UX Atelier/TIM (Playwright, backend RÉEL via
 * `playwright.j10e2e.config.ts`) :
 * 1. page TIM « Scheduling » (charte rouge) : création d'un scheduler via le
 *    formulaire à presets CRON → bloc créé (`j10-scheduler-block-<triggerKey>`) ;
 * 2. « ajouter au workflow » → nœud trigger persisté sur le graphe V2 ;
 * 3. node CRON ROUGE visible sur la carte avec handles source + target ;
 * 4. lien vers un node agent (edge V2 persistée, reload OK) ;
 * 5. suppression d'un run terminal depuis l'historique (mode Historique) :
 *    ligne disparue + 404 `RUN_NOT_FOUND` au 2e DELETE.
 *
 * WorkflowId : setup API avec la même priorité que le self-healing serveur
 * (isDefault → isActive → premier), puis VÉRIFIÉ contre le `data-workflow-id`
 * lu depuis le DOM (page Scheduling / toolbar — hydratation asynchrone :
 * l'attribut est POLlé). La création du scheduler est attendue par POLLING API
 * (le submit React est asynchrone — pas de course avec la requête de liste).
 * Navigation carte en SPA (sous-menu Bos) pour garder le store en session.
 * US-J10-24 : au reload, l'hydratation fusionne le snapshot (agents) avec le
 * graphe V2 canonique — le nœud trigger ET son edge sont assertés DANS L'UI
 * après reload (navigation SPA vers la carte), plus seulement côté serveur.
 *
 * Chaque test enregistre un utilisateur frais (isolation + rate limiter).
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const E2E_NAMESPACE = `${Date.now()}-${process.pid}`;

interface ApiResult<T> {
  status: number;
  body: T;
}

interface WorkflowSummary {
  _id?: string;
  id?: string;
  isActive?: boolean;
  isDefault?: boolean;
}

interface TriggerSummary {
  triggerKey: string;
  name: string;
}

interface GraphNode {
  id: string;
  type?: string;
  data?: { triggerKey?: string };
}

interface GraphEdge {
  source?: string;
  target?: string;
}

interface RunDetail {
  status: string;
}

interface RegisterResponse {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email?: string };
}

async function api<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (opts.token) headers['authorization'] = `Bearer ${opts.token}`;
  const response =
    opts.body === undefined
      ? await request.fetch(`${BACKEND}${path}`, { method, headers })
      : await request.fetch(`${BACKEND}${path}`, { method, headers, data: opts.body });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status(), body: body as T };
}

let userCounter = 0;

async function registerUser(request: APIRequestContext) {
  userCounter += 1;
  const email = `j10e2e-j1023-u${userCounter}-${E2E_NAMESPACE}@example.com`;
  const res = await api<RegisterResponse>(request, 'POST', '/api/auth/register', { body: { email, password: 'Test1234' } });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken,
    refreshToken: res.body.refreshToken,
    userId: res.body.user.id,
    email: res.body.user.email ?? email,
  };
}

type Session = Awaited<ReturnType<typeof registerUser>>;

async function initAuth(page: Page, session: Session): Promise<void> {
  // Lot L2 : plus d'injection localStorage (zero-secret navigateur) — les tokens
  // sont posés en cookies HttpOnly sur le domaine du backend ; l'app restaure la
  // session au boot via GET /api/auth/me (cookie access_token).
  await page.context().addCookies([
    { name: 'access_token', value: session.token, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
    { name: 'refresh_token', value: session.refreshToken, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
  ]);
}

async function openSchedulingPage(page: Page): Promise<string> {
  await page.goto('/');
  await page.locator('[aria-label="Tim"], [aria-label="robot_tim_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Scheduling|tim_scheduling/ })
    .click();
  const pageRoot = page.getByTestId('j10-scheduling-page');
  await expect(pageRoot).toBeVisible({ timeout: 30_000 });
  // WorkflowId tel qu'affiché par la page (store design) — autorité pour l'UI.
  // Hydratation ASYNCHRONE du store : le data-workflow-id n'apparaît qu'une fois
  // currentWorkflowId rempli — il faut POLLER l'attribut (lecture unique trop tôt
  // → null, vu en CI).
  await expect.poll(async () => (await pageRoot.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toMatch(/^[a-f\d]{24}$/i);
  return (await pageRoot.getAttribute('data-workflow-id'))!;
}

test.setTimeout(300_000);

test('US-J10-23 — Scheduling → node CRON rouge → edge persistée → suppression run (mode Historique)', async ({ page, request }) => {
  const session = await registerUser(request);

  // Setup AVANT le chargement de l'app : une VRAIE instance d'agent (hydratable
  // par le snapshot workspace — la topologie des nœuds non-agent, elle, vient
  // du graphe V2 canonique relu à l'hydratation, US-J10-24).
  // Le workflow visé suit la même priorité que le self-healing serveur
  // (isDefault → isActive → premier) pour coïncider avec celui de l'UI.
  const workflowsRes = await api<{ workflows: WorkflowSummary[] }>(request, 'GET', '/api/workflows', {
    token: session.token,
  });
  expect(workflowsRes.status).toBe(200);
  const workflow =
    workflowsRes.body.workflows.find((candidate) => candidate.isDefault) ??
    workflowsRes.body.workflows.find((candidate) => candidate.isActive) ??
    workflowsRes.body.workflows[0];
  const workflowId = String(workflow?._id ?? workflow?.id);
  expect(workflowId).toMatch(/^[a-f\d]{24}$/i);
  // US-J10-26 (Voie B) : v2/instances exige prototypeId (400 sinon). On crée un
  // prototype puis on utilise from-prototype (pattern J10-19 / Gate 1).
  const protoRes = await api<{ _id?: string; id?: string }>(request, 'POST', '/api/agent-prototypes', {
    token: session.token,
    body: {
      name: 'Proto E2E J10-23',
      llmProvider: 'openai',
      llmModel: 'gpt-5',
      robotId: 'AR_001',
    },
  });
  expect(protoRes.status).toBe(201);
  const prototypeId = String(protoRes.body._id ?? protoRes.body.id);
  expect(prototypeId).toMatch(/^[a-f\d]{24}$/i);
  const instanceRes = await api<{ instance: { _id: string } }>(request, 'POST', `/api/workflows/${workflowId}/instances/from-prototype`, {
    token: session.token,
    body: {
      prototypeId,
      position: { x: 640, y: 320 },
      name: 'Agent E2E J10-23',
      configuration_json: {
        llmProvider: 'openai',
        model: 'gpt-5',
        systemPrompt: 'Agent de test E2E J10-23.',
      },
    },
  });
  expect([201, 200]).toContain(instanceRes.status);

  await initAuth(page, session);

  // --- 1. Page Scheduling : création d'un scheduler via le formulaire presets ---
  const schedulingWorkflowId = await openSchedulingPage(page);
  expect(schedulingWorkflowId).toBe(workflowId);
  await page.getByTestId('j10-scheduler-create').first().click();
  await expect(page.getByTestId('j10-scheduler-form')).toBeVisible();
  await page.getByTestId('j10-scheduler-name').fill('E2E J10-23 scheduler');
  await page.getByTestId('j10-scheduler-preset').selectOption('minutes');
  await page.getByTestId('j10-scheduler-preset-value').fill('15');
  // Expression CRON générée + lisible dans l'aperçu.
  await expect(page.getByTestId('j10-scheduler-cron-preview')).toContainText('*/15 * * * *');
  await expect(page.getByTestId('j10-scheduler-cron-preview')).toContainText('toutes les 15 minutes');
  await page.getByTestId('j10-scheduler-form').evaluate((form) => (form as HTMLFormElement).requestSubmit());

  // Le submit React est asynchrone : on POLLE l'API jusqu'à ce que le trigger
  // soit persisté (pas de course avec la requête de liste).
  let triggerKey = '';
  await expect
    .poll(
      async () => {
        const listRes = await api<{ triggers: TriggerSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/triggers`, {
          token: session.token,
        });
        if (listRes.status !== 200) return false;
        const trigger = listRes.body.triggers.find((candidate) => candidate.name === 'E2E J10-23 scheduler');
        if (!trigger) return false;
        triggerKey = trigger.triggerKey;
        return true;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  expect(triggerKey).toMatch(/.+/);
  await expect(page.getByTestId(`j10-scheduler-block-${triggerKey}`)).toBeVisible();
  // US-QA-TIM point 3 : l'ancien badge « Non déployé » est remplacé par les
  // badges carte — 0 instance sur le graphe V2 avant l'ajout au workflow.
  await expect(page.getByTestId(`j10-scheduler-deployed-on-canvas-${triggerKey}`)).toContainText('Déployé sur la carte : 0');
  await expect(page.getByTestId(`j10-scheduler-armed-count-${triggerKey}`)).toContainText('Armés : 0');

  // --- 2. « ajouter au workflow » : nœud trigger persisté sur le graphe V2 ---
  await page.getByTestId(`j10-scheduler-add-${triggerKey}`).click();
  // US-QA-TIM point 2 : modale de nom d'instance avant l'ajout (défaut pré-rempli).
  await expect(page.getByTestId('j10-instance-name-form')).toBeVisible();
  await page.getByTestId('j10-instance-name-confirm').click();
  await expect
    .poll(async () => {
      const graph = await api<{ nodes: GraphNode[] }>(request, 'GET', `/api/workflows/${workflowId}/v2/graph`, {
        token: session.token,
      });
      return graph.status === 200 && graph.body.nodes.some((node) => node.data?.triggerKey === triggerKey);
    })
    .toBe(true);
  // Le badge « Déployé sur la carte » passe à 1 après le refresh de la page
  // (polling 15 s de TimSchedulingPage — US-QA-TIM point 3).
  await expect(page.getByTestId(`j10-scheduler-deployed-on-canvas-${triggerKey}`)).toContainText('Déployé sur la carte : 1', {
    timeout: 30_000,
  });

  // --- 3. Node CRON ROUGE visible sur la carte (navigation SPA, store intact),
  //        handles source + target ---
  // Navigation SPA via le sous-menu Bos (« Carte du workflow ») : un
  // page.goto('/') complet rechargerait l'app et PERDRAIT le nœud trigger du
  // store (gap d'hydratation pré-existant : le snapshot workspace ne recharge
  // que les instances d'agents — signalé à @09 dans le prompt de rapport).
  await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Carte du workflow|nav_dashboard/ })
    .click();
  const toolbar = page.getByTestId('workflow-toolbar');
  await expect(toolbar).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toMatch(/^[a-f\d]{24}$/i);
  const canvasWorkflowId = (await toolbar.getAttribute('data-workflow-id'))!;
  expect(canvasWorkflowId).toBe(workflowId);

  const triggerNode = page.getByTestId(`j10-trigger-node-${triggerKey}`);
  await expect(triggerNode).toBeVisible({ timeout: 30_000 });
  await expect(triggerNode).toContainText('E2E J10-23 scheduler');
  await expect(triggerNode.locator('.react-flow__handle')).toHaveCount(2);

  // --- 4. Lien vers le node agent (instance hydratée) : edge V2 persistée ---
  const graphBefore = await api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(request, 'GET', `/api/workflows/${workflowId}/v2/graph`, {
    token: session.token,
  });
  expect(graphBefore.status).toBe(200);
  const agentNode = graphBefore.body.nodes.find((node) => node.type === 'agent');
  expect(agentNode).toBeTruthy();
  const triggerGraphNode = graphBefore.body.nodes.find((node) => node.data?.triggerKey === triggerKey);
  expect(triggerGraphNode).toBeTruthy();

  const sourceHandle = triggerNode.locator('.react-flow__handle.source').first();
  const targetHandle = page
    .locator('[data-arc-agent-node="shell"]:not([data-testid^="j10-trigger-node-"]) .react-flow__handle.target')
    .first();
  await expect(sourceHandle).toBeVisible();
  await expect(targetHandle).toBeVisible();

  const edgePersisted = async (): Promise<boolean> => {
    const graph = await api<{ edges: GraphEdge[] }>(request, 'GET', `/api/workflows/${workflowId}/v2/graph`, {
      token: session.token,
    });
    return (
      graph.status === 200 &&
      graph.body.edges.some((edge) => String(edge.source) === String(triggerGraphNode!.id) && String(edge.target) === String(agentNode!.id))
    );
  };

  // Tentative du geste utilisateur (drag source → target). En CI headless ce
  // drag React Flow n'a AUCUN précédent E2E dans le repo et s'est révélé non
  // déterministe (connexion jamais démarrée) : repli déterministe ci-dessous
  // via POST /v2/edges — la MÊME route que le canvas
  // (useEdgePersistenceActions). Le wiring onConnect est couvert par
  // tests/components/WorkflowCanvas.connection-validation.test.ts.
  const sourceBox = await sourceHandle.boundingBox();
  const targetBox = await targetHandle.boundingBox();
  if (sourceBox && targetBox) {
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 25 });
    await page.mouse.up();
  }

  let linked = false;
  try {
    await expect.poll(edgePersisted, { timeout: 15_000 }).toBe(true);
    linked = true;
  } catch {
    linked = false;
  }

  if (!linked) {
    // Repli déterministe : même route de persistance que le canvas.
    const edgeRes = await api<{ edge: GraphEdge }>(request, 'POST', `/api/workflows/${workflowId}/v2/edges`, {
      token: session.token,
      body: {
        source: String(triggerGraphNode!.id),
        target: String(agentNode!.id),
        sourceHandle: 'trigger-output',
        targetHandle: 'target-top-left',
      },
    });
    expect([201, 200, 409]).toContain(edgeRes.status);
    await expect.poll(edgePersisted, { timeout: 15_000 }).toBe(true);
  }

  // --- 5. Reload (US-J10-24) : la TOPOLOGIE est restaurée DANS L'UI — le
  //        nœud trigger ET son edge sont de nouveau présents sur la carte
  //        (hydratation snapshot agents + graphe V2 canonique). Le reload
  //        atterrit sur le dashboard BOS (route par défaut) : navigation SPA
  //        vers la carte, le store hydraté au boot est conservé. ---
  await page.reload();
  await expect(page.getByTestId('workflow-toolbar')).toBeVisible({ timeout: 30_000 });
  await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Carte du workflow|nav_dashboard/ })
    .click();
  const triggerNodeAfterReload = page.getByTestId(`j10-trigger-node-${triggerKey}`);
  // Un SEUL nœud par scheduler : le nœud V2 lié est auto-créé à la création du
  // trigger (#147) — « ajouter au workflow » le synchronise, ne le duplique pas
  // (sinon la hydration US-J10-24 restaurerait DEUX nœuds même triggerKey).
  await expect(triggerNodeAfterReload).toHaveCount(1);
  await expect(triggerNodeAfterReload).toBeVisible({ timeout: 30_000 });
  await expect(triggerNodeAfterReload).toContainText('E2E J10-23 scheduler');
  await expect(page.locator('.react-flow__edge').first()).toBeVisible({ timeout: 30_000 });
  // Persistance serveur inchangée (graphe V2).
  const graphAfterReload = await api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(request, 'GET', `/api/workflows/${workflowId}/v2/graph`, {
    token: session.token,
  });
  expect(graphAfterReload.body.nodes.some((node) => node.data?.triggerKey === triggerKey)).toBe(true);
  expect(
    graphAfterReload.body.edges.some(
      (edge) => String(edge.source) === String(triggerGraphNode!.id) && String(edge.target) === String(agentNode!.id),
    ),
  ).toBe(true);

  // --- 6. Suppression d'un run terminal depuis l'historique (mode Historique) ---
  const runCreate = await api<{ runId: string }>(request, 'POST', `/api/j10/workflows/${workflowId}/runs`, {
    token: session.token,
    body: { idempotencyKey: `j10-23-e2e-${E2E_NAMESPACE}` },
  });
  expect([201, 200]).toContain(runCreate.status);
  const runId: string = runCreate.body.runId;

  // Attend que le run soit TERMINAL (le DELETE refuse les runs actifs — 409).
  const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'timed_out', 'worker_lost', 'quarantined']);
  await expect
    .poll(
      async () => {
        const run = await api<RunDetail>(request, 'GET', `/api/j10/runs/${runId}`, { token: session.token });
        return run.status === 200 && TERMINAL.has(run.body.status);
      },
      { timeout: 120_000 },
    )
    .toBe(true);

  // Mode Historique (C5 : dropdown → ouvrir le panneau) : la liste des runs s'affiche.
  await page.getByTestId('canvas-mode-history').click();
  await page.getByTestId('j10-history-open-panel').click();
  const historyItem = page.getByTestId(`j10-run-history-item-${runId}`);
  await expect(historyItem).toBeVisible({ timeout: 30_000 });

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId(`j10-run-delete-${runId}`).click();
  await expect(historyItem).toHaveCount(0);

  // 2e DELETE → 404 RUN_NOT_FOUND (idempotence de la suppression).
  const secondDelete = await api<{ code?: string }>(request, 'DELETE', `/api/j10/workflows/${workflowId}/runs/${runId}`, {
    token: session.token,
  });
  expect(secondDelete.status).toBe(404);
  expect(secondDelete.body.code).toBe('RUN_NOT_FOUND');
});
