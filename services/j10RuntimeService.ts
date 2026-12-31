/**
 * @file services/j10RuntimeService.ts
 * @description Client REST front du runtime J10 (US-J10-09 — vues Atelier/Supervision)
 * @domain J10-RUNTIME — API j10 authentifiée (JWT via apiClient)
 *
 * Contrat :
 * - Toutes les routes `/api/j10/*` passent par `apiClient` (header Authorization injecté,
 *   refresh 401 existant) — mode invité (localStorage) : AUCUN appel j10 (résultat `guest`, 401 attendu côté serveur) ;
 * - Règle backend-down : `isBackendDown()` → AUCUNE requête émise, résultat `backend-down`
 *   (zéro requête = zéro erreur console navigateur) ;
 * - Erreurs HTTP mappées lisiblement : 401 `unauthorized`, 403 `forbidden`, 404 `not-found`,
 *   409 `conflict`, autres `error` — jamais de throw, résultat discriminé.
 */

import { AxiosError } from 'axios';

import { apiClient } from '../utils/apiClient';
import { isBackendDown } from '../utils/backendReachability';
import { readStoredAuthDataForSession } from '../utils/authSessionService';
import { CompatibleArtifactRefSchema, getArtifactPath, type CompatibleArtifactRef } from '../types/workflow/artifactRef.contract';
import type { WorkflowLifecycleState } from '../types/workflow/lifecycle.contract';

export type J10ErrorKind = 'backend-down' | 'guest' | 'unauthorized' | 'forbidden' | 'not-found' | 'conflict' | 'error';

// US-J10-26 : `details` porte la liste des issues de snapshot lisibles quand le
// backend répond 422 RUN_GRAPH_INVALID / RELEASE_GRAPH_INVALID / GRAPH_CYCLE.

/** H6(b) : issue de garde-fou web_fetch renvoyée en 422 `WEB_FETCH_GUARDRAILS_MISSING`
 * (rendu actionnable dans l'UI : instanceId + instanceName + champs manquants). */
export interface J10WebFetchGuardrailIssue {
  code?: string;
  message?: string;
  details?: { instanceId?: string; instanceName?: string; missing?: string[] };
}

export type J10Result<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      kind: J10ErrorKind;
      status?: number;
      code?: string;
      message?: string;
      details?: string[];
      issues?: J10WebFetchGuardrailIssue[];
    };

export interface J10RunSummary {
  runId: string;
  workflowId: string;
  releaseId: string | null;
  draftRevision: string | null;
  origin: string;
  triggerKey: string | null;
  mode: string;
  status: string;
  seq: number;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastEvent: {
    seq: number;
    type: string;
    nodeId?: string;
    stage?: string;
    occurredAt?: string;
  } | null;
}

export interface J10RunListResponse {
  runs: J10RunSummary[];
  limit: number;
  nextCursor: string | null;
}

/** US-J10-E13 (Jalon 4) : aperçu JSON I/O d'un node, caviardé backend. */
export interface J10NodeIoPreview {
  runId: string;
  nodeId: string;
  preview: unknown;
  truncated: boolean;
  originalSize: number;
  previewSize: number;
  /** Noms des clés caviardées (jamais leurs valeurs). */
  redactions: string[];
  /** Codes ZEROSECRET_* appliqués (taxonomie contrat §4). */
  codes: string[];
}

export interface J10RunEvent {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}

export type J10RunArtifact = CompatibleArtifactRef;
export type J10ArtifactDestination = 'run' | 'workspace' | 'catalog';

/** US-EZIM-G2-01 : release figée portée par un run (snapshot whitelisté, sans secret). */
export interface J10FrozenRelease {
  releaseId: string;
  workflowId: string;
  version: number;
  contentHash: string;
  createdAt: string;
  snapshot: {
    nodes: Array<Record<string, unknown>>;
    edges: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
}

/** US-EZIM-G2-01 : résumé par nœud aggregé depuis la trace (whitelist métrique). */
export interface J10RunNodeTrace {
  nodeId: string;
  status: string | null;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  error: { message: string; errorClass?: string } | null;
  lastSeq: number;
}

/** US-EZIM-G2-03 : étape en attente d'une décision humaine. */
export interface J10PendingHumanStep {
  stepId?: string;
  nodeId?: string;
  toolCallId?: string;
  occurredAt: string;
  message?: string;
}

export interface J10RunTraceResponse {
  runId: string;
  status: string;
  seq: number;
  trace: Array<{ seq: number; event: string; from: string; to: string; effects?: unknown; effectIdempotencyKeys?: string[] }>;
  events: J10RunEvent[];
  transcript: unknown[];
  /** US-EZIM-G2-01 : agrégation par nœud (additif). */
  nodes?: J10RunNodeTrace[];
  /** US-EZIM-G2-03 : étapes `run:waiting_human` non résolues (additif). */
  pendingHumanSteps?: J10PendingHumanStep[];
}

export interface J10RunDetail {
  runId: string;
  status: string;
  mode: string;
  origin: string;
  seq: number;
  releaseId?: string | null;
  /** US-EZIM-G2-01 : release figée complète (null si run interactif sans release). */
  release?: J10FrozenRelease | null;
  events: J10RunEvent[];
  transcript: unknown[];
  trace: { seq: number; event: string; from: string; to: string }[];
}

/** US-J10-E06 (Jalon 3) : origines unifiées des snapshots. */
export type J10SnapshotOrigin = 'published' | 'manual' | 'pre_restore' | 'run';

export interface J10ReleaseSummary {
  releaseId: string;
  workflowId: string;
  version: number;
  contentHash: string;
  createdAt: string;
  validation: unknown;
  snapshot: unknown;
  // US-J10-E06 (additif) : métadonnées de snapshot unifié.
  origin?: J10SnapshotOrigin;
  label?: string;
  hiddenFromHistory?: boolean;
  isActivePublished?: boolean;
  referencedByActiveRun?: boolean;
}

export interface J10DeploymentState {
  deployment: {
    deploymentId: string;
    workflowId: string;
    status: 'not_configured' | 'inactive' | 'active' | 'paused_error';
    activeReleaseId: string | null;
    maxConcurrentRuns: number;
    killSwitch: boolean; // contrat backend : boolean (QA 2026-12-18 — l'ancien type objet faisait lire `false` même quand ON → 409 au clic)
    /** US-J10-E01 : état de cycle de vie UX résolu côté serveur, toujours présent. */
    lifecycleState?: WorkflowLifecycleState;
    updatedAt: string;
    lastError?: unknown;
  } | null;
  acceptsNewTriggers: boolean;
  /** US-J10-21 (C1) : vrai quand le process backend a câblé les vrais handlers d'effets (sinon activation refusée 422 RUNTIME_NOT_WIRED). */
  runtimeWired?: boolean;
  audit: J10AuditEntry[];
}

/** US-J10-25 — entrée du journal d'audit append-only (whitelist backend, aucun secret). */
export interface J10AuditEntry {
  auditId: string;
  action: string;
  fromReleaseId: string | null;
  toReleaseId: string | null;
  reason?: string;
  authorUserId: string;
  // US-J10-E07 (P8b) : nom d'affichage lisible résolu côté backend (username
  // User, repli identifiant court stable) — jamais les 8 derniers car. bruts.
  authorDisplayName?: string;
  occurredAt: string;
}

export type J10TriggerKind = 'cron' | 'webhook';
export type J10TriggerStatus = 'configured' | 'armed' | 'disarmed' | 'blocked';

export interface J10WorkflowTrigger {
  triggerId: string;
  workflowId: string;
  deploymentId: string;
  nodeId: string;
  triggerKey: string;
  kind: J10TriggerKind;
  name: string;
  schedule?: string;
  timezone: string;
  missedRuns: 'skip' | 'runOnce';
  nextRunAt?: string;
  lastRunAt?: string;
  consecutiveFailures: number;
  armed: boolean;
  enabled: boolean;
  deployed: boolean;
  status: J10TriggerStatus;
  webhookUrl?: string;
  /** US-J10-23 (page Scheduling) : nombre de runs du trigger (route list uniquement). */
  runCount?: number;
  /** US-J10-23 : release active qui déploie le trigger (route list uniquement). */
  activeReleaseId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type J10CreateTriggerInput =
  | { kind: 'cron'; cronExpression: string; timezone: string; missedRuns: 'skip' | 'runOnce'; name?: string }
  | { kind: 'webhook'; name?: string };

export interface J10TriggerTestResult {
  runId?: string;
  testDeliveryId: string;
  origin?: 'manual_test' | 'webhook';
  replayed?: boolean;
}

/** US-EZIM-G1-04 (Gate 1) : codes machine du statut global du runtime (i18n/styling côté UI). */
export type J10RuntimeStatusCode = 'simulation' | 'ready' | 'blocked';

/** US-EZIM-G1-04 : causes courtes du statut « Runtime bloqué » (codes stables, sans secret ni chemin). */
export type J10RuntimeBlockedCause = 'STORAGE_NOT_WRITABLE' | 'MONGO_UNREACHABLE' | 'MONGO_VERSION_UNSUPPORTED';

/**
 * US-EZIM-G1-04 (Gate 1) : statut global du runtime réel, lu sur
 * `GET /api/j10/runtime/status` — `label` est le libellé canonique du contrat
 * (« Simulation » / « Runtime prêt » / « Runtime bloqué »), `status` le code
 * machine consommé par l'UI (i18n). Aucun secret ni chemin absolu dans ce contrat.
 */
export interface J10RuntimeStatus {
  effectHandlers: 'stub' | 'wired';
  workerMode: string;
  storageWritable: boolean;
  mongoVersion: string | null;
  /** Seuil majeur Mongo appliqué par le backend (7 en prod/dedicated, 6 en local/embedded). */
  mongoMinimumMajor: number;
  runtimeReady: boolean;
  status: J10RuntimeStatusCode;
  label: string;
  causes: J10RuntimeBlockedCause[];
}

export interface ListRunsParams {
  status?: string;
  limit?: number;
  cursor?: string;
}

function isAxiosError(error: unknown): error is AxiosError<{ code?: string; error?: string; details?: unknown; issues?: unknown }> {
  return typeof error === 'object' && error !== null && (error as AxiosError).isAxiosError === true;
}

function toErrorResult(error: unknown): J10Result<never> {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    const code = error.response?.data?.code;
    const message = error.response?.data?.error;
    // US-J10-26 : extraire `details` (issues de snapshot) des réponses 422.
    const rawDetails = error.response?.data?.details;
    const details = Array.isArray(rawDetails) ? rawDetails.filter((d): d is string => typeof d === 'string') : undefined;
    // H6(b) : extraire `issues` (garde-fous web_fetch) des réponses 422
    // WEB_FETCH_GUARDRAILS_MISSING pour un rendu actionnable dans l'UI.
    const rawIssues = error.response?.data?.issues;
    const issues = Array.isArray(rawIssues)
      ? rawIssues.filter((issue): issue is J10WebFetchGuardrailIssue => typeof issue === 'object' && issue !== null)
      : undefined;
    const extra = { ...(details ? { details } : {}), ...(issues ? { issues } : {}) };
    if (status === 401) return { ok: false, kind: 'unauthorized', status, code, message, ...extra };
    if (status === 403) return { ok: false, kind: 'forbidden', status, code, message, ...extra };
    if (status === 404) return { ok: false, kind: 'not-found', status, code, message, ...extra };
    if (status === 409) return { ok: false, kind: 'conflict', status, code, message, ...extra };
    return { ok: false, kind: 'error', status, code, message, ...extra };
  }
  return { ok: false, kind: 'error', message: error instanceof Error ? error.message : String(error) };
}

/** Garde-fou : backend down → zéro requête ; invité → zéro requête (aucune route j10 en invité). */
function gate(): J10Result<never> | null {
  if (isBackendDown()) {
    return { ok: false, kind: 'backend-down', message: 'Backend injoignable — aucune requête j10 émise' };
  }
  if (!readStoredAuthDataForSession()?.accessToken) {
    return { ok: false, kind: 'guest', message: 'Mode invité — aucune route j10 appelée' };
  }
  return null;
}

/** ObjectId MongoDB 24 hex — les routes j10 rejettent sinon en 400 INVALID_PARAMS. */
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

/** Vrai si `workflowId` est un ObjectId utilisable côté routes j10 (sinon sentinelle ex. 'default-workflow'). */
export function isValidJ10WorkflowId(workflowId: string | undefined | null): workflowId is string {
  return typeof workflowId === 'string' && OBJECT_ID_RE.test(workflowId);
}

/**
 * Garde-fou workflowId : sentinelle ('default-workflow', 'new-workflow', …) → AUCUNE requête
 * (évite le 400 INVALID_PARAMS en console au chargement du canvas — QA 2026-12-11,
 * j10-run-wf-errors.md). Résultat synthétique non-OK, comme backend-down/guest.
 */
function workflowIdGate(workflowId: string | undefined | null): J10Result<never> | null {
  if (!isValidJ10WorkflowId(workflowId)) {
    return { ok: false, kind: 'error', message: 'workflowId invalide (sentinelle) — aucune requête j10 émise' };
  }
  return null;
}

async function get<T>(url: string, params?: Record<string, string | number | undefined>): Promise<J10Result<T>> {
  const gateResult = gate();
  if (gateResult) return gateResult;
  try {
    const response = await apiClient.get<T>(url, { params });
    return { ok: true, data: response.data };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function post<T>(url: string, body?: unknown, headers?: Record<string, string>): Promise<J10Result<T>> {
  const gateResult = gate();
  if (gateResult) return gateResult;
  try {
    const response = headers ? await apiClient.post<T>(url, body, { headers }) : await apiClient.post<T>(url, body);
    return { ok: true, data: response.data };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function del<T>(url: string): Promise<J10Result<T>> {
  const gateResult = gate();
  if (gateResult) return gateResult;
  try {
    const response = await apiClient.delete<T>(url);
    return { ok: true, data: response.data };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function patch<T>(url: string, body?: unknown): Promise<J10Result<T>> {
  const gateResult = gate();
  if (gateResult) return gateResult;
  try {
    const response = await apiClient.patch<T>(url, body);
    return { ok: true, data: response.data };
  } catch (error) {
    return toErrorResult(error);
  }
}

function parseArtifact(value: unknown): CompatibleArtifactRef | null {
  const parsed = CompatibleArtifactRefSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function parseArtifacts(value: unknown): CompatibleArtifactRef[] | null {
  const parsed = CompatibleArtifactRefSchema.array().safeParse(value);
  return parsed.success ? parsed.data : null;
}

async function digestSha256(blob: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-256 unavailable');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function downloadVerified(url: string, params: Record<string, string>, expectedSha256: string): Promise<J10Result<Blob>> {
  const gateResult = gate();
  if (gateResult) return gateResult;
  try {
    const response = await apiClient.get<Blob>(url, { params, responseType: 'blob' });
    const headerHash = response.headers['x-artifact-sha256'];
    if (headerHash !== expectedSha256) {
      return { ok: false, kind: 'conflict', status: 409, code: 'ARTIFACT_HASH_MISMATCH' };
    }
    const actualHash = await digestSha256(response.data);
    if (actualHash !== expectedSha256) {
      return { ok: false, kind: 'conflict', status: 409, code: 'ARTIFACT_HASH_MISMATCH' };
    }
    return { ok: true, data: response.data };
  } catch (error) {
    return toErrorResult(error);
  }
}

export const j10RuntimeService = {
  /** GET /api/j10/workflows/:workflowId/runs?status=&limit=&cursor= (US-J10-09 — historique). */
  listWorkflowRuns(workflowId: string, params: ListRunsParams = {}): Promise<J10Result<J10RunListResponse>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return get<J10RunListResponse>(`/api/j10/workflows/${workflowId}/runs`, {
      status: params.status,
      limit: params.limit,
      cursor: params.cursor,
    });
  },

  /** GET /api/j10/runs/:runId — statut + events séquencés + transcript (reconstitution après reconnexion). */
  getRun(runId: string): Promise<J10Result<J10RunDetail>> {
    return get<J10RunDetail>(`/api/j10/runs/${runId}`);
  },

  /** GET /api/j10/runs/:runId/trace — trace + agrégation par nœud (US-EZIM-G2-01). */
  getRunTrace(runId: string): Promise<J10Result<J10RunTraceResponse>> {
    return get<J10RunTraceResponse>(`/api/j10/runs/${runId}/trace`);
  },

  /** US-J10-E13 (Jalon 4, arbitrage N) : aperçu JSON I/O d'un node, caviardé
   *  et tronqué CÔTÉ BACKEND (ZeroSecretSerializer, contrat figé).
   *  Jamais de payload brut — fail closed 500 ZEROSECRET_PREVIEW_UNAVAILABLE. */
  getNodeIoPreview(runId: string, nodeId: string): Promise<J10Result<J10NodeIoPreview>> {
    return get<J10NodeIoPreview>(`/api/j10/runs/${runId}/nodes/${encodeURIComponent(nodeId)}/io-preview`);
  },

  /**
   * GET /api/j10/runs/:runId/artifacts (US-J10-11 — historique cliquable, lecture seule) :
   * liste des artefacts du run — chemins RELATIFS uniquement (jamais de chemin absolu serveur).
   */
  async listRunArtifacts(runId: string): Promise<J10Result<{ runId: string; artifacts: J10RunArtifact[] }>> {
    const result = await get<{ runId: string; artifacts: unknown }>(`/api/j10/runs/${runId}/artifacts`);
    if (!result.ok) {
      const failure = result as Extract<typeof result, { ok: false }>;
      return {
        ok: false,
        kind: failure.kind,
        status: failure.status,
        code: failure.code,
        message: failure.message,
        ...(failure.issues ? { issues: failure.issues } : {}),
      };
    }
    const artifacts = parseArtifacts(result.data.artifacts);
    if (!artifacts) return { ok: false, kind: 'error', code: 'INVALID_ARTIFACT_CONTRACT' };
    return { ok: true, data: { runId: result.data.runId, artifacts } };
  },

  async listWorkspaceArtifacts(
    workflowId: string,
    destination: Exclude<J10ArtifactDestination, 'run'> = 'workspace',
  ): Promise<J10Result<{ workflowId: string; destination: string; artifacts: J10RunArtifact[] }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return idGate;
    const result = await get<{ workflowId: string; destination: string; artifacts: unknown }>(
      `/api/j10/workspaces/${workflowId}/artifacts`,
      { destination },
    );
    if (!result.ok) {
      const failure = result as Extract<typeof result, { ok: false }>;
      return {
        ok: false,
        kind: failure.kind,
        status: failure.status,
        code: failure.code,
        message: failure.message,
        ...(failure.issues ? { issues: failure.issues } : {}),
      };
    }
    const artifacts = parseArtifacts(result.data.artifacts);
    if (!artifacts) return { ok: false, kind: 'error', code: 'INVALID_ARTIFACT_CONTRACT' };
    return { ok: true, data: { ...result.data, artifacts } };
  },

  async publishRunArtifact(
    runId: string,
    body: { path: string; sha256?: string },
  ): Promise<J10Result<{ artifact: J10RunArtifact; workspace: J10RunArtifact; catalog: J10RunArtifact; replayed: boolean }>> {
    const result = await post<{ artifact: unknown; workspace: unknown; catalog: unknown; replayed: unknown }>(
      `/api/j10/runs/${runId}/artifacts/publish`,
      body,
    );
    if (!result.ok) {
      const failure = result as Extract<typeof result, { ok: false }>;
      return {
        ok: false,
        kind: failure.kind,
        status: failure.status,
        code: failure.code,
        message: failure.message,
        ...(failure.issues ? { issues: failure.issues } : {}),
      };
    }
    const artifact = parseArtifact(result.data.artifact);
    const workspace = parseArtifact(result.data.workspace);
    const catalog = parseArtifact(result.data.catalog);
    if (!artifact || !workspace || !catalog || typeof result.data.replayed !== 'boolean') {
      return { ok: false, kind: 'error', code: 'INVALID_ARTIFACT_CONTRACT' };
    }
    return { ok: true, data: { artifact, workspace, catalog, replayed: result.data.replayed } };
  },

  downloadRunArtifact(runId: string, artifact: J10RunArtifact): Promise<J10Result<Blob>> {
    return downloadVerified(
      `/api/j10/runs/${runId}/artifacts/content`,
      { path: getArtifactPath(artifact), sha256: artifact.sha256 },
      artifact.sha256,
    );
  },

  async downloadWorkspaceArtifact(workflowId: string, artifact: J10RunArtifact): Promise<J10Result<Blob>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return idGate;
    const destination = artifact.destination === 'catalog' ? 'catalog' : 'workspace';
    return downloadVerified(
      `/api/j10/workspaces/${workflowId}/artifacts/content`,
      { destination, path: getArtifactPath(artifact), sha256: artifact.sha256 },
      artifact.sha256,
    );
  },

  /** GET /api/j10/workflows/:workflowId/releases — liste des releases (snapshot immuable).
   *  US-J10-E06 : exclude hiddenFromHistory par défaut ; includeHidden=true pour inclure. */
  listReleases(workflowId: string, includeHidden = false): Promise<J10Result<{ releases: J10ReleaseSummary[] }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    const query = includeHidden ? '?includeHidden=true' : '';
    return get<{ releases: J10ReleaseSummary[] }>(`/api/j10/workflows/${workflowId}/releases${query}`);
  },

  /** US-J10-E06 (WF-10) : restaure une release dans l'Atelier — crée un
   *  snapshot `pre_restore` AVANT l'écrasement (réversibilité). */
  restoreRelease(
    workflowId: string,
    releaseId: string,
  ): Promise<J10Result<{ preRestoreRelease: J10ReleaseSummary; restoredReleaseId: string }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post<{ preRestoreRelease: J10ReleaseSummary; restoredReleaseId: string }>(
      `/api/j10/workflows/${workflowId}/releases/${encodeURIComponent(releaseId)}/restore`,
      {},
    );
  },

  /** US-J10-E06 : suppression protégée d'un snapshot.
   *  409 RELEASE_ACTIVE_PUBLISHED si version active ; { hidden: true } si
   *  referencedByActiveRun (purge différée après clôture du run). */
  deleteRelease(workflowId: string, releaseId: string): Promise<J10Result<{ deleted?: boolean; hidden?: boolean; releaseId: string }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return del(`/api/j10/workflows/${workflowId}/releases/${encodeURIComponent(releaseId)}`);
  },

  /** GET /api/j10/workflows/:workflowId/deployments — état + acceptsNewTriggers (badge « Automatisation active »). */
  getDeployment(workflowId: string): Promise<J10Result<J10DeploymentState>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return get<J10DeploymentState>(`/api/j10/workflows/${workflowId}/deployments`);
  },

  /** US-J10-25 — GET /api/j10/workflows/:workflowId/deployments/audit — journal d'audit
   *  en LECTURE bornée (défaut 50, max 100), tri occurredAt desc. Panneau « Audit »
   *  de la vue Historique de la carte. */
  getDeploymentAudit(workflowId: string, limit = 50): Promise<J10Result<{ audits: J10AuditEntry[] }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return get<{ audits: J10AuditEntry[] }>(`/api/j10/workflows/${workflowId}/deployments/audit`, { limit });
  },

  listTriggers(workflowId: string): Promise<J10Result<{ triggers: J10WorkflowTrigger[] }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return get<{ triggers: J10WorkflowTrigger[] }>(`/api/j10/workflows/${workflowId}/triggers`);
  },

  createTrigger(workflowId: string, body: J10CreateTriggerInput): Promise<J10Result<{ trigger: J10WorkflowTrigger }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post<{ trigger: J10WorkflowTrigger }>(`/api/j10/workflows/${workflowId}/triggers`, body);
  },

  /** PATCH /api/j10/workflows/:workflowId/triggers/:triggerKey (US-J10-23 — page Scheduling « modifier »). */
  updateTrigger(
    workflowId: string,
    triggerKey: string,
    body: { name?: string; cronExpression?: string; timezone?: string; missedRuns?: 'skip' | 'runOnce' },
  ): Promise<J10Result<{ trigger: J10WorkflowTrigger }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return patch<{ trigger: J10WorkflowTrigger }>(`/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}`, body);
  },

  /** DELETE /api/j10/workflows/:workflowId/triggers/:triggerKey (US-J10-23 — page Scheduling « supprimer »). */
  deleteTrigger(workflowId: string, triggerKey: string): Promise<J10Result<{ triggerKey: string; deleted: boolean }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return del<{ triggerKey: string; deleted: boolean }>(`/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}`);
  },

  armTrigger(workflowId: string, triggerKey: string): Promise<J10Result<{ trigger: J10WorkflowTrigger }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post<{ trigger: J10WorkflowTrigger }>(`/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}/arm`, {});
  },

  disarmTrigger(workflowId: string, triggerKey: string): Promise<J10Result<{ trigger: J10WorkflowTrigger }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post<{ trigger: J10WorkflowTrigger }>(`/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}/disarm`, {});
  },

  testTrigger(
    workflowId: string,
    triggerKey: string,
    idempotencyKey = globalThis.crypto.randomUUID(),
  ): Promise<J10Result<J10TriggerTestResult>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    const deliveryId = idempotencyKey.startsWith('test:') ? idempotencyKey : `test:${idempotencyKey}`;
    return post<J10TriggerTestResult>(
      `/api/j10/workflows/${workflowId}/triggers/${encodeURIComponent(triggerKey)}/test`,
      {},
      { 'Idempotency-Key': deliveryId },
    );
  },

  /**
   * GET /api/j10/runtime/status (US-EZIM-G1-04, Gate 1) — statut GLOBAL du runtime
   * réel (Simulation / Runtime prêt / Runtime bloqué), read-only, requireAuth.
   * Statut global : pas de garde workflowId. Les gardes backend-down/invité
   * s'appliquent (zéro requête dans ces cas).
   */
  getRuntimeStatus(): Promise<J10Result<J10RuntimeStatus>> {
    return get<J10RuntimeStatus>('/api/j10/runtime/status');
  },

  /** US-EZIM-G1-02 — POST .../releases : publie le brouillon courant en release immuable → 201 `{ release }`. */
  createRelease(workflowId: string, body: Record<string, unknown> = {}): Promise<J10Result<{ release: J10ReleaseSummary }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post<{ release: J10ReleaseSummary }>(`/api/j10/workflows/${workflowId}/releases`, body);
  },

  /**
   * US-EZIM-G1-02 — POST .../deployments/activate : « Activer l'automatisation ».
   * `releaseId` optionnel : si absent, le serveur crée la release depuis le brouillon puis active.
   * 200 `{ deployment, release?, auditId }` ; 409 déjà actif ; 422 `RUNTIME_NOT_WIRED` / `GRAPH_CYCLE`.
   */
  activateDeployment(
    workflowId: string,
    body: { releaseId?: string; expectedRevision?: string } = {},
  ): Promise<J10Result<{ deployment: J10DeploymentState['deployment']; release?: J10ReleaseSummary; auditId?: string }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post(`/api/j10/workflows/${workflowId}/deployments/activate`, body);
  },

  /**
   * US-EZIM-G1-02 — POST .../deployments/deactivate : « Arrêter l'automatisation » (arrêt normal,
   * distinct du kill switch). 200 `{ deployment, acceptsNewTriggers, runningRuns }` ;
   * 409 `DEPLOYMENT_NOT_ACTIVE` si non actif. Les runs en cours continuent.
   */
  deactivateDeployment(
    workflowId: string,
    body: { reason?: string } = {},
  ): Promise<J10Result<{ deployment: J10DeploymentState['deployment']; acceptsNewTriggers: boolean; runningRuns: number }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post(`/api/j10/workflows/${workflowId}/deployments/deactivate`, body);
  },

  /** US-EZIM-G1-02 — POST .../deployments/swap `{ releaseId }` : change de release sans interrompre les triggers. */
  swapDeployment(
    workflowId: string,
    body: { releaseId: string },
  ): Promise<J10Result<{ deployment: J10DeploymentState['deployment']; journal?: unknown }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post(`/api/j10/workflows/${workflowId}/deployments/swap`, body);
  },

  /** US-EZIM-G1-02 — POST .../deployments/kill-switch `{ enabled: true }` : arrêt d'urgence (annule les runs). */
  enableKillSwitch(workflowId: string): Promise<J10Result<{ deployment: J10DeploymentState['deployment'] }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post(`/api/j10/workflows/${workflowId}/deployments/kill-switch`, { enabled: true });
  },

  /** US-EZIM-G1-02 — POST .../deployments/kill-switch/clear `{ reason }` : reset explicite tracé (raison obligatoire). */
  clearKillSwitch(
    workflowId: string,
    body: { reason: string },
  ): Promise<J10Result<{ deployment: J10DeploymentState['deployment']; audit?: unknown }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post(`/api/j10/workflows/${workflowId}/deployments/kill-switch/clear`, body);
  },

  /**
   * US-J10-E11 — POST .../deployments/atelier : « Activer l'atelier »
   * `disabled → workshop` SANS réactiver les triggers (non-régression G1-02).
   * 200 `{ deployment }` ; 409 `LIFECYCLE_NOT_DISABLED` si l'état courant
   * n'est pas `disabled`.
   */
  activateAtelier(workflowId: string): Promise<J10Result<{ deployment: J10DeploymentState['deployment'] }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post(`/api/j10/workflows/${workflowId}/deployments/atelier`, {});
  },

  /** POST /api/j10/workflows/:workflowId/runs — run interactif (Atelier). */
  createRun(
    workflowId: string,
    body: { idempotencyKey?: string; draftRevision?: string; releaseId?: string },
  ): Promise<J10Result<{ runId: string; status: string; replayed?: boolean }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return post<{ runId: string; status: string; replayed?: boolean }>(`/api/j10/workflows/${workflowId}/runs`, body);
  },

  /** POST /api/j10/runs/:runId/cancel */
  cancelRun(runId: string): Promise<J10Result<{ runId: string; status: string }>> {
    return post<{ runId: string; status: string }>(`/api/j10/runs/${runId}/cancel`);
  },

  /**
   * DELETE /api/j10/workflows/:workflowId/runs/:runId (US-J10-23 — historique,
   * mode Historique) : suppression d'un run TERMINAL (409 RUN_NOT_TERMINAL si
   * queued|running|waiting_human|blocked, 404 RUN_NOT_FOUND sinon).
   */
  deleteRun(workflowId: string, runId: string): Promise<J10Result<{ runId: string; deleted: boolean }>> {
    const idGate = workflowIdGate(workflowId);
    if (idGate) return Promise.resolve(idGate);
    return del<{ runId: string; deleted: boolean }>(`/api/j10/workflows/${workflowId}/runs/${runId}`);
  },

  /** POST /api/j10/runs/:runId/replay */
  replayRun(
    runId: string,
  ): Promise<J10Result<{ runId: string; replayOf: string; releaseId: string | null; status: string; replayed?: boolean }>> {
    return post<{ runId: string; replayOf: string; releaseId: string | null; status: string; replayed?: boolean }>(
      `/api/j10/runs/${runId}/replay`,
    );
  },

  /**
   * POST /api/j10/runs/:runId/human-input (US-J10-10) — décision humaine d'un
   * run `waiting_human`, typée par `toolCallId` (contrat `AgentHumanInput`).
   * 200 `{ runId, status, seq, replayed? }` ; 409 `RUN_NOT_WAITING_HUMAN` ;
   * 422 body invalide — mappés via `kind: 'conflict'` / `error`.
   */
  submitHumanInput(
    runId: string,
    body: { decision: 'approve' | 'reject'; toolCallId?: string; stepId?: string; input?: string },
  ): Promise<J10Result<{ runId: string; status: string; seq: number; replayed?: boolean }>> {
    return post<{ runId: string; status: string; seq: number; replayed?: boolean }>(`/api/j10/runs/${runId}/human-input`, body);
  },
};

export default j10RuntimeService;
