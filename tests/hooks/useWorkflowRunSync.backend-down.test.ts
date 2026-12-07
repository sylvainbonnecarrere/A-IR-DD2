import { renderHook, act } from '@testing-library/react';

import { useWorkflowRunSync } from '../../hooks/useWorkflowRuntimeState';
import { __resetBackendReachabilityForTests, noteBackendNetworkError, noteBackendResponse } from '../../utils/backendReachability';
import * as authSessionService from '../../utils/authSessionService';
import WorkflowRunService from '../../services/workflowRunService';

jest.mock('../../services/workflowRunService', () => ({
  __esModule: true,
  default: { listWorkflowRuns: jest.fn() },
}));

const WORKFLOW_ID = '69a329818569331e5e37a9b9';

describe('useWorkflowRunSync — backend down (QA 2026-12-07)', () => {
  beforeEach(() => {
    __resetBackendReachabilityForTests();
    jest.clearAllMocks();
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      user: { id: 'u1' },
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });
  afterEach(() => {
    __resetBackendReachabilityForTests();
    jest.restoreAllMocks();
  });

  it('ne fait AUCUNE requête quand le backend est down (zéro erreur console)', async () => {
    noteBackendNetworkError();
    renderHook(() => useWorkflowRunSync(WORKFLOW_ID));
    await act(async () => {
      await Promise.resolve();
    });
    expect(WorkflowRunService.listWorkflowRuns).not.toHaveBeenCalled();
  });

  it('reprend les requêtes quand le backend redevient joignable', async () => {
    (WorkflowRunService.listWorkflowRuns as jest.Mock).mockResolvedValue({ items: [] });
    noteBackendNetworkError();
    renderHook(() => useWorkflowRunSync(WORKFLOW_ID));
    await act(async () => {
      await Promise.resolve();
    });
    expect(WorkflowRunService.listWorkflowRuns).not.toHaveBeenCalled();
    await act(async () => {
      noteBackendResponse(); // sonde OK -> recovery
      await Promise.resolve();
    });
    expect(WorkflowRunService.listWorkflowRuns).toHaveBeenCalled();
  });

  it('ne warn PAS sur une erreur réseau (pas de réponse HTTP), warn sur une erreur HTTP', async () => {
    (WorkflowRunService.listWorkflowRuns as jest.Mock).mockRejectedValue(
      Object.assign(new Error('Network Error'), { response: undefined }),
    );
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderHook(() => useWorkflowRunSync(WORKFLOW_ID));
    await act(async () => {
      await Promise.resolve();
    });
    expect(warnSpy).not.toHaveBeenCalledWith('[useWorkflowRunSync] Unable to fetch workflow runs:', expect.anything());

    (WorkflowRunService.listWorkflowRuns as jest.Mock).mockRejectedValue(
      Object.assign(new Error('Server Error'), { response: { status: 500 } }),
    );
    await act(async () => {
      noteBackendNetworkError();
      noteBackendResponse(); // transition down->up -> recovery refresh
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(warnSpy).toHaveBeenCalledWith('[useWorkflowRunSync] Unable to fetch workflow runs:', expect.anything());
  });
});
