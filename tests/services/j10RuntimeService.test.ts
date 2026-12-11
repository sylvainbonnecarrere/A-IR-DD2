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
const RUN_ID = '64b2f0c1a2b3c4d5e6f70801';

describe('j10RuntimeService (US-J10-09)', () => {
  let getSpy: jest.SpyInstance;
  let postSpy: jest.SpyInstance;
  let isDownSpy: jest.SpyInstance;
  let authSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.restoreAllMocks();
    getSpy = jest.spyOn(apiClient, 'get');
    postSpy = jest.spyOn(apiClient, 'post');
    isDownSpy = jest.spyOn(backendReachability, 'isBackendDown').mockReturnValue(false);
    authSpy = jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  it('backend down = zéro requête, résultat backend-down', async () => {
    isDownSpy.mockReturnValue(true);
    const result = await j10RuntimeService.listWorkflowRuns(WORKFLOW_ID);
    expect(result.ok).toBe(false);
    expect((result as Extract<typeof result, { ok: false }>).kind).toBe('backend-down');
    expect(getSpy).not.toHaveBeenCalled();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('mode invité (pas de session) = zéro requête, résultat guest', async () => {
    authSpy.mockReturnValue(null);
    const result = await j10RuntimeService.getRun(RUN_ID);
    expect(result.ok).toBe(false);
    expect((result as Extract<typeof result, { ok: false }>).kind).toBe('guest');
    expect(getSpy).not.toHaveBeenCalled();
  });

  it('liste les runs avec query status/limit/cursor', async () => {
    getSpy.mockResolvedValue(okResponse({ runs: [], limit: 20, nextCursor: null }));
    const result = await j10RuntimeService.listWorkflowRuns(WORKFLOW_ID, { status: 'running', limit: 10, cursor: RUN_ID });
    expect(result.ok).toBe(true);
    expect(getSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/runs`, {
      params: { status: 'running', limit: 10, cursor: RUN_ID },
    });
  });

  it('mappe 401/403/404/409 lisiblement', async () => {
    getSpy.mockRejectedValueOnce(axiosError(401, 'UNAUTHORIZED'));
    const r401 = await j10RuntimeService.getRun(RUN_ID);
    expect(r401.ok).toBe(false);
    expect(r401.ok).toBe(false);
    expect((r401 as Extract<typeof r401, { ok: false }>).kind).toBe('unauthorized');
    expect((r401 as Extract<typeof r401, { ok: false }>).status).toBe(401);

    getSpy.mockRejectedValueOnce(axiosError(403, 'RUN_FORBIDDEN'));
    const r403 = await j10RuntimeService.getRun(RUN_ID);
    expect((r403 as Extract<typeof r403, { ok: false }>).kind).toBe('forbidden');

    getSpy.mockRejectedValueOnce(axiosError(404, 'RUN_NOT_FOUND'));
    const r404 = await j10RuntimeService.getRun(RUN_ID);
    expect((r404 as Extract<typeof r404, { ok: false }>).kind).toBe('not-found');

    postSpy.mockRejectedValueOnce(axiosError(409, 'RUN_ALREADY_TERMINAL'));
    const r409 = await j10RuntimeService.cancelRun(RUN_ID);
    expect((r409 as Extract<typeof r409, { ok: false }>).kind).toBe('conflict');
    expect((r409 as Extract<typeof r409, { ok: false }>).code).toBe('RUN_ALREADY_TERMINAL');
  });

  it('getDeployment appelle la bonne route', async () => {
    getSpy.mockResolvedValue(okResponse({ deployment: null, acceptsNewTriggers: false, audit: [] }));
    const result = await j10RuntimeService.getDeployment(WORKFLOW_ID);
    expect(result.ok).toBe(true);
    expect(getSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/deployments`, { params: undefined });
  });

  it('US-J10-10 — submitHumanInput POST /api/j10/runs/:runId/human-input (200 + 409 mappé)', async () => {
    postSpy.mockResolvedValueOnce(okResponse({ runId: RUN_ID, status: 'running', seq: 9, replayed: false }));
    const ok = await j10RuntimeService.submitHumanInput(RUN_ID, {
      decision: 'approve',
      toolCallId: '64b2f0c1a2b3c4d5e6f70999',
      input: 'ok',
    });
    expect(ok.ok).toBe(true);
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/runs/${RUN_ID}/human-input`, {
      decision: 'approve',
      toolCallId: '64b2f0c1a2b3c4d5e6f70999',
      input: 'ok',
    });

    postSpy.mockRejectedValueOnce(axiosError(409, 'RUN_NOT_WAITING_HUMAN'));
    const conflict = await j10RuntimeService.submitHumanInput(RUN_ID, { decision: 'reject' });
    expect(conflict.ok).toBe(false);
    const conflictFailure = conflict as Extract<typeof conflict, { ok: false }>;
    expect(conflictFailure.kind).toBe('conflict');
    expect(conflictFailure.code).toBe('RUN_NOT_WAITING_HUMAN');

    postSpy.mockRejectedValueOnce(axiosError(422, 'INVALID_BODY'));
    const invalid = await j10RuntimeService.submitHumanInput(RUN_ID, { decision: 'approve' });
    expect(invalid.ok).toBe(false);
    const invalidFailure = invalid as Extract<typeof invalid, { ok: false }>;
    expect(invalidFailure.status).toBe(422);
    expect(invalidFailure.code).toBe('INVALID_BODY');
  });
});
