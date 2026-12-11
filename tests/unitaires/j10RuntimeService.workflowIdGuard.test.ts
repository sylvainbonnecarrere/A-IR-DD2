/**
 * Garde-fou workflowId du client j10 (QA 2026-12-11, j10-run-wf-errors.md) :
 * un workflowId sentinelle ('default-workflow', …) ne doit JAMAIS produire de requête HTTP
 * (sinon 400 INVALID_PARAMS en console au chargement du canvas).
 */
import { j10RuntimeService, isValidJ10WorkflowId } from '../../services/j10RuntimeService';
import { apiClient } from '../../utils/apiClient';
import { __resetBackendReachabilityForTests } from '../../utils/backendReachability';
import * as authSessionService from '../../utils/authSessionService';

jest.mock('../../utils/apiClient', () => ({
  __esModule: true,
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedGet = apiClient.get as jest.Mock;
const mockedPost = apiClient.post as jest.Mock;

const VALID_ID = '64b2f0c1a2b3c4d5e6f70800';

describe('j10RuntimeService — garde-fou workflowId (QA j10-run-wf-errors)', () => {
  beforeEach(() => {
    __resetBackendReachabilityForTests();
    jest.clearAllMocks();
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  afterEach(() => {
    __resetBackendReachabilityForTests();
    jest.restoreAllMocks();
  });

  it('isValidJ10WorkflowId : ObjectId 24 hex OK, sentinelles KO', () => {
    expect(isValidJ10WorkflowId(VALID_ID)).toBe(true);
    for (const bad of ['default-workflow', 'new-workflow', 'temp-workflow', 'placeholder', '', undefined, null, 'not-an-id']) {
      expect(isValidJ10WorkflowId(bad as never)).toBe(false);
    }
  });

  it("getDeployment('default-workflow') → ok:false SANS aucune requête HTTP", async () => {
    const res = await j10RuntimeService.getDeployment('default-workflow');
    expect(res.ok).toBe(false);
    expect(mockedGet).not.toHaveBeenCalled();
  });

  it("createRun('default-workflow') → ok:false SANS aucune requête HTTP", async () => {
    const res = await j10RuntimeService.createRun('default-workflow', { idempotencyKey: 'k1' });
    expect(res.ok).toBe(false);
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('listWorkflowRuns / listReleases avec sentinelle → aucune requête', async () => {
    await j10RuntimeService.listWorkflowRuns('default-workflow');
    await j10RuntimeService.listReleases('default-workflow');
    expect(mockedGet).not.toHaveBeenCalled();
  });

  it('workflowId valide → la requête EST émise (pas de faux négatif)', async () => {
    mockedGet.mockResolvedValueOnce({ data: { deployment: null, runtimeWired: true } });
    const res = await j10RuntimeService.getDeployment(VALID_ID);
    expect(res.ok).toBe(true);
    expect(mockedGet).toHaveBeenCalledTimes(1);
    expect(mockedGet.mock.calls[0][0]).toBe(`/api/j10/workflows/${VALID_ID}/deployments`);
  });
});
