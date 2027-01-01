import { expect, test, type Page, type Route } from '@playwright/test';
import { corsHeadersFor, fakeAccessTokenFor, handleCorsPreflight } from './semiE2eCors';

const workflowId = '64f00000000000000000a240';
const now = '2026-04-27T12:00:00.000Z';
const guestWorkflowStorageKey = 'guest_workflow_v1';

type RouteResponse = {
  status: number;
  body: unknown;
  delayMs?: number;
};

type MockScenarioState = {
  workspaceRequests: number;
  workflowRequests: number;
  refreshRequests: number;
  latestAccessToken: string | null;
  loginAccessToken: string;
  refreshToken: string;
  userId: string;
  userEmail: string;
  failWorkflowOnceForToken?: string;
  requireFreshWorkspaceToken?: boolean;
  workspaceRefreshToken?: string;
  refreshDelayMs?: number;
  workflowBearers?: string[];
};

function createWorkspacePayload(agentName: string) {
  return {
    workflow: {
      id: workflowId,
      _id: workflowId,
      name: 'Workflow A2.4 Session Stable',
      description: 'Validation semi-E2E hydration session stable',
      isActive: true,
      isDefault: true,
      isDirty: false,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
      createdAt: now,
      updatedAt: now,
    },
    nodes: [],
    edges: [],
    agentPrototypes: [
      {
        id: 'prototype-a24-1',
        name: agentName,
        role: 'assistant',
        description: 'Persistent workflow agent',
        systemPrompt: 'Remain visible during auth refreshes',
        provider: 'gemini',
        model: 'gemini-2.0-flash',
        capabilities: [],
        tools: [],
        toolSelections: [],
        created_at: now,
        updated_at: now,
      },
    ],
    agentInstances: [
      {
        id: 'instance-a24-1',
        prototypeId: 'prototype-a24-1',
        workflowId,
        name: agentName,
        position: { x: 180, y: 120 },
        isMinimized: false,
        isMaximized: false,
        configuration_json: {
          role: 'assistant',
          model: 'gemini-2.0-flash',
          llmProvider: 'gemini',
          systemPrompt: 'Remain visible during auth refreshes',
          capabilities: [],
          tools: [],
          toolSelections: [],
          historyConfig: {},
          outputConfig: {},
          position: { x: 180, y: 120 },
        },
        chatMessages: [
          {
            sender: 'agent',
            text: `Hydrated ${agentName}`,
            timestamp: now,
          },
        ],
      },
    ],
    llmConfigs: [],
    toolRuns: [],
    metadata: {
      userId: 'user-a24',
      source: 'api',
      loadedAt: now,
      hasWorkflow: true,
    },
  };
}

async function fulfillJson(route: Route, response: RouteResponse) {
  if (response.delayMs) {
    await new Promise((resolve) => setTimeout(resolve, response.delayMs));
  }

  await route.fulfill({
    status: response.status,
    contentType: 'application/json',
    body: JSON.stringify(response.body),
    headers: {
      ...corsHeadersFor(route),
    },
  });
}

async function bootstrapGuestSession(page: Page, withGuestWorkflow = false) {
  // Lot L2 : plus de session en localStorage — on s'assure qu'aucun cookie
  // d'auth n'est présent (mode guest = GET /api/auth/me -> 401).
  await page.context().clearCookies();
  await page.addInitScript(
    ({ withGuestWorkflow, guestWorkflowStorageKey }) => {
      if (withGuestWorkflow) {
        localStorage.setItem(
          guestWorkflowStorageKey,
          JSON.stringify({
            id: 'guest-workflow-before-login',
            name: 'Guest Workflow Before Login',
            canvasState: { zoom: 1, panX: 0, panY: 0 },
          }),
        );
      }
    },
    { withGuestWorkflow, guestWorkflowStorageKey },
  );
}

async function bootstrapAuthenticatedSession(page: Page, state: MockScenarioState) {
  // Lot L2 : la session est restaurée via le cookie HttpOnly access_token
  // (GET /api/auth/me mocké ci-dessous) — aucun token en localStorage.
  // Lot L2 : cookie sur 127.0.0.1:3001 = same-site que la page de test (VITE_API_URL=127.0.0.1:3001 en semi-E2E),
  // sinon le navigateur n’envoie pas le cookie SameSite=Lax sur les fetch credentialed cross-site.
  await page.context().addCookies([
    { name: 'access_token', value: state.loginAccessToken, url: 'http://127.0.0.1:3001/', httpOnly: true, sameSite: 'Lax' },
    { name: 'refresh_token', value: state.refreshToken, url: 'http://127.0.0.1:3001/', httpOnly: true, sameSite: 'Lax' },
  ]);
}

async function installAuthWorkspaceMocks(page: Page, state: MockScenarioState, agentName: string) {
  const workspacePayload = createWorkspacePayload(agentName);

  await page.route('**/api/**', async (route) => {
    if (await handleCorsPreflight(route)) return; // Lot L2 : preflight CORS credentialed
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const authHeader = request.headers()['authorization'] || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (path === '/api/auth/me' && method === 'GET') {
      // Lot L2 : restauration de session depuis le cookie HttpOnly access_token.
      const cookieHeader = request.headers()['cookie'] || '';
      if (cookieHeader.includes(`access_token=${state.loginAccessToken}`)) {
        return fulfillJson(route, {
          status: 200,
          body: {
            user: { id: state.userId, email: state.userEmail, role: 'user' },
            // Lot R1 : couple cohérent — sub(accessToken) === user.id (garde-fou restore)
            accessToken: fakeAccessTokenFor(state.userId),
          },
        });
      }
      return fulfillJson(route, { status: 401, body: { error: 'Non authentifié' } });
    }

    if (path === '/api/auth/login' && method === 'POST') {
      state.latestAccessToken = state.loginAccessToken;
      return fulfillJson(route, {
        status: 200,
        body: {
          user: {
            id: state.userId,
            email: state.userEmail,
            role: 'user',
          },
          accessToken: state.loginAccessToken,
          refreshToken: state.refreshToken,
        },
      });
    }

    if (path === '/api/auth/refresh' && method === 'POST') {
      state.refreshRequests += 1;
      state.latestAccessToken = state.workspaceRefreshToken || 'refreshed-access-token';
      return fulfillJson(route, {
        status: 200,
        delayMs: state.refreshDelayMs,
        body: {
          accessToken: state.latestAccessToken,
        },
      });
    }

    if (path === '/api/llm/get-all-api-keys' && method === 'POST') {
      return fulfillJson(route, { status: 410, body: { code: 'CREDENTIALS_ENDPOINT_REMOVED' } });
    }

    if (path === '/api/llm/credentials/status' && method === 'GET') {
      return fulfillJson(route, { status: 200, body: [] });
    }

    if (path === '/api/local-llm-profiles' && method === 'GET') {
      return fulfillJson(route, { status: 200, body: [] });
    }

    if (path === '/api/user-settings' && method === 'GET') {
      return fulfillJson(route, {
        status: 200,
        body: { preferences: { language: 'fr', theme: 'dark', saveMode: 'manual' } },
      });
    }

    if (path === '/api/user-settings' && method === 'PUT') {
      return fulfillJson(route, { status: 200, body: { success: true } });
    }

    if (path === '/api/user/workspace' && method === 'GET') {
      state.workspaceRequests += 1;

      if (state.requireFreshWorkspaceToken && bearerToken !== state.workspaceRefreshToken) {
        return fulfillJson(route, {
          status: 401,
          body: { error: 'Token expired after sleep' },
        });
      }

      return fulfillJson(route, {
        status: 200,
        body: workspacePayload,
      });
    }

    if (path === '/api/workflows' && method === 'GET') {
      state.workflowRequests += 1;
      (state.workflowBearers ??= []).push(bearerToken ?? '');

      if (state.failWorkflowOnceForToken && bearerToken === state.failWorkflowOnceForToken) {
        state.failWorkflowOnceForToken = undefined;
        return fulfillJson(route, {
          status: 401,
          body: { error: 'Expired token on workflow list' },
        });
      }

      return fulfillJson(route, {
        status: 200,
        body: {
          workflows: [
            {
              _id: workflowId,
              userId: state.userId,
              name: 'Workflow A2.4 Session Stable',
              description: 'Validation semi-E2E hydration session stable',
              isActive: true,
              isDefault: true,
              createdAt: now,
              updatedAt: now,
              agentCount: 1,
            },
          ],
        },
      });
    }

    if (path === '/api/sandbox/health' && method === 'GET') {
      return fulfillJson(route, {
        status: 200,
        body: {
          status: 'healthy',
          summary: 'Runtime mocked for A2.4 session tests',
          checkedAt: now,
        },
      });
    }

    if (path === '/api/runs' && method === 'GET') {
      return fulfillJson(route, {
        status: 200,
        body: {
          items: [],
          pagination: {
            page: 1,
            limit: 20,
            total: 0,
            totalPages: 1,
            sortBy: 'createdAt',
            sortOrder: 'desc',
          },
        },
      });
    }

    if (path === '/api/tools' && method === 'GET') {
      return fulfillJson(route, {
        status: 200,
        body: { items: [] },
      });
    }

    return fulfillJson(route, {
      status: 404,
      body: { error: `Unhandled API route in A2.4 semi-E2E: ${method} ${path}` },
    });
  });
}

async function openAppAndWaitForAgent(page: Page, agentName: string) {
  await page.goto('/');
  await expect(page.getByText(agentName, { exact: true }).first()).toBeVisible();
}

async function expectAgentNeverDisappears(page: Page, agentName: string, samples = 6, delayMs = 150) {
  const locator = page.getByText(agentName, { exact: true }).first();

  for (let index = 0; index < samples; index += 1) {
    await expect(locator).toBeVisible();
    await page.waitForTimeout(delayMs);
  }
}

test.describe('A2.4 semi-E2E navigateur réel — session workspace stable', () => {
  test('login hydrate le workspace authentifie et purge les donnees guest', async ({ page }) => {
    const state: MockScenarioState = {
      workspaceRequests: 0,
      workflowRequests: 0,
      refreshRequests: 0,
      latestAccessToken: null,
      loginAccessToken: 'login-access-token',
      refreshToken: 'login-refresh-token',
      userId: 'user-a24-login',
      userEmail: 'a24-login@test.local',
    };
    const agentName = 'Agent Login Stable';

    await bootstrapGuestSession(page, true);
    await installAuthWorkspaceMocks(page, state, agentName);

    await page.goto('/');
    await expect(page.getByRole('button', { name: /Connexion|Sign In|Anmelden|Iniciar Sesión/i })).toBeVisible();
    // US-SEC-08 : avec un workflow guest non secret en localStorage (et aucun secret en
    // sessionStorage), la cloche persistante "session invitée fermée" (duration 0,
    // fixed top-4 right-4 z-50) recouvre le bouton Connexion et intercepte le clic en CI
    // -> on la ferme avant de cliquer (le scénario purge des données guest au login reste testé).
    const guestWarningToast = page.locator('[data-testid="notification-toast"][data-type="warning"]');
    if ((await guestWarningToast.count()) > 0) {
      await guestWarningToast.first().locator('button').first().click();
      await expect(guestWarningToast).toHaveCount(0);
    }
    await page.getByRole('button', { name: /Connexion|Sign In|Anmelden|Iniciar Sesión/i }).click();

    await page.locator('#login-email').fill('a24-login@test.local');
    await page.locator('#login-password').fill('password123');
    await page.getByRole('button', { name: /Se connecter|Sign In|Entrar|Anmelden/i }).click();

    await expect(page.getByText(agentName, { exact: true }).first()).toBeVisible();
    await expect(page.getByText('a24-login@test.local')).toBeVisible();

    const guestWorkflowAfterLogin = await page.evaluate((storageKey) => localStorage.getItem(storageKey), guestWorkflowStorageKey);
    expect(guestWorkflowAfterLogin).toBeNull();
    expect(state.workspaceRequests).toBe(1);
  });

  test('reload navigateur restaure immediatement le workspace hydrate', async ({ page }) => {
    const state: MockScenarioState = {
      workspaceRequests: 0,
      workflowRequests: 0,
      refreshRequests: 0,
      latestAccessToken: null,
      loginAccessToken: 'reload-access-token',
      refreshToken: 'reload-refresh-token',
      userId: 'user-a24-reload',
      userEmail: 'a24-reload@test.local',
    };
    const agentName = 'Agent Reload Stable';

    await bootstrapAuthenticatedSession(page, state);
    await installAuthWorkspaceMocks(page, state, agentName);

    await openAppAndWaitForAgent(page, agentName);
    await page.reload();
    await expect(page.getByText(agentName, { exact: true }).first()).toBeVisible();
    expect(state.workspaceRequests).toBe(2);
  });

  test('refresh token sur requete protegee ne fait jamais disparaitre le noeud du workflow', async ({ page }) => {
    const userId = 'user-a24-refresh';
    // Lot R1 : le token de session doit être un JWT décodable (garde-fou restore : sub === user.id)
    const staleToken = fakeAccessTokenFor(userId);
    const state: MockScenarioState = {
      workspaceRequests: 0,
      workflowRequests: 0,
      refreshRequests: 0,
      latestAccessToken: null,
      loginAccessToken: staleToken,
      refreshToken: 'refresh-token-a24',
      userId,
      userEmail: 'a24-refresh@test.local',
      failWorkflowOnceForToken: staleToken,
      workspaceRefreshToken: 'refreshed-workflow-token',
      refreshDelayMs: 700,
      workflowBearers: [],
    };
    const agentName = 'Agent Refresh Stable';

    await bootstrapAuthenticatedSession(page, state);
    await installAuthWorkspaceMocks(page, state, agentName);

    await openAppAndWaitForAgent(page, agentName);

    // Lot L2 : le token refreshé vit en mémoire (plus de localStorage) —
    // on attend que le mock /api/auth/refresh ait été appelé.
    const tokenRefreshCompleted = expect.poll(() => state.refreshRequests, { timeout: 30_000 }).toBe(1);

    await expectAgentNeverDisappears(page, agentName, 7, 180);
    await tokenRefreshCompleted;

    await expect(page.getByText(agentName, { exact: true }).first()).toBeVisible();
    expect(state.refreshRequests).toBe(1);
    // Lot R1 (alerte revue sécurité #214) : le retry après 401 doit porter le JWT rafraîchi
    expect(state.workflowBearers?.at(-1)).toBe(state.workspaceRefreshToken);
  });

  test('reprise apres veille via focus rehydrate le workspace sans perte visuelle ni confusion de source', async ({ page }) => {
    const state: MockScenarioState = {
      workspaceRequests: 0,
      workflowRequests: 0,
      refreshRequests: 0,
      latestAccessToken: null,
      loginAccessToken: 'sleep-old-token',
      refreshToken: 'sleep-refresh-token',
      userId: 'user-a24-sleep',
      userEmail: 'a24-sleep@test.local',
      workspaceRefreshToken: 'sleep-new-token',
      refreshDelayMs: 700,
    };
    const agentName = 'Agent Resume Stable';

    await bootstrapAuthenticatedSession(page, state);
    await installAuthWorkspaceMocks(page, state, agentName);

    await openAppAndWaitForAgent(page, agentName);
    await page.waitForFunction(() => sessionStorage.getItem('_arc_hydrating') !== 'true');

    state.requireFreshWorkspaceToken = true;

    // Lot L2 : idem — le token refreshé reste en mémoire navigateur.
    const resumeRefreshCompleted = expect.poll(() => state.refreshRequests, { timeout: 30_000 }).toBe(1);

    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await expectAgentNeverDisappears(page, agentName, 7, 180);
    await resumeRefreshCompleted;

    await expect(page.getByText(agentName, { exact: true }).first()).toBeVisible();
    expect(state.workspaceRequests).toBeGreaterThanOrEqual(2);
    expect(state.refreshRequests).toBe(1);
  });
});
