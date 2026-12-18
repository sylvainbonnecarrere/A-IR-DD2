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
const TRIGGER_KEY = 'cron:abc:123';
const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

describe('j10RuntimeService — triggers US-EZIM-G1-03', () => {
  let getSpy: jest.SpyInstance;
  let postSpy: jest.SpyInstance;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    jest.restoreAllMocks();
    getSpy = jest.spyOn(apiClient, 'get');
    postSpy = jest.spyOn(apiClient, 'post');
    jest.spyOn(backendReachability, 'isBackendDown').mockReturnValue(false);
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  afterAll(() => {
    if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto);
  });

  it('liste et crée les triggers sur les routes dedicatees', async () => {
    getSpy.mockResolvedValue(okResponse({ triggers: [] }));
    postSpy.mockResolvedValue(okResponse({ trigger: { triggerKey: TRIGGER_KEY } }));

    expect((await j10RuntimeService.listTriggers(WORKFLOW_ID)).ok).toBe(true);
    expect(getSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/triggers`, { params: undefined });

    const input = { kind: 'cron' as const, cronExpression: '* * * * *', timezone: 'UTC', missedRuns: 'skip' as const };
    expect((await j10RuntimeService.createTrigger(WORKFLOW_ID, input)).ok).toBe(true);
    expect(postSpy).toHaveBeenCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/triggers`, input);
  });

  it('arme et désarme en encodant la triggerKey', async () => {
    postSpy.mockResolvedValue(okResponse({ trigger: { triggerKey: TRIGGER_KEY } }));
    const encoded = encodeURIComponent(TRIGGER_KEY);

    await j10RuntimeService.armTrigger(WORKFLOW_ID, TRIGGER_KEY);
    expect(postSpy).toHaveBeenLastCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encoded}/arm`, {});

    await j10RuntimeService.disarmTrigger(WORKFLOW_ID, TRIGGER_KEY);
    expect(postSpy).toHaveBeenLastCalledWith(`/api/j10/workflows/${WORKFLOW_ID}/triggers/${encoded}/disarm`, {});
  });

  it('envoie un test avec Idempotency-Key test:<uuid> sans modifier les autres POST', async () => {
    postSpy.mockResolvedValue(okResponse({ testDeliveryId: 'test:123e4567-e89b-42d3-a456-426614174000' }));
    const uuid = '123e4567-e89b-42d3-a456-426614174000';

    await j10RuntimeService.testTrigger(WORKFLOW_ID, TRIGGER_KEY, uuid);
    expect(postSpy).toHaveBeenLastCalledWith(
      `/api/j10/workflows/${WORKFLOW_ID}/triggers/${encodeURIComponent(TRIGGER_KEY)}/test`,
      {},
      { headers: { 'Idempotency-Key': `test:${uuid}` } },
    );

    await j10RuntimeService.testTrigger(WORKFLOW_ID, TRIGGER_KEY);
    const generatedHeader = postSpy.mock.calls[1][2].headers['Idempotency-Key'] as string;
    expect(generatedHeader).toMatch(/^test:[a-f\d-]{36}$/);
  });

  it('applique workflowIdGate et conserve les codes métier', async () => {
    const invalid = await j10RuntimeService.listTriggers('default-workflow');
    expect(invalid.ok).toBe(false);
    expect(getSpy).not.toHaveBeenCalled();

    const error = new Error('HTTP 422') as AxiosError<{ code?: string; error?: string }>;
    error.isAxiosError = true;
    error.response = {
      status: 422,
      data: { code: 'INVALID_CRON_EXPRESSION', error: 'invalid' },
      statusText: '422',
      headers: {},
      config: {} as never,
    };
    postSpy.mockRejectedValue(error);
    const result = await j10RuntimeService.createTrigger(WORKFLOW_ID, {
      kind: 'cron',
      cronExpression: 'bad',
      timezone: 'UTC',
      missedRuns: 'skip',
    });
    expect(result.ok).toBe(false);
    expect((result as Extract<typeof result, { ok: false }>).code).toBe('INVALID_CRON_EXPRESSION');
  });
});
