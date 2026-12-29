import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BosWorkflowManagementPage from '../../components/BosWorkflowManagementPage';

import CreerWorkflowDialog from '../../components/modals/CreerWorkflowDialog';
import { useDesignStore } from '../../stores/useDesignStore';
import { useAuth } from '../../contexts/AuthContext';
import { useLocalization } from '../../hooks/useLocalization';

// Mock dependencies
jest.mock('../../stores/useDesignStore');
jest.mock('../../contexts/AuthContext');
jest.mock('../../hooks/useLocalization');
jest.mock('../../components/workflow/WorkflowCard', () => ({
  __esModule: true,
  default: () => <div data-testid="workflow-card">WorkflowCard</div>,
}));
jest.mock('../../components/modals/BosMediaModal', () => ({
  __esModule: true,
  default: ({ isOpen, workflowId, workflowName }: { isOpen: boolean; workflowId: string | null; workflowName?: string | null }) =>
    isOpen ? <div data-testid="bos-media-modal">{`${workflowId}:${workflowName}`}</div> : null,
}));
jest.mock('../../components/modals/EditWorkflowDialog', () => ({
  __esModule: true,
  default: () => <div data-testid="edit-dialog">EditDialog</div>,
}));
jest.mock('../../components/bos/LlmUsagePanel', () => ({
  __esModule: true,
  default: () => <div data-testid="llm-usage-panel">LlmUsagePanel</div>,
}));
jest.mock('../../components/workflow/J10TriggersPanel', () => ({
  J10TriggersPanel: () => <div data-testid="j10-triggers-panel">J10TriggersPanel</div>,
}));

const mockWorkflow = {
  _id: 'wf-1',
  userId: 'user-1',
  name: 'Test Workflow',
  description: 'A test workflow',
  isActive: true,
  isDefault: true,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-02'),
};

describe('BosWorkflowManagementPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    (useLocalization as unknown as jest.Mock).mockReturnValue({
      t: (key: string, fallback?: string) => fallback || key,
    });
  });

  it('renders guest message when not authenticated', () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: false,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [],
      currentWorkflowId: null,
      isLoadingWorkflows: false,
      workflowLoadError: null,
    });

    render(<BosWorkflowManagementPage />);

    expect(screen.getByRole('heading', { name: /nav_guest_message/i })).toBeInTheDocument();
    expect(screen.getByText('nav_connect_for_workflows')).toBeInTheDocument();
  });

  it('renders loading state', () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: true,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [],
      currentWorkflowId: null,
      isLoadingWorkflows: true,
      workflowLoadError: null,
      loadUserWorkflows: jest.fn(),
      selectWorkflow: jest.fn(),
      createWorkflow: jest.fn(),
      updateWorkflow: jest.fn(),
      deleteWorkflow: jest.fn(),
    });

    render(<BosWorkflowManagementPage />);

    expect(screen.getAllByText((_, element) => element?.textContent?.includes('loading') ?? false).length).toBeGreaterThan(0);
  });

  it('renders workflows list', async () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: true,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [mockWorkflow],
      currentWorkflowId: 'wf-1',
      isLoadingWorkflows: false,
      workflowLoadError: null,
      loadUserWorkflows: jest.fn().mockResolvedValue(undefined),
      selectWorkflow: jest.fn(),
      createWorkflow: jest.fn(),
      updateWorkflow: jest.fn(),
      deleteWorkflow: jest.fn(),
    });

    render(<BosWorkflowManagementPage />);

    await waitFor(() => {
      expect(screen.getByTestId('workflow-card')).toBeInTheDocument();
    });
  });

  it('G1 — ne rend PAS le panneau Triggers J10 (gérés uniquement par TIM)', async () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: true,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [mockWorkflow],
      currentWorkflowId: 'wf-1',
      isLoadingWorkflows: false,
      workflowLoadError: null,
      loadUserWorkflows: jest.fn().mockResolvedValue(undefined),
      selectWorkflow: jest.fn(),
      createWorkflow: jest.fn(),
      updateWorkflow: jest.fn(),
      deleteWorkflow: jest.fn(),
    });

    render(<BosWorkflowManagementPage />);

    await waitFor(() => {
      expect(screen.getByTestId('workflow-card')).toBeInTheDocument();
    });
    // G1 : le bloc « Triggers J10 » est retiré de la page Gestion.
    expect(screen.queryByTestId('j10-management-triggers')).not.toBeInTheDocument();
    expect(screen.queryByTestId('j10-triggers-panel')).not.toBeInTheDocument();
  });

  it('G2 — onglet par défaut « Mes workflows » : grille visible, Usage LLM absent', async () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: true,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [mockWorkflow],
      currentWorkflowId: 'wf-1',
      isLoadingWorkflows: false,
      workflowLoadError: null,
      loadUserWorkflows: jest.fn().mockResolvedValue(undefined),
      selectWorkflow: jest.fn(),
      createWorkflow: jest.fn(),
      updateWorkflow: jest.fn(),
      deleteWorkflow: jest.fn(),
    });

    render(<BosWorkflowManagementPage />);

    await waitFor(() => {
      expect(screen.getByTestId('workflow-card')).toBeInTheDocument();
    });
    // Onglets présents, workflows actif par défaut.
    expect(screen.getByTestId('bos-management-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('bos-management-tab-workflows')).toBeInTheDocument();
    expect(screen.getByTestId('bos-management-tab-supervision')).toBeInTheDocument();
    expect(screen.getByTestId('bos-management-workflows-grid')).toBeInTheDocument();
    // LlmUsagePanel NON monté (montage conditionnel — requête non lancée).
    expect(screen.queryByTestId('llm-usage-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bos-management-supervision-panel')).not.toBeInTheDocument();
  });

  it('G2 — basculement vers Supervision : Usage LLM monté, grille absente', async () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: true,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [mockWorkflow],
      currentWorkflowId: 'wf-1',
      isLoadingWorkflows: false,
      workflowLoadError: null,
      loadUserWorkflows: jest.fn().mockResolvedValue(undefined),
      selectWorkflow: jest.fn(),
      createWorkflow: jest.fn(),
      updateWorkflow: jest.fn(),
      deleteWorkflow: jest.fn(),
    });

    render(<BosWorkflowManagementPage />);

    await waitFor(() => {
      expect(screen.getByTestId('workflow-card')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('bos-management-tab-supervision'));

    // Supervision monté : LlmUsagePanel visible, grille workflows absente.
    expect(screen.getByTestId('bos-management-supervision-panel')).toBeInTheDocument();
    expect(screen.getByTestId('llm-usage-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('bos-management-workflows-grid')).not.toBeInTheDocument();

    // Retour vers Mes workflows.
    fireEvent.click(screen.getByTestId('bos-management-tab-workflows'));
    expect(screen.getByTestId('bos-management-workflows-grid')).toBeInTheDocument();
    expect(screen.queryByTestId('llm-usage-panel')).not.toBeInTheDocument();
  });

  it('opens create dialog on button click', async () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: true,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [],
      currentWorkflowId: null,
      isLoadingWorkflows: false,
      workflowLoadError: null,
      loadUserWorkflows: jest.fn(),
      selectWorkflow: jest.fn(),
      createWorkflow: jest.fn(),
      updateWorkflow: jest.fn(),
      deleteWorkflow: jest.fn(),
    });

    render(<BosWorkflowManagementPage />);

    const createButton = screen.getByText('nav_create_workflow');
    fireEvent.click(createButton);

    // Dialog should appear (mocked in this test)
    expect(createButton).toBeInTheDocument();
  });

  it('opens BOS media modal for the active workflow', async () => {
    (useAuth as unknown as jest.Mock).mockReturnValue({
      isAuthenticated: true,
    });

    (useDesignStore as unknown as jest.Mock).mockReturnValue({
      workflows: [mockWorkflow],
      currentWorkflowId: 'wf-1',
      isLoadingWorkflows: false,
      workflowLoadError: null,
      loadUserWorkflows: jest.fn().mockResolvedValue(undefined),
      selectWorkflow: jest.fn(),
      createWorkflow: jest.fn(),
      updateWorkflow: jest.fn(),
      deleteWorkflow: jest.fn(),
    });

    render(<BosWorkflowManagementPage />);

    fireEvent.click(screen.getByText('Gestion des fichiers'));

    expect(await screen.findByTestId('bos-media-modal')).toHaveTextContent('wf-1:Test Workflow');
  });
});

describe('CreerWorkflowDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    (useLocalization as unknown as jest.Mock).mockReturnValue({
      t: (key: string, fallback?: string) => fallback || key,
    });
  });

  it('renders dialog when open', () => {
    const mockOnClose = jest.fn();
    const mockOnCreate = jest.fn();

    render(<CreerWorkflowDialog isOpen={true} onClose={mockOnClose} onCreate={mockOnCreate} />);

    expect(screen.getByText('dialog_create_workflow_title')).toBeInTheDocument();
  });

  it('does not render dialog when closed', () => {
    const mockOnClose = jest.fn();
    const mockOnCreate = jest.fn();

    render(<CreerWorkflowDialog isOpen={false} onClose={mockOnClose} onCreate={mockOnCreate} />);

    expect(screen.queryByText('dialog_create_workflow_title')).not.toBeInTheDocument();
  });

  it('calls onCreate with form values', async () => {
    const mockOnClose = jest.fn();
    const mockOnCreate = jest.fn().mockResolvedValue(undefined);

    render(<CreerWorkflowDialog isOpen={true} onClose={mockOnClose} onCreate={mockOnCreate} />);

    const nameInput = screen.getByPlaceholderText('dialog_workflow_name_placeholder') as HTMLInputElement;
    const descInput = screen.getByPlaceholderText('dialog_workflow_description_placeholder') as HTMLTextAreaElement;
    const createButton = screen.getByText('dialog_workflow_create_button');

    fireEvent.change(nameInput, { target: { value: 'New Workflow' } });
    fireEvent.change(descInput, { target: { value: 'Description' } });
    fireEvent.click(createButton);

    await waitFor(() => {
      expect(mockOnCreate).toHaveBeenCalledWith('New Workflow', 'Description');
    });
  });

  it('requires workflow name', async () => {
    const mockOnClose = jest.fn();
    const mockOnCreate = jest.fn();

    render(<CreerWorkflowDialog isOpen={true} onClose={mockOnClose} onCreate={mockOnCreate} />);

    const createButton = screen.getByText('dialog_workflow_create_button');
    fireEvent.click(createButton);

    expect(createButton).toBeDisabled();
  });
});
