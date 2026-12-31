/**
 * @file SEC.no-secret-in-browser.semi-e2e.spec.ts
 * @description Suite anti-leak navigateur (J8-SEC / US-SEC-09) : tout le trafic
 * réseau est intercepté et inspecté, ainsi que `localStorage`/`sessionStorage`,
 * pendant le parcours login → config clé (canary) → chat cloud (SSE) → fermeture.
 * Aucune clé ne doit apparaître dans une réponse, un header, `localStorage` ni
 * `sessionStorage` — hors corps du POST write-only `/api/llm/credentials`.
 * `POST /api/llm/get-api-key*` → 410 vérifié. Scénario login après session guest
 * (secrets en `sessionStorage` + copie legacy en `localStorage`) → les deux
 * stockages sont vides après login (`wipeGuestData`, US-SEC-08 insight-06 §4).
 *
 * Notes (insight-06 §2/§4, US-SEC-08) :
 * - les DEUX stockages sont vidés avant chaque scénario (une ancienne version de
 *   l'app peut avoir réécrit `localStorage` entre-temps ; la migration one-shot
 *   réapparaîtrait — attendu, pas une fuite) ;
 * - `sessionStorage` est scopé à l'onglet : un scénario cross-onglet verra les
 *   secrets absents de `sessionStorage` — comportement attendu, PAS une fuite ;
 * - le scan réseau couvre les requêtes/réponses `/api/**` (toute fuite de clé
 *   passe par là) ; le bundle `dist/` est couvert par le gate CI
 *   `scripts/ci/anti-secret-bundle.mjs` (security.yml).
 *
 * Canary factice uniquement (fichier de test exclu du hook anti-secret).
 */
import { expect, test, type Page } from '@playwright/test';
import { corsHeadersFor, handleCorsPreflight } from './semiE2eCors';

const CANARY = `sk-canary${'C'.repeat(28)}`;
const CANARY_ARC = `xai-canary${'A'.repeat(24)}`;
const CANARY_LEGACY = `ghp_canary${'L'.repeat(24)}`;

const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'sk-…', re: /sk-[A-Za-z0-9_-]{8,}/g },
  { name: 'AIza…', re: /AIza[A-Za-z0-9_-]{8,}/g },
  { name: 'xai-…', re: /xai-[A-Za-z0-9_-]{8,}/g },
  { name: 'ghp_…', re: /ghp_[A-Za-z0-9]{8,}/g },
  { name: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

const CANARIES = [CANARY, CANARY_ARC, CANARY_LEGACY];

const GUEST_SECRET_KEYS = ['llm_configs_guest', 'llmAgentWorkflow_configs', 'arc_llm_api_key', 'local_llm_profiles_v1'];

// Chemin du module Vite (dev) du client proxy — import dynamique côté page (non résolu statiquement par tsc).
const PROXY_CLIENT_MODULE = '/services/llmProxyClient.ts';

interface CapturedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  postData: string | null;
}

interface CapturedResponse {
  url: string;
  status: number;
  headers: Record<string, string | string[]>;
  body: string;
}

interface TrafficLog {
  requests: CapturedRequest[];
  responses: CapturedResponse[];
}

const SSE_BODY = [
  'event: delta',
  'data: {"type":"delta","text":"Bonjour"}',
  '',
  'event: usage',
  'data: {"type":"usage","provider":"openai","model":"gpt-test","tokensIn":12,"tokensOut":5}',
  '',
  'event: done',
  'data: {"type":"done","finishReason":"stop"}',
  '',
  '',
].join('\n');

/** Monte les mocks `/api/**` + enregistre tout le trafic API. */
function installApiMocks(page: Page, traffic: TrafficLog, tokens: { accessToken: string; refreshToken: string }) {
  return page.route('**/api/**', async (route) => {
    if (await handleCorsPreflight(route)) return; // Lot L2 : preflight CORS credentialed
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();

    traffic.requests.push({
      method,
      url: req.url(),
      headers: req.headers(),
      postData: req.postData(),
    });

    const respond = async (
      status: number,
      body: unknown,
      contentType = 'application/json',
      headers: Record<string, string | string[]> = {},
    ) => {
      const text = contentType === 'text/event-stream' ? (body as string) : JSON.stringify(body);
      traffic.responses.push({ url: req.url(), status, headers: { 'content-type': contentType, ...headers }, body: text });
      await route.fulfill({
        status,
        contentType,
        body: text,
        headers: { ...corsHeadersFor(route), ...headers } as Record<string, string>,
      });
    };

    if (path === '/api/auth/me' && method === 'GET') {
      // Lot L2 : restauration via cookie HttpOnly — sans cookie, 401 (mode guest).
      return respond(401, { error: 'Non authentifié' });
    }
    if (path === '/api/auth/login' && method === 'POST') {
      return respond(
        200,
        {
          user: { id: 'user-sec09', email: 'sec09@test.local', role: 'user' },
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
        },
        'application/json',
        {
          'set-cookie': [
            `access_token=${tokens.accessToken}; Path=/; HttpOnly; SameSite=Lax`,
            `refresh_token=${tokens.refreshToken}; Path=/; HttpOnly; SameSite=Lax`,
          ],
        },
      );
    }
    if (path === '/api/auth/refresh' && method === 'POST') {
      return respond(200, { accessToken: `${tokens.accessToken}-refreshed` }, 'application/json', {
        'set-cookie': `access_token=${tokens.accessToken}-refreshed; Path=/; HttpOnly; SameSite=Lax`,
      });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      return respond(200, { message: 'ok' });
    }
    if (path === '/api/llm/credentials' && method === 'POST') {
      const body = JSON.parse(req.postData() ?? '{}') as { provider?: string; apiKey?: string };
      const tail = (body.apiKey ?? '').slice(-4);
      return respond(201, {
        provider: body.provider ?? 'openai',
        hasKey: true,
        maskedHint: `sk-…${tail}`,
        updatedAt: new Date().toISOString(),
      });
    }
    if (path === '/api/llm/credentials/test' && method === 'POST') {
      return respond(200, { valid: true, provider: 'openai', maskedHint: `sk-…${CANARY.slice(-4)}` });
    }
    if (path === '/api/llm/credentials/status' && method === 'GET') {
      return respond(200, [{ provider: 'openai', hasKey: true, maskedHint: `sk-…${CANARY.slice(-4)}`, isValid: true }]);
    }
    if (path === '/api/llm/completions' && method === 'POST') {
      return respond(200, SSE_BODY, 'text/event-stream');
    }
    if ((path === '/api/llm/get-api-key' || path === '/api/llm/get-all-api-keys') && method === 'POST') {
      return respond(410, {
        code: 'CREDENTIALS_ENDPOINT_REMOVED',
        message: 'Endpoint supprimé',
        retryable: false,
        details: { migration: 'Utiliser POST /api/llm/completions' },
      });
    }
    if (path === '/api/llm/usage/summary' && method === 'GET') {
      return respond(200, {
        userId: 'user-sec09',
        days: 30,
        since: new Date().toISOString(),
        totals: { tokensIn: 12, tokensOut: 5, totalTokens: 17, calls: 1 },
        items: [{ date: '2026-12-01', provider: 'openai', model: 'gpt-test', tokensIn: 12, tokensOut: 5, totalTokens: 17, calls: 1 }],
      });
    }
    if (path === '/api/llm-configs' && method === 'GET') {
      return respond(200, []);
    }
    if (path === '/api/llm-configs' && method === 'POST') {
      return respond(200, { provider: 'OpenAI', enabled: true, hasApiKey: true, capabilities: {} });
    }
    if (path === '/api/local-llm-profiles' && method === 'GET') {
      return respond(200, []);
    }
    if (path === '/api/user/workspace' && method === 'GET') {
      return respond(200, {
        workflow: {
          id: 'wf-sec09',
          _id: 'wf-sec09',
          name: 'WF SEC-09',
          isActive: true,
          isDefault: true,
          canvasState: { zoom: 1, panX: 0, panY: 0 },
        },
        nodes: [],
        edges: [],
        agentPrototypes: [],
        agentInstances: [],
        llmConfigs: [],
        toolRuns: [],
        metadata: { userId: 'user-sec09', hasWorkflow: true },
      });
    }
    if (path === '/api/workflows' && method === 'GET') {
      return respond(200, { workflows: [] });
    }
    if (path === '/api/user-settings' && method === 'GET') {
      return respond(200, { preferences: { language: 'fr', theme: 'dark', saveMode: 'manual' } });
    }
    if (path === '/api/user-settings' && method === 'PUT') {
      return respond(200, { success: true });
    }
    if (path === '/api/sandbox/health' && method === 'GET') {
      return respond(200, { status: 'healthy', summary: 'mock', checkedAt: new Date().toISOString() });
    }
    if (path === '/api/runs' && method === 'GET') {
      return respond(200, { items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } });
    }
    if (path === '/api/tools' && method === 'GET') {
      return respond(200, { items: [] });
    }
    return respond(404, { error: `Unhandled API route in SEC-09 spec: ${method} ${path}` });
  });
}

/** Vide les DEUX stockages avant le scénario (insight-06 §2/§4). */
function clearBothStoragesBeforeScenario(page: Page) {
  return page.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      /* navigation privée */
    }
    try {
      sessionStorage.clear();
    } catch {
      /* navigation privée */
    }
  });
}

async function readStorages(page: Page): Promise<{ localStorage: Record<string, string>; sessionStorage: Record<string, string> }> {
  return page.evaluate(() => {
    const readAll = (storage: Storage): Record<string, string> => {
      const out: Record<string, string> = {};
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== null) out[key] = storage.getItem(key) ?? '';
      }
      return out;
    };
    return { localStorage: readAll(localStorage), sessionStorage: readAll(sessionStorage) };
  });
}

function expectNoSecret(haystack: string, label: string) {
  for (const canary of CANARIES) {
    expect(haystack, `${label}: canary présent`).not.toContain(canary);
  }
  for (const { name, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    const match = haystack.match(re);
    expect({ label, pattern: name, match }, `${label}: pattern ${name}`).toEqual({ label, pattern: name, match: null });
  }
}

function expectTrafficClean(traffic: TrafficLog) {
  for (const response of traffic.responses) {
    const haystack = `${JSON.stringify(response.headers)}\n${response.body}`;
    expectNoSecret(haystack, `réponse ${response.status} ${response.url}`);
  }
}

function expectStoragesClean(storages: { localStorage: Record<string, string>; sessionStorage: Record<string, string> }, label: string) {
  for (const [storageName, dump] of Object.entries(storages)) {
    for (const [key, value] of Object.entries(dump)) {
      expectNoSecret(value, `${label} ${storageName}[${key}]`);
    }
  }
}

async function loginViaUi(page: Page) {
  await page.goto('/');
  const loginButton = page.getByRole('button', { name: /Connexion|Sign In|Anmelden|Iniciar Sesión/i }).first();
  await loginButton.waitFor({ state: 'visible', timeout: 30_000 });
  await loginButton.click();
  await page.locator('#login-email').fill('sec09@test.local');
  await page.locator('#login-password').fill('Password123');
  await page.getByRole('button', { name: /Se connecter|Sign In|Entrar|Anmelden/i }).click();
  await expect(page.getByText('sec09@test.local').first()).toBeVisible({ timeout: 30_000 });
}

test.describe('US-SEC-09 — anti-leak navigateur (réseau + stockages)', () => {
  test('parcours login → config clé (canary) → chat cloud SSE → fermer : aucune fuite', async ({ page }) => {
    const traffic: TrafficLog = { requests: [], responses: [] };
    const tokens = { accessToken: 'sec09-access-token', refreshToken: 'sec09-refresh-token' };

    await clearBothStoragesBeforeScenario(page);
    await installApiMocks(page, traffic, tokens);

    // 1. login via l'UI (tokens factices)
    await loginViaUi(page);
    expectTrafficClean(traffic);
    expectStoragesClean(await readStorages(page), 'après login');

    // 2. config clé canary via le vrai chemin front write-only (POST /api/llm/credentials)
    const saved = await page.evaluate(
      async ({ canary, modulePath }) => {
        const mod = await import(modulePath);
        return mod.saveCredential('openai', canary);
      },
      { canary: CANARY, modulePath: PROXY_CLIENT_MODULE },
    );
    expect(saved.hasKey).toBe(true);
    expect(saved.maskedHint.endsWith(`…${CANARY.slice(-4)}`)).toBe(true);

    const statuses = await page.evaluate(async (modulePath) => {
      const mod = await import(modulePath);
      return mod.getCredentialStatuses();
    }, PROXY_CLIENT_MODULE);
    expect(statuses[0].maskedHint?.endsWith(`…${CANARY.slice(-4)}`)).toBe(true);

    // 3. chat cloud en SSE via le vrai client front du proxy
    const chunks = await page.evaluate(async (modulePath) => {
      const mod = await import(modulePath);
      const handle = await mod.streamChat({
        provider: 'openai',
        model: 'gpt-test',
        stream: true,
        messages: [{ role: 'user', content: 'bonjour' }],
      });
      const collected: unknown[] = [];
      for await (const chunk of handle.stream) collected.push(chunk);
      return collected;
    }, PROXY_CLIENT_MODULE);
    expect(chunks.map((c) => (c as { type: string }).type)).toEqual(['delta', 'usage', 'done']);

    // 4. sonde get-api-key → 410 (contrat), et aucune réponse ne contient le canary
    const probe = await page.evaluate(async () => {
      const response = await fetch('http://localhost:3001/api/llm/get-api-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'openai' }),
      });
      return { status: response.status, body: await response.text() };
    });
    expect(probe.status).toBe(410);
    expect(probe.body).toContain('CREDENTIALS_ENDPOINT_REMOVED');
    expectNoSecret(probe.body, 'sonde get-api-key');

    // ── assertions globales ──
    expectTrafficClean(traffic);
    expectStoragesClean(await readStorages(page), 'après config + chat');

    // le canary n'apparaît en requête QUE dans le corps du POST write-only /api/llm/credentials
    const requestsWithCanary = traffic.requests.filter((r) => (r.postData ?? '').includes(CANARY));
    expect(requestsWithCanary.length).toBe(1);
    expect(requestsWithCanary[0].url).toContain('/api/llm/credentials');
    expect(requestsWithCanary[0].method).toBe('POST');

    // l'app n'a jamais appelé get-api-key* (seule la sonde explicite ci-dessus)
    const appGetApiKeyCalls = traffic.requests.filter((r) => r.url.includes('/api/llm/get-api-key'));
    expect(appGetApiKeyCalls.length).toBe(1); // la sonde page.evaluate
    expect(appGetApiKeyCalls[0].postData ?? '').not.toContain(CANARY);

    // 5. fermer la page
    await page.close();
  });

  test('login après session guest (secrets sessionStorage + copie legacy localStorage) → les deux stockages vides', async ({
    page,
    context,
  }) => {
    const traffic: TrafficLog = { requests: [], responses: [] };
    const tokens = { accessToken: 'sec09b-access-token', refreshToken: 'sec09b-refresh-token' };

    await clearBothStoragesBeforeScenario(page);
    await installApiMocks(page, traffic, tokens);

    await page.goto('/');
    const loginButton = page.getByRole('button', { name: /Connexion|Sign In|Anmelden|Iniciar Sesión/i }).first();
    await loginButton.waitFor({ state: 'visible', timeout: 30_000 });

    // session guest : secret en sessionStorage (clé cloud) + workflow (non secret) en localStorage
    await page.evaluate(
      ({ canary }) => {
        sessionStorage.setItem('llm_configs_guest', JSON.stringify([{ provider: 'OpenAI', apiKey: canary, enabled: true }]));
        localStorage.setItem('guest_workflow_v1', JSON.stringify({ id: 'guest-wf-sec09', name: 'Guest WF', nodes: [], edges: [] }));
      },
      { canary: CANARY },
    );

    // comportement attendu US-SEC-08 (insight-06 §2) : un autre onglet ne voit PAS
    // les secrets de sessionStorage (scopé à l'onglet) — ce n'est PAS une fuite.
    const otherTab = await context.newPage();
    await otherTab.goto('/');
    const otherTabSecrets = await otherTab.evaluate(() => ({
      session: sessionStorage.getItem('llm_configs_guest'),
      local: localStorage.getItem('llm_configs_guest'),
    }));
    expect(otherTabSecrets.session).toBeNull();
    expect(otherTabSecrets.local).toBeNull();
    await otherTab.close();

    // copie legacy en localStorage + second secret en sessionStorage (double stockage)
    await page.evaluate(
      ({ canaryArc, canaryLegacy }) => {
        sessionStorage.setItem('arc_llm_api_key', canaryArc);
        localStorage.setItem('llmAgentWorkflow_configs', JSON.stringify([{ provider: 'OpenAI', apiKey: canaryLegacy }]));
      },
      { canaryArc: CANARY_ARC, canaryLegacy: CANARY_LEGACY },
    );

    // login → wipeGuestData couvre les deux stockages (insight-06 §4)
    await loginButton.click();
    await page.locator('#login-email').fill('sec09@test.local');
    await page.locator('#login-password').fill('Password123');
    await page.getByRole('button', { name: /Se connecter|Sign In|Entrar|Anmelden/i }).click();
    await expect(page.getByText('sec09@test.local').first()).toBeVisible({ timeout: 30_000 });

    const storages = await readStorages(page);
    for (const key of GUEST_SECRET_KEYS) {
      expect(storages.sessionStorage[key], `sessionStorage[${key}] après login`).toBeUndefined();
      expect(storages.localStorage[key], `localStorage[${key}] après login`).toBeUndefined();
    }
    expectStoragesClean(storages, 'après login (ex-guest)');
    expectTrafficClean(traffic);
  });
});
