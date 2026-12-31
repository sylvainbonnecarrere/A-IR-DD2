/**
 * QA 2026-12-03 — régression : `useWorkflowRunSync` ne doit PAS appeler
 * `GET /api/runs` (requireAuth) sans session stockée (guest / hydratation en cours),
 * sinon 401 en console à chaque montage + poll 30 s (remonté campagne QA).
 */
import { renderHook, waitFor } from '@testing-library/react';

import { useWorkflowRunSync } from '../../hooks/useWorkflowRuntimeState';
import WorkflowRunService from '../../services/workflowRunService';
import { authSessionStorage } from '../../utils/authSessionStorage';

jest.mock('../../services/workflowRunService', () => ({
  __esModule: true,
  default: { listWorkflowRuns: jest.fn().mockResolvedValue({ items: [] }) },
}));

const setRunSnapshot = jest.fn();
const setRunSyncState = jest.fn();
jest.mock('../../stores/useRuntimeStore', () => ({
  useRuntimeStore: (selector: (s: unknown) => unknown) =>
    selector({
      setRunSnapshot,
      setRunSyncState,
      runtimeConnectionState: 'connected',
      latestRuntimeEvent: null,
      getWorkflowLatestRunId: () => null,
    }),
  getWorkflowLatestRunId: () => null,
}));

const listMock = WorkflowRunService.listWorkflowRuns as jest.Mock;

beforeEach(() => {
  localStorage.clear();
  listMock.mockClear();
  setRunSnapshot.mockClear();
  setRunSyncState.mockClear();
});

describe('useWorkflowRunSync — gating session (QA 2026-12-03)', () => {
  it('sans session (guest) : aucun appel à /api/runs', async () => {
    authSessionStorage.clear();
    renderHook(() => useWorkflowRunSync('wf-1'));
    await new Promise((r) => setTimeout(r, 50));
    expect(listMock).not.toHaveBeenCalled();
  });

  it('avec session en mémoire : GET /api/runs appelé', async () => {
    // Lot L2 : session en mémoire (holder authSessionStorage).
    authSessionStorage.write({ user: { id: 'u1', email: 'u1@test.local', role: 'user' as const }, accessToken: 'tok', refreshToken: 'rt' });
    renderHook(() => useWorkflowRunSync('wf-1'));
    await waitFor(() => expect(listMock).toHaveBeenCalled());
    expect(listMock.mock.calls[0][0]).toBe('wf-1');
  });
});
