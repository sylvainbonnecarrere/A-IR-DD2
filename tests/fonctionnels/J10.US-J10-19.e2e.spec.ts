import { expect, test, request as playwrightRequest, type APIRequestContext, type Page } from '@playwright/test';
import { createHash } from 'crypto';
import { readFile } from 'fs/promises';

/**
 * US-J10-19 — Batterie E2E Playwright phase 3 (QA complète post-US-J10-06).
 *
 * Spec `*.e2e.spec.ts` exécutée par `playwright.j10e2e.config.ts` contre le
 * backend RÉEL buildé + Mongo (service CI mongo:8.0) + worker J10 embedded :
 * - scénario 1 : run manuel interactif (POST 201 puis 200 même runId, statut
 *   jusqu'à `completed`, transcript structuré visible depuis le navigateur,
 *   aucun chemin absolu exposé) ;
 * - scénario 2 : web_fetch — allowlist au niveau run (entrées invalides → 400
 *   avant toute exécution, hostname RFC 1123 valide → 201) + replay d'un run
 *   non terminal → 409 `RUN_NOT_TERMINAL` ;
 * - scénario 3 : annulation (cancel 200 puis 409 `RUN_ALREADY_TERMINAL`, run
 *   annulé jamais repris par le worker) ;
 * - scénario 4 : replay depuis la trace (nouveau runId, effets persistés
 *   sautés — pas de ré-exécution) ;
 * - scénario 5 : releases (publication 201 + contentHash sha256, activation
 *   200, 409 `DEPLOYMENT_ALREADY_ACTIVE`, modèle local → 422
 *   `LOCAL_MODEL_NOT_ALLOWED`, swap active→active 200 journalisé, kill switch
 *   ON → `acceptsNewTriggers: false`, clear avec raison tracée) ;
 * - scénario 6 : auth (401 sans token sur toutes les routes J10, 403 cross-user).
 *
 * Chaque test enregistre un utilisateur frais (évite le rate limiter
 * 60 req/min/user des routes J10 et isole les données).
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';
const E2E_NAMESPACE = `${Date.now()}-${process.pid}`;

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/;
// Marqueurs de chemins absolus serveur qui ne doivent JAMAIS fuiter dans les
// réponses J10 (transcript, trace, artefacts).
const ABSOLUTE_PATH_MARKERS = [/\/home\//, /\/Users\//, /\/workspace\//, /\/tmp\//, /[A-Za-z]:\\/];

interface ApiResult {
  status: number;
  body: unknown;
}

async function api(
  request: APIRequestContext,
  method: 'GET' | 'POST',
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<ApiResult> {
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
  return { status: response.status(), body };
}

interface Session {
  token: string;
  refreshToken: string;
  userId: string;
  email: string;
}

let userCounter = 0;

async function registerUser(request: APIRequestContext): Promise<Session> {
  userCounter += 1;
  const email = `j10e2e-u${userCounter}-${Date.now()}@example.com`;
  const res = await api(request, 'POST', '/api/auth/register', {
    body: { email, password: 'Test1234' },
  });
  expect(res.status).toBe(201);
  const body = res.body as { accessToken: string; refreshToken: string; user: { id: string } };
  return { token: body.accessToken, refreshToken: body.refreshToken, userId: body.user.id, email };
}

async function createWorkflow(request: APIRequestContext, session: Session, name: string): Promise<string> {
  const res = await api(request, 'POST', '/api/workflows', { token: session.token, body: { name } });
  expect(res.status).toBe(201);
  const workflow = res.body as { _id?: string; id?: string };
  const id = String(workflow._id ?? workflow.id);
  expect(id).toMatch(OBJECT_ID_RE);
  return id;
}

async function getActiveWorkflow(request: APIRequestContext, session: Session): Promise<string> {
  const res = await api(request, 'GET', '/api/workflows', { token: session.token });
  expect(res.status).toBe(200);
  const body = res.body as
    | Array<{ _id?: string; id?: string; isActive?: boolean; isDefault?: boolean }>
    | { workflows?: Array<{ _id?: string; id?: string; isActive?: boolean; isDefault?: boolean }> };
  const workflows = Array.isArray(body) ? body : (body.workflows ?? []);
  const workflow = workflows.find((candidate) => candidate.isActive) ?? workflows.find((candidate) => candidate.isDefault) ?? workflows[0];
  const id = String(workflow?._id ?? workflow?.id);
  expect(id).toMatch(OBJECT_ID_RE);
  return id;
}

async function createAgentNode(
  request: APIRequestContext,
  session: Session,
  workflowId: string,
  prototypeBody: Record<string, unknown>,
): Promise<string> {
  const proto = await api(request, 'POST', '/api/agent-prototypes', { token: session.token, body: prototypeBody });
  expect(proto.status).toBe(201);
  const prototypeId = String((proto.body as { _id?: string; id?: string })._id ?? (proto.body as { id?: string }).id);
  expect(prototypeId).toMatch(OBJECT_ID_RE);

  const instance = await api(request, 'POST', `/api/workflows/${workflowId}/instances/from-prototype`, {
    token: session.token,
    body: {
      prototypeId,
      position: { x: 0, y: 0 },
      name: 'Agent E2E',
      configuration_json: {
        llmProvider: prototypeBody.llmProvider,
        model: prototypeBody.llmModel,
        ...(typeof prototypeBody.localLLMProfileId === 'string' ? { localLLMProfileId: prototypeBody.localLLMProfileId } : {}),
      },
    },
  });
  expect(instance.status).toBe(201);
  return (instance.body as { node: { id: string } }).node.id;
}

async function createRun(
  request: APIRequestContext,
  session: Session,
  workflowId: string,
  body: Record<string, unknown>,
): Promise<ApiResult> {
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? `${body.idempotencyKey}-${E2E_NAMESPACE}` : undefined;
  return api(request, 'POST', `/api/j10/workflows/${workflowId}/runs`, {
    token: session.token,
    body: { ...body, ...(idempotencyKey !== undefined ? { idempotencyKey } : {}) },
  });
}

async function waitForRunStatus(
  request: APIRequestContext,
  session: Session,
  runId: string,
  wanted: readonly string[],
  timeoutMs = 60_000,
): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await api(request, 'GET', `/api/j10/runs/${runId}`, { token: session.token });
    expect(res.status).toBe(200);
    const run = res.body as { status: string };
    if (wanted.includes(run.status)) return res.body as Record<string, unknown>;
    if (Date.now() > deadline) {
      throw new Error(`run ${runId} toujours '${run.status}' après ${timeoutMs} ms (attendu: ${wanted.join('|')})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_100));
  }
}

function expectNoAbsolutePathLeak(payload: unknown): void {
  const serialized = JSON.stringify(payload) ?? '';
  for (const marker of ABSOLUTE_PATH_MARKERS) {
    expect(serialized).not.toMatch(marker);
  }
}

interface TraceEntry {
  seq: number;
  effects?: unknown[];
  effectIdempotencyKeys?: string[];
}

async function readTrace(request: APIRequestContext, session: Session, runId: string) {
  const res = await api(request, 'GET', `/api/j10/runs/${runId}/trace`, { token: session.token });
  expect(res.status).toBe(200);
  return res.body as { runId: string; status: string; seq: number; trace: TraceEntry[]; events: unknown[]; transcript: unknown[] };
}

test.describe('US-J10-19 — Batterie E2E phase 3 (backend réel + Mongo + worker embedded)', () => {
  test.beforeAll(async ({ request }) => {
    // Le webServer attend /api/health (listen) ; on attend ici la vraie
    // readiness (Mongo + workers) pour des scénarios déterministes.
    const deadline = Date.now() + 90_000;
    for (;;) {
      const res = await request.fetch(`${BACKEND}/api/health/ready`);
      if (res.status() === 200) return;
      if (Date.now() > deadline) throw new Error('backend /api/health/ready jamais 200 (90 s)');
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  });

  test('1. Run manuel interactif : 201 puis 200 (même runId), completed, transcript structuré visible navigateur, aucun chemin absolu', async ({
    request,
    page,
  }: {
    request: APIRequestContext;
    page: Page;
  }) => {
    const session = await registerUser(request);
    const workflowId = await getActiveWorkflow(request, session);
    await createAgentNode(request, session, workflowId, {
      name: 'Proto artefact E2E',
      llmProvider: 'openai',
      llmModel: 'gpt-5',
      robotId: 'AR_001',
    });

    const first = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-run-manuel-1',
      draftRevision: 'e2e-draft-1',
    });
    expect(first.status).toBe(201);
    const created = first.body as { runId: string; status: string; replayed: boolean };
    expect(created.runId).toMatch(OBJECT_ID_RE);
    expect(created.replayed).toBe(false);

    // Rejeu idempotent : même idempotencyKey → 200 + même runId.
    const second = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-run-manuel-1',
      draftRevision: 'e2e-draft-1',
    });
    expect(second.status).toBe(200);
    const replayed = second.body as { runId: string; replayed: boolean };
    expect(replayed.runId).toBe(created.runId);
    expect(replayed.replayed).toBe(true);

    // Le worker embedded fait passer le run à completed.
    const run = await waitForRunStatus(request, session, created.runId, ['completed', 'failed']);
    expect(run.status).toBe('completed');

    // Transcript structuré exposé par l'API.
    const runBody = run as { transcript?: unknown[]; events?: unknown[] };
    expect(Array.isArray(runBody.transcript)).toBe(true);
    expect(runBody.transcript!.length).toBeGreaterThan(0);
    for (const message of runBody.transcript!) {
      expect(typeof message).toBe('object');
      expect(message).not.toBeNull();
    }

    // Trace rejouable + artefacts : aucun chemin absolu serveur exposé.
    const trace = await readTrace(request, session, created.runId);
    expect(trace.transcript.length).toBeGreaterThan(0);
    const artifacts = await api(request, 'GET', `/api/j10/runs/${created.runId}/artifacts`, { token: session.token });
    expect(artifacts.status).toBe(200);
    expectNoAbsolutePathLeak(run);
    expectNoAbsolutePathLeak(trace);
    expectNoAbsolutePathLeak(artifacts.body);
    const artifactList = (
      artifacts.body as { artifacts: Array<{ path?: string; relativePath?: string; sha256: string; destination?: string }> }
    ).artifacts;
    expect(artifactList.length).toBeGreaterThan(0);
    for (const artifact of artifactList) {
      const artifactPath = artifact.path ?? artifact.relativePath;
      expect(artifactPath).toBeDefined();
      expect(artifactPath!.startsWith('/')).toBe(false);
      expect(artifactPath).not.toContain('..');
      expect(artifact.sha256).toMatch(SHA256_RE);
      expect(artifact.destination).toBe('run');
    }
    const firstArtifact = artifactList[0];
    const firstPath = firstArtifact.path ?? firstArtifact.relativePath!;
    const download = await request.fetch(
      `${BACKEND}/api/j10/runs/${created.runId}/artifacts/content?path=${encodeURIComponent(firstPath)}&sha256=${firstArtifact.sha256}`,
      { headers: { authorization: `Bearer ${session.token}` } },
    );
    expect(download.status()).toBe(200);
    expect(download.headers()['x-artifact-sha256']).toBe(firstArtifact.sha256);
    const downloadedBody = await download.body();
    expect(createHash('sha256').update(downloadedBody).digest('hex')).toBe(firstArtifact.sha256);

    const publishBody = { path: firstPath, sha256: firstArtifact.sha256 };
    const published = await api(request, 'POST', `/api/j10/runs/${created.runId}/artifacts/publish`, {
      token: session.token,
      body: publishBody,
    });
    expect(published.status).toBe(201);
    const publishedBody = published.body as {
      workspace: { path: string; sha256: string; destination: string };
      catalog: { path: string; sha256: string; destination: string };
    };
    expect(publishedBody.workspace.destination).toBe('workspace');
    expect(publishedBody.catalog.destination).toBe('catalog');
    expectNoAbsolutePathLeak(published.body);

    const republished = await api(request, 'POST', `/api/j10/runs/${created.runId}/artifacts/publish`, {
      token: session.token,
      body: publishBody,
    });
    expect(republished.status).toBe(200);
    expect(republished.body).toMatchObject({ replayed: true, workspace: publishedBody.workspace, catalog: publishedBody.catalog });

    for (const destination of ['workspace', 'catalog'] as const) {
      const list = await api(request, 'GET', `/api/j10/workspaces/${workflowId}/artifacts?destination=${destination}`, {
        token: session.token,
      });
      expect(list.status).toBe(200);
      expectNoAbsolutePathLeak(list.body);
      expect(list.body).toMatchObject({ artifacts: expect.arrayContaining([publishedBody[destination]]) });
    }

    // E2E navigateur : le transcript est lisible DEPUIS le navigateur (CORS
    // dev autorise 127.0.0.1) — la page sert de contexte d'appel réel.
    // Lot L2 : cookies HttpOnly (plus de localStorage).
    await page.context().addCookies([
      { name: 'access_token', value: session.token, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
      { name: 'refresh_token', value: session.refreshToken, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
    ]);
    await page.goto('/');
    // US-J10-23 / C5 : la liste des runs s'affiche via le dropdown « Historique »
    // (clic sur « Ouvrir le panneau Historique »).
    await page.getByTestId('canvas-mode-history').click();
    await page.getByTestId('j10-history-open-panel').click();
    await page.getByTestId(`j10-run-history-item-${created.runId}`).click();

    const artifactTestId = `j10-artifact-${firstArtifact.sha256.slice(0, 8)}`;
    const uiArtifacts = page.locator(`[data-testid="${artifactTestId}"]`);
    await expect(uiArtifacts).toHaveCount(3);
    const runArtifact = page.locator(`[data-testid="${artifactTestId}"][data-destination="run"]`);
    await expect(runArtifact).toBeVisible();
    await expect(runArtifact).toContainText(firstPath);
    await expect(runArtifact).toContainText(firstArtifact.sha256.slice(0, 8));
    await expect(page.locator(`[data-testid="${artifactTestId}"][data-destination="workspace"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="${artifactTestId}"][data-destination="catalog"]`)).toBeVisible();
    const artifactPanelText = await page.getByTestId('j10-run-artifacts').innerText();
    for (const marker of ABSOLUTE_PATH_MARKERS) expect(artifactPanelText).not.toMatch(marker);

    const browserDownloadEvent = page.waitForEvent('download', { timeout: 5_000 });
    await runArtifact.locator('button').click();
    const browserDownload = await browserDownloadEvent;
    const browserDownloadPath = await browserDownload.path();
    expect(browserDownloadPath).not.toBeNull();
    const browserDownloadedBody = await readFile(browserDownloadPath!);
    expect(createHash('sha256').update(browserDownloadedBody).digest('hex')).toBe(firstArtifact.sha256);

    const fromBrowser = await page.evaluate(
      async ([backend, runId, token]) => {
        const res = await fetch(`${backend}/api/j10/runs/${runId}`, {
          headers: { authorization: `Bearer ${token}` },
        });
        return { status: res.status, body: await res.json() };
      },
      [BACKEND, created.runId, session.token] as const,
    );
    expect(fromBrowser.status).toBe(200);
    const browserBody = fromBrowser.body as { status: string; transcript: unknown[] };
    expect(browserBody.status).toBe('completed');
    expect(Array.isArray(browserBody.transcript)).toBe(true);
    expect(browserBody.transcript.length).toBeGreaterThan(0);
  });

  test('2. web_fetch : allowlist run — entrées invalides refusées (400) avant exécution, hostname valide accepté (201), replay non terminal 409', async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session, 'WF E2E web_fetch');

    // IP littérale interdite dans l'allowlist.
    const ipLiteral = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-wf-ip',
      draftRevision: 'e2e-draft-1',
      webFetchAllowedHosts: ['10.0.0.5'],
    });
    expect(ipLiteral.status).toBe(400);
    expect((ipLiteral.body as { code: string }).code).toBe('INVALID_BODY');

    // Schéma + chemin interdits (hostname RFC 1123 nu uniquement).
    const withScheme = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-wf-scheme',
      draftRevision: 'e2e-draft-1',
      webFetchAllowedHosts: ['https://example.com/path'],
    });
    expect(withScheme.status).toBe(400);

    // Credentials interdits dans une entrée.
    const withCreds = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-wf-creds',
      draftRevision: 'e2e-draft-1',
      webFetchAllowedHosts: ['user:pass@example.com'],
    });
    expect(withCreds.status).toBe(400);

    // Allowlist bornée à 32 entrées.
    const tooMany = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-wf-33',
      draftRevision: 'e2e-draft-1',
      webFetchAllowedHosts: Array.from({ length: 33 }, (_, i) => `h${i}.example.com`),
    });
    expect(tooMany.status).toBe(400);

    // Hostname RFC 1123 valide → run créé (201).
    const valid = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-wf-ok',
      draftRevision: 'e2e-draft-1',
      webFetchAllowedHosts: ['example.com'],
    });
    expect(valid.status).toBe(201);
    const validRun = valid.body as { runId: string };

    // Replay exigé sur un run terminal : run encore non terminal → 409.
    const replayEarly = await api(request, 'POST', `/api/j10/runs/${validRun.runId}/replay`, { token: session.token });
    expect(replayEarly.status).toBe(409);
    expect((replayEarly.body as { code: string }).code).toBe('RUN_NOT_TERMINAL');
  });

  test('3. Annulation : cancel 200 puis 409 RUN_ALREADY_TERMINAL, run annulé jamais repris', async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session, 'WF E2E cancel');

    const created = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-cancel-1',
      draftRevision: 'e2e-draft-1',
    });
    expect(created.status).toBe(201);
    const runId = (created.body as { runId: string }).runId;

    // Le run est 'queued' à ce stade (poll worker 1 s) : cancel → 200.
    const cancelled = await api(request, 'POST', `/api/j10/runs/${runId}/cancel`, { token: session.token });
    expect(cancelled.status).toBe(200);
    expect((cancelled.body as { status: string }).status).toBe('cancelled');

    // Second cancel → 409 RUN_ALREADY_TERMINAL.
    const again = await api(request, 'POST', `/api/j10/runs/${runId}/cancel`, { token: session.token });
    expect(again.status).toBe(409);
    expect((again.body as { code: string }).code).toBe('RUN_ALREADY_TERMINAL');

    const read = await api(request, 'GET', `/api/j10/runs/${runId}`, { token: session.token });
    expect(read.status).toBe(200);
    const run = read.body as { status: string; events: Array<{ type: string }> };
    expect(run.status).toBe('cancelled');
    expect(run.events.some((event) => event.type === 'run:cancelled')).toBe(true);

    // Le worker ne reprend jamais un run annulé : après plusieurs cycles
    // de poll (1 s), le statut reste 'cancelled'.
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    const reread = await api(request, 'GET', `/api/j10/runs/${runId}`, { token: session.token });
    expect((reread.body as { status: string }).status).toBe('cancelled');
  });

  test('4. Replay : nouveau run depuis la trace, effets persistés sautés (pas de ré-exécution)', async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const session = await registerUser(request);
    const workflowId = await createWorkflow(request, session, 'WF E2E replay');

    const created = await createRun(request, session, workflowId, {
      idempotencyKey: 'e2e-replay-src',
      draftRevision: 'e2e-draft-1',
    });
    expect(created.status).toBe(201);
    const sourceRunId = (created.body as { runId: string }).runId;
    await waitForRunStatus(request, session, sourceRunId, ['completed', 'failed']);

    const sourceTrace = await readTrace(request, session, sourceRunId);
    const sourceEffectCount = sourceTrace.trace.reduce((acc, entry) => acc + (entry.effects?.length ?? 0), 0);
    expect(sourceEffectCount).toBeGreaterThan(0);

    const replay = await api(request, 'POST', `/api/j10/runs/${sourceRunId}/replay`, { token: session.token });
    expect(replay.status).toBe(201);
    const plan = replay.body as { runId: string; replayOf: string; status: string; plan: { skipped: number; execute: number } };
    expect(plan.runId).toMatch(OBJECT_ID_RE);
    expect(plan.runId).not.toBe(sourceRunId);
    expect(plan.replayOf).toBe(sourceRunId);
    // Tous les effets déjà persistés dans la trace source sont sautés.
    expect(plan.plan.skipped).toBe(sourceEffectCount);
    expect(plan.plan.execute).toBe(0);

    // Le run replayé aboutit sans ré-exécuter les effets.
    const replayed = await waitForRunStatus(request, session, plan.runId, ['completed', 'failed']);
    expect(replayed.status).toBe('completed');
  });

  test('5. Releases : publication 201+hash, activation 422 RUNTIME_NOT_WIRED (env non câblé, US-J10-21 C1), 422 modèle local, swap sans activation 422, kill switch, clear tracé', async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const session = await registerUser(request);

    async function buildGraph(workflowId: string, prototypeBody: Record<string, unknown>): Promise<void> {
      const agentNodeId = await createAgentNode(request, session, workflowId, prototypeBody);

      const trigger = await api(request, 'POST', `/api/workflows/${workflowId}/v2/nodes`, {
        token: session.token,
        body: { nodeType: 'trigger', position: { x: 240, y: 0 }, nodeData: { triggerKey: 'cron:e2e', schedule: '0 8 * * *' } },
      });
      expect(trigger.status).toBe(201);
      const triggerNodeId = (trigger.body as { node: { id: string } }).node.id;

      const edge = await api(request, 'POST', `/api/workflows/${workflowId}/v2/edges`, {
        token: session.token,
        body: { source: agentNodeId, target: triggerNodeId },
      });
      expect(edge.status).toBe(201);
    }

    // --- Workflow cloud (openai) : cycle complet release/déploiement. ---
    const workflowId = await createWorkflow(request, session, 'WF E2E releases');
    await buildGraph(workflowId, { name: 'Proto cloud E2E', llmProvider: 'openai', llmModel: 'gpt-5', robotId: 'AR_001' });

    const pub1 = await api(request, 'POST', `/api/j10/workflows/${workflowId}/releases`, { token: session.token, body: {} });
    expect(pub1.status).toBe(201);
    const release1 = (pub1.body as { release: { releaseId: string; version: number; contentHash: string } }).release;
    expect(release1.releaseId).toMatch(OBJECT_ID_RE);
    expect(release1.contentHash).toMatch(SHA256_RE);
    expect(release1.version).toBe(1);

    // US-J10-21 (C1) : cet env E2E n'est PAS câblé (J10_EFFECT_HANDLERS non
    // 'wired') → activation REFUSÉE 422 RUNTIME_NOT_WIRED (garde d'activation).
    const activate = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/activate`, {
      token: session.token,
      body: { releaseId: release1.releaseId },
    });
    expect(activate.status).toBe(422);
    expect((activate.body as { code: string }).code).toBe('RUNTIME_NOT_WIRED');

    // L'état déployé expose runtimeWired=false (bandeau Atelier/Supervision).
    const stateAfterActivate = await api(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token: session.token });
    expect(stateAfterActivate.status).toBe(200);
    const state1 = stateAfterActivate.body as { acceptsNewTriggers: boolean; runtimeWired: boolean; audit: Array<{ action: string }> };
    expect(state1.acceptsNewTriggers).toBe(false);
    expect(state1.runtimeWired).toBe(false);
    // Aucune activation persistée (garde avant persistance).
    expect(state1.audit.some((entry) => entry.action === 'activate')).toBe(false);

    // Seconde release publiée (201, version 2) ; swap sans activation → 422.
    const pub2 = await api(request, 'POST', `/api/j10/workflows/${workflowId}/releases`, { token: session.token, body: {} });
    expect(pub2.status).toBe(201);
    const release2 = (pub2.body as { release: { releaseId: string; version: number } }).release;
    expect(release2.version).toBe(2);

    const swap = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/swap`, {
      token: session.token,
      body: { releaseId: release2.releaseId },
    });
    expect(swap.status).toBe(422);
    expect((swap.body as { code: string }).code).toBe('DEPLOYMENT_NOT_ACTIVE');

    // Kill switch ON → triggers bloqués ; clear sans raison → 422 ; clear
    // avec raison → 200 tracé ; clear à nouveau → 409.
    const killOn = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/kill-switch`, {
      token: session.token,
      body: { enabled: true },
    });
    expect(killOn.status).toBe(200);
    const blocked = await api(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token: session.token });
    expect((blocked.body as { acceptsNewTriggers: boolean }).acceptsNewTriggers).toBe(false);

    const killAgain = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/kill-switch`, {
      token: session.token,
      body: { enabled: true },
    });
    expect(killAgain.status).toBe(409);
    expect((killAgain.body as { code: string }).code).toBe('KILL_SWITCH_ALREADY_ON');

    const clearNoReason = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/kill-switch/clear`, {
      token: session.token,
      body: { reason: '' },
    });
    expect(clearNoReason.status).toBe(422);
    expect((clearNoReason.body as { code: string }).code).toBe('KILL_SWITCH_REASON_REQUIRED');

    const clear = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/kill-switch/clear`, {
      token: session.token,
      body: { reason: 'levée incident QA e2e US-J10-19' },
    });
    expect(clear.status).toBe(200);
    expect((clear.body as { audit: { reason: string } }).audit.reason).toBe('levée incident QA e2e US-J10-19');

    const afterClear = await api(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token: session.token });
    const afterClearBody = afterClear.body as {
      acceptsNewTriggers: boolean;
      audit: Array<{ action: string; reason?: string }>;
    };
    // Env non câblé : aucune activation possible → acceptsNewTriggers reste false.
    expect(afterClearBody.acceptsNewTriggers).toBe(false);
    const clearEntry = afterClearBody.audit.find((entry) => entry.action === 'kill_switch_clear');
    expect(clearEntry?.reason).toBe('levée incident QA e2e US-J10-19');

    const clearAgain = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/kill-switch/clear`, {
      token: session.token,
      body: { reason: 'rien à acquitter' },
    });
    expect(clearAgain.status).toBe(409);
    expect((clearAgain.body as { code: string }).code).toBe('KILL_SWITCH_ALREADY_OFF');

    // --- Workflow avec modèle local (lmstudio/loopback) : 422 en prod. ---
    const localWorkflowId = await createWorkflow(request, session, 'WF E2E local model');
    await buildGraph(localWorkflowId, {
      name: 'Proto local E2E',
      llmProvider: 'lmstudio',
      llmModel: 'qwen2.5-local',
      robotId: 'AR_001',
      localLLMProfileId: 'local-profile-e2e',
    });
    const pubLocal = await api(request, 'POST', `/api/j10/workflows/${localWorkflowId}/releases`, { token: session.token, body: {} });
    expect(pubLocal.status).toBe(201);
    const localRelease = (pubLocal.body as { release: { releaseId: string } }).release;
    const activateLocal = await api(request, 'POST', `/api/j10/workflows/${localWorkflowId}/deployments/activate`, {
      token: session.token,
      body: { releaseId: localRelease.releaseId },
    });
    expect(activateLocal.status).toBe(422);
    expect((activateLocal.body as { code: string }).code).toBe('LOCAL_MODEL_NOT_ALLOWED');
  });

  test('6. Auth : 401 sans token sur toutes les routes J10, 403 cross-user', async ({ request }: { request: APIRequestContext }) => {
    const owner = await registerUser(request);
    const stranger = await registerUser(request);
    // Lot L2 : /api/auth/register pose les cookies HttpOnly dans le jar du `request` —
    // la boucle « sans token » doit partir d'un contexte neuf sans cookie (sinon
    // authentifié via cookie -> 403 au lieu de 401).
    const anon = await playwrightRequest.newContext({ baseURL: BACKEND });
    const workflowId = await createWorkflow(request, owner, 'WF E2E auth');

    const created = await createRun(request, owner, workflowId, {
      idempotencyKey: 'e2e-auth-1',
      draftRevision: 'e2e-draft-1',
    });
    expect(created.status).toBe(201);
    const runId = (created.body as { runId: string }).runId;
    const otherRunId = '64f00000000000000000a240';

    // 401 sans token sur toutes les routes J10.
    const unauthenticated: Array<['GET' | 'POST', string, unknown?]> = [
      ['POST', `/api/j10/workflows/${workflowId}/runs`, { idempotencyKey: 'e2e-noauth', draftRevision: 'd' }],
      ['GET', `/api/j10/runs/${runId}`, undefined],
      ['GET', `/api/j10/runs/${runId}/trace`, undefined],
      ['GET', `/api/j10/runs/${runId}/artifacts`, undefined],
      ['POST', `/api/j10/runs/${runId}/cancel`, {}],
      ['POST', `/api/j10/runs/${runId}/replay`, {}],
      ['POST', `/api/j10/workflows/${workflowId}/releases`, {}],
      ['GET', `/api/j10/workflows/${workflowId}/releases`, undefined],
      ['POST', `/api/j10/workflows/${workflowId}/deployments/activate`, { releaseId: otherRunId }],
      ['POST', `/api/j10/workflows/${workflowId}/deployments/swap`, { releaseId: otherRunId }],
      ['POST', `/api/j10/workflows/${workflowId}/deployments/kill-switch`, { enabled: true }],
      ['POST', `/api/j10/workflows/${workflowId}/deployments/kill-switch/clear`, { reason: 'x' }],
      ['GET', `/api/j10/workflows/${workflowId}/deployments`, undefined],
    ];
    for (const [method, path, body] of unauthenticated) {
      const res = await api(anon, method, path, body === undefined ? {} : { body });
      expect(res.status).toBe(401);
    }

    // 403 cross-user : le token de `stranger` n'accède pas aux ressources de `owner`.
    const crossGetRun = await api(anon, 'GET', `/api/j10/runs/${runId}`, { token: stranger.token });
    expect(crossGetRun.status).toBe(403);
    expect((crossGetRun.body as { code: string }).code).toBe('RUN_FORBIDDEN');

    const crossCreateRun = await createRun(request, stranger, workflowId, {
      idempotencyKey: 'e2e-cross',
      draftRevision: 'e2e-draft-1',
    });
    expect(crossCreateRun.status).toBe(403);
    expect((crossCreateRun.body as { code: string }).code).toBe('WORKFLOW_FORBIDDEN');

    const crossDeployments = await api(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token: stranger.token });
    expect(crossDeployments.status).toBe(403);

    const crossRelease = await api(anon, 'POST', `/api/j10/workflows/${workflowId}/releases`, { token: stranger.token, body: {} });
    expect(crossRelease.status).toBe(403);
    await anon.dispose();
  });
});
