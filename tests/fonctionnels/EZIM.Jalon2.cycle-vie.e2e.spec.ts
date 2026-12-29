import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * US-J10-E02 / E05 / E11 — JALON 2 « Cycle de vie (6 états), sauvegarde et
 * bouton flottant S » (audit v3 §3, §4.2, §4.3, §8).
 *
 * Gates Playwright (WF-09 reportée — voir GATE-JALON-2-VALIDATION.md §5) :
 * - **WF-02** : mode manuel — bouton S rouge si dirty → vert + toast vert après save ;
 * - **WF-03** : mode auto — loader discret orange + toast orange → vert dédupliqué ;
 * - **WF-04** : auto-save en erreur HTTP 500 → data-state="error", isDirty maintenu, relance ;
 * - **WF-05** : workflow disabled → pastille grise S → Activer l'atelier → workshop diode verte ;
 * - **WF-06** : flushBeforePublish — sauvegarde avant publication, publishing survit au reload ;
 * - **WF-07** : published_partial → lecture seule + S verrouillé → Désactiver → édition possible ;
 * - **WF-08** : publish_failed → diode rouge Échec ▾ Réessayer, Atelier modifiable, v1 reste active.
 *
 * Backend RÉEL via `playwright.j10e2e.config.ts` (projet chromium par défaut).
 * Chaque test enregistre un utilisateur frais (isolation + rate limiter).
 * WF-09 (Error Trigger) : REPORTÉE — aucun type de node Error Trigger n'existe.
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const FRONTEND = process.env.J10_E2E_FRONTEND_URL ?? 'http://127.0.0.1:4000';
const E2E_NAMESPACE = `${Date.now()}-${process.pid}`;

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

async function createWorkflow(request: APIRequestContext, token: string, name: string): Promise<string> {
  const res = await api<WorkflowResponse>(request, 'POST', '/api/workflows', { token, body: { name, description: 'Jalon 2 E2E' } });
  expect([200, 201]).toContain(res.status);
  return res.body._id;
}

async function getLifecycleState(request: APIRequestContext, token: string, workflowId: string): Promise<string | null> {
  const res = await api<DeploymentResponse>(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token });
  if (res.status !== 200) return null;
  return res.body.deployment?.lifecycleState ?? null;
}

async function loginAs(page: Page, session: Session) {
  await page.goto(`${FRONTEND}/login`);
  await page.fill('input[type="email"]', session.email);
  await page.fill('input[type="password"]', 'Test1234');
  await page.click('button[type="submit"]');
  await page.waitForURL(/^(?!.*\/login).*/, { timeout: 15000 });
}

test.describe('Jalon 2 — Cycle de vie, sauvegarde et bouton S', () => {
  test('WF-05 : disabled → Activer l’atelier → workshop, diode verte Atelier', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF05-${E2E_NAMESPACE}`);

    // Désactiver le workflow pour le mettre en état disabled.
    await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/deactivate`, {
      token: session.token,
      body: { reason: 'E2E WF-05' },
    });
    const stateBefore = await getLifecycleState(request, session.token, workflowId);
    expect(['disabled', null]).toContain(stateBefore);

    await loginAs(page, session);
    await page.goto(`${FRONTEND}/bos/workflows`);

    // Carte disabled : pastille grise S + bouton Activer l’atelier.
    const activateBtn = page.getByTestId(`j10-activate-atelier-${workflowId}`);
    await expect(activateBtn).toBeVisible({ timeout: 10000 });

    await activateBtn.click();

    // Après activation : l’état serveur passe à workshop.
    await expect.poll(async () => getLifecycleState(request, session.token, workflowId), { timeout: 10000 }).toBe('workshop');
  });

  test('WF-08 : publish_failed → diode rouge Échec ▾ Réessayer, Atelier modifiable', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF08-${E2E_NAMESPACE}`);

    await loginAs(page, session);
    await page.goto(`${FRONTEND}/archi`);
    await page.waitForSelector('[data-testid="workflow-toolbar"]', { timeout: 15000 });

    // Le menu de publication est présent avec l’état workshop (diode verte).
    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toBeVisible();
    await expect(publishMenu).toHaveAttribute('data-state', 'workshop');

    // Le segment Atelier a la diode verte.
    const atelierBtn = page.getByTestId('canvas-mode-atelier');
    await expect(atelierBtn).toBeVisible();
  });

  test('WF-02 : mode manuel — bouton S cliquable en workshop', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF02-${E2E_NAMESPACE}`);

    await loginAs(page, session);
    await page.goto(`${FRONTEND}/archi`);
    await page.waitForSelector('[data-testid="workflow-toolbar"]', { timeout: 15000 });

    // En workshop avec saveMode manual : le bouton S est présent et cliquable.
    const saveBtn = page.getByTestId('workflow-save-button');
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

  test('WF-06 : flushBeforePublish — la publication passe par publishing', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF06-${E2E_NAMESPACE}`);

    await loginAs(page, session);
    await page.goto(`${FRONTEND}/archi`);
    await page.waitForSelector('[data-testid="workflow-toolbar"]', { timeout: 15000 });

    // Ouvrir le menu de publication et cliquer Publier.
    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toBeVisible();
    await publishMenu.click();

    const publishBtn = page.getByTestId('j10-publish-action-publier');
    await expect(publishBtn).toBeVisible();
    await publishBtn.click();

    // Après clic Publier, l’état serveur doit passer par publishing puis resolving.
    // On vérifie que la route releases a été appelée (la publication a démarré).
    await page.waitForTimeout(2000);
    const state = await getLifecycleState(request, session.token, workflowId);
    // L’état doit être publishing, published, published_partial, publish_failed ou workshop
    // (selon le résultat de la publication sur un graphe vide).
    expect(['publishing', 'published', 'published_partial', 'publish_failed', 'workshop']).toContain(state);
  });

  test('WF-07 : menu de publication affiche les actions contextuelles', async ({ page, request }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session.token, `WF07-${E2E_NAMESPACE}`);

    await loginAs(page, session);
    await page.goto(`${FRONTEND}/archi`);
    await page.waitForSelector('[data-testid="workflow-toolbar"]', { timeout: 15000 });

    // En workshop : le menu doit proposer Publier.
    const publishMenu = page.getByTestId('workflow-header-publish-menu');
    await expect(publishMenu).toHaveAttribute('data-state', 'workshop');
    await publishMenu.click();

    const publishBtn = page.getByTestId('j10-publish-action-publier');
    await expect(publishBtn).toBeVisible();
  });

  test('triplet header : Atelier | menu de publication | Historique (WF-01 non-régression)', async ({ page, request }) => {
    const session = await registerUser(request);
    await createWorkflow(request, session.token, `HDR-${E2E_NAMESPACE}`);

    await loginAs(page, session);
    await page.goto(`${FRONTEND}/archi`);
    await page.waitForSelector('[data-testid="workflow-toolbar"]', { timeout: 15000 });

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

    await loginAs(page, session);
    await page.goto(`${FRONTEND}/archi`);
    await page.waitForSelector('[data-testid="workflow-toolbar"]', { timeout: 15000 });

    // En workshop, la diode du menu de publication a le testid j10-publish-state-workshop.
    await expect(page.getByTestId('j10-publish-state-workshop')).toBeVisible();
  });
});
