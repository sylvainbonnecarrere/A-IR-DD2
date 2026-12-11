import { renderHook, act } from '@testing-library/react';

import { useCanvasViewResolution } from '../../hooks/useCanvasViewResolution';
import { useCanvasViewStore } from '../../stores/useCanvasViewStore';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import { __resetBackendReachabilityForTests, noteBackendNetworkError } from '../../utils/backendReachability';
import * as authSessionService from '../../utils/authSessionService';

jest.mock('../../services/j10RuntimeService', () => ({
  __esModule: true,
  j10RuntimeService: { getDeployment: jest.fn() },
  default: { getDeployment: jest.fn() },
  // implémentation réelle du garde-fou (sinon undefined dans le mock et le hook crashe)
  isValidJ10WorkflowId: (id: unknown) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id),
}));

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const mockedGetDeployment = j10RuntimeService.getDeployment as jest.Mock;

describe('useCanvasViewResolution — aiguillage ouverture (US-J10-09 #16/#17/#18)', () => {
  beforeEach(() => {
    __resetBackendReachabilityForTests();
    jest.clearAllMocks();
    useCanvasViewStore.getState().reset();
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  afterEach(() => {
    __resetBackendReachabilityForTests();
    jest.restoreAllMocks();
  });

  it("workflow sans trigger → Atelier, aucun déploiement n'est même interrogé en mode invité", async () => {
    (authSessionService.readStoredAuthDataForSession as jest.Mock).mockReturnValue(null);
    renderHook(() => useCanvasViewResolution(WORKFLOW_ID, [{ type: 'agent' } as never]));
    await act(async () => {
      await Promise.resolve();
    });
    expect(useCanvasViewStore.getState().viewMode).toBe('atelier');
    expect(mockedGetDeployment).not.toHaveBeenCalled();
  });

  it("workflowId sentinelle ('default-workflow') → Atelier et ZÉRO appel getDeployment (QA 2026-12-11 : plus de 400 INVALID_PARAMS en console)", async () => {
    renderHook(() => useCanvasViewResolution('default-workflow', [{ type: 'agent' } as never]));
    await act(async () => {
      await Promise.resolve();
    });
    expect(useCanvasViewStore.getState().viewMode).toBe('atelier');
    expect(mockedGetDeployment).not.toHaveBeenCalled();
  });

  it('backend down → Atelier et zéro requête j10', async () => {
    noteBackendNetworkError();
    renderHook(() => useCanvasViewResolution(WORKFLOW_ID, [{ type: 'trigger' } as never]));
    await act(async () => {
      await Promise.resolve();
    });
    expect(useCanvasViewStore.getState().viewMode).toBe('atelier');
    expect(mockedGetDeployment).not.toHaveBeenCalled();
  });

  it('triggers présents mais déploiement inactif → Atelier (#17)', async () => {
    mockedGetDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: { status: 'inactive', activeReleaseId: null }, acceptsNewTriggers: false, audit: [] },
    });
    renderHook(() => useCanvasViewResolution(WORKFLOW_ID, [{ type: 'trigger' } as never]));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockedGetDeployment).toHaveBeenCalledWith(WORKFLOW_ID);
    expect(useCanvasViewStore.getState().viewMode).toBe('atelier');
    expect(useCanvasViewStore.getState().activeReleaseId).toBeNull();
  });

  it('déploiement active → Supervision avec la release active (#18)', async () => {
    mockedGetDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: { status: 'active', activeReleaseId: 'rel-1' }, acceptsNewTriggers: true, audit: [] },
    });
    renderHook(() => useCanvasViewResolution(WORKFLOW_ID, [{ type: 'trigger' } as never]));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(useCanvasViewStore.getState().viewMode).toBe('supervision');
    expect(useCanvasViewStore.getState().activeReleaseId).toBe('rel-1');
  });

  it('erreur API (403) → Atelier sans déclencher quoi que ce soit', async () => {
    mockedGetDeployment.mockResolvedValue({ ok: false, kind: 'forbidden', status: 403 });
    renderHook(() => useCanvasViewResolution(WORKFLOW_ID, [{ type: 'trigger' } as never]));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(useCanvasViewStore.getState().viewMode).toBe('atelier');
  });
});
