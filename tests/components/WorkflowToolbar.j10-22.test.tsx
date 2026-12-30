import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import { WorkflowToolbar } from '../../components/workflow/WorkflowToolbar';

// Mock useLocalization : retourne la clé ou le fallback.
jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

// Mock des stores avec des valeurs par défaut simples.
jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: jest.fn((selector) => {
    const state = {
      currentWorkflowId: 'wf-1',
      workflows: [{ _id: 'wf-1', name: 'Demo workflow' }],
      nodes: [],
      edges: [],
      getState: () => ({
        currentWorkflowId: 'wf-1',
        workflows: [{ _id: 'wf-1', name: 'Demo workflow' }],
        nodes: [],
        edges: [],
      }),
    };
    return typeof selector === 'function' ? selector(state) : state;
  }),
}));

jest.mock('../../stores/useWorkflowStore', () => ({
  useWorkflowStore: jest.fn(() => ({
    toggleConfigPanel: jest.fn(),
    isConfigPanelOpen: false,
  })),
}));

jest.mock('../../stores/useCanvasViewStore', () => ({
  useCanvasViewStore: jest.fn((selector) => {
    const state = {
      viewMode: 'atelier',
      historyRequested: false,
      activeReleaseId: null,
      setViewMode: jest.fn(),
      setHistoryRequested: jest.fn(),
      openForWorkflow: jest.fn(),
      reset: jest.fn(),
      getState: () => ({
        viewMode: 'atelier',
        historyRequested: false,
        activeReleaseId: null,
        setViewMode: jest.fn(),
        setHistoryRequested: jest.fn(),
        openForWorkflow: jest.fn(),
        reset: jest.fn(),
      }),
    };
    return typeof selector === 'function' ? selector(state) : state;
  }),
  isCanvasReadOnly: jest.fn(() => false),
}));

jest.mock('../../stores/useJ10RunOverlayStore', () => ({
  useJ10RunOverlayStore: jest.fn((selector) => {
    const state = {
      activeRunId: null,
      getState: () => ({ activeRunId: null }),
    };
    return typeof selector === 'function' ? selector(state) : state;
  }),
}));

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    getDeployment: jest.fn().mockResolvedValue({ ok: true, data: { deployment: null } }),
    listReleases: jest.fn().mockResolvedValue({ ok: true, data: { releases: [] } }),
    listWorkflowRuns: jest.fn().mockResolvedValue({ ok: true, data: { runs: [], limit: 20, nextCursor: null } }),
    getRun: jest.fn().mockResolvedValue({ ok: true, data: { events: [] } }),
    createRun: jest.fn(),
    listRunArtifacts: jest.fn().mockResolvedValue({ ok: true, data: { runId: 'r1', artifacts: [] } }),
  },
  isValidJ10WorkflowId: jest.fn(() => true),
}));

jest.mock('../../hooks/useWorkflowRuntimeState', () => ({
  useWorkflowRunSync: jest.fn(),
}));

jest.mock('../../services/workflowIdResolver', () => ({
  resolveActiveWorkflowId: jest.fn(({ designWorkflowId }) => designWorkflowId),
}));

jest.mock('../../components/workflow/J10AtelierRunControls', () => ({
  J10AtelierRunControls: ({ variant }: { variant: string }) => (
    <div data-testid={`j10-atelier-run-controls-${variant}`}>
      {variant !== 'historyPanel' && <button data-testid="j10-launch-button">Tester</button>}
    </div>
  ),
}));

jest.mock('../../components/workflow/J10PublishMenu', () => ({
  J10PublishMenu: () => <div data-testid="workflow-header-publish-menu" data-state="workshop" />,
}));

describe('WorkflowToolbar US-J10-22 + UX corrections C1-C5', () => {
  it('C1 — ordre visuel : actions à gauche, triplet à droite (flex-nowrap)', () => {
    render(<WorkflowToolbar />);
    const toolbar = screen.getByTestId('workflow-toolbar');
    const mainContainer = toolbar.querySelector('.flex-nowrap');
    expect(mainContainer).toBeInTheDocument();
  });

  it('B2 — sélecteur de mode : Atelier par défaut (data-mode=atelier)', () => {
    render(<WorkflowToolbar />);
    const selector = screen.getByTestId('canvas-mode-selector');
    expect(selector).toHaveAttribute('data-mode', 'atelier');
    const atelier = screen.getByTestId('canvas-mode-atelier');
    expect(atelier).toHaveAttribute('data-active', 'true');
    // Le mock t() retourne la clé quand pas de fallback
    expect(atelier).toHaveTextContent('workflow.viewMode.atelier');
  });

  it('C2 — triplet Atelier | Publication | Historique', () => {
    render(<WorkflowToolbar />);
    expect(screen.getByTestId('canvas-mode-atelier')).toBeInTheDocument();
    expect(screen.getByTestId('workflow-header-publish-menu')).toBeInTheDocument();
    expect(screen.getByTestId('canvas-mode-history')).toBeInTheDocument();
    expect(screen.queryByTestId('canvas-mode-live')).toBeNull();
  });

  it('C3 — Atelier SANS sous-menu (pas de canvas-atelier-menu)', () => {
    render(<WorkflowToolbar />);
    expect(screen.queryByTestId('canvas-atelier-menu')).toBeNull();
    fireEvent.click(screen.getByTestId('canvas-mode-atelier'));
    expect(screen.queryByTestId('canvas-atelier-menu')).toBeNull();
  });

  it('C3 — diode Atelier avec data-diode', () => {
    render(<WorkflowToolbar />);
    const atelierBtn = screen.getByTestId('canvas-mode-atelier');
    expect(atelierBtn).toHaveAttribute('data-diode', 'green');
  });

  it('C5 — Historique est un dropdown avec bouton Snapshot', () => {
    render(<WorkflowToolbar />);
    const historyBtn = screen.getByTestId('canvas-mode-history');
    fireEvent.click(historyBtn);
    expect(screen.getByTestId('canvas-history-dropdown')).toBeInTheDocument();
    expect(screen.getByTestId('j10-snapshot-button')).toBeInTheDocument();
    expect(screen.getByTestId('j10-history-open-panel')).toBeInTheDocument();
  });

  it('US-J10-E09 — header épuré : zones techniques ABSENTES', () => {
    render(<WorkflowToolbar />);
    expect(screen.queryByTestId('workflow-connection-led')).toBeNull();
    expect(screen.queryByTestId('workflow-run-status')).toBeNull();
    expect(screen.queryByTestId('j10-runtime-status-badge')).toBeNull();
    // QA 2026-12-30 : le bloc « Workflow Actuel : XXX » est SUPPRIMÉ du sous-header
    // (info déjà dans le bandeau global sous le logo) ; triplet à gauche, kebab à droite.
    expect(screen.queryByTestId('workflow-current-name')).toBeNull();
    expect(screen.getByTestId('workflow-card-menu')).toBeInTheDocument();
  });

  it('US-J10-E12 (P10) — panneau Historique RETIRÉ du toolbar (colonne latérale flex dans RobotPageRouter)', () => {
    render(<WorkflowToolbar />);
    // E12 : le panneau Historique n'est PLUS monté dans le toolbar — il est en
    // colonne latérale flex à droite du canevas (RobotPageRouter), dans le flux.
    expect(screen.queryByTestId('j10-atelier-run-controls-historyPanel')).not.toBeInTheDocument();
  });

  it('REPRISE — header = triplet uniquement : contrôles de run RETIRÉS du header', () => {
    render(<WorkflowToolbar />);
    // Le variant runControls (j10-launch-button) n'est plus monté dans le header.
    expect(screen.queryByTestId('j10-atelier-run-controls-runControls')).not.toBeInTheDocument();
    expect(screen.queryByTestId('j10-launch-button')).not.toBeInTheDocument();
    // Le triplet est toujours présent.
    expect(screen.getByTestId('canvas-mode-selector')).toBeInTheDocument();
  });
});
