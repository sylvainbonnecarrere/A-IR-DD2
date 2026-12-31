import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';

/**
 * US-J10-E06 / E12 — JALON 3 « Snapshots unifiés & Historique dans le flux »
 * (audit v3 §5, §7, §8 WF-10, §9 P10).
 *
 * Gate Playwright **WF-10** :
 * - snapshot `run` masqué (`hiddenFromHistory`, exclu de GET /releases par défaut) ;
 * - 3 origines visibles : `published` (v1), `manual` (v2), `pre_restore` (après restore) ;
 * - `vN` immuable : suppression de v2 ne renumérote PAS les versions restantes ;
 * - suppression de la version active (`isActivePublished`) **désactivée** (409 backend) ;
 * - restauration de v1 crée un snapshot `pre_restore` AVANT l'écrasement (réversibilité) ;
 * - panneau Historique **non** en `position: absolute` (colonne latérale flex, P10).
 *
 * Backend RÉEL via `playwright.j10e2e.config.ts`. Chaque test enregistre un
 * utilisateur frais (isolation + rate limiter).
 *
 * Pattern d'authentification ALIGNÉ sur `EZIM.Jalon2.cycle-vie.e2e.spec.ts` :
 * `initAuth` via `page.addInitScript` + `auth_data_v1` localStorage, URLs
 * relatives (baseURL = port 4173), jamais d'URL absolue port 4000.
 *
 * Non exécutable en local Windows (Playwright webServer hang) — la CI Linux
 * fait foi pour la preuve E2E.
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

interface ReleaseSummary {
  releaseId: string;
  workflowId: string;
  version: number;
  contentHash: string;
  createdAt: string;
  origin?: 'published' | 'manual' | 'pre_restore' | 'run';
  label?: string;
  hiddenFromHistory?: boolean;
  isActivePublished?: boolean;
  referencedByActiveRun?: boolean;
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
  const email = `j10e2e-j3-u${userCounter}-${E2E_NAMESPACE}@example.com`;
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

async function defaultWorkflowId(request: APIRequestContext, session: Session): Promise<string> {
  const res = await api<{ workflows: Array<{ _id?: string; id?: string; isDefault?: boolean; isActive?: boolean }> }>(
    request,
    'GET',
    '/api/workflows',
    { token: session.token },
  );
  expect(res.status).toBe(200);
  const workflow =
    res.body.workflows.find((candidate) => candidate.isDefault) ??
    res.body.workflows.find((candidate) => candidate.isActive) ??
    res.body.workflows[0];
  const id = String(workflow?._id ?? workflow?.id);
  expect(id).toMatch(OBJECT_ID_RE);
  return id;
}

/** Crée une release snapshot via POST /releases (origin manual/published). */
async function createRelease(
  request: APIRequestContext,
  session: Session,
  workflowId: string,
  body: Record<string, unknown> = {},
): Promise<ReleaseSummary> {
  const res = await api<{ release: ReleaseSummary }>(request, 'POST', `/api/j10/workflows/${workflowId}/releases`, {
    token: session.token,
    body,
  });
  expect([201, 200]).toContain(res.status);
  return res.body.release;
}

test.describe('Jalon 3 — WF-10 snapshots unifiés & Historique dans le flux', () => {
  test.setTimeout(300_000);

  test('WF-10 : origines visibles, vN immuable, suppression active désactivée, restore → pre_restore, panneau non absolute', async ({
    request,
    page,
  }) => {
    const session = await registerUser(request);
    const workflowId = await defaultWorkflowId(request, session);

    // Setup graphe : une release exige un graphe V2 NON VIDE (sinon 422
    // RELEASE_GRAPH_INVALID — « no persisted V2 nodes »). Créer un prototype +
    // une instance agent (pattern EZIM.Gate1.parcours) pour peupler le graphe.
    const prototypeRes = await api<{ _id?: string; id?: string }>(request, 'POST', '/api/agent-prototypes', {
      token: session.token,
      body: { name: 'Proto Jalon 3 E2E', llmProvider: 'openai', llmModel: 'gpt-5', robotId: 'AR_001' },
    });
    expect(prototypeRes.status).toBe(201);
    const prototypeId = String(prototypeRes.body._id ?? prototypeRes.body.id);
    expect(prototypeId).toMatch(OBJECT_ID_RE);
    const instanceRes = await api(request, 'POST', `/api/workflows/${workflowId}/instances/from-prototype`, {
      token: session.token,
      body: {
        prototypeId,
        position: { x: 640, y: 320 },
        name: 'Agent Jalon 3',
        configuration_json: { llmProvider: 'openai', llmModel: 'gpt-5' },
      },
    });
    expect([201, 200]).toContain(instanceRes.status);

    // --- Setup : une release `published` (v1) puis une `manual` (v2). ---
    // v1 : release créée puis activée → marque isActivePublished + origin published.
    const v1 = await createRelease(request, session, workflowId, { origin: 'published' });
    expect(v1.version).toBe(1);

    // v2 : snapshot `manual` via « Marquer une version » (origin manual).
    const v2 = await createRelease(request, session, workflowId, { origin: 'manual', label: 'Version de test' });
    expect(v2.version).toBe(2);
    expect(v2.origin).toBe('manual');
    expect(v2.label).toBe('Version de test');

    // Snapshot `run` masqué : seed directement en Mongo (origin run +
    // hiddenFromHistory) pour prouver le filtrage de GET /releases.
    const mongo = new MongoClient(MONGODB_URI);
    await mongo.connect();
    const db = mongo.db();
    const runSnapshotId = new ObjectId();
    await db.collection('workflow_releases').insertOne({
      _id: runSnapshotId,
      releaseId: runSnapshotId,
      workflowId: new ObjectId(workflowId),
      version: 3,
      contentHash: 'a'.repeat(64),
      compatibilitySchemaVersion: 1,
      createdAt: new Date(),
      authorUserId: new ObjectId(session.userId),
      validation: { status: 'valid', issues: [] },
      snapshot: {
        nodes: [],
        edges: [],
        capabilities: [],
        networkPolicy: { mode: 'none', webFetchAllowlist: [] },
        timeouts: {},
        budgets: { maxStepsPerRun: 1, maxLlmTurnsPerRun: 1, maxToolCallsPerRun: 1, maxWallTimeMs: 1000 },
      },
      origin: 'run',
      hiddenFromHistory: true,
    });
    await mongo.close();

    // GET /releases par défaut : le snapshot run masqué est EXCLU.
    const listRes = await api<{ releases: ReleaseSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/releases`, {
      token: session.token,
    });
    expect(listRes.status).toBe(200);
    const versions = listRes.body.releases.map((r) => r.version);
    expect(versions).toContain(1);
    expect(versions).toContain(2);
    expect(versions).not.toContain(3); // snapshot run masqué

    // --- UI : ouvrir le panneau Historique. ---
    await initAuth(page, session);
    await page.goto('/');
    // Attendre le toolbar avec un workflowId (hydratation du store).
    const toolbar = page.getByTestId('workflow-toolbar');
    await expect(toolbar).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await toolbar.getAttribute('data-workflow-id')) ?? '', { timeout: 30_000 }).toMatch(OBJECT_ID_RE);

    // Ouvrir le dropdown Historique puis le panneau.
    await page.getByTestId('canvas-mode-history').click();
    await page.getByTestId('j10-history-open-panel').click();

    // WF-10 (P10/E12) : le panneau Historique n'est PAS en position absolute.
    const historyPanel = page.getByTestId('j10-runs-history-panel');
    await expect(historyPanel).toBeVisible({ timeout: 30_000 });
    const position = await historyPanel.evaluate((el) => window.getComputedStyle(el).position);
    expect(position).not.toBe('absolute');

    // Les snapshots v1 et v2 sont visibles dans le panneau.
    const snapshotsPanel = page.getByTestId('j10-snapshots-panel');
    await expect(snapshotsPanel).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`j10-history-item-${v1.releaseId}`)).toBeVisible();
    await expect(page.getByTestId(`j10-history-item-${v2.releaseId}`)).toBeVisible();

    // « Marquer une version » inline présent (arbitrage K).
    await expect(page.getByTestId('j10-mark-version')).toBeVisible();

    // Le snapshot run masqué (v3) n'apparaît PAS dans le panneau.
    await expect(page.getByTestId(`j10-history-item-${runSnapshotId.toHexString()}`)).toHaveCount(0);

    // --- Suppression de la version active désactivée (WF-10). ---
    // Marquer v1 comme active via l'API d'activation (nécessite runtime wired ;
    // en mode stub on seed isActivePublished directement en Mongo).
    const mongo2 = new MongoClient(MONGODB_URI);
    await mongo2.connect();
    await mongo2
      .db()
      .collection('workflow_releases')
      .updateOne({ releaseId: new ObjectId(v1.releaseId) }, { $set: { isActivePublished: true, origin: 'published' } });
    await mongo2.close();
    await page.reload();
    await expect(page.getByTestId('canvas-mode-history')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('canvas-mode-history').click();
    await page.getByTestId('j10-history-open-panel').click();
    await expect(page.getByTestId(`j10-history-item-${v1.releaseId}`)).toBeVisible({ timeout: 30_000 });
    // Bouton supprimer de v1 (active) DESACTIVÉ.
    await expect(page.getByTestId(`j10-delete-snapshot-${v1.releaseId}`)).toBeDisabled();
    // Badge active visible.
    await expect(page.getByTestId(`j10-snapshot-active-${v1.releaseId}`)).toBeVisible();

    // --- Restauration de v1 crée un snapshot pre_restore (WF-10). ---
    const restoreResponsePromise = page.waitForResponse(
      (response) => response.url().includes(`/releases/${v1.releaseId}/restore`) && response.request().method() === 'POST',
    );
    await page.getByTestId(`j10-restore-${v1.releaseId}`).click();
    const restoreResponse = await restoreResponsePromise;
    expect(restoreResponse.status()).toBe(200);
    const restoreBody = (await restoreResponse.json()) as { preRestoreRelease: ReleaseSummary };
    expect(restoreBody.preRestoreRelease.origin).toBe('pre_restore');
    // Le pre_restore apparaît dans la liste (nouvelle version, pas de renumérotation).
    await expect
      .poll(async () => {
        const res = await api<{ releases: ReleaseSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/releases`, {
          token: session.token,
        });
        return res.body.releases.some((r) => r.origin === 'pre_restore');
      })
      .toBe(true);

    // --- Suppression de v2 sans renumérotation (WF-10). ---
    page.on('dialog', (dialog) => void dialog.accept());
    const deleteResponsePromise = page.waitForResponse(
      (response) => response.url().includes(`/releases/${v2.releaseId}`) && response.request().method() === 'DELETE',
    );
    await page.getByTestId(`j10-delete-snapshot-${v2.releaseId}`).click();
    const deleteResponse = await deleteResponsePromise;
    expect(deleteResponse.status()).toBe(200);
    // v1 et le pre_restore gardent LEURS numéros (pas de renumérotation).
    const listAfterDelete = await api<{ releases: ReleaseSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/releases`, {
      token: session.token,
    });
    const remaining = listAfterDelete.body.releases;
    expect(remaining.some((r) => r.version === 1)).toBe(true); // v1 non renumérotée
    expect(remaining.some((r) => r.version === 2)).toBe(false); // v2 supprimée
    const preRestore = remaining.find((r) => r.origin === 'pre_restore');
    expect(preRestore).toBeTruthy();
    expect(preRestore!.version).toBeGreaterThan(2); // version monotone, pas renumérotée
  });
});
