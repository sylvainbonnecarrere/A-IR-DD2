import React from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { WorkflowToolbar } from '../../components/workflow/WorkflowToolbar';

import { useCanvasViewStore } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';

import { j10RuntimeService } from '../../services/j10RuntimeService';

/**
 * US-J10-22 — Tests de la barre d'outils après nettoyage UX (points B1/B2/B3) :
 * - B1 : UN SEUL jeu de commandes — plus aucun bouton V1 (`relaunch-button`,
 *   `reset-and-relaunch-button`, `run-controls`, second « Annuler ») ; seuls les
 *   contrôles J10 (`j10-atelier-run-controls`) restent ;
 * - B2 : sélecteur de mode visible (Atelier / En direct / Historique) avec le bon
 *   libellé, la bonne couleur de bandeau et data-mode par mode ;
 * - B3 : vocabulaire unique — « Tester » (createRun 201/200 idempotent), boutons J10
 *   visibles en Atelier, masqués en Supervision read-only.
 */

const T_MAP: Record<string, string> = {
  'workflow.j10.tester': 'Tester',
  'workflow.j10.testing': 'Test en cours…',
  'workflow.j10.cancel': 'Annuler',
  'workflow.j10.resumeFromFailure': "Reprendre depuis l'échec",
  'workflow.j10.replayIdentical': "Rejouer à l'identique",
  'workflow.viewMode.label': 'Mode',
  'workflow.viewMode.atelier': 'Atelier',
  'workflow.viewMode.live': 'En direct',
  'workflow.viewMode.history': 'Historique',
};

jest.mock('../../hooks/useLocalization', () => {
  const t = (key: string, fallback?: string | Record<string, string | number>) =>
    T_MAP[key] ?? (typeof fallback === 'string' ? fallback : key);
  return { useLocalization: () => ({ t }) };
});

const mockStoreState = {
  currentWorkflow: { id: 'wf-1', name: 'Demo workflow', description: '' },
  execution: null as null | { status: string },
  toggleConfigPanel: jest.fn(),
  isConfigPanelOpen: false,
};

const mockDesignState = {
  nodes: [{ id: 'n-1', type: 'agent', position: { x: 0, y: 0 }, data: { label: 'Node 1' } }],
  edges: [],
  currentWorkflowId: 'wf-1' as string | null,
  workflows: [{ _id: 'wf-1', name: 'Demo workflow' }],
};

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: (selector?: (state: typeof mockDesignState) => unknown) => (selector ? selector(mockDesignState) : mockDesignState),
}));

jest.mock('../../stores/useWorkflowStore', () => ({
  useWorkflowStore: (selector?: (state: typeof mockStoreState) => unknown) => (selector ? selector(mockStoreState) : mockStoreState),
}));

let mockRunStatus = {
  runId: null as string | null,
  status: null as string | null,
  lockHeld: false,
  syncState: 'ready' as string,
  connectionState: 'connected',
};

jest.mock('../../hooks/useWorkflowRuntimeState', () => ({
  useWorkflowRunSync: () => ({ refresh: jest.fn() }),
  useWorkflowRunStatus: () => mockRunStatus,
  useInstanceRunStatus: () => null,
}));

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    createRun: jest.fn(),
    cancelRun: jest.fn(),
    replayRun: jest.fn(),
    listWorkflowRuns: jest.fn(),
    getRun: jest.fn(),
    listRunArtifacts: jest.fn(),
    deleteRun: jest.fn(),
    getDeployment: jest.fn(),
    // US-J10-25 : le panneau « Audit » (monté dans la toolbar) lit ce service.
    getDeploymentAudit: jest.fn(() => Promise.resolve({ ok: true, data: { audits: [] } })),
    listReleases: jest.fn(),
    createRelease: jest.fn(),
    activateDeployment: jest.fn(),
    deactivateDeployment: jest.fn(),
    swapDeployment: jest.fn(),
    enableKillSwitch: jest.fn(),
    clearKillSwitch: jest.fn(),
  },
  // US-EZIM-G1-02 : les contrôles de déploiement lisent ce garde-fou.
  isValidJ10WorkflowId: (id?: string | null) => typeof id === 'string' && /^[a-f\\d]{24}$/i.test(id),
}));

const mockedJ10 = j10RuntimeService as unknown as {
  createRun: jest.Mock;
  cancelRun: jest.Mock;
  replayRun: jest.Mock;
  listWorkflowRuns: jest.Mock;
  getRun: jest.Mock;
  listRunArtifacts: jest.Mock;
};

const WORKFLOW_ID = 'wf-1';
const RUN_ID = '64b2f0c1a2b3c4d5e6f70111';

describe('WorkflowToolbar US-J10-22 (B1/B2/B3 — un seul jeu de commandes + mode nommé + vocabulaire)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useCanvasViewStore.getState().reset();
    useJ10RunOverlayStore.getState().resetAll();
    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: false, deploymentStatus: null }, null);
    mockRunStatus = { runId: null, status: null, lockHeld: false, syncState: 'ready', connectionState: 'connected' };
    mockStoreState.execution = null;
    mockedJ10.getRun.mockResolvedValue({ ok: true, data: { events: [] } });
    mockedJ10.listWorkflowRuns.mockResolvedValue({ ok: true, data: { runs: [], limit: 20, nextCursor: null } });
    mockedJ10.listRunArtifacts.mockResolvedValue({ ok: true, data: { runId: RUN_ID, artifacts: [] } });
  });

  it('B1 — aucun bouton V1 dans la barre : run-controls, relaunch-button, reset-and-relaunch-button absents ; seul le bloc J10 est rendu', () => {
    mockRunStatus = { runId: 'run-9', status: 'quarantined', lockHeld: true, syncState: 'ready', connectionState: 'connected' };
    render(<WorkflowToolbar />);

    expect(screen.queryByTestId('run-controls')).toBeNull();
    expect(screen.queryByTestId('relaunch-button')).toBeNull();
    expect(screen.queryByTestId('reset-and-relaunch-button')).toBeNull();
    // Un seul jeu de commandes : le bloc J10
    expect(screen.getByTestId('j10-atelier-run-controls')).toBeInTheDocument();
    // Pas de double « Annuler » V1 : aucun bouton 'workflow.cancel' hors bloc J10
    expect(screen.queryByRole('button', { name: 'workflow.cancel' })).toBeNull();
    // Le statut run (lecture seule) reste affiché
    expect(screen.getByTestId('workflow-run-status')).toHaveAttribute('data-status', 'quarantined');
  });

  it('B2 — sélecteur de mode : Atelier en bleu par défaut (data-mode=atelier, bandeau bleu)', () => {
    render(<WorkflowToolbar />);

    const selector = screen.getByTestId('canvas-mode-selector');
    expect(selector).toHaveAttribute('data-mode', 'atelier');
    expect(selector.className).toContain('border-blue-500');
    const atelier = screen.getByTestId('canvas-mode-atelier');
    expect(atelier).toHaveAttribute('data-active', 'true');
    expect(atelier).toHaveTextContent('Atelier');
  });

  it('B2 — mode Supervision sans run sélectionné → « En direct » vert (release active)', () => {
    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: true, deploymentStatus: 'active' }, '64b2f0c1a2b3c4d5e6f70833');
    render(<WorkflowToolbar />);

    const selector = screen.getByTestId('canvas-mode-selector');
    expect(selector).toHaveAttribute('data-mode', 'live');
    expect(selector.className).toContain('border-green-500');
    expect(screen.getByTestId('canvas-mode-live')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('canvas-mode-live')).toHaveTextContent('En direct');
  });

  it('B2 — Supervision avec un run sélectionné (historique) → « Historique » gris', () => {
    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: true, deploymentStatus: 'active' }, '64b2f0c1a2b3c4d5e6f70833');
    useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
    render(<WorkflowToolbar />);

    const selector = screen.getByTestId('canvas-mode-selector');
    expect(selector).toHaveAttribute('data-mode', 'history');
    expect(selector.className).toContain('border-gray-500');
    expect(screen.getByTestId('canvas-mode-history')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('canvas-mode-history')).toHaveTextContent('Historique');
  });

  it('B3 — boutons J10 visibles en Atelier (« Tester ») et masqués en Supervision read-only', () => {
    const { unmount } = render(<WorkflowToolbar />);
    expect(screen.getByTestId('j10-launch-button')).toHaveTextContent('Tester');
    unmount();

    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: true, deploymentStatus: 'active' }, '64b2f0c1a2b3c4d5e6f70833');
    render(<WorkflowToolbar />);
    expect(screen.queryByTestId('j10-launch-button')).toBeNull();
    expect(screen.queryByTestId('j10-cancel-button')).toBeNull();
    expect(screen.queryByTestId('j10-replay-button')).toBeNull();
    // US-J10-23 : le bouton dédié j10-runs-history-toggle est SUPPRIMÉ — la liste
    // des runs s'affiche via le mode Historique du sélecteur.
    expect(screen.queryByTestId('j10-runs-history-toggle')).toBeNull();
    expect(screen.queryByTestId('j10-runs-history-panel')).toBeNull();
  });

  it('B3 — clic « Tester » → createRun(workflowId, idempotencyKey) ; retry après échec réutilise la même clé (201/200 idempotent)', async () => {
    mockedJ10.createRun
      .mockResolvedValueOnce({ ok: false, kind: 'error', status: 500, message: 'réseau' })
      .mockResolvedValueOnce({ ok: true, data: { runId: RUN_ID, status: 'queued', replayed: true } });
    render(<WorkflowToolbar />);

    fireEvent.click(screen.getByTestId('j10-launch-button'));
    await waitFor(() => expect(mockedJ10.createRun).toHaveBeenCalledTimes(1));
    expect(mockedJ10.createRun.mock.calls[0][0]).toBe(WORKFLOW_ID);
    expect(typeof mockedJ10.createRun.mock.calls[0][1].idempotencyKey).toBe('string');

    fireEvent.click(screen.getByTestId('j10-launch-button'));
    await waitFor(() => expect(mockedJ10.createRun).toHaveBeenCalledTimes(2));
    // même clé d'idempotence → le serveur rejoue le même run (200 + même runId)
    expect(mockedJ10.createRun.mock.calls[1][1].idempotencyKey).toBe(mockedJ10.createRun.mock.calls[0][1].idempotencyKey);
    await waitFor(() => expect(useJ10RunOverlayStore.getState().activeRunId).toBe(RUN_ID));
  });

  it("B3 — run failed → libellé « Reprendre depuis l'échec » ; run completed → « Rejouer à l'identique »", () => {
    useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
    useJ10RunOverlayStore.getState().applyEvent({
      id: 'evt-1',
      type: 'run:progressed',
      version: 1,
      aggregateType: 'run',
      aggregateId: RUN_ID,
      workspaceId: '507f1f77bcf86cd799439011',
      occurredAt: '2026-12-11T00:00:00.000Z',
      payload: { seq: 1, status: 'failed' },
    });
    const { unmount } = render(<WorkflowToolbar />);
    expect(screen.getByTestId('j10-replay-button')).toHaveTextContent("Reprendre depuis l'échec");
    unmount();

    useJ10RunOverlayStore.getState().resetAll();
    useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
    useJ10RunOverlayStore.getState().applyEvent({
      id: 'evt-2',
      type: 'run:progressed',
      version: 1,
      aggregateType: 'run',
      aggregateId: RUN_ID,
      workspaceId: '507f1f77bcf86cd799439011',
      occurredAt: '2026-12-11T00:00:00.000Z',
      payload: { seq: 1, status: 'completed' },
    });
    render(<WorkflowToolbar />);
    expect(screen.getByTestId('j10-replay-button')).toHaveTextContent("Rejouer à l'identique");
  });

  it('US-J10-23 — le bouton « Trigger J10 » et son dropdown sont RETIRÉS de la carte (page TIM Scheduling)', () => {
    render(<WorkflowToolbar />);
    expect(screen.queryByTestId('j10-triggers-toggle')).toBeNull();
    expect(screen.queryByTestId('j10-triggers-panel')).toBeNull();
    // La barre conserve les contrôles J10 de run.
    expect(screen.getByTestId('j10-atelier-run-controls')).toBeInTheDocument();
  });

  it('la diode de connexion et le nom du workflow restent affichés (non-régression)', () => {
    render(<WorkflowToolbar />);
    expect(screen.getByTestId('workflow-connection-led')).toHaveAttribute('data-connection', 'connected');
    expect(screen.getByTestId('workflow-current-name')).toHaveTextContent('Demo workflow');
  });
});
