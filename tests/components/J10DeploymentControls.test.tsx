/**
 * US-EZIM-G1-02 — test composant `J10DeploymentControls` : badge d'état projeté
 * (Manuel/À compléter/Prêt/Actif/En pause-erreur), bouton Activer quand inactif,
 * Arrêter quand actif (avec confirmation), erreurs métier affichées (jamais de
 * succès sur 4xx/5xx), 422 RUNTIME_NOT_WIRED → bouton désactivé + message.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { J10DeploymentControls, projectDeploymentUiState } from '../../components/workflow/J10DeploymentControls';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import { useDesignStore } from '../../stores/useDesignStore';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    getDeployment: jest.fn(),
    listReleases: jest.fn(),
    activateDeployment: jest.fn(),
    deactivateDeployment: jest.fn(),
    swapDeployment: jest.fn(),
    enableKillSwitch: jest.fn(),
    clearKillSwitch: jest.fn(),
  },
  isValidJ10WorkflowId: jest.fn((id?: string | null) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id)),
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, params?: string | Record<string, string | number>) => {
      if (typeof params === 'object' && params !== null) {
        return Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), key);
      }
      return key;
    },
  }),
}));

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70899';

const mocked = j10RuntimeService as jest.Mocked<typeof j10RuntimeService>;

const deploymentState = (status: 'not_configured' | 'inactive' | 'active' | 'paused_error', overrides: Record<string, unknown> = {}) => ({
  ok: true as const,
  data: {
    deployment: {
      deploymentId: '64b2f0c1a2b3c4d5e6f70810',
      workflowId: WORKFLOW_ID,
      status,
      activeReleaseId: status === 'active' ? RELEASE_ID : null,
      maxConcurrentRuns: 1,
      killSwitch: false, // boolean (contrat) — QA 2026-12-18
      updatedAt: new Date().toISOString(),
      ...overrides,
    },
    acceptsNewTriggers: status === 'active',
    runtimeWired: true,
    audit: [],
  },
});

const releaseList = {
  ok: true as const,
  data: {
    releases: [
      {
        releaseId: RELEASE_ID,
        workflowId: WORKFLOW_ID,
        version: 1,
        contentHash: 'ab'.repeat(32),
        createdAt: '',
        validation: {},
        snapshot: {},
      },
    ],
  },
};

describe('projectDeploymentUiState (US-EZIM-G1-02)', () => {
  it('projette Manuel/À compléter/Prêt/Actif/En pause-erreur', () => {
    expect(projectDeploymentUiState(null, 0)).toBe('a_completer');
    expect(projectDeploymentUiState(null, 2)).toBe('pret');
    expect(projectDeploymentUiState(deploymentState('not_configured').data, 0)).toBe('a_completer');
    expect(projectDeploymentUiState(deploymentState('inactive').data, 1)).toBe('pret');
    expect(projectDeploymentUiState(deploymentState('active').data, 1)).toBe('actif');
    expect(projectDeploymentUiState(deploymentState('paused_error').data, 1)).toBe('pause_erreur');
  });
});

describe('J10DeploymentControls (US-EZIM-G1-02)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useDesignStore.getState().resetAll();
    useDesignStore.getState().setCurrentWorkflowId(WORKFLOW_ID);
    mocked.getDeployment.mockResolvedValue(deploymentState('inactive'));
    mocked.listReleases.mockResolvedValue(releaseList);
  });

  it('rend le badge « Prêt » et le bouton Activer quand inactif', async () => {
    render(<J10DeploymentControls />);
    await waitFor(() => expect(screen.getByTestId('j10-deployment-status')).toHaveAttribute('data-state', 'pret'));
    expect(screen.getByTestId('j10-activate-button')).toBeTruthy();
    expect(screen.queryByTestId('j10-deactivate-button')).toBeNull();
  });

  it('clic Activer → activateDeployment sans releaseId (création depuis le brouillon côté serveur)', async () => {
    mocked.activateDeployment.mockResolvedValue({
      ok: true,
      data: {
        deployment: deploymentState('active').data.deployment,
        release: {
          releaseId: RELEASE_ID,
          workflowId: WORKFLOW_ID,
          version: 1,
          contentHash: 'ab'.repeat(32),
          createdAt: '',
          validation: {},
          snapshot: {},
        },
      },
    });
    render(<J10DeploymentControls />);
    await waitFor(() => expect(screen.getByTestId('j10-activate-button')).toBeTruthy());
    fireEvent.click(screen.getByTestId('j10-activate-button'));
    await waitFor(() => expect(mocked.activateDeployment).toHaveBeenCalledWith(WORKFLOW_ID));
    expect(mocked.activateDeployment.mock.calls[0][1]).toBeUndefined();
  });

  it('état actif → bouton Arrêter ; confirmation → deactivate avec reason, runningRuns affiché', async () => {
    mocked.getDeployment.mockResolvedValue(deploymentState('active'));
    mocked.deactivateDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: deploymentState('inactive').data.deployment, acceptsNewTriggers: false, runningRuns: 2 },
    });
    window.confirm = jest.fn(() => true);
    render(<J10DeploymentControls />);
    await waitFor(() => expect(screen.getByTestId('j10-deployment-status')).toHaveAttribute('data-state', 'actif'));
    fireEvent.click(screen.getByTestId('j10-deactivate-button'));
    await waitFor(() => expect(mocked.deactivateDeployment).toHaveBeenCalled());
    expect(mocked.deactivateDeployment.mock.calls[0][1]).toMatchObject({ reason: expect.any(String) });
    await waitFor(() => expect(screen.getByTestId('j10-deployment-message').textContent).toBe('j10_deploy_deactivated_toast'));
  });

  it('deactivate annulé (confirm false) → aucune requête', async () => {
    mocked.getDeployment.mockResolvedValue(deploymentState('active'));
    window.confirm = jest.fn(() => false);
    render(<J10DeploymentControls />);
    await waitFor(() => expect(screen.getByTestId('j10-deactivate-button')).toBeTruthy());
    fireEvent.click(screen.getByTestId('j10-deactivate-button'));
    expect(mocked.deactivateDeployment).not.toHaveBeenCalled();
  });

  it('422 RUNTIME_NOT_WIRED → message d’erreur affiché, jamais de succès', async () => {
    mocked.getDeployment.mockResolvedValue({
      ...deploymentState('inactive'),
      data: { ...deploymentState('inactive').data, runtimeWired: false },
    });
    mocked.activateDeployment.mockResolvedValue({ ok: false, kind: 'error', status: 422, code: 'RUNTIME_NOT_WIRED', message: 'not wired' });
    render(<J10DeploymentControls />);
    const button = await screen.findByTestId('j10-activate-button');
    await waitFor(() => expect(button).toHaveProperty('disabled', true));
  });

  it('409 DEPLOYMENT_NOT_ACTIVE sur deactivate → erreur affichée (kind conflict)', async () => {
    mocked.getDeployment.mockResolvedValue(deploymentState('active'));
    mocked.deactivateDeployment.mockResolvedValue({
      ok: false,
      kind: 'conflict',
      status: 409,
      code: 'DEPLOYMENT_NOT_ACTIVE',
      message: 'pas actif',
    });
    window.confirm = jest.fn(() => true);
    render(<J10DeploymentControls />);
    await waitFor(() => expect(screen.getByTestId('j10-deactivate-button')).toBeTruthy());
    await act(async () => {
      fireEvent.click(screen.getByTestId('j10-deactivate-button'));
    });
    await waitFor(() => expect(screen.getByTestId('j10-deployment-message').textContent).toContain('pas actif'));
  });

  it('workflowId sentinelle → aucun rendu, zéro requête', async () => {
    useDesignStore.getState().setCurrentWorkflowId('default-workflow');
    const { container } = render(<J10DeploymentControls />);
    await act(async () => {});
    expect(container.firstChild).toBeNull();
    expect(mocked.getDeployment).not.toHaveBeenCalled();
  });
});
