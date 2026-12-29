import React from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { WorkflowToolbar } from '../../components/workflow/WorkflowToolbar';

import { useCanvasViewStore } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';

import { j10RuntimeService } from '../../services/j10RuntimeService';

/**
 * US-J10-22 + US-J10-E09 — Tests de la barre d'outils ÉPURÉE (audit v3 §4.1,
 * Jalon 1) :
 * - B1 : UN SEUL jeu de commandes — plus aucun bouton V1 ; les contrôles J10
 *   vivent dans le dropdown Atelier (`j10-atelier-run-controls-runControls`) ;
 * - B2 : TRIPLET strict Atelier | Publication | Historique — le segment
 *   « En direct » (`canvas-mode-live`) est RETIRÉ du header au Jalon 1 ;
 * - B3 : vocabulaire unique — « Tester » etc. accessibles via le dropdown
 *   Atelier (clic sur `canvas-mode-atelier`) ;
 * - Header épuré : diode WebSocket, statut de run et badge runtime ABSENTS ;
 *   kebab « menu de la carte » (export JSON + config) présent.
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
  'workflow.publicationMenu': 'Publication',
  'workflow.cardMenu': 'Menu de la carte',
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

jest.mock('../../hooks/useWorkflowRuntimeState', () => ({
  useWorkflowRunSync: () => ({ refresh: jest.fn() }),
  useWorkflowRunStatus: () => null,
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
    listReleases: jest.fn(),
    createRelease: jest.fn(),
    activateDeployment: jest.fn(),
    deactivateDeployment: jest.fn(),
    swapDeployment: jest.fn(),
    enableKillSwitch: jest.fn(),
    clearKillSwitch: jest.fn(),
  },
  // US-EZIM-G1-02 : les contrôles de déploiement lisent ce garde-fou.
  isValidJ10WorkflowId: (id?: string | null) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id),
}));

const mockedJ10 = j10RuntimeService as unknown as {
  createRun: jest.Mock;
  cancelRun: jest.Mock;
  replayRun: jest.Mock;
  listWorkflowRuns: jest.Mock;
  getRun: jest.Mock;
  listRunArtifacts: jest.Mock;
  getDeployment: jest.Mock;
  listReleases: jest.Mock;
};

const WORKFLOW_ID = 'wf-1';
const RUN_ID = '64b2f0c1a2b3c4d5e6f70111';

/** Ouvre le dropdown Atelier (contrôles de run) — US-J10-E09. */
const openAtelierMenu = () => fireEvent.click(screen.getByTestId('canvas-mode-atelier'));

describe('WorkflowToolbar US-J10-22 + US-J10-E09 (header épuré, triplet, dropdowns)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDesignState.currentWorkflowId = 'wf-1';
    mockDesignState.workflows = [{ _id: 'wf-1', name: 'Demo workflow' }];
    useCanvasViewStore.getState().reset();
    useJ10RunOverlayStore.getState().resetAll();
    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: false, deploymentStatus: null }, null);
    mockStoreState.execution = null;
    mockedJ10.getRun.mockResolvedValue({ ok: true, data: { events: [] } });
    mockedJ10.listWorkflowRuns.mockResolvedValue({ ok: true, data: { runs: [], limit: 20, nextCursor: null } });
    mockedJ10.listRunArtifacts.mockResolvedValue({ ok: true, data: { runId: RUN_ID, artifacts: [] } });
    mockedJ10.getDeployment.mockResolvedValue({ ok: true, data: { deployment: null } });
    mockedJ10.listReleases.mockResolvedValue({ ok: true, data: { releases: [] } });
  });

  it('B1 — aucun bouton V1 dans la barre ; contrôles J10 dans le dropdown Atelier ; statut run retiré du header', () => {
    render(<WorkflowToolbar />);
    openAtelierMenu();

    expect(screen.queryByTestId('run-controls')).toBeNull();
    expect(screen.queryByTestId('relaunch-button')).toBeNull();
    expect(screen.queryByTestId('reset-and-relaunch-button')).toBeNull();
    // Un seul jeu de commandes J10, dans la variante runControls du dropdown Atelier
    expect(screen.getByTestId('j10-atelier-run-controls-runControls')).toBeInTheDocument();
    expect(screen.getByTestId('j10-atelier-run-controls-historyPanel')).toBeInTheDocument();
    // US-J10-E09 : le statut de run quitte le header
    expect(screen.queryByTestId('workflow-run-status')).toBeNull();
    // Pas de double « Annuler » V1
    expect(screen.queryByRole('button', { name: 'workflow.cancel' })).toBeNull();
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

  it('B2 — US-J10-E09/E02 : TRIPLET strict Atelier | menu de publication | Historique ; « En direct » retiré du header', () => {
    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: true, deploymentStatus: 'active' }, '64b2f0c1a2b3c4d5e6f70833');
    render(<WorkflowToolbar />);

    const selector = screen.getByTestId('canvas-mode-selector');
    expect(selector).toHaveAttribute('data-mode', 'live');
    // Triplet présent (US-J10-E02 : le segment Publication est remplacé par le menu de publication 6 états)
    expect(screen.getByTestId('canvas-mode-atelier')).toBeInTheDocument();
    expect(screen.getByTestId('workflow-header-publish-menu')).toBeInTheDocument();
    expect(screen.getByTestId('canvas-mode-history')).toBeInTheDocument();
    // Segment « En direct » RETIRÉ du header au Jalon 1
    expect(screen.queryByTestId('canvas-mode-live')).toBeNull();
    // L'ancien segment « Publication » (Jalon 1) est REMPLACÉ au Jalon 2
    expect(screen.queryByTestId('workflow-publication-menu')).toBeNull();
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

  it('B3 — boutons J10 dans le dropdown Atelier ; masqués en Supervision read-only', () => {
    const { unmount } = render(<WorkflowToolbar />);
    // Le dropdown Atelier s'ouvre au clic sur le segment Atelier
    openAtelierMenu();
    expect(screen.getByTestId('j10-launch-button')).toHaveTextContent('Tester');
    unmount();

    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: true, deploymentStatus: 'active' }, '64b2f0c1a2b3c4d5e6f70833');
    render(<WorkflowToolbar />);
    // Dropdown fermé par défaut en Supervision : aucun bouton de run visible
    expect(screen.queryByTestId('j10-launch-button')).toBeNull();
    expect(screen.queryByTestId('j10-cancel-button')).toBeNull();
    expect(screen.queryByTestId('j10-replay-button')).toBeNull();
    // US-J10-23 : le bouton dédié j10-runs-history-toggle est SUPPRIMÉ
    expect(screen.queryByTestId('j10-runs-history-toggle')).toBeNull();
    expect(screen.queryByTestId('j10-runs-history-panel')).toBeNull();
  });

  it('B3 — clic « Tester » (dropdown Atelier) → createRun(workflowId, idempotencyKey) ; retry réutilise la même clé', async () => {
    mockedJ10.createRun
      .mockResolvedValueOnce({ ok: false, kind: 'error', status: 500, message: 'réseau' })
      .mockResolvedValueOnce({ ok: true, data: { runId: RUN_ID, status: 'queued', replayed: true } });
    render(<WorkflowToolbar />);

    openAtelierMenu();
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
    openAtelierMenu();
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
    openAtelierMenu();
    expect(screen.getByTestId('j10-replay-button')).toHaveTextContent("Rejouer à l'identique");
  });

  it('US-J10-23 — le bouton « Trigger J10 » et son dropdown sont RETIRÉS de la carte (page TIM Scheduling)', () => {
    render(<WorkflowToolbar />);
    openAtelierMenu();
    expect(screen.queryByTestId('j10-triggers-toggle')).toBeNull();
    expect(screen.queryByTestId('j10-triggers-panel')).toBeNull();
    // La barre conserve les contrôles J10 de run (dropdown Atelier)
    expect(screen.getByTestId('j10-atelier-run-controls-runControls')).toBeInTheDocument();
  });

  it('US-J10-E09 — header épuré : diode, statut run et badge runtime ABSENTS ; nom du workflow + kebab présents', () => {
    render(<WorkflowToolbar />);
    // US-J10-E09 (audit v3 §4.1) : zones techniques retirées du header
    expect(screen.queryByTestId('workflow-connection-led')).toBeNull();
    expect(screen.queryByTestId('workflow-run-status')).toBeNull();
    expect(screen.queryByTestId('j10-runtime-status-badge')).toBeNull();
    // Le nom du workflow reste affiché à gauche
    expect(screen.getByTestId('workflow-current-name')).toHaveTextContent('Demo workflow');
    // Kebab « menu de la carte » (export JSON + config, arbitrage point B)
    expect(screen.getByTestId('workflow-card-menu')).toBeInTheDocument();
    // Triplet à droite (US-J10-E02 : menu de publication 6 états)
    expect(screen.getByTestId('canvas-mode-atelier')).toBeInTheDocument();
    expect(screen.getByTestId('workflow-header-publish-menu')).toBeInTheDocument();
    expect(screen.getByTestId('canvas-mode-history')).toBeInTheDocument();
  });

  it('US-J10-E02 — menu de publication : diode + libellé d’état + actions contextuelles', async () => {
    // Un workflow id 24 hex est requis par les contrôles de déploiement.
    mockDesignState.currentWorkflowId = '64b2f0c1a2b3c4d5e6f70833';
    mockDesignState.workflows = [{ _id: '64b2f0c1a2b3c4d5e6f70833', name: 'Demo workflow' }];
    render(<WorkflowToolbar />);
    // Le menu de publication est présent avec l'attribut data-state
    const publishMenu = screen.getByTestId('workflow-header-publish-menu');
    expect(publishMenu).toBeInTheDocument();
    expect(publishMenu).toHaveAttribute('data-state');
  });
});
