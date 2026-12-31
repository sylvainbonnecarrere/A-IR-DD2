import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';

/**
 * US-J10-E08 — JALON 5 / E5 « Replay global WF-01…WF-13 » (audit v3 §8).
 *
 * Spec d'agrégation : CHAQUE gate WF-01…WF-13 a un test nommé ci-dessous,
 * exécuté dans le job CI dédié `j10-e2e-wf-replay-global` (projet Playwright
 * `chromium-wf-replay`). Les specs détaillées par jalon restent la preuve
 * complète : EZIM.Jalon1 (WF-01/12/13), EZIM.Jalon2 (WF-02…08),
 * EZIM.Jalon3 (WF-10), EZIM.Jalon4 (WF-11/12), Gate 1 / Gate 2.
 *
 * WF-09 est REPORTÉE (GATE-JALON-2-VALIDATION.md §5) : le test named prouve
 * l'absence du type `Error Trigger` (aucun node de ce type dans le graphe,
 * état workshop sans activation automatique).
 *
 * Backend RÉEL via `playwright.j10e2e.config.ts` (projet chromium-wf-replay,
 * runtime stub — les états non atteignables via l'API sont SEED en MongoDB,
 * pattern WF-05 Jalon 2). Non exécutable en local Windows : la CI Linux fait
 * foi.
 *
 * Patterns d'authentification/navigations ALIGNÉS sur les specs qui passent :
 * - `initAuth` via `page.addInitScript` + `auth_data_v1` localStorage ;
 * - l'app n'a PAS de routing URL : navigation via la sidebar (store Zustand) ;
 * - `selectWorkflow` avant d'ouvrir le canvas du workflow créé (sinon le
 *   workflow par défaut de l'inscription est résolu).
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const E2E_NAMESPACE = `${Date.now()}-${process.pid}`;
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const MONGODB_URI = process.env.MONGODB_URI ?? process.env.J10_E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27018/irdd-j10-e2e';

interface ApiResult<T> {
  status: number;
  body: T;
}

interface RegisterResponse {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email?: string };
}

interface WorkflowResponse {
  _id: string;
  name: string;
  [key: string]: unknown;
}

interface DeploymentResponse {
  deployment: {
    deploymentId: string;
    workflowId: string;
    status: string;
    lifecycleState?: string;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
}

async function api<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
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
  const email = `j10e2e-j5-u${userCounter}-${E2E_NAMESPACE}@example.com`;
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

async function createWorkflow(request: APIRequestContext, token: string, name: string): Promise<string> {
  const res = await api<WorkflowResponse>(request, 'POST', '/api/workflows', { token, body: { name, description: 'Jalon 5 E2E' } });
  expect([200, 201]).toContain(res.status);
  return res.body._id;
}

async function selectWorkflow(request: APIRequestContext, token: string, workflowId: string): Promise<void> {
  const res = await api(request, 'POST', `/api/workflows/${workflowId}/select`, { token, body: {} });
  expect([200, 201]).toContain(res.status);
}

async function getLifecycleState(request: APIRequestContext, token: string, workflowId: string): Promise<string | null> {
  const res = await api<DeploymentResponse>(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token });
  if (res.status !== 200) return null;
  return res.body.deployment?.lifecycleState ?? null;
}

/** Mode de sauvegarde utilisateur (WF-03) : manuel (défaut) ou auto. */
async function setSaveMode(request: APIRequestContext, token: string, mode: 'manual' | 'auto'): Promise<void> {
  const res = await api(request, 'PUT', '/api/user-settings', { token, body: { preferences: { saveMode: mode } } });
  expect([200, 204]).toContain(res.status);
}

/**
 * Seed un déploiement avec un lifecycleState donné directement en MongoDB
 * (runtime stub en CI : les états published_partial / publish_failed /
 * disabled ne sont pas atteignables via l'API). Le serveur retourne le champ
 * persisté via resolveLifecycleState (workflowLifecycle.contract.ts).
 */
async function seedDeployment(workflowId: string, lifecycleState: string, status: string): Promise<void> {
  const client = new MongoClient(MONGODB_URI);
  try {
    await client.connect();
    const collection = client.db().collection('workflow_deployments');
    await collection.updateOne(
      { workflowId: new ObjectId(workflowId) },
      {
        $set: {
          deploymentId: new ObjectId(),
          workflowId: new ObjectId(workflowId),
          status,
          activeReleaseId: null,
          maxConcurrentRuns: 1,
          killSwitch: false,
          lifecycleState,
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    );
  } finally {
    await client.close();
  }
}

/** Ouvre la Carte des Workflows et attend que le toolbar ait résolu un workflow. */
async function openWorkflowCanvas(page: Page): Promise<void> {
  await page.goto('/');
  const toolbar = page.getByTestId('workflow-toolbar');
  await expect(toolbar).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toMatch(OBJECT_ID_RE);
}

test.describe('Jalon 5 / E5 — Replay global WF-01…WF-13 (US-J10-E08)', () => {
  test.setTimeout(300_000);

  test('WF-01 — header épuré : triplet Atelier | Publication | Historique, badges techniques absents', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `WF01-${E2E_NAMESPACE}`);
    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // Triplet strict présent.
    await expect(page.getByTestId('canvas-mode-atelier')).toBeVisible();
    await expect(page.getByTestId('workflow-header-publish-menu')).toBeVisible();
    await expect(page.getByTestId('canvas-mode-history')).toBeVisible();
    // Badges/zones techniques RETIRÉS du header (v3 §4.1).
    await expect(page.getByTestId('workflow-connection-led')).toHaveCount(0);
    await expect(page.getByTestId('j10-runtime-status-badge')).toHaveCount(0);
    const toolbar = page.getByTestId('workflow-toolbar');
    await expect(toolbar).not.toContainText('Runtime bloqué');
    await expect(toolbar).not.toContainText("Arrêt d'urgence");
    // Bandeau global « Workflow Actuel » présent.
    await expect(page.getByTestId('global-workflow-banner')).toBeVisible();
  });

  test('WF-02 — mode manuel : bouton S cliquable en workshop, clic émet la sauvegarde', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF02-${E2E_NAMESPACE}`);
    await selectWorkflow(request, session.token, workflowId);
    await setSaveMode(request, session.token, 'manual');
    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // Mode manuel + workshop modifiable → bouton S cliquable.
    const saveBtn = page.getByTestId('workflow-save-button');
    await expect(saveBtn).toBeVisible();
    await expect(saveBtn).toBeEnabled();
    await expect(saveBtn).toHaveAttribute('data-dirty', /^(true|false)$/);

    // Clic S → la requête de sauvegarde est émise (chaîne manuelle complète).
    const saveResponsePromise = page.waitForResponse(
      (response) => response.request().method() === 'PUT' && new URL(response.url()).pathname === `/api/workflows/${workflowId}`,
      { timeout: 15000 },
    );
    await saveBtn.click();
    const saveResponse = await saveResponsePromise;
    expect(saveResponse.status()).toBeGreaterThanOrEqual(200);
    // Le bouton redevient utilisable après la réponse.
    await expect(saveBtn).toBeEnabled();
  });

  test('WF-03 — mode auto-save : loader discret (workflow-save-indicator) à la place du bouton S', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `WF03-${E2E_NAMESPACE}`);
    // US-QA point 4 (PR #193) : pour un utilisateur AUTHENTIFIÉ, la pref API
    // (`PUT /api/user-settings`) EST la source de vérité — `useSaveMode`
    // (monté par `useWorkflowSave`) la charge au montage du canvas et la
    // propage au store du bouton S. Le localStorage `guest_save_mode` n'est
    // plus le fallback des authentifiés : configurer le mode via l'API.
    await setSaveMode(request, session.token, 'auto');
    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // Mode auto + modifiable (workshop, fallback deployment null) → loader
    // discret non cliquable, PAS de bouton S.
    await expect(page.getByTestId('workflow-save-indicator')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('workflow-save-button')).toHaveCount(0);
  });

  test('WF-04 — échec de sauvegarde (HTTP 500) : isDirty maintenu, relance possible', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF04-${E2E_NAMESPACE}`);
    await selectWorkflow(request, session.token, workflowId);
    await setSaveMode(request, session.token, 'manual');
    await initAuth(page, session);

    // Mock : la route de sauvegarde répond 500.
    await page.route(`**/api/workflows/${workflowId}`, (route) => {
      if (route.request().method() === 'PUT') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"save failed"}' });
      }
      return route.continue();
    });

    await openWorkflowCanvas(page);
    const saveBtn = page.getByTestId('workflow-save-button');
    await expect(saveBtn).toBeVisible();

    const saveResponsePromise = page.waitForResponse(
      (response) => response.request().method() === 'PUT' && new URL(response.url()).pathname === `/api/workflows/${workflowId}`,
      { timeout: 15000 },
    );
    await saveBtn.click();
    const saveResponse = await saveResponsePromise;
    expect(saveResponse.status()).toBe(500);

    // WF-04 : toast rouge + isDirty maintenu (data-dirty=true) + relance possible.
    await expect(page.locator('[data-testid="notification-toast"][data-tone="red"]').first()).toBeVisible({
      timeout: 15000,
    });
    await expect(saveBtn).toHaveAttribute('data-dirty', 'true');
    await expect(saveBtn).toBeEnabled();
  });

  test('WF-05 — disabled → Activer l’atelier → workshop', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF05-${E2E_NAMESPACE}`);
    // Seed disabled (runtime stub : activation API refusée 422).
    await seedDeployment(workflowId, 'disabled', 'inactive');
    await expect.poll(async () => getLifecycleState(request, session.token, workflowId), { timeout: 15000 }).toBe('disabled');

    await initAuth(page, session);
    await page.goto('/');
    await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
    await page
      .locator('button')
      .filter({ hasText: /Gérer ses workflows|manage_workflows|bos_workflows/ })
      .first()
      .click();

    const activateBtn = page.getByTestId(`j10-activate-atelier-${workflowId}`);
    await expect(activateBtn).toBeVisible({ timeout: 15000 });
    await activateBtn.click();
    await expect.poll(async () => getLifecycleState(request, session.token, workflowId), { timeout: 15000 }).toBe('workshop');
  });

  test('WF-06 — flushBeforePublish : POST /releases émis au clic Publier, état résolu après reload', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF06-${E2E_NAMESPACE}`);
    await selectWorkflow(request, session.token, workflowId);
    await initAuth(page, session);
    await openWorkflowCanvas(page);

    const toolbar = page.getByTestId('workflow-toolbar');
    await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 15000 }).toBe(workflowId);

    const publishResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(`/workflows/${workflowId}/releases`),
      { timeout: 15000 },
    );
    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toHaveAttribute('data-state', 'workshop');
    await publishMenu.click();
    await page.getByTestId('j10-publish-button').click();

    // Graphe vide → 422 RELEASE_GRAPH_INVALID ; le backend réinitialise en workshop.
    const publishResponse = await publishResponsePromise;
    expect(publishResponse.status()).toBe(422);
    await expect.poll(async () => getLifecycleState(request, session.token, workflowId), { timeout: 15000 }).toBe('workshop');

    // Continuité après reload : l'état se résout (workshop), jamais « inconnu ».
    await page.reload();
    await openWorkflowCanvas(page);
    await expect(page.getByTestId('workflow-header-publish-menu')).toHaveAttribute('data-state', 'workshop', {
      timeout: 30000,
    });
  });

  test('WF-07 — published_partial : diode orange, lecture seule (S verrouillé), action Désactiver', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF07-${E2E_NAMESPACE}`);
    await selectWorkflow(request, session.token, workflowId);
    await seedDeployment(workflowId, 'published_partial', 'active');
    await initAuth(page, session);
    await openWorkflowCanvas(page);

    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toHaveAttribute('data-state', 'published_partial', { timeout: 30000 });
    await expect(page.getByTestId('j10-publish-state-published_partial')).toBeVisible();
    // Lecture seule : pastille S verrouillée grise.
    await expect(page.getByTestId('workflow-save-indicator')).toHaveAttribute('data-state', 'locked');
    // Menu : action Désactiver présente (retour à l'édition après désactivation).
    await publishMenu.click();
    await expect(page.getByTestId('j10-deactivate-button')).toBeVisible();
  });

  test('WF-08 — publish_failed : diode rouge, Atelier modifiable, action Publier (ré-essai)', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF08-${E2E_NAMESPACE}`);
    await selectWorkflow(request, session.token, workflowId);
    await seedDeployment(workflowId, 'publish_failed', 'active');
    await initAuth(page, session);
    await openWorkflowCanvas(page);

    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toHaveAttribute('data-state', 'publish_failed', { timeout: 30000 });
    await expect(page.getByTestId('j10-publish-state-publish_failed')).toBeVisible();
    // Atelier modifiable : le bouton S n'est PAS verrouillé en mode manuel.
    await expect(page.getByTestId('workflow-save-button')).toBeVisible();
    // Menu : action Publier (ré-essai de publication selon le modèle REPRISE).
    await publishMenu.click();
    await expect(page.getByTestId('j10-publish-button')).toBeVisible();
  });

  test('WF-09 (reportée) — aucun type Error Trigger : graphe sans ce type, état workshop sans auto-activation', async ({
    page,
    request,
  }) => {
    // WF-09 REPORTÉE (GATE-JALON-2-VALIDATION.md §5) : le test prouve l'ABSENCE
    // du concept — aucun node `error_trigger` dans le graphe V2 et le workflow
    // reste en workshop sans activation automatique.
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF09-${E2E_NAMESPACE}`);
    const graph = await api(request, 'GET', `/api/workflows/${workflowId}/v2/graph`, { token: session.token });
    expect(graph.status).toBe(200);
    expect(JSON.stringify(graph.body).toLowerCase()).not.toContain('error_trigger');
    // Contrat réel du cycle de vie : un workflow fraîchement créé n'a AUCUNE
    // ligne de déploiement → getLifecycleState retourne null (jamais publié).
    // L'UI fallback sur workshop (« À publier ») via useWorkflowLifecycle —
    // asserté ci-dessous sur le menu. 'workshop' accepté aussi si un
    // déploiement a été créé entre-temps par un chemin backend.
    const lifecycleState = await getLifecycleState(request, session.token, workflowId);
    expect([null, 'workshop']).toContain(lifecycleState);

    await initAuth(page, session);
    await openWorkflowCanvas(page);
    await expect(page.getByTestId('workflow-header-publish-menu')).toHaveAttribute('data-state', 'workshop', {
      timeout: 30000,
    });
  });

  test('WF-10 — Historique dans le flux : dropdown avec Snapshot en haut, panneau non absolute', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `WF10-${E2E_NAMESPACE}`);
    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // Dropdown Historique : bouton Snapshot en première position (C5).
    await page.getByTestId('canvas-mode-history').click();
    const dropdown = page.getByTestId('canvas-history-dropdown');
    await expect(dropdown).toBeVisible();
    await expect(page.getByTestId('j10-snapshot-button')).toBeVisible();

    // Ouverture du panneau Historique : dans le flux, JAMAIS position absolute (P10).
    await page.getByTestId('j10-history-open-panel').click();
    const panel = page.getByTestId('j10-snapshots-panel');
    await expect(panel).toBeVisible({ timeout: 30000 });
    const position = await panel.evaluate((el) => getComputedStyle(el).position);
    expect(position).not.toBe('absolute');
  });

  test('WF-11 — Monitoring Live (BOS) : 2 onglets, onglet 1 peuplé, Arrêt d’urgence confiné', async ({ page, request }) => {
    const session = await registerUser(request);
    await initAuth(page, session);
    await page.goto('/');

    await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
    await page
      .locator('button, a')
      .filter({ hasText: /Monitoring Live|bos_monitoring_live/ })
      .first()
      .click();

    await expect(page.getByTestId('j10-monitoring-live')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('j10-monitoring-tab-overview')).toBeVisible();
    await expect(page.getByTestId('j10-monitoring-tab-nodes')).toBeVisible();
    // Onglet 1 : sections présentes.
    await expect(page.getByTestId('j10-monitoring-status-banner')).toBeVisible();
    await expect(page.getByTestId('j10-monitoring-runtime-health')).toBeVisible();
    await expect(page.getByTestId('j10-monitoring-aggregates')).toBeVisible();
    await expect(page.getByTestId('j10-monitoring-audit')).toBeVisible();
    // Arrêt d'urgence CONFINÉ sur Monitoring Live (P7).
    await expect(page.getByTestId('j10-kill-switch-toggle')).toBeVisible();
    // Onglet 2 (par node) accessible.
    await page.getByTestId('j10-monitoring-tab-nodes').click();
    await expect(page.getByTestId('j10-monitoring-nodes')).toBeVisible();
  });

  test('WF-12 — toast rouge runtime SOUS le header avec lien vers Monitoring Live', async ({ page, request }) => {
    const session = await registerUser(request);
    await initAuth(page, session);

    // Simule un problème runtime (pattern Jalon 1, vert en CI).
    await page.route('**/api/j10/runtime/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          effectHandlers: 'wired',
          workerMode: 'embedded',
          storageWritable: true,
          mongoVersion: '6.0.27',
          runtimeReady: false,
          status: 'blocked',
          label: 'Runtime bloqué',
          causes: ['MONGO_VERSION_UNSUPPORTED'],
        }),
      }),
    );

    await page.goto('/');
    await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
    await page
      .locator('button')
      .filter({ hasText: /Carte du workflow|nav_dashboard/ })
      .click();
    await expect(page.getByTestId('workflow-toolbar')).toBeVisible({ timeout: 30000 });

    const toast = page.locator('[data-testid="notification-toast"][data-notification-id="runtime-blocked"]');
    await expect(toast).toBeVisible({ timeout: 30000 });
    await expect(toast).toHaveAttribute('data-tone', 'red');

    // Placement SOUS le header (WF-12).
    const headerBox = await page.locator('#app-header').boundingBox();
    const toastBox = await toast.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(toastBox).not.toBeNull();
    expect(toastBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);

    // Lien complet vers Monitoring Live présent sur le toast.
    await expect(page.locator('a[href*="monitoring-live"]').first()).toBeVisible();
  });

  test('WF-13 — Workflow Actuel lecture seule + TIM Scheduling sans sélecteur + contraintes CRON', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF13-${E2E_NAMESPACE}`);
    // ≥2 workflows pour prouver l'absence de sélecteur.
    await createWorkflow(request, session.token, `WF13-second-${E2E_NAMESPACE}`);
    await selectWorkflow(request, session.token, workflowId);
    await initAuth(page, session);

    await page.goto('/');
    await page.locator('[aria-label="Tim"], [aria-label="robot_tim_name"]').first().click();
    await page
      .locator('button')
      .filter({ hasText: /Scheduling|tim_scheduling/ })
      .click();
    const schedulingPage = page.getByTestId('j10-scheduling-page');
    await expect(schedulingPage).toBeVisible({ timeout: 30000 });

    // Bandeau global « Workflow Actuel » en lecture seule, AUCUN sélecteur.
    await expect(page.getByTestId('global-workflow-banner')).toBeVisible();
    await expect(page.getByTestId('global-workflow-current-name')).toBeVisible();
    await expect(page.getByTestId('j10-scheduling-workflow-select')).toHaveCount(0);

    // Contraintes CRON visibles AVANT soumission (P1 / P1b) dans la modale.
    await page.getByTestId('j10-scheduler-create').first().click();
    await expect(page.getByTestId('j10-scheduler-form')).toBeVisible();
    await page.getByTestId('j10-scheduler-preset').selectOption('secondes');
    await expect(page.getByTestId('j10-scheduler-seconds-hint')).toContainText('multiple de 60');
    await page.getByTestId('j10-scheduler-preset').selectOption('fixe');
    await expect(page.getByTestId('j10-scheduler-fixed-hint')).toContainText('répétée chaque année');
    // Modale refermée (overlay) avant toute navigation.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('j10-scheduler-form')).toHaveCount(0);
  });
});
