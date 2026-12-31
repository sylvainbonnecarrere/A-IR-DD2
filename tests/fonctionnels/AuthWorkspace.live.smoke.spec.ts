import { expect, test, type Page } from '@playwright/test';

const REGISTER_BUTTON_RE = /Inscription|Register|Registrieren|Registrarse|Registrar-se|Зареєструватися/i;
const LOGIN_BUTTON_RE = /Connexion|Sign In|Anmelden|Iniciar Sesión|Fazer Login|Увійти/i;
const LOGOUT_BUTTON_RE = /Déconnexion|Sign Out|Abmelden|Cerrar Sesión|Sair|Вийти/i;
const REGISTER_SUBMIT_BUTTON_RE = /S'inscrire|Sign Up|Registrieren|Registrarse|Registrar-se|Зареєструватися/i;
const LOGIN_SUBMIT_BUTTON_RE = /Se connecter|Sign In|Anmelden|Iniciar Sesión|Fazer Login|Увійти/i;
const PASSWORD = 'Password123';
const GUEST_MARKER_KEY = 'guest_workflow_v1';

// Lot L2 : plus de session en localStorage — les tokens vivent en cookies HttpOnly.
const BACKEND_COOKIE_URL = 'http://127.0.0.1:3001/';

async function readAuthCookies(page: Page): Promise<{ accessToken: string | null; refreshToken: string | null }> {
  const cookies = await page.context().cookies(BACKEND_COOKIE_URL);
  const access = cookies.find((cookie) => cookie.name === 'access_token');
  const refresh = cookies.find((cookie) => cookie.name === 'refresh_token');
  return {
    accessToken: access?.value ?? null,
    refreshToken: refresh?.value ?? null,
  };
}

function buildQaEmail(): string {
  const stamp = Date.now();
  const suffix = Math.random().toString(36).slice(2, 8);
  return `live-smoke-${stamp}-${suffix}@test.com`;
}

test.describe('Live backend/browser smoke', () => {
  test('registers, purges guest state, logs back in, hydrates workspace, and survives reload', async ({ page, request }) => {
    // Démarrage à froid du serveur dev : budget triple pour le reload/hydratation.
    test.slow();

    const email = buildQaEmail();
    const registerModal = page.locator('div[role="dialog"], div.fixed.inset-0.z-50').last();

    await page.addInitScript(
      ([guestMarkerKey]) => {
        window.localStorage.setItem(guestMarkerKey, JSON.stringify({ id: 'guest-workflow-marker' }));
      },
      [GUEST_MARKER_KEY],
    );

    await page.goto('/');

    await page.getByRole('button', { name: REGISTER_BUTTON_RE }).click();
    await page.locator('#register-email').fill(email);
    await page.locator('#register-password').fill(PASSWORD);
    await page.locator('#register-confirm-password').fill(PASSWORD);
    await registerModal.getByRole('button', { name: REGISTER_SUBMIT_BUTTON_RE }).click();

    await expect(page.getByText(email)).toBeVisible();

    const postRegisterState = await page.evaluate(
      ([guestMarkerKey]) => {
        return {
          // Lot L2 (zero-secret) : aucun token en localStorage après register.
          authData: window.localStorage.getItem('auth_data_v1'),
          guestMarker: window.localStorage.getItem(guestMarkerKey),
        };
      },
      [GUEST_MARKER_KEY],
    );

    expect(postRegisterState.authData).toBeNull();
    expect(postRegisterState.guestMarker).toBeNull();

    const postRegisterCookies = await readAuthCookies(page);
    expect(postRegisterCookies.accessToken).toBeTruthy();
    expect(postRegisterCookies.refreshToken).toBeTruthy();

    await page.getByRole('button', { name: LOGOUT_BUTTON_RE }).click();
    await expect(page.getByRole('button', { name: LOGIN_BUTTON_RE })).toBeVisible();

    await page.getByRole('button', { name: LOGIN_BUTTON_RE }).click();
    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill(PASSWORD);
    await page.locator('div.fixed.inset-0.z-50').last().getByRole('button', { name: LOGIN_SUBMIT_BUTTON_RE }).click();

    await expect(page.getByText(email)).toBeVisible();

    // Lot L2 : après login, la session est en cookie HttpOnly (jamais en localStorage).
    const postLoginLocalAuth = await page.evaluate(() => window.localStorage.getItem('auth_data_v1'));
    expect(postLoginLocalAuth).toBeNull();

    const authCookies = await readAuthCookies(page);
    expect(authCookies.accessToken).toBeTruthy();
    expect(authCookies.refreshToken).toBeTruthy();

    // Le refresh fonctionne aussi SANS body : le cookie HttpOnly suffit (lot L2).
    const refreshResponse = await request.post('http://127.0.0.1:3001/api/auth/refresh', {
      headers: { Cookie: `refresh_token=${authCookies.refreshToken}` },
    });
    expect(refreshResponse.ok()).toBeTruthy();

    const workspaceResponse = await request.get('http://127.0.0.1:3001/api/user/workspace', {
      headers: {
        Authorization: `Bearer ${authCookies.accessToken}`,
      },
    });
    expect(workspaceResponse.ok()).toBeTruthy();

    const workspacePayload = await workspaceResponse.json();
    expect(workspacePayload.metadata?.hasWorkflow).toBe(true);
    expect(String(workspacePayload.workflow?.id ?? workspacePayload.workflow?._id ?? '')).not.toBe('');

    await page.reload();
    await expect(page.getByText(email)).toBeVisible();
  });
});
