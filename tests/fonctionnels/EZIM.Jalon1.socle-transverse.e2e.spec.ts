import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * US-J10-E03 / E04 / E09 / E10 — JALON 1 « Socle transverse » (audit v3
 * §2.1 / §2.2 / §4.1). Gates Playwright :
 * - **WF-01** : header épuré de la Carte des Workflows — triplet strict
 *   `Atelier | Publication | Historique` à GAUCHE, kebab exporter/configuration
 *   à DROITE, « Workflow Actuel : XXX » UNIQUEMENT dans le bandeau global
 *   (QA 2026-12-30), badges techniques et zones retirées ABSENTS ;
 * - **WF-12 (partie Jalon 1)** : problème runtime simulé → toast ROUGE
 *   PERSISTANT ancré SOUS le header (#app-header). L'assertion du **lien**
 *   vers Monitoring Live est reportée au Jalon 4 (gate Jalon 1, point A) ;
 * - **WF-13** : bandeau global `Workflow Actuel : <Nom>` en lecture seule,
 *   TIM Scheduling SANS sélecteur de workflow, contraintes CRON
 *   (« multiple de 60 », « répétée chaque année ») visibles AVANT soumission.
 *
 * Backend RÉEL via `playwright.j10e2e.config.ts` (projet chromium par défaut).
 * Chaque test enregistre un utilisateur frais (isolation + rate limiter).
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const E2E_NAMESPACE = `${Date.now()}-${process.pid}`;
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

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
  const email = `j10e2e-j1-u${userCounter}-${E2E_NAMESPACE}@example.com`;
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

/** Workflow viser par l'UI : même priorité que le self-healing serveur. */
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

/** Navigation SPA vers la Carte des Workflows (store intact). */
async function openCanvas(page: Page): Promise<void> {
  await page.locator('[aria-label="Bos"], [aria-label="BOS"], [aria-label="robot_bos_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Carte du workflow|nav_dashboard/ })
    .click();
  const toolbar = page.getByTestId('workflow-toolbar');
  await expect(toolbar).toBeVisible({ timeout: 30_000 });
}

test.setTimeout(300_000);

test('WF-01 — header épuré de la Carte des Workflows (triplet, badges techniques absents)', async ({ page, request }) => {
  const session = await registerUser(request);
  const workflowId = await defaultWorkflowId(request, session);
  await initAuth(page, session);
  await page.goto('/');
  await openCanvas(page);

  const toolbar = page.getByTestId('workflow-toolbar');
  await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toBe(workflowId);

  // QA 2026-12-30 : « Workflow Actuel : XXX » est RETIRÉ du sous-header (info déjà
  // dans le bandeau global sous le logo) — le nom est asserté sur le bandeau.
  await expect(page.getByTestId('workflow-current-name')).toHaveCount(0);
  await expect(page.getByTestId('global-workflow-current-name')).toBeVisible();
  // Gauche : triplet strict Atelier | menu de publication | Historique
  await expect(page.getByTestId('canvas-mode-atelier')).toBeVisible();
  await expect(page.getByTestId('workflow-header-publish-menu')).toBeVisible();
  await expect(page.getByTestId('canvas-mode-history')).toBeVisible();
  // Zones techniques RETIRÉES du header (v3 §4.1)
  await expect(page.getByTestId('workflow-connection-led')).toHaveCount(0);
  await expect(page.getByTestId('workflow-run-status')).toHaveCount(0);
  await expect(page.getByTestId('j10-runtime-status-badge')).toHaveCount(0);
  await expect(page.getByTestId('canvas-mode-live')).toHaveCount(0);
  await expect(toolbar).not.toContainText('Runtime bloqué');
  await expect(toolbar).not.toContainText('Préparer le runtime');
  await expect(toolbar).not.toContainText("Arrêt d'urgence");
  // Bandeau global « Workflow Actuel » également présent
  await expect(page.getByTestId('global-workflow-banner')).toBeVisible();
});

test('WF-12 (Jalon 1) — toast rouge persistant SOUS le header pour un problème runtime simulé', async ({ page, request }) => {
  const session = await registerUser(request);
  await defaultWorkflowId(request, session);
  await initAuth(page, session);

  // Simule un problème runtime (Mongo < 7.0) au niveau de l'endpoint de statut.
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
  await openCanvas(page);

  const toast = page.locator('[data-testid="notification-toast"][data-notification-id="runtime-blocked"]');
  await expect(toast).toBeVisible({ timeout: 30_000 });
  await expect(toast).toHaveAttribute('data-tone', 'red');
  // Persistant (duration: 0) — reste affiché jusqu'à fermeture manuelle
  await expect(toast).toBeVisible();

  // WF-12 placement : le toaster est SOUS le header (#app-header = Header +
  // bandeau Workflow Actuel), jamais par-dessus.
  const headerBox = await page.locator('#app-header').boundingBox();
  const toastBox = await toast.boundingBox();
  expect(headerBox).not.toBeNull();
  expect(toastBox).not.toBeNull();
  expect(toastBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);
  // NB : l'assertion du LIEN vers BOS → Monitoring Live est reportée au Jalon 4
  // (gate Jalon 1, point A) — la page n'existe pas encore à ce jalon.
});

test('WF-13 — Workflow Actuel lecture seule + TIM Scheduling sans sélecteur + contraintes CRON avant soumission', async ({
  page,
  request,
}) => {
  const session = await registerUser(request);
  const workflowId = await defaultWorkflowId(request, session);
  // ≥2 workflows pour prouver l'absence de sélecteur de workflow
  const second = await api(request, 'POST', '/api/workflows', {
    token: session.token,
    body: { name: 'E2E Jalon1 Secondary' },
  });
  expect([201, 200]).toContain(second.status);
  await initAuth(page, session);

  // TIM Scheduling (navigation SPA)
  await page.goto('/');
  await page.locator('[aria-label="Tim"], [aria-label="robot_tim_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Scheduling|tim_scheduling/ })
    .click();
  const schedulingPage = page.getByTestId('j10-scheduling-page');
  await expect(schedulingPage).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await schedulingPage.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toBe(workflowId);

  // Bandeau global « Workflow Actuel » en lecture seule
  await expect(page.getByTestId('global-workflow-banner')).toBeVisible();
  await expect(page.getByTestId('global-workflow-current-name')).toBeVisible();
  // AUCUN menu déroulant de sélection de workflow sur Scheduling (v3 §2.1)
  await expect(page.getByTestId('j10-scheduling-workflow-select')).toHaveCount(0);

  // Contraintes CRON visibles AVANT soumission (P1 / P1b option A)
  await page.getByTestId('j10-scheduler-create').first().click();
  await expect(page.getByTestId('j10-scheduler-form')).toBeVisible();
  await page.getByTestId('j10-scheduler-preset').selectOption('secondes');
  await expect(page.getByTestId('j10-scheduler-seconds-hint')).toContainText('multiple de 60');
  await page.getByTestId('j10-scheduler-preset').selectOption('fixe');
  await expect(page.getByTestId('j10-scheduler-fixed-hint')).toContainText('répétée chaque année');

  // REPRISE R5 : le formulaire scheduler est une MODALE — la fermer (Échap)
  // AVANT de naviguer (openCanvas clique la sidebar, bloquée par l'overlay).
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('j10-scheduler-form')).toHaveCount(0);

  // Le bandeau global est présent aussi sur la Carte des Workflows
  await openCanvas(page);
  await expect(page.getByTestId('global-workflow-banner')).toBeVisible();
});
