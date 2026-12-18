/**
 * Store du statut global du runtime J10 (US-EZIM-G1-04 — Gate 1) :
 * - refresh OK → status stocké + freshness « fresh » ;
 * - refresh KO → dernier statut connu CONSERVÉ mais « stale » (unknown sinon) ;
 * - invité / backend down → AUCUNE requête, status null, « unknown ».
 */
import { useJ10RuntimeStatusStore } from '../../stores/useJ10RuntimeStatusStore';
import { apiClient } from '../../utils/apiClient';
import { __resetBackendReachabilityForTests, isBackendDown, noteBackendNetworkError } from '../../utils/backendReachability';
import * as authSessionService from '../../utils/authSessionService';

jest.mock('../../utils/apiClient', () => ({
  __esModule: true,
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedGet = apiClient.get as jest.Mock;

const READY_STATUS = {
  effectHandlers: 'wired',
  workerMode: 'embedded',
  storageWritable: true,
  mongoVersion: '8.0.4',
  runtimeReady: true,
  status: 'ready',
  label: 'Runtime prêt',
  causes: [],
};

describe('useJ10RuntimeStatusStore (US-EZIM-G1-04)', () => {
  beforeEach(() => {
    __resetBackendReachabilityForTests();
    jest.clearAllMocks();
    useJ10RuntimeStatusStore.getState().reset();
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  afterEach(() => {
    __resetBackendReachabilityForTests();
    jest.restoreAllMocks();
  });

  it('refresh OK → status stocké, freshness « fresh », appel GET /api/j10/runtime/status', async () => {
    mockedGet.mockResolvedValue({ data: READY_STATUS });

    await useJ10RuntimeStatusStore.getState().refresh();

    const state = useJ10RuntimeStatusStore.getState();
    expect(state.status).toEqual(READY_STATUS);
    expect(state.freshness).toBe('fresh');
    expect(state.lastCheckedAt).not.toBeNull();
    expect(mockedGet).toHaveBeenCalledWith('/api/j10/runtime/status', { params: undefined });
  });

  it('refresh KO → dernier statut connu conservé mais marqué « stale »', async () => {
    mockedGet.mockResolvedValueOnce({ data: READY_STATUS });
    await useJ10RuntimeStatusStore.getState().refresh();
    expect(useJ10RuntimeStatusStore.getState().freshness).toBe('fresh');

    mockedGet.mockRejectedValueOnce(new Error('network down'));
    await useJ10RuntimeStatusStore.getState().refresh();

    const state = useJ10RuntimeStatusStore.getState();
    expect(state.status).toEqual(READY_STATUS);
    expect(state.freshness).toBe('stale');
  });

  it('refresh KO sans statut connu → freshness « unknown », status null', async () => {
    mockedGet.mockRejectedValueOnce(new Error('network down'));

    await useJ10RuntimeStatusStore.getState().refresh();

    const state = useJ10RuntimeStatusStore.getState();
    expect(state.status).toBeNull();
    expect(state.freshness).toBe('unknown');
  });

  it('mode invité → AUCUNE requête, status null, freshness « unknown »', async () => {
    (authSessionService.readStoredAuthDataForSession as jest.Mock).mockReturnValue(null);

    await useJ10RuntimeStatusStore.getState().refresh();

    expect(mockedGet).not.toHaveBeenCalled();
    const state = useJ10RuntimeStatusStore.getState();
    expect(state.status).toBeNull();
    expect(state.freshness).toBe('unknown');
  });

  it('backend down → AUCUNE requête émise', async () => {
    noteBackendNetworkError();
    expect(isBackendDown()).toBe(true);

    await useJ10RuntimeStatusStore.getState().refresh();

    expect(mockedGet).not.toHaveBeenCalled();
    expect(useJ10RuntimeStatusStore.getState().freshness).toBe('unknown');
  });
});
