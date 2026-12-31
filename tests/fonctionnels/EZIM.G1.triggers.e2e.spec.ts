import { createDecipheriv, createHmac, pbkdf2Sync } from 'crypto';
import { createRequire } from 'module';
import { join } from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const BACKEND = process.env.J10_E2E_TRIGGERS_BACKEND_URL ?? 'http://127.0.0.1:3002';
const MONGODB_URI = process.env.J10_E2E_TRIGGERS_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/irdd-j10-triggers-e2e';
const backendRequire = createRequire(join(process.cwd(), 'backend', 'package.json'));
const mongooseRequire = createRequire(backendRequire.resolve('mongoose'));

interface Session {
  token: string;
  refreshToken: string;
  user: { id: string; email: string };
}

interface Trigger {
  triggerId: string;
  workflowId: string;
  nodeId: string;
  triggerKey: string;
  kind: 'cron' | 'webhook';
  name: string;
  armed: boolean;
  status: string;
  webhookUrl?: string;
}

interface RunSummary {
  runId: string;
  origin: string;
  triggerKey: string | null;
}

interface MongoDocument {
  [key: string]: unknown;
}

interface MongoCollectionLike {
  findOne(filter: MongoDocument): Promise<MongoDocument | null>;
}

interface MongoClientLike {
  connect(): Promise<void>;
  db(): { collection(name: string): MongoCollectionLike };
  close(): Promise<void>;
}

async function api<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST',
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const response = await request.fetch(`${BACKEND}${path}`, {
    method,
    headers,
    ...(options.body === undefined ? {} : { data: options.body }),
  });
  const text = await response.text();
  return { status: response.status(), body: (text ? JSON.parse(text) : null) as T };
}

let userCounter = 0;

async function registerUser(request: APIRequestContext): Promise<Session> {
  userCounter += 1;
  const email = `ezim-g1-triggers-${userCounter}-${Date.now()}@example.com`;
  const response = await api<{
    accessToken: string;
    refreshToken: string;
    user: { id: string; email?: string };
  }>(request, 'POST', '/api/auth/register', { body: { email, password: 'Test1234' } });
  expect(response.status).toBe(201);
  return {
    token: response.body.accessToken,
    refreshToken: response.body.refreshToken,
    user: { id: response.body.user.id, email: response.body.user.email ?? email },
  };
}

async function activeWorkflowId(request: APIRequestContext, session: Session): Promise<string> {
  const response = await api<{ workflows: Array<{ _id?: string; id?: string; isActive?: boolean; isDefault?: boolean }> }>(
    request,
    'GET',
    '/api/workflows',
    { token: session.token },
  );
  expect(response.status).toBe(200);
  const workflow =
    response.body.workflows.find((candidate) => candidate.isActive) ??
    response.body.workflows.find((candidate) => candidate.isDefault) ??
    response.body.workflows[0];
  const id = String(workflow?._id ?? workflow?.id);
  expect(id).toMatch(/^[a-f\d]{24}$/i);
  return id;
}

async function openTimTriggers(page: Page, session: Session): Promise<void> {
  // Lot L2 : cookies HttpOnly sur le domaine du backend triggers (plus de localStorage).
  await page.context().addCookies([
    { name: 'access_token', value: session.token, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
    { name: 'refresh_token', value: session.refreshToken, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
  ]);
  await page.goto('/');
  await page.locator('[aria-label="Tim"], [aria-label="robot_tim_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Triggers & Webhooks|tim_triggers_webhooks/ })
    .click();
  await expect(page.getByTestId('j10-triggers-panel')).toBeVisible({ timeout: 30_000 });
}

// REPRISE H3 : la page Triggers est WEBHOOKS-ONLY (pas de CRON, pas de
// sélecteur de kind). Le CRON appartient à la page Scheduling.

async function createWebhookViaUi(page: Page, name: string): Promise<Trigger> {
  // Modale webhook de la page Triggers (bouton header à gauche).
  // Backend .strict() : SEULS kind + name sont acceptés (PAS de description).
  await page.getByTestId('j10-webhook-create-header').click();
  await expect(page.getByTestId('j10-webhook-form')).toBeVisible();
  await page.getByTestId('j10-webhook-name').fill(name);
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/triggers'),
  );
  await page.getByTestId('j10-webhook-save').click();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { trigger: Trigger };
  await expect(page.getByTestId(`j10-trigger-item-${body.trigger.triggerKey}`)).toBeVisible();
  return body.trigger;
}

async function createCronViaSchedulingUi(page: Page, session: Session, name: string): Promise<Trigger> {
  // Le CRON est créé via la page Scheduling (/tim/scheduling) et sa modale.
  // L'injection auth est OBLIGATOIRE avant goto : sans token, loadUserWorkflows
  // échoue, currentWorkflowId reste null, la page rend l'état invalide.
  // Lot L2 : cookies HttpOnly sur le domaine du backend triggers (plus de localStorage).
  await page.context().addCookies([
    { name: 'access_token', value: session.token, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
    { name: 'refresh_token', value: session.refreshToken, url: `${BACKEND}/`, httpOnly: true, sameSite: 'Lax' },
  ]);
  await page.goto('/');
  await page.locator('[aria-label="Tim"], [aria-label="robot_tim_name"]').first().click();
  await page
    .locator('button')
    .filter({ hasText: /Scheduling|tim_scheduling/ })
    .click();
  const pageRoot = page.getByTestId('j10-scheduling-page');
  await expect(pageRoot).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('j10-scheduler-create').first().click();
  await expect(page.getByTestId('j10-scheduler-form')).toBeVisible();
  await page.getByTestId('j10-scheduler-name').fill(name);
  await page.getByTestId('j10-scheduler-preset').selectOption('minutes');
  await page.getByTestId('j10-scheduler-preset-value').fill('1');
  await page.getByTestId('j10-scheduler-timezone').fill('UTC');
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/triggers'),
  );
  await page.getByTestId('j10-scheduler-submit').click();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { trigger: Trigger };
  await expect(page.getByTestId(`j10-scheduler-block-${body.trigger.triggerKey}`)).toBeVisible({ timeout: 30_000 });
  return body.trigger;
}

async function armTriggerApi(request: APIRequestContext, session: Session, workflowId: string, triggerKey: string, armed: boolean) {
  const action = armed ? 'arm' : 'disarm';
  const res = await api(request, 'POST', `/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}/${action}`, {
    token: session.token,
    body: {},
  });
  expect(res.status).toBe(200);
}

async function refreshTriggers(page: Page): Promise<void> {
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/triggers'),
  );
  await page.getByTestId('j10-trigger-refresh').click();
  expect((await responsePromise).status()).toBe(200);
}

async function capture(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await test.info().attach(name, { path, contentType: 'image/png' });
}

async function activateDeployment(request: APIRequestContext, session: Session, workflowId: string): Promise<void> {
  const before = await api<{ runtimeWired?: boolean }>(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, {
    token: session.token,
  });
  expect(before.status).toBe(200);
  expect(before.body.runtimeWired).toBe(true);
  const response = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/activate`, {
    token: session.token,
    body: {},
  });
  expect(response.status).toBe(200);
}

async function listRuns(
  request: APIRequestContext,
  session: Session,
  workflowId: string,
  origin: 'cron' | 'webhook',
): Promise<RunSummary[]> {
  const response = await api<{ runs: RunSummary[] }>(request, 'GET', `/api/j10/workflows/${workflowId}/runs?limit=100`, {
    token: session.token,
  });
  expect(response.status).toBe(200);
  return response.body.runs.filter((run) => run.origin === origin);
}

async function waitForCronRun(request: APIRequestContext, session: Session, workflowId: string): Promise<RunSummary> {
  const deadline = Date.now() + 90_000;
  for (;;) {
    const runs = await listRuns(request, session, workflowId, 'cron');
    if (runs.length > 0) return runs[0];
    if (Date.now() > deadline) throw new Error('Aucun run CRON créé dans les 90 secondes');
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

async function readWebhookSecret(triggerKey: string): Promise<string> {
  const { MongoClient } = mongooseRequire('mongodb') as { MongoClient: new (uri: string) => MongoClientLike };
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  try {
    const db = client.db();
    const trigger = (await db.collection('workflow_triggers').findOne({ triggerKey })) as {
      webhookSecretRef?: string;
    } | null;
    expect(trigger?.webhookSecretRef).toMatch(/^vault:\/\/j10\/webhooks\/[a-f\d]{24}$/i);
    const secret = (await db.collection('webhook_secrets').findOne({ secretRef: trigger!.webhookSecretRef })) as {
      encryptedValue?: string;
      ownerUserId?: { toHexString?: () => string; toString(): string };
    } | null;
    expect(secret?.encryptedValue).toBeTruthy();
    expect(secret?.ownerUserId).toBeTruthy();
    const ownerUserId = secret!.ownerUserId!.toHexString?.() ?? secret!.ownerUserId!.toString();
    const [ivHex, saltHex, authTagHex, encryptedHex] = secret!.encryptedValue!.split(':');
    const masterKey = process.env.ENCRYPTION_KEY ?? 'j10-e2e-master-encryption-key-32chars-min';
    const key = pbkdf2Sync(
      Buffer.from(masterKey, 'hex'),
      Buffer.concat([Buffer.from(saltHex, 'hex'), Buffer.from(ownerUserId, 'utf8')]),
      100_000,
      32,
      'sha256',
    );
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(encryptedHex, 'hex')), decipher.final()]).toString('utf8');
  } finally {
    await client.close();
  }
}

test.setTimeout(300_000);

test('CRON UI : création (Scheduling), armement API, fire idempotent puis zéro run pendant 2 min après désarmement', async ({
  request,
  page,
}: {
  request: APIRequestContext;
  page: Page;
}) => {
  const session = await registerUser(request);
  const workflowId = await activeWorkflowId(request, session);

  // REPRISE H3 : le CRON est créé via la page Scheduling (modale), l'armement
  // via l'API (les boutons arm des pages ont été retirés en H2 — ils
  // appartiennent au node carte). Intention du gate préservée.
  const created = await createCronViaSchedulingUi(page, session, 'E2E every minute');
  expect(created.workflowId).toBe(workflowId);
  // Le bloc scheduler affiche le prochain lancement.
  await expect(page.getByTestId(`j10-scheduler-next-run-${created.triggerKey}`)).toBeVisible({ timeout: 30_000 });

  const graph = await api<{ nodes: Array<{ type: string; data?: { triggerKey?: string } }> }>(
    request,
    'GET',
    `/api/workflows/${workflowId}/v2/graph`,
    { token: session.token },
  );
  expect(graph.status).toBe(200);
  expect(graph.body.nodes.some((node) => node.type === 'trigger' && node.data?.triggerKey === created.triggerKey)).toBe(true);
  expect(JSON.stringify(graph.body)).not.toContain('webhookSecretRef');
  expect(JSON.stringify(graph.body)).not.toContain('vault://');

  // Désarmer via l'API (le trigger est armé par défaut à la création backend).
  await armTriggerApi(request, session, workflowId, created.triggerKey, false);

  await activateDeployment(request, session, workflowId);

  // Réarmer via l'API.
  await armTriggerApi(request, session, workflowId, created.triggerKey, true);

  const firstRun = await waitForCronRun(request, session, workflowId);
  expect(firstRun.triggerKey).toBe(created.triggerKey);
  await expect
    .poll(async () => {
      const result = await api<{ triggers: Array<{ triggerKey: string; lastRunAt?: string }> }>(
        request,
        'GET',
        `/api/j10/workflows/${workflowId}/triggers`,
        { token: session.token },
      );
      return result.body.triggers.find((trigger) => trigger.triggerKey === created.triggerKey)?.lastRunAt ?? null;
    })
    .toBeTruthy();
  // Vérification UI sur la page Scheduling : dernier run affiché.
  await expect(page.getByTestId(`j10-scheduler-last-run-${created.triggerKey}`)).toBeVisible({ timeout: 30_000 });
  await capture(page, '01-cron-arme-run-et-prochain-lancement');

  // Désarmer via l'API.
  await armTriggerApi(request, session, workflowId, created.triggerKey, false);
  const countAfterDisarm = (await listRuns(request, session, workflowId, 'cron')).length;
  const lastRunBeforeWait = await page.getByTestId(`j10-scheduler-last-run-${created.triggerKey}`).innerText();
  await capture(page, '02-cron-desarme-apres-premier-run');

  await page.waitForTimeout(125_000);

  const runsAfterWait = await listRuns(request, session, workflowId, 'cron');
  expect(runsAfterWait).toHaveLength(countAfterDisarm);
  expect(runsAfterWait.some((run) => run.runId === firstRun.runId)).toBe(true);
  await expect(page.getByTestId(`j10-scheduler-last-run-${created.triggerKey}`)).toHaveText(lastRunBeforeWait);
  await capture(page, '03-cron-desarme-deux-minutes-sans-nouveau-run');
  await test.info().attach('runs-cron-avant-apres-desarmement.json', {
    contentType: 'application/json',
    body: JSON.stringify({ firstRunId: firstRun.runId, countAfterDisarm, countAfterWait: runsAfterWait.length }),
  });
  const deployment = await api<{ audit: Array<{ action: string }> }>(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, {
    token: session.token,
  });
  expect(deployment.body.audit.some((entry) => entry.action === 'trigger_skipped_disarmed')).toBe(true);
});

test('Webhook UI : URL copiable, double POST signé idempotent et test 202 sans exposition du secret', async ({
  request,
  page,
}: {
  request: APIRequestContext;
  page: Page;
}) => {
  const session = await registerUser(request);
  const workflowId = await activeWorkflowId(request, session);
  await openTimTriggers(page, session);

  const created = await createWebhookViaUi(page, 'E2E webhook');
  expect(created.workflowId).toBe(workflowId);
  await activateDeployment(request, session, workflowId);

  const list = await api<{ triggers: Array<Record<string, unknown>> }>(request, 'GET', `/api/j10/workflows/${workflowId}/triggers`, {
    token: session.token,
  });
  expect(list.status).toBe(200);
  expect(JSON.stringify(list.body)).not.toContain('vault://');
  expect(JSON.stringify(list.body)).not.toContain('encryptedValue');
  expect(JSON.stringify(list.body)).not.toContain('webhookSecretRef');

  await refreshTriggers(page);
  const urlInput = page.getByTestId('j10-webhook-url');
  await expect(urlInput).toBeVisible();
  const webhookUrl = await urlInput.inputValue();
  expect(webhookUrl).toContain(`/api/j10/webhooks/${encodeURIComponent(created.triggerKey)}`);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByTestId(`j10-webhook-copy-${created.triggerKey}`).click();
  await expect(page.getByTestId('j10-trigger-message')).toContainText('URL webhook copiée');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(webhookUrl);
  await capture(page, '04-webhook-url-copiee');

  const secret = await readWebhookSecret(created.triggerKey);
  const rawBody = JSON.stringify({ e2e: true, nonce: created.triggerId });
  const timestamp = Date.now();
  const signature = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  const sendSigned = () =>
    request.fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-j10-timestamp': String(timestamp),
        'x-j10-signature': `sha256=${signature}`,
      },
      data: rawBody,
    });

  const first = await sendSigned();
  expect(first.status()).toBe(202);
  const firstBody = (await first.json()) as { runId: string };
  const second = await sendSigned();
  expect(second.status()).toBe(202);
  const secondBody = (await second.json()) as { runId: string; replayed: boolean };
  expect(secondBody.runId).toBe(firstBody.runId);
  expect(secondBody.replayed).toBe(true);
  expect(await listRuns(request, session, workflowId, 'webhook')).toHaveLength(1);

  const testResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith(`/triggers/${encodeURIComponent(created.triggerKey)}/test`),
  );
  await page.getByTestId(`j10-trigger-test-${created.triggerKey}`).click();
  const testResponse = await testResponsePromise;
  expect(testResponse.status()).toBe(202);
  const testBody = (await testResponse.json()) as { testDeliveryId: string; runId: string };
  expect(testBody.testDeliveryId).toMatch(/^test:/);
  expect(testBody.runId).toMatch(/^[a-f\d]{24}$/i);
  await expect(page.getByTestId('j10-trigger-message')).toContainText('Test webhook envoyé (202)');
  await capture(page, '05-webhook-test-202');
});
