/**
 * Tests US-J10-23 — client j10RuntimeService :
 * - `deleteRun(workflowId, runId)` → DELETE `/api/j10/workflows/:workflowId/runs/:runId`,
 *   gate sentinelle (workflowId invalide → 0 requête), mapping 409 RUN_NOT_TERMINAL /
 *   404 RUN_NOT_FOUND ;
 * - `updateTrigger` / `deleteTrigger` (page Scheduling) → PATCH/DELETE avec triggerKey
 *   encodé, gate sentinelle ;
 * - gardes backend-down / invité : zéro requête.
 */
import { webcrypto } from 'crypto';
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

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const RUN_ID = '64b2f0c1a2b3c4d5e6f70111';
const TRIGGER_KEY = 'cron:abc:123';
const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

function axiosError(status: number, code: string, message: string): AxiosError<{ code?: string; error?: string }> {
  const error = new Error(`HTTP ${status}`) as AxiosError<{ code?: string; error?: string }>;
  error.isAxiosError = true;
  error.response = {
    status,
    data: { code, error: message },
    statusText: String(status),
    headers: {},
    config: {} as never,
  };
  return error;
}

describe('j10RuntimeService — US-J10-23 (deleteRun / updateTrigger / deleteTrigger)', () => {
  let getSpy: jest.SpyInstance;
  let postSpy: jest.SpyInstance;
  let deleteSpy: jest.SpyInstance;
  let patchSpy: jest.SpyInstance;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    jest.restoreAllMocks();
    getSpy = jest.spyOn(apiClient, 'get');
    postSpy = jest.spyOn(apiClient, 'post');
    deleteSpy = jest.spyOn(apiClient, 'delete');
    patchSpy = jest.spyOn(apiClient, 'patch');
    jest.spyOn(backendReachability, 'isBackendDown').mockReturnValue(false);
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  afterAll(() => {
    if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto);
  });

  it('deleteRun → DELETE sur la route workflow-scoped', async () => {
    deleteSpy.mockResolvedValue(okResponse({ runId: RUN_ID, deleted: true }));
    const result = await j10RuntimeService.deleteRun(WORKFLOW_ID, RUN_ID);
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/runs/${RUN_ID}`);
  });

  it('deleteRun : gate sentinelle (workflowId invalide) → zéro requête', async () => {
    const result = await j10RuntimeService.deleteRun('default-workflow', RUN_ID);
    expect(result.ok).toBe(false);
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(getSpy).not.toHaveBeenCalled();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('deleteRun : 409 RUN_NOT_TERMINAL → kind conflict + code métier', async () => {
    deleteSpy.mockRejectedValue(axiosError(409, 'RUN_NOT_TERMINAL', 'run non terminal'));
    const result = await j10RuntimeService.deleteRun(WORKFLOW_ID, RUN_ID);
    expect(result.ok).toBe(false);
    const failure = result as Extract<typeof result, { ok: false }>;
    expect(failure.kind).toBe('conflict');
    expect(failure.code).toBe('RUN_NOT_TERMINAL');
  });

  it('deleteRun : 404 RUN_NOT_FOUND → kind not-found', async () => {
    deleteSpy.mockRejectedValue(axiosError(404, 'RUN_NOT_FOUND', 'run introuvable'));
    const result = await j10RuntimeService.deleteRun(WORKFLOW_ID, RUN_ID);
    expect(result.ok).toBe(false);
    const failure = result as Extract<typeof result, { ok: false }>;
    expect(failure.kind).toBe('not-found');
    expect(failure.code).toBe('RUN_NOT_FOUND');
  });

  it('updateTrigger / deleteTrigger → PATCH/DELETE avec triggerKey encodé + gate sentinelle', async () => {
    patchSpy.mockResolvedValue(okResponse({ trigger: { triggerKey: TRIGGER_KEY, name: 'Nouveau' } }));
    deleteSpy.mockResolvedValue(okResponse({ triggerKey: TRIGGER_KEY, deleted: true }));

    const updated = await j10RuntimeService.updateTrigger(WORKFLOW_ID, TRIGGER_KEY, { name: 'Nouveau' });
    expect(updated.ok).toBe(true);
    expect(patchSpy).toHaveBeenCalledWith(
      `/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(TRIGGER_KEY)}`,
      { name: 'Nouveau' },
    );

    const deleted = await j10RuntimeService.deleteTrigger(WORKFLOW_ID, TRIGGER_KEY);
    expect(deleted.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(TRIGGER_KEY)}`);

    const invalid = await j10RuntimeService.deleteTrigger('default-workflow', TRIGGER_KEY);
    expect(invalid.ok).toBe(false);
    expect(deleteSpy).toHaveBeenCalledTimes(1); // pas de 2e requête pour la sentinelle
  });

  it('gardes backend-down / invité : zéro requête sur deleteRun', async () => {
    jest.spyOn(backendReachability, 'isBackendDown').mockReturnValue(true);
    const down = await j10RuntimeService.deleteRun(WORKFLOW_ID, RUN_ID);
    expect(down.ok).toBe(false);
    expect((down as Extract<typeof down, { ok: false }>).kind).toBe('backend-down');

    jest.spyOn(backendReachability, 'isBackendDown').mockReturnValue(false);
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue(null);
    const guest = await j10RuntimeService.deleteRun(WORKFLOW_ID, RUN_ID);
    expect(guest.ok).toBe(false);
    expect((guest as Extract<typeof guest, { ok: false }>).kind).toBe('guest');

    expect(deleteSpy).not.toHaveBeenCalled();
  });
});
