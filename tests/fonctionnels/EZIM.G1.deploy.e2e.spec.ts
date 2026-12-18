import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * US-EZIM-G1-02 — E2E Gate 1 du cycle release → activation → désactivation.
 *
 * Spec `*.e2e.spec.ts` exécutée par `playwright.j10e2e.config.ts` contre le
 * backend RÉEL buildé + Mongo (service CI) :
 * - parcours API complet : graphe V2 (2 nœuds + 1 edge, persistance G1-01) →
 *   activate SANS releaseId (création de release depuis le brouillon + hash
 *   sha256 + activation atomique) → GET deployments `acceptsNewTriggers:true` →
 *   deactivate → 200 `inactive` + `runningRuns` + audit `deactivate` →
 *   GET deployments `acceptsNewTriggers:false` → deactivate à nouveau → 409
 *   `DEPLOYMENT_NOT_ACTIVE` ;
 * - en environnement NON câblé (J10_EFFECT_HANDLERS != 'wired', ex. job E2E
 *   phase 3) : activate → 422 `RUNTIME_NOT_WIRED` et AUCUNE release créée
 *   (invariant « état inchangé »), deactivate sans déploiement → 409.
 *
 * La preuve « 0 nouveau run CRON après deactivate » est couverte côté
 * scheduler (j10-08-scheduler.test.ts, blocked `deployment_not_active`).
 */

const BACKEND = process.env.J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001';

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/;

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

let userCounter = 0;

async function registerUser(request: APIRequestContext) {
  userCounter += 1;
  const email = `ezim-g1-deploy-${userCounter}-${Date.now()}@example.com`;
  const res = await api(request, 'POST', '/api/auth/register', { body: { email, password: 'Test1234' } });
  expect(res.status).toBe(201);
  const body = res.body as { accessToken: string; user: { id: string } };
  return { token: body.accessToken, userId: body.user.id };
}

async function createWorkflow(request: APIRequestContext, token: string, name: string): Promise<string> {
  const res = await api(request, 'POST', '/api/workflows', { token, body: { name } });
  expect(res.status).toBe(201);
  const workflow = res.body as { _id?: string; id?: string };
  const id = String(workflow._id ?? workflow.id);
  expect(id).toMatch(OBJECT_ID_RE);
  return id;
}

/** Graphe V2 minimal publiable : 1 nœud agent + 1 nœud trigger + 1 edge (persistance G1-01). */
async function buildGraph(request: APIRequestContext, token: string, workflowId: string): Promise<void> {
  const agent = await api(request, 'POST', `/api/workflows/${workflowId}/v2/nodes`, {
    token,
    body: { nodeType: 'agent', position: { x: 0, y: 0 }, nodeData: { label: 'Agent E2E' } },
  });
  expect(agent.status).toBe(201);
  const agentNodeId = (agent.body as { node: { id: string } }).node.id;

  const trigger = await api(request, 'POST', `/api/workflows/${workflowId}/v2/nodes`, {
    token,
    body: { nodeType: 'trigger', position: { x: 240, y: 0 }, nodeData: { triggerKey: 'cron:ezim-g1', schedule: '0 8 * * *' } },
  });
  expect(trigger.status).toBe(201);
  const triggerNodeId = (trigger.body as { node: { id: string } }).node.id;

  const edge = await api(request, 'POST', `/api/workflows/${workflowId}/v2/edges`, {
    token,
    body: { source: agentNodeId, target: triggerNodeId },
  });
  expect(edge.status).toBe(201);
}

test('US-EZIM-G1-02 — cycle release → activation → désactivation (Gate 1)', async ({ request }: { request: APIRequestContext }) => {
  const session = await registerUser(request);
  const workflowId = await createWorkflow(request, session.token, 'WF EZIM G1-02');
  await buildGraph(request, session.token, workflowId);

  const deployments = () => api(request, 'GET', `/api/j10/workflows/${workflowId}/deployments`, { token: session.token });
  const initial = await deployments();
  expect(initial.status).toBe(200);
  const initialBody = initial.body as { acceptsNewTriggers: boolean; runtimeWired?: boolean; deployment: unknown };
  expect(initialBody.acceptsNewTriggers).toBe(false);

  // --- Activer l'automatisation SANS releaseId : release créée depuis le brouillon + activation atomique. ---
  const activate = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/activate`, {
    token: session.token,
    body: {},
  });

  if (initialBody.runtimeWired === false) {
    // Environnement non câblé : garde fail-closed, AUCUNE release créée (état inchangé).
    expect(activate.status).toBe(422);
    expect((activate.body as { code: string }).code).toBe('RUNTIME_NOT_WIRED');
    const releases = await api(request, 'GET', `/api/j10/workflows/${workflowId}/releases`, { token: session.token });
    expect((releases.body as { releases: unknown[] }).releases).toHaveLength(0);

    // Deactivate sans déploiement actif → 409 DEPLOYMENT_NOT_ACTIVE.
    const deactivate = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/deactivate`, {
      token: session.token,
      body: { reason: 'test non câblé' },
    });
    expect(deactivate.status).toBe(409);
    expect((deactivate.body as { code: string }).code).toBe('DEPLOYMENT_NOT_ACTIVE');
    return;
  }

  // Environnement câblé (Gate 0 wired) : parcours complet.
  expect(activate.status).toBe(200);
  const activated = activate.body as {
    deployment: { status: string; activeReleaseId: string | null };
    release?: { releaseId: string; version: number; contentHash: string };
  };
  expect(activated.deployment.status).toBe('active');
  // Release créée à la volée depuis le brouillon : hash sha256, version 1.
  expect(activated.release).toBeDefined();
  expect(activated.release!.contentHash).toMatch(SHA256_RE);
  expect(activated.release!.version).toBe(1);
  expect(activated.deployment.activeReleaseId).toBe(activated.release!.releaseId);

  const afterActivate = await deployments();
  const activeBody = afterActivate.body as { acceptsNewTriggers: boolean; audit: Array<{ action: string }> };
  expect(activeBody.acceptsNewTriggers).toBe(true);
  expect(activeBody.audit.some((entry) => entry.action === 'activate')).toBe(true);

  // Double activation → 409 DEPLOYMENT_ALREADY_ACTIVE.
  const reActivate = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/activate`, {
    token: session.token,
    body: {},
  });
  expect(reActivate.status).toBe(409);
  expect((reActivate.body as { code: string }).code).toBe('DEPLOYMENT_ALREADY_ACTIVE');

  // --- Arrêter l'automatisation : arrêt normal, distinct du kill switch. ---
  const deactivate = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/deactivate`, {
    token: session.token,
    body: { reason: 'arrêt E2E Gate 1' },
  });
  expect(deactivate.status).toBe(200);
  const deactivated = deactivate.body as {
    deployment: { status: string; activeReleaseId: string | null };
    acceptsNewTriggers: boolean;
    runningRuns: number;
  };
  expect(deactivated.deployment.status).toBe('inactive');
  expect(deactivated.acceptsNewTriggers).toBe(false);
  expect(deactivated.runningRuns).toBeGreaterThanOrEqual(0);
  // activeReleaseId conservé pour l'historique.
  expect(deactivated.deployment.activeReleaseId).toBe(activated.release!.releaseId);

  const afterDeactivate = await deployments();
  const inactiveBody = afterDeactivate.body as { acceptsNewTriggers: boolean; audit: Array<{ action: string; reason?: string }> };
  expect(inactiveBody.acceptsNewTriggers).toBe(false);
  const deactivateAudit = inactiveBody.audit.find((entry) => entry.action === 'deactivate');
  expect(deactivateAudit).toBeDefined();
  expect(deactivateAudit!.reason).toBe('arrêt E2E Gate 1');

  // Deactivate à nouveau → 409 DEPLOYMENT_NOT_ACTIVE (idempotence).
  const reDeactivate = await api(request, 'POST', `/api/j10/workflows/${workflowId}/deployments/deactivate`, {
    token: session.token,
    body: {},
  });
  expect(reDeactivate.status).toBe(409);
  expect((reDeactivate.body as { code: string }).code).toBe('DEPLOYMENT_NOT_ACTIVE');
});
