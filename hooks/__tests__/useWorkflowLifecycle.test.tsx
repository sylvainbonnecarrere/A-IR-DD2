import { renderHook, waitFor } from '@testing-library/react';

import { useWorkflowLifecycle } from '../useWorkflowLifecycle';

/**
 * US-J10-E01/E02 (Jalon 2) — non-régression du hook de cycle de vie :
 * une réponse OK SANS déploiement (`deployment: null`, route GET /deployments)
 * = workflow jamais publié → **workshop** (Atelier), pas « inconnu ».
 */

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';

const mockGetDeployment = jest.fn();
let mockAuthToken: string | null = 'test-token';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: { getDeployment: (...args: unknown[]) => mockGetDeployment(...args) },
  isValidJ10WorkflowId: (id: unknown) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id),
}));

jest.mock('../../utils/backendReachability', () => ({
  isBackendDown: () => false,
  subscribeBackendReachability: () => () => {},
}));

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: () => (mockAuthToken ? { accessToken: mockAuthToken } : null),
}));

describe('useWorkflowLifecycle (US-J10-E02)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthToken = 'test-token';
  });

  it('réponse OK sans déploiement (workflow jamais publié) → workshop (Atelier), pas inconnu', async () => {
    mockGetDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: null, acceptsNewTriggers: false, runtimeWired: true, audit: [] },
    });
    const { result } = renderHook(() => useWorkflowLifecycle({ workflowId: WORKFLOW_ID, pollMs: 0 }));
    await waitFor(() => expect(result.current.lifecycleState).toBe('workshop'));
  });

  it('réponse OK avec déploiement → lifecycleState serveur exposé', async () => {
    mockGetDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: { lifecycleState: 'published', status: 'active' }, acceptsNewTriggers: true, runtimeWired: true, audit: [] },
    });
    const { result } = renderHook(() => useWorkflowLifecycle({ workflowId: WORKFLOW_ID, pollMs: 0 }));
    await waitFor(() => expect(result.current.lifecycleState).toBe('published'));
  });

  it('mode invité (pas de token) → état indeterminé (null), aucune requête', async () => {
    mockAuthToken = null;
    const { result } = renderHook(() => useWorkflowLifecycle({ workflowId: WORKFLOW_ID, pollMs: 0 }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.lifecycleState).toBeNull();
    expect(mockGetDeployment).not.toHaveBeenCalled();
  });

  it('échec réseau → état indeterminé (null)', async () => {
    mockGetDeployment.mockResolvedValue({ ok: false, kind: 'network', status: 0, code: 'NETWORK_ERROR', message: 'down' });
    const { result } = renderHook(() => useWorkflowLifecycle({ workflowId: WORKFLOW_ID, pollMs: 0 }));
    await waitFor(() => expect(mockGetDeployment).toHaveBeenCalled());
    expect(result.current.lifecycleState).toBeNull();
  });
});
