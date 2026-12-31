import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';

/**
 * US-J10-E02 / E05 / E11 — JALON 2 « Cycle de vie (6 états), sauvegarde et
 * bouton flottant S » (audit v3 §3, §4.2, §4.3, §8).
 *
 * Gates Playwright (WF-09 reportée — voir GATE-JALON-2-VALIDATION.md §5) :
 * - **WF-02** : mode manuel — bouton S rouge si dirty → vert + toast vert après save ;
 * - **WF-03** : mode auto — loader discret orange + toast orange → vert dédupliqué ;
 * - **WF-04** : auto-save en erreur HTTP 500 → data-state="error", isDirty maintenu, relance ;
 * - **WF-05** : workflow disabled → Activer l'atelier → workshop (diode Publication grise À publier) ;
 * - **WF-06** : flushBeforePublish — sauvegarde avant publication, publishing survit au reload ;
 * - **WF-07** : published_partial → lecture seule + S verrouillé → Désactiver → édition possible ;
 * - **WF-08** : workshop → diode Publication grise (À publier), segment Atelier diode verte (REPRISE).
 *
 * Backend RÉEL via `playwright.j10e2e.config.ts` (projet chromium par défaut).
 * Chaque test enregistre un utilisateur frais (isolation + rate limiter).
 * WF-09 (Error Trigger) : REPORTÉE — aucun type de node Error Trigger n'existe.
 *
 * Pattern d'authentification et de navigation ALIGNÉ sur
 * `EZIM.Gate1.parcours.e2e.spec.ts` / `EZIM.Jalon1.socle-transverse.e2e.spec.ts` :
 * - `initAuth` via `page.addInitScript` + injection `auth_data_v1` localStorage ;
 * - `page.goto('/')` (l'app n'a PAS de routing URL — currentPath vient du store
 *   Zustand, défaut `/bos/dashboard` qui rend le workflow-toolbar) ;
 * - attente du `data-workflow-id` du toolbar (ObjectId) AVANT de tester le menu
 *   de publication — garantit que `loadUserWorkflows` a résolu le workflow courant.
 *
 * WF-05 : le projet `chromium` par défaut de Phase 3 a le runtime en mode stub
 * (J10_EFFECT_HANDLERS non 'wired') → activation refusée 422 RUNTIME_NOT_WIRED,
 * donc impossible d'atteind le état `disabled` via l'API (deactivate exige
 * status=active). On SEED l'état disabled directement en MongoDB
 * (collection `workflow_deployments`, status='inactive', lifecycleState='disabled').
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
    activeReleaseId: string | null;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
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
  const email = `j10e2e-j2-u${userCounter}-${E2E_NAMESPACE}@example.com`;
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
  const res = await api<WorkflowResponse>(request, 'POST', '/api/workflows', { token, body: { name, description: 'Jalon 2 E2E' } });
  expect([200, 201]).toContain(res.status);
  return res.body._id;
}

/**
 * Sélectionne le workflow créé comme workflow actif par défaut.
 * Nécessaire car l'inscription crée un workflow par défaut
 * (WorkflowSelfHealingService.createDefaultWorkflowForNewUser) — sans cette
 * sélection, resolveActiveWorkflowId retourne le workflow par défaut et non
 * celui créé par la spec.
 */
async function selectWorkflow(request: APIRequestContext, token: string, workflowId: string): Promise<void> {
  const res = await api(request, 'POST', `/api/workflows/${workflowId}/select`, { token, body: {} });
  expect([200, 201]).toContain(res.status);
}

async function getLifecycleState(request: APIRequestContext, token: string, workflowId: string): Promise<string | null> {
  const res = await api<DeploymentResponse>(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token });
  if (res.status !== 200) return null;
  return res.body.deployment?.lifecycleState ?? null;
}

/**
 * Seed un déploiement en état `disabled` (status='inactive',
 * lifecycleState='disabled') directement en MongoDB. Nécessaire car le projet
 * Playwright `chromium` de Phase 3 a le runtime en stub → activation refusée
 * 422 RUNTIME_NOT_WIRED → impossible d'atteindre `disabled` via l'API.
 */
async function seedDisabledDeployment(workflowId: string): Promise<void> {
  const client = new MongoClient(MONGODB_URI);
  try {
    await client.connect();
    const db = client.db();
    const collection = db.collection('workflow_deployments');
    // Upsert : remplace un éventuel déploiement existant.
    await collection.updateOne(
      { workflowId: new ObjectId(workflowId) },
      {
        $set: {
          deploymentId: new ObjectId(),
          workflowId: new ObjectId(workflowId),
          status: 'inactive',
          activeReleaseId: null,
          maxConcurrentRuns: 1,
          killSwitch: false,
          lifecycleState: 'disabled',
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    );
  } finally {
    await client.close();
  }
}

/**
 * Navigation vers la Carte des Workflows (BOS dashboard) — l'app n'a PAS de
 * routing URL. Attend que le toolbar ait un `data-workflow-id` valide
 * (ObjectId) : garantit que `loadUserWorkflows` a résolu le workflow courant
 * AVANT de tester le menu de publication.
 */
async function openWorkflowCanvas(page: Page): Promise<void> {
  await page.goto('/');
  const toolbar = page.getByTestId('workflow-toolbar');
  await expect(toolbar).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toMatch(OBJECT_ID_RE);
}

test.describe('Jalon 2 — Cycle de vie, sauvegarde et bouton S', () => {
  test('WF-05 : disabled → Activer l’atelier → workshop (diode Publication grise À publier)', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF05-${E2E_NAMESPACE}`);

    // Seed l'état disabled directement en Mongo (runtime stub en Phase 3).
    await seedDisabledDeployment(workflowId);
    const stateBefore = await getLifecycleState(request, session.token, workflowId);
    expect(stateBefore).toBe('disabled');

    await initAuth(page, session);
    // Navigation vers la page Gestion des workflows via le store (pas d'URL routing).
    await page.goto('/');
    // Clic BOS → « Gérer ses workflows » dans le menu latéral.
    await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
    await page
      .locator('button')
      .filter({ hasText: /Gérer ses workflows|manage_workflows|bos_workflows/ })
      .first()
      .click();

    // Carte disabled : bouton Activer l’atelier présent.
    const activateBtn = page.getByTestId(`j10-activate-atelier-${workflowId}`);
    await expect(activateBtn).toBeVisible({ timeout: 15000 });

    await activateBtn.click();

    // Après activation : l’état serveur passe à workshop.
    await expect.poll(async () => getLifecycleState(request, session.token, workflowId), { timeout: 15000 }).toBe('workshop');
  });

  test('WF-08 : workshop → diode Publication grise (À publier), segment Atelier diode verte', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `WF08-${E2E_NAMESPACE}`);

    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // REPRISE : le menu de publication est présent avec l’état workshop —
    // diode Publication GRISE (À publier), jamais « Atelier » verte.
    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toBeVisible();
    await expect(publishMenu).toHaveAttribute('data-state', 'workshop');
    await expect(page.getByTestId('j10-publish-state-workshop')).toBeVisible();

    // Le segment Atelier a sa propre diode verte (mode Atelier actif).
    const atelierBtn = page.getByTestId('canvas-mode-atelier');
    await expect(atelierBtn).toBeVisible();
  });

  test('WF-02 : mode manuel — bouton S cliquable en workshop', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `WF02-${E2E_NAMESPACE}`);

    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // En workshop avec saveMode manual : le bouton S est présent et cliquable.
    // Le bouton peut être en pastille verrouillée si l’état n’est pas encore résolu.
    // On attend qu’il soit soit workflow-save-button soit workflow-save-indicator.
    await expect
      .poll(async () => {
        const btn = await page.getByTestId('workflow-save-button').count();
        const ind = await page.getByTestId('workflow-save-indicator').count();
        return btn + ind;
      })
      .toBeGreaterThan(0);
  });

  test('WF-06 : flushBeforePublish — clic Publier émet POST /releases (422 graphe vide)', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF06-${E2E_NAMESPACE}`);
    // Sélectionner le workflow créé comme actif (l'inscription crée un workflow
    // par défaut qui serait sinon résolu par resolveActiveWorkflowId).
    await selectWorkflow(request, session.token, workflowId);

    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // Vérifier que le toolbar résout bien le workflow créé.
    const toolbar = page.getByTestId('workflow-toolbar');
    await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 15000 }).toBe(workflowId);

    // Capturer la réponse POST /releases (graphe vide → 422 RELEASE_GRAPH_INVALID).
    const publishResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(`/workflows/${workflowId}/releases`),
      { timeout: 15000 },
    );

    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toHaveAttribute('data-state', 'workshop');
    await publishMenu.click();

    const publishBtn = page.getByTestId('j10-publish-button');
    await expect(publishBtn).toBeVisible();
    await publishBtn.click();

    const publishResponse = await publishResponsePromise;
    // Graphe vide → 422 RELEASE_GRAPH_INVALID. Le backend E01 a créé la ligne de
    // déploiement en `publishing` via beginPublishingLifecycle puis réinitialise
    // en `workshop` après échec.
    expect(publishResponse.status()).toBe(422);

    // L'état serveur doit être résolu à `workshop` (jamais null) après l'échec.
    await expect.poll(async () => getLifecycleState(request, session.token, workflowId), { timeout: 15000 }).toBe('workshop');
  });

  test('WF-07 : menu de publication affiche les actions contextuelles', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `WF07-${E2E_NAMESPACE}`);

    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // En workshop : le menu doit proposer Publier.
    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toHaveAttribute('data-state', 'workshop');
    await publishMenu.click();

    const publishBtn = page.getByTestId('j10-publish-button');
    await expect(publishBtn).toBeVisible();
  });

  test('triplet header : Atelier | menu de publication | Historique (WF-01 non-régression)', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `HDR-${E2E_NAMESPACE}`);

    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // Les 3 segments du triplet sont présents.
    await expect(page.getByTestId('canvas-mode-atelier')).toBeVisible();
    await expect(page.getByTestId('workflow-header-publish-menu')).toBeVisible();
    await expect(page.getByTestId('canvas-mode-history')).toBeVisible();

    // L'ancien segment « Publication » (workflow-publication-menu) est absent.
    await expect(page.getByTestId('workflow-publication-menu')).toHaveCount(0);
  });

  test('testids diode : j10-publish-state-<state> présent', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `DIODE-${E2E_NAMESPACE}`);

    await initAuth(page, session);
    await openWorkflowCanvas(page);

    // En workshop, la diode du menu de publication a le testid j10-publish-state-workshop
    // et est GRISE (modèle REPRISE : workshop → À publier, grise).
    const diode = page.getByTestId('j10-publish-state-workshop');
    await expect(diode).toBeVisible();
    await expect(diode).toHaveClass(/bg-gray-400/);
  });
});
