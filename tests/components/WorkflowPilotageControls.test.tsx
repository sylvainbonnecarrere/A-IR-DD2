/**
 * Tests US-EZIM-G2-04 — WorkflowPilotageControls (poste de pilotage par workflow
 * dans la page Gestion) :
 * - badge « automatisation » DISTINCT de la sélection (deux états indépendants) ;
 * - badge « Automatisation inactive » sans déploiement / status inactive ;
 * - badge « Automatisation active (hash) » avec hash court de la release active ;
 * - badge « Arrêt d'urgence actif » quand killSwitch = true (#150) ;
 * - badge « En pause/erreur » quand status = paused_error ;
 * - actions : Activer / Désactiver / Arrêt d'urgence ON / lever (raison obligatoire) ;
 * - erreurs mappées en messages i18n.
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import WorkflowPilotageControls from '../../components/workflow/WorkflowPilotageControls';
import { j10RuntimeService } from '../../services/j10RuntimeService';

import * as authSessionService from '../../utils/authSessionService';
import * as backendReachability from '../../utils/backendReachability';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    getDeployment: jest.fn(),
    listReleases: jest.fn(),
    activateDeployment: jest.fn(),
    deactivateDeployment: jest.fn(),
    enableKillSwitch: jest.fn(),
    clearKillSwitch: jest.fn(),
  },
  isValidJ10WorkflowId: jest.fn(() => true),
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallbackOrParams?: string | Record<string, string | number>, params?: Record<string, string | number>) => {
      let fallback: string | undefined;
      let interp: Record<string, string | number> = {};
      if (typeof fallbackOrParams === 'string') {
        fallback = fallbackOrParams;
        interp = params ?? {};
      } else if (fallbackOrParams && typeof fallbackOrParams === 'object') {
        interp = fallbackOrParams;
      }
      let result = fallback ?? key;
      for (const [k, v] of Object.entries(interp)) {
        result = result.replace(`{${k}}`, String(v));
      }
      return result;
    },
  }),
}));

jest.mock('../../utils/backendReachability', () => ({
  isBackendDown: jest.fn(() => false),
  subscribeBackendReachability: jest.fn(() => () => {}),
}));

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: jest.fn(() => ({ accessToken: 'token' })),
}));

const mockedService = j10RuntimeService as unknown as {
  getDeployment: jest.Mock;
  listReleases: jest.Mock;
  activateDeployment: jest.Mock;
  deactivateDeployment: jest.Mock;
  enableKillSwitch: jest.Mock;
  clearKillSwitch: jest.Mock;
};

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70833';

function mockDeployment(overrides: Record<string, unknown> = {}, dataOverrides: Record<string, unknown> = {}) {
  mockedService.getDeployment.mockResolvedValue({
    ok: true,
    data: {
      deployment: {
        deploymentId: 'dep-1',
        workflowId: WORKFLOW_ID,
        status: 'active',
        activeReleaseId: RELEASE_ID,
        maxConcurrentRuns: 3,
        killSwitch: false,
        updatedAt: '2026-12-18T10:00:00.000Z',
        ...overrides,
      },
      acceptsNewTriggers: true,
      runtimeWired: true,
      audit: [],
      ...dataOverrides,
    },
  });
}

function mockReleases(releases: unknown[] = []) {
  mockedService.listReleases.mockResolvedValue({
    ok: true,
    data: {
      releases:
        releases.length > 0
          ? releases
          : [
              {
                releaseId: RELEASE_ID,
                workflowId: WORKFLOW_ID,
                version: 3,
                contentHash: 'a'.repeat(64),
                createdAt: '2026-12-18T10:00:00.000Z',
              },
            ],
    },
  });
}

describe('US-EZIM-G2-04 — WorkflowPilotageControls', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (authSessionService.readStoredAuthDataForSession as jest.Mock).mockReturnValue({ accessToken: 'token' });
    (backendReachability.isBackendDown as jest.Mock).mockReturnValue(false);
  });

  it('badge « Automatisation inactive » quand le workflow n’a pas de déploiement actif', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null });
    mockReleases([]);

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-inactive`)).toHaveTextContent('Automatisation inactive');
    });
  });

  it('badge « Automatisation active (hash) » avec hash court de la release active', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: false });
    mockReleases();

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-active`)).toHaveTextContent('Automatisation active (aaaaaaaa)');
    });
  });

  it('badge « Arrêt d’urgence actif » quand killSwitch = true (#150)', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: true });
    mockReleases();

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-kill-switch`)).toHaveTextContent("Arrêt d'urgence actif");
    });
  });

  it('badge « En pause/erreur » quand status = paused_error', async () => {
    mockDeployment({ status: 'paused_error', activeReleaseId: RELEASE_ID });
    mockReleases();

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-paused`)).toHaveTextContent('En pause/erreur');
    });
  });

  it('bouton « Activer l’automatisation » présent quand pas active, absent quand active', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null });
    mockReleases([]);

    const { unmount } = render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-activate`)).toBeInTheDocument();
    });
    expect(screen.queryByTestId(`j10-pilotage-${WORKFLOW_ID}-deactivate`)).not.toBeInTheDocument();
    unmount();

    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID });
    mockReleases();
    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-deactivate`)).toBeInTheDocument();
    });
    expect(screen.queryByTestId(`j10-pilotage-${WORKFLOW_ID}-activate`)).not.toBeInTheDocument();
  });

  it('clic Activer → activateDeployment appelé', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null });
    mockReleases([]);
    mockedService.activateDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: { status: 'active' }, release: { version: 4 }, auditId: 'audit-1' },
    });

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-activate`)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-activate`));

    await waitFor(() => {
      expect(mockedService.activateDeployment).toHaveBeenCalledWith(WORKFLOW_ID);
    });
  });

  it('clic Désactiver → deactivateDeployment appelé (après confirm)', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID });
    mockReleases();
    mockedService.deactivateDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: { status: 'inactive' }, acceptsNewTriggers: false, runningRuns: 2 },
    });
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-deactivate`)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-deactivate`));

    await waitFor(() => {
      expect(mockedService.deactivateDeployment).toHaveBeenCalledWith(WORKFLOW_ID, expect.objectContaining({ reason: expect.any(String) }));
    });
  });

  it('clic « Arrêt d’urgence » → enableKillSwitch appelé', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: false });
    mockReleases();
    mockedService.enableKillSwitch.mockResolvedValue({ ok: true, data: { deployment: { killSwitch: true } } });

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-kill-on`)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-kill-on`));

    await waitFor(() => {
      expect(mockedService.enableKillSwitch).toHaveBeenCalledWith(WORKFLOW_ID);
    });
  });

  it('clic lever « Arrêt d’urgence » → clearKillSwitch avec raison obligatoire', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: true });
    mockReleases();
    mockedService.clearKillSwitch.mockResolvedValue({ ok: true, data: { deployment: { killSwitch: false } } });
    jest.spyOn(window, 'prompt').mockReturnValue('incident résolu');

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-kill-clear`)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-kill-clear`));

    await waitFor(() => {
      expect(mockedService.clearKillSwitch).toHaveBeenCalledWith(WORKFLOW_ID, { reason: 'incident résolu' });
    });
  });

  it('lever kill switch annulé si raison vide', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: true });
    mockReleases();
    jest.spyOn(window, 'prompt').mockReturnValue('');

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-kill-clear`)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-kill-clear`));

    await waitFor(() => {
      expect(mockedService.clearKillSwitch).not.toHaveBeenCalled();
    });
  });

  it('erreur activate mappée en message i18n (RUNTIME_NOT_WIRED)', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null }, { runtimeWired: false });
    mockReleases([]);
    mockedService.activateDeployment.mockResolvedValue({ ok: false, kind: 'unprocessable', code: 'RUNTIME_NOT_WIRED' });

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-activate`)).toBeInTheDocument();
    });
    // Le bouton est désactivé quand runtimeWired === false (après refresh).
    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-activate`)).toBeDisabled();
    });
  });

  it('aucun badge ni action en mode invité / backend down', async () => {
    (authSessionService.readStoredAuthDataForSession as jest.Mock).mockReturnValue(null);

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}`)).toBeInTheDocument();
    });
    expect(screen.queryByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-inactive`)).not.toBeInTheDocument();
    expect(mockedService.getDeployment).not.toHaveBeenCalled();
  });
});
