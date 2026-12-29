/**
 * Tests US-EZIM-G2-04 + US-J10-E11 + G3 — WorkflowPilotageControls (poste de
 * pilotage par workflow dans la page Gestion) :
 * - badge d'état de cycle de vie (diode + libellé LIFECYCLE_UI) DISTINCT de la
 *   sélection (deux états indépendants) ;
 * - badge legacy « Automatisation inactive/active/pause/erreur » en fallback ;
 * - badge « Arrêt d'urgence actif » quand killSwitch = true (#150) ;
 * - actions : Publier (G3 — remplace « Activer l'automatisation »),
 *   Désactiver, Activer l'atelier (disabled, WF-05), Arrêt d'urgence ON/lever ;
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
    createRelease: jest.fn(),
    activateAtelier: jest.fn(),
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
  createRelease: jest.Mock;
  activateAtelier: jest.Mock;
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

describe('WorkflowPilotageControls — US-EZIM-G2-04 + E11 + G3', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (authSessionService.readStoredAuthDataForSession as jest.Mock).mockReturnValue({ accessToken: 'token' });
    (backendReachability.isBackendDown as jest.Mock).mockReturnValue(false);
  });

  it('badge legacy « Automatisation inactive » quand le workflow n’a pas de déploiement actif', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null, lifecycleState: undefined });
    mockReleases([]);

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-inactive`)).toHaveTextContent('Automatisation inactive');
    });
  });

  it('badge lifecycle « En ligne » (published) avec diode verte', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, lifecycleState: 'published' });
    mockReleases();

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-published`)).toBeInTheDocument();
    });
  });

  it('badge « Arrêt d’urgence actif » quand killSwitch = true (#150)', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: true, lifecycleState: undefined });
    mockReleases();

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-kill-switch`)).toHaveTextContent("Arrêt d'urgence actif");
    });
  });

  it('badge « En pause/erreur » quand status = paused_error', async () => {
    mockDeployment({ status: 'paused_error', activeReleaseId: RELEASE_ID, lifecycleState: undefined });
    mockReleases();

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-badge-paused`)).toHaveTextContent('En pause/erreur');
    });
  });

  it('G3 — bouton « Publier » présent pour état modifiable (workshop), absent « Activer l’automatisation »', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null, lifecycleState: 'workshop' });
    mockReleases([]);

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-publish-${WORKFLOW_ID}`)).toBeInTheDocument();
    });
    expect(screen.queryByTestId(`j10-pilotage-${WORKFLOW_ID}-activate`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`j10-pilotage-${WORKFLOW_ID}-deactivate`)).not.toBeInTheDocument();
  });

  it('G3 — bouton « Désactiver » présent quand published (actif)', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, lifecycleState: 'published' });
    mockReleases();

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-pilotage-${WORKFLOW_ID}-deactivate`)).toBeInTheDocument();
    });
    expect(screen.queryByTestId(`j10-publish-${WORKFLOW_ID}`)).not.toBeInTheDocument();
  });

  it('G3 — clic Publier → createRelease appelé', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null, lifecycleState: 'workshop' });
    mockReleases([]);
    mockedService.createRelease.mockResolvedValue({
      ok: true,
      data: { release: { version: 4, contentHash: 'b'.repeat(64) } },
    });

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-publish-${WORKFLOW_ID}`)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`j10-publish-${WORKFLOW_ID}`));

    await waitFor(() => {
      expect(mockedService.createRelease).toHaveBeenCalledWith(WORKFLOW_ID, {});
    });
  });

  it('G3 — bouton Publier désactivé pendant publishing (verrouillé temporaire)', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null, lifecycleState: 'publishing' });
    mockReleases([]);

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-publish-${WORKFLOW_ID}`)).toBeDisabled();
    });
  });

  it('WF-05 — carte Désactivé : Activer l’atelier + Publier', async () => {
    mockDeployment({ status: 'inactive', activeReleaseId: null, lifecycleState: 'disabled' });
    mockReleases([]);

    render(<WorkflowPilotageControls workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId(`j10-activate-atelier-${WORKFLOW_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId(`j10-publish-${WORKFLOW_ID}`)).toBeInTheDocument();
    });
  });

  it('clic Désactiver → deactivateDeployment appelé (après confirm)', async () => {
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, lifecycleState: 'published' });
    mockReleases();
    mockedService.deactivateDeployment.mockResolvedValue({
      ok: true,
      data: { status: 'inactive', acceptsNewTriggers: false, runningRuns: 2 },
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
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: false, lifecycleState: 'published' });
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
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: true, lifecycleState: 'published' });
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
    mockDeployment({ status: 'active', activeReleaseId: RELEASE_ID, killSwitch: true, lifecycleState: 'published' });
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
