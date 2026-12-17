/**
 * US-EZIM-G1-02 — tests du client j10 du cycle release → activation → désactivation :
 * createRelease / activateDeployment (releaseId optionnel) / deactivateDeployment /
 * swapDeployment / enableKillSwitch / clearKillSwitch + workflowIdGate (sentinelle).
 */
import type { AxiosError, AxiosResponse } from 'axios';

import apiClient from '../../utils/apiClient';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import * as backendReachability from '../../utils/backendReachability';
import * as authSessionService from '../../utils/authSessionService';

const okResponse = <T>(data: T): AxiosResponse<T> => ({
  data,
  status: 200,
  statusText: 'OK',
  headers: {},
  config: {} as AxiosResponse<T>['config'],
});

const axiosError = (status: number, code?: string): AxiosError<{ code?: string; error?: string }> => {
  const error = new Error(`HTTP ${status}`) as AxiosError<{ code?: string; error?: string }>;
  error.isAxiosError = true;
  error.response = {
    status,
    data: { code, error: `err-${status}` },
    statusText: String(status),
    headers: {},
    config: {} as never,
  };
  return error;
};

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70899';

describe('j10RuntimeService — cycle déploiement (US-EZIM-G1-02)', () => {
  let postSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.restoreAllMocks();
    postSpy = jest.spyOn(apiClient, 'post');
    jest.spyOn(backendReachability, 'isBackendDown').mockReturnValue(false);
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  it('createRelease → POST /releases', async () => {
    postSpy.mockResolvedValue(okResponse({ release: { releaseId: RELEASE_ID, version: 3 } }));
    const result = await j10RuntimeService.createRelease(WORKFLOW_ID, {});
    expect(result.ok).toBe(true);
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/releases`, {});
  });

  it('activateDeployment sans releaseId → body {} (le serveur crée la release depuis le brouillon)', async () => {
    postSpy.mockResolvedValue(okResponse({ deployment: { status: 'active' }, release: { releaseId: RELEASE_ID, version: 1 } }));
    const result = await j10RuntimeService.activateDeployment(WORKFLOW_ID);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.release?.releaseId).toBe(RELEASE_ID);
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`, {});
  });

  it('activateDeployment avec releaseId + expectedRevision → body transmis', async () => {
    postSpy.mockResolvedValue(okResponse({ deployment: { status: 'active' } }));
    await j10RuntimeService.activateDeployment(WORKFLOW_ID, { releaseId: RELEASE_ID, expectedRevision: 'a'.repeat(64) });
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/deployments/activate`, {
      releaseId: RELEASE_ID,
      expectedRevision: 'a'.repeat(64),
    });
  });

  it('activate 409 DEPLOYMENT_ALREADY_ACTIVE → kind conflict + code', async () => {
    postSpy.mockRejectedValue(axiosError(409, 'DEPLOYMENT_ALREADY_ACTIVE'));
    const result = await j10RuntimeService.activateDeployment(WORKFLOW_ID, { releaseId: RELEASE_ID });
    expect(result.ok).toBe(false);
    const failure = result as Extract<typeof result, { ok: false }>;
    expect(failure.kind).toBe('conflict');
    expect(failure.code).toBe('DEPLOYMENT_ALREADY_ACTIVE');
  });

  it('activate 422 RUNTIME_NOT_WIRED → kind error + code transmis', async () => {
    postSpy.mockRejectedValue(axiosError(422, 'RUNTIME_NOT_WIRED'));
    const result = await j10RuntimeService.activateDeployment(WORKFLOW_ID);
    expect(result.ok).toBe(false);
    expect((result as Extract<typeof result, { ok: false }>).code).toBe('RUNTIME_NOT_WIRED');
  });

  it('deactivateDeployment → POST /deactivate avec reason ; 200 expose runningRuns', async () => {
    postSpy.mockResolvedValue(okResponse({ deployment: { status: 'inactive' }, acceptsNewTriggers: false, runningRuns: 2 }));
    const result = await j10RuntimeService.deactivateDeployment(WORKFLOW_ID, { reason: 'arrêt planifié' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.runningRuns).toBe(2);
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/deployments/deactivate`, { reason: 'arrêt planifié' });
  });

  it('deactivate 409 DEPLOYMENT_NOT_ACTIVE → kind conflict', async () => {
    postSpy.mockRejectedValue(axiosError(409, 'DEPLOYMENT_NOT_ACTIVE'));
    const result = await j10RuntimeService.deactivateDeployment(WORKFLOW_ID, {});
    expect(result.ok).toBe(false);
    const failure = result as Extract<typeof result, { ok: false }>;
    expect(failure.kind).toBe('conflict');
    expect(failure.code).toBe('DEPLOYMENT_NOT_ACTIVE');
  });

  it('swapDeployment / enableKillSwitch / clearKillSwitch → bonnes routes et bodies', async () => {
    postSpy.mockResolvedValue(okResponse({ deployment: { status: 'active' } }));
    await j10RuntimeService.swapDeployment(WORKFLOW_ID, { releaseId: RELEASE_ID });
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/deployments/swap`, { releaseId: RELEASE_ID });

    await j10RuntimeService.enableKillSwitch(WORKFLOW_ID);
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch`, { enabled: true });

    await j10RuntimeService.clearKillSwitch(WORKFLOW_ID, { reason: 'incident résolu' });
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/deployments/kill-switch/clear`, { reason: 'incident résolu' });
  });

  it('workflowIdGate : sentinelle → zéro requête, résultat non-OK', async () => {
    const result = await j10RuntimeService.deactivateDeployment('default-workflow', {});
    expect(result.ok).toBe(false);
    expect(postSpy).not.toHaveBeenCalled();
  });
});
