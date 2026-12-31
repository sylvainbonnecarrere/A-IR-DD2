/**
 * US-J9-18 — anti-spam post-échec refresh : après un échec définitif du refresh
 * (`auth:session-degraded`), le poll `GET /api/runs` du workflow est suspendu (compteur
 * d'appels stable, warn unique) jusqu'à une reconnexion signalée (`auth:session-refreshed`
 * ou canal WS repassé à `connected`), qui fait reprendre le poll normalement.
 */
import { act, renderHook } from '@testing-library/react';

import { isRunSyncSuspended, useWorkflowRunSync } from '../../hooks/useWorkflowRuntimeState';
import WorkflowRunService from '../../services/workflowRunService';
import { AUTH_SESSION_DEGRADED_EVENT, AUTH_SESSION_REFRESHED_EVENT } from '../../utils/authSessionService';
import { authSessionStorage } from '../../utils/authSessionStorage';

jest.mock('../../services/workflowRunService', () => ({
  __esModule: true,
  default: { listWorkflowRuns: jest.fn().mockResolvedValue({ items: [] }) },
}));

const setRunSnapshot = jest.fn();
const setRunSyncState = jest.fn();
const mockStoreState: { runtimeConnectionState: string; latestRuntimeEvent: unknown } = {
  runtimeConnectionState: 'connected',
  latestRuntimeEvent: null,
};
jest.mock('../../stores/useRuntimeStore', () => ({
  useRuntimeStore: (selector: (s: unknown) => unknown) =>
    selector({
      setRunSnapshot,
      setRunSyncState,
      get runtimeConnectionState() {
        return mockStoreState.runtimeConnectionState;
      },
      get latestRuntimeEvent() {
        return mockStoreState.latestRuntimeEvent;
      },
      getWorkflowLatestRunId: () => null,
    }),
  getWorkflowLatestRunId: () => null,
}));

const listMock = WorkflowRunService.listWorkflowRuns as jest.Mock;

const setSession = () => {
  // Lot L2 : session en mémoire (plus de localStorage).
  authSessionStorage.write({ user: { id: 'u1', email: 'a@b.c', role: 'user' as const }, accessToken: 'tok', refreshToken: 'rt' });
};

const emitDegraded = (reason = 'refresh_failed') => {
  window.dispatchEvent(new CustomEvent(AUTH_SESSION_DEGRADED_EVENT, { detail: { reason, message: 'Session expirée.' } }));
};

const emitRefreshed = () => {
  window.dispatchEvent(new CustomEvent(AUTH_SESSION_REFRESHED_EVENT, { detail: { accessToken: 'tok2' } }));
};

let warnSpy: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  authSessionStorage.clear();
  listMock.mockClear();
  listMock.mockResolvedValue({ items: [] });
  setRunSnapshot.mockClear();
  setRunSyncState.mockClear();
  mockStoreState.runtimeConnectionState = 'connected';
  mockStoreState.latestRuntimeEvent = null;
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warnSpy.mockRestore();
  jest.useRealTimers();
});

describe('useWorkflowRunSync — suspension du poll post-échec refresh (US-J9-18)', () => {
  it('session valide : poll initial puis ticks 30 s appellent /api/runs', async () => {
    setSession();
    renderHook(() => useWorkflowRunSync('wf-a'));
    await act(async () => {});
    expect(listMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('échec définitif du refresh : warn unique + poll suspendu (compteur /api/runs stable)', async () => {
    setSession();
    renderHook(() => useWorkflowRunSync('wf-b'));
    await act(async () => {});
    expect(listMock).toHaveBeenCalledTimes(1);

    act(() => {
      emitDegraded('refresh_failed');
    });

    expect(isRunSyncSuspended('wf-b')).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('pollage des runs suspendu'),
      expect.objectContaining({ workflowId: 'wf-b', reason: 'refresh_failed' }),
    );

    // Plusieurs ticks de poll : aucun nouvel appel à /api/runs.
    await act(async () => {
      jest.advanceTimersByTime(30_000 * 5);
    });
    expect(listMock).toHaveBeenCalledTimes(1);

    // Un second événement degraded ne re-logue pas (warn unique par suspension).
    act(() => {
      emitDegraded('refresh_failed');
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('reconnexion signalée (auth:session-refreshed) : le poll reprend immédiatement puis au rythme 30 s', async () => {
    setSession();
    renderHook(() => useWorkflowRunSync('wf-c'));
    await act(async () => {});
    act(() => {
      emitDegraded('refresh_failed');
    });
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(listMock).toHaveBeenCalledTimes(1);

    act(() => {
      emitRefreshed();
    });
    await act(async () => {});

    expect(isRunSyncSuspended('wf-c')).toBe(false);
    expect(listMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(listMock).toHaveBeenCalledTimes(3);
  });

  it('reconnexion du canal WS (connectionState repassé à connected) : le poll reprend', async () => {
    setSession();
    const { rerender } = renderHook(() => useWorkflowRunSync('wf-d'));
    await act(async () => {});
    act(() => {
      emitDegraded('missing_refresh_token');
    });
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(listMock).toHaveBeenCalledTimes(1);

    mockStoreState.runtimeConnectionState = 'offline';
    rerender();
    mockStoreState.runtimeConnectionState = 'connected';
    rerender();
    await act(async () => {});

    expect(isRunSyncSuspended('wf-d')).toBe(false);
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('une vraie erreur applicative (403) reste loguée, passe en syncState error et ne suspend pas le poll', async () => {
    setSession();
    const forbidden = Object.assign(new Error('Forbidden'), { response: { status: 403 } });
    listMock.mockRejectedValueOnce(forbidden);
    renderHook(() => useWorkflowRunSync('wf-e'));
    await act(async () => {});

    expect(warnSpy).toHaveBeenCalledWith('[useWorkflowRunSync] Unable to fetch workflow runs:', forbidden);
    expect(setRunSyncState).toHaveBeenCalledWith('wf-e', 'error');
    expect(isRunSyncSuspended('wf-e')).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(listMock).toHaveBeenCalledTimes(2);
  });
});
