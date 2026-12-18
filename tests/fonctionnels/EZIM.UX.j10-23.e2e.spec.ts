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
 * Les workflowIds sont LUS DEPUIS LE DOM (`data-workflow-id` de la page
 * Scheduling / de la toolbar) — jamais déduits de `GET /api/workflows` : la page
 * et l'API doivent opérer sur LE MÊME workflow que celui affiché par l'UI.
 * La création du scheduler est attendue par POLLING API (le submit React est
 * asynchrone — pas de course avec la requête de liste).
 *
 * Chaque test enregistre un utilisateur frais (isolation + rate limiter).
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const E2E_NAMESPACE = `${Date.now()}-${process.pid}`;

interface ApiResult<T> {
  status: number;
  body: T;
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

async function openWorkflowCanvas(page: Page): Promise<string> {
  // Route PAR DÉFAUT de l'app shell : /bos/dashboard (canvas + toolbar) — un
  // page.goto('/') complet réinitialise le store de navigation. Pas de clic
  // sidebar : l'icône BOS ouvre un SOUS-MENU (BosSubMenu), pas la carte, et son
  // aria-label traduit est « Bos ».
  await page.goto('/');
  const toolbar = page.getByTestId('workflow-toolbar');
  await expect(toolbar).toBeVisible({ timeout: 30_000 });
  // Hydratation asynchrone du currentWorkflowId : poller data-workflow-id
  // (le toolbar rend immédiatement avec workflowId=null).
  await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toMatch(/^[a-f\d]{24}$/i);
  return (await toolbar.getAttribute('data-workflow-id'))!;
}

test.setTimeout(300_000);

test('US-J10-23 — Scheduling → node CRON rouge → edge persistée → suppression run (mode Historique)', async ({ page, request }) => {
  const session = await registerUser(request);
  await initAuth(page, session);

  // --- 1. Page Scheduling : création d'un scheduler via le formulaire presets ---
  const schedulingWorkflowId = await openSchedulingPage(page);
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
        const listRes = await api<{ triggers: TriggerSummary[] }>(request, 'GET', `/api/j10/workflows/${schedulingWorkflowId}/triggers`, {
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
  await expect(page.getByTestId(`j10-scheduler-block-${triggerKey}`)).toContainText('Non déployé');

  // --- 2. « ajouter au workflow » : nœud trigger persisté sur le graphe V2 ---
  await page.getByTestId(`j10-scheduler-add-${triggerKey}`).click();
  await expect
    .poll(async () => {
      const graph = await api<{ nodes: GraphNode[] }>(request, 'GET', `/api/workflows/${schedulingWorkflowId}/v2/graph`, {
        token: session.token,
      });
      return graph.status === 200 && graph.body.nodes.some((node) => node.data?.triggerKey === triggerKey);
    })
    .toBe(true);

  // --- 3. Node CRON ROUGE visible sur la carte, handles source + target ---
  const canvasWorkflowId = await openWorkflowCanvas(page);
  const triggerNode = page.getByTestId(`j10-trigger-node-${triggerKey}`);
  await expect(triggerNode).toBeVisible({ timeout: 30_000 });
  await expect(triggerNode).toContainText('E2E J10-23 scheduler');
  await expect(triggerNode.locator('.react-flow__handle')).toHaveCount(2);

  // --- 4. Lien vers un node agent : edge V2 persistée, reload OK ---
  // Le graphe est celui du workflow AFFICHÉ par la carte.
  const graphWorkflowId = canvasWorkflowId;
  const graphBefore = await api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(request, 'GET', `/api/workflows/${graphWorkflowId}/v2/graph`, {
    token: session.token,
  });
  expect(graphBefore.status).toBe(200);
  let agentNode = graphBefore.body.nodes.find((node) => node.type === 'agent');
  if (!agentNode) {
    const created = await api<{ node: GraphNode }>(request, 'POST', `/api/workflows/${graphWorkflowId}/v2/nodes`, {
      token: session.token,
      body: {
        nodeType: 'agent',
        position: { x: 640, y: 320 },
        uiConfig: { label: 'Agent E2E J10-23' },
        nodeData: { label: 'Agent E2E J10-23', robotId: 'BOS' },
      },
    });
    expect(created.status).toBe(201);
    agentNode = created.body.node;
    await page.reload();
    await expect(page.getByTestId('workflow-toolbar')).toBeVisible({ timeout: 30_000 });
  }
  const triggerGraphNode = graphBefore.body.nodes.find((node) => node.data?.triggerKey === triggerKey);
  expect(triggerGraphNode).toBeTruthy();

  const sourceHandle = triggerNode.locator('.react-flow__handle.source').first();
  const targetHandle = page
    .locator('[data-arc-agent-node="shell"]:not([data-testid^="j10-trigger-node-"]) .react-flow__handle.target')
    .first();
  await expect(sourceHandle).toBeVisible();
  await expect(targetHandle).toBeVisible();
  const sourceBox = await sourceHandle.boundingBox();
  const targetBox = await targetHandle.boundingBox();
  if (!sourceBox || !targetBox) throw new Error('Poignées introuvables pour la connexion');
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 25 });
  await page.mouse.up();

  // Edge persistée côté serveur (même route que le canvas).
  await expect
    .poll(async () => {
      const graph = await api<{ edges: GraphEdge[] }>(request, 'GET', `/api/workflows/${graphWorkflowId}/v2/graph`, {
        token: session.token,
      });
      return (
        graph.status === 200 &&
        graph.body.edges.some(
          (edge) => String(edge.source) === String(triggerGraphNode!.id) && String(edge.target) === String(agentNode!.id),
        )
      );
    })
    .toBe(true);

  // Reload : l'edge et le node CRON rouge sont toujours là.
  await page.reload();
  await expect(page.getByTestId(`j10-trigger-node-${triggerKey}`)).toBeVisible({ timeout: 30_000 });
  const graphAfterReload = await api<{ edges: GraphEdge[] }>(request, 'GET', `/api/workflows/${graphWorkflowId}/v2/graph`, {
    token: session.token,
  });
  expect(
    graphAfterReload.body.edges.some(
      (edge) => String(edge.source) === String(triggerGraphNode!.id) && String(edge.target) === String(agentNode!.id),
    ),
  ).toBe(true);

  // --- 5. Suppression d'un run terminal depuis l'historique (mode Historique) ---
  // Le run est créé sur LE workflow affiché par la carte (toolbar data-workflow-id).
  const runCreate = await api<{ runId: string }>(request, 'POST', `/api/j10/workflows/${graphWorkflowId}/runs`, {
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

  // Mode Historique : la liste des runs s'affiche sans bouton dédié.
  await page.getByTestId('canvas-mode-history').click();
  const historyItem = page.getByTestId(`j10-run-history-item-${runId}`);
  await expect(historyItem).toBeVisible({ timeout: 30_000 });

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId(`j10-run-delete-${runId}`).click();
  await expect(historyItem).toHaveCount(0);

  // 2e DELETE → 404 RUN_NOT_FOUND (idempotence de la suppression).
  const secondDelete = await api<{ code?: string }>(request, 'DELETE', `/api/j10/workflows/${graphWorkflowId}/runs/${runId}`, {
    token: session.token,
  });
  expect(secondDelete.status).toBe(404);
  expect(secondDelete.body.code).toBe('RUN_NOT_FOUND');
});
