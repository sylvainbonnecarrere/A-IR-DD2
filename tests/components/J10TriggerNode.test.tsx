/**
 * Tests US-J10-23 (section 3) — node CRON dédié ROUGE sur la carte :
 * - charte TIM rouge (bordure/fond), handles source + target (sphères) ;
 * - affiche : nom du trigger (repli triggerKey si sans nom), cron lisible +
 *   brute, badge armé/désarmé, prochain lancement ;
 * - header complet (C7) : minimize/restore, éditer (modale), supprimer (confirmation) ;
 * - boutons : armer/désarmer, tester — testids `j10-trigger-node-<action>-<key>`.
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import J10TriggerNode from '../../components/workflow/J10TriggerNode';
import type { NodeProps } from 'reactflow';
import type { ReactFlowAgentNodeData } from '../../services/workflowNodeReactFlowAdapter';
import { useAppShellStore } from '../../stores/useAppShellStore';
import { j10RuntimeService } from '../../services/j10RuntimeService';

// Handle hors contexte React Flow : stubé pour assert la présence source+target.
jest.mock('reactflow', () => ({
  ...jest.requireActual('reactflow'),
  Handle: ({ type, id }: { type: string; id: string }) => <div data-testid={`handle-${type}-${id}`} />,
}));

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    listTriggers: jest.fn(),
    armTrigger: jest.fn(),
    disarmTrigger: jest.fn(),
    testTrigger: jest.fn(),
    updateTrigger: jest.fn(),
    deleteTrigger: jest.fn(),
  },
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => (typeof fallback === 'string' ? fallback : key),
  }),
}));

const mockDeleteNode = jest.fn();
const mockToggleNodeMinimized = jest.fn();
const mockSetFullscreenChatNodeId = jest.fn();
const mockDeleteNodeApi = jest.fn();
const mockAddNotification = jest.fn();
let mockIsMinimized = false;

// US-QA-TIM point 1 : la suppression carte passe par WorkflowNodeService.deleteNode
// (DELETE /v2/nodes/:nodeId) — deleteTrigger ne doit JAMAIS être appelé.
jest.mock('../../services/workflowService', () => ({
  WorkflowNodeService: { deleteNode: (...args: unknown[]) => mockDeleteNodeApi(...args) },
}));

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: () => ({ accessToken: 'test-token' }),
}));

// US-QA-TIM point 6 (b) : toasts actionnables sur erreur arm/test.
jest.mock('../../contexts/NotificationContext', () => ({
  useNotificationsOptional: () => ({ addNotification: mockAddNotification }),
}));

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: Object.assign(
    (selector?: (state: { currentWorkflowId: string | null }) => unknown) =>
      selector ? selector({ currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' }) : { currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' },
    {
      getState: () => ({ deleteNode: mockDeleteNode, currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' }),
    },
  ),
}));

jest.mock('../../stores/useRuntimeStore', () => ({
  useRuntimeStore: (
    selector?: (state: {
      getIsNodeMinimized: (id: string) => boolean;
      toggleNodeMinimized: (id: string) => void;
      setFullscreenChatNodeId: (id: string | null) => void;
    }) => unknown,
  ) =>
    selector
      ? selector({
          getIsNodeMinimized: () => mockIsMinimized,
          toggleNodeMinimized: mockToggleNodeMinimized,
          setFullscreenChatNodeId: mockSetFullscreenChatNodeId,
        })
      : {
          getIsNodeMinimized: () => mockIsMinimized,
          toggleNodeMinimized: mockToggleNodeMinimized,
          setFullscreenChatNodeId: mockSetFullscreenChatNodeId,
        },
}));

const mockedService = j10RuntimeService as unknown as {
  listTriggers: jest.Mock;
  armTrigger: jest.Mock;
  disarmTrigger: jest.Mock;
  testTrigger: jest.Mock;
  updateTrigger: jest.Mock;
  deleteTrigger: jest.Mock;
};

const TRIGGER_KEY = 'cron:11111111-2222-3333-4444-555555555555';
const NODE_ID = 'node-123';

const baseData = {
  robotId: 'Tim',
  label: 'Rapport de nuit',
  agent: null,
  triggerKey: TRIGGER_KEY,
  triggerKind: 'cron' as const,
  name: 'Rapport de nuit',
  enabled: true,
  schedule: '*/15 * * * *',
  timezone: 'UTC',
};

const armedTrigger = {
  triggerId: '64b2f0c1a2b3c4d5e6f70901',
  workflowId: '64b2f0c1a2b3c4d5e6f70800',
  deploymentId: '64b2f0c1a2b3c4d5e6f70902',
  nodeId: '64b2f0c1a2b3c4d5e6f70903',
  triggerKey: TRIGGER_KEY,
  kind: 'cron' as const,
  name: 'Rapport de nuit',
  schedule: '*/15 * * * *',
  timezone: 'UTC',
  missedRuns: 'skip' as const,
  nextRunAt: '2026-12-19T00:15:00.000Z',
  armed: true,
  enabled: true,
  deployed: true,
  status: 'armed' as const,
  consecutiveFailures: 0,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
};

function renderNode(data: Record<string, unknown> = baseData) {
  const props = { data, selected: false, id: NODE_ID } as unknown as NodeProps<ReactFlowAgentNodeData>;
  return render(<J10TriggerNode {...props} />);
}

describe('J10TriggerNode — node CRON rouge (US-J10-23)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMinimized = false;
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [armedTrigger] } });
  });

  it('charte rouge + handles source et target (liens vers d’autres nodes)', () => {
    renderNode();
    const shell = screen.getByTestId(`j10-trigger-node-${TRIGGER_KEY}`);
    expect(shell.className).toContain('border-red-500');
    expect(shell.className).toContain('bg-red-950/30');
    expect(screen.getByTestId('handle-target-trigger-input')).toBeTruthy();
    expect(screen.getByTestId('handle-source-trigger-output')).toBeTruthy();
  });

  it('affiche le nom, le cron lisible + brut, le badge armé et le prochain lancement', async () => {
    renderNode();
    expect(screen.getByText('Rapport de nuit')).toBeTruthy();
    expect(screen.getByText('toutes les 15 minutes')).toBeTruthy();
    expect(screen.getByText('*/15 * * * *', { exact: false })).toBeTruthy();
    // Badge armé (état runtime fetché via listTriggers).
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());
    expect(screen.getByTestId(`j10-trigger-node-next-run-${TRIGGER_KEY}`)).toBeTruthy();
  });

  it('trigger sans nom → nom affiché = triggerKey (non-régression graphes existants)', () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [] } });
    renderNode({ ...baseData, name: undefined, label: 'Trigger CRON' });
    expect(screen.getAllByText(TRIGGER_KEY, { exact: false }).length).toBeGreaterThan(0);
  });

  it('C7 — bouton éditer → ouvre la modale TriggerEditModal (pas de navigation)', async () => {
    renderNode();
    // Attendre que le trigger soit chargé (listTriggers async)
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());
    fireEvent.click(screen.getByTestId(`j10-trigger-node-edit-${TRIGGER_KEY}`));
    // La modale s'ouvre (titre avec fallback 'Modifier le trigger')
    await waitFor(() => expect(screen.getByText('Modifier le trigger')).toBeInTheDocument());
    // Pas de navigation SPA
    expect(useAppShellStore.getState().currentPath).toBe('/bos/dashboard');
  });

  it('C7 — modale : soumission appelle updateTrigger et ferme la modale', async () => {
    mockedService.updateTrigger.mockResolvedValue({ ok: true, data: { trigger: { ...armedTrigger, name: 'Nouveau nom' } } });
    renderNode();
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());
    fireEvent.click(screen.getByTestId(`j10-trigger-node-edit-${TRIGGER_KEY}`));
    await waitFor(() => expect(screen.getByTestId('j10-trigger-edit-name-input')).toBeInTheDocument());
    // Modifier le nom
    fireEvent.change(screen.getByTestId('j10-trigger-edit-name-input'), { target: { value: 'Nouveau nom' } });
    fireEvent.click(screen.getByTestId('j10-trigger-edit-save'));
    await waitFor(() =>
      expect(mockedService.updateTrigger).toHaveBeenCalledWith('64b2f0c1a2b3c4d5e6f70800', TRIGGER_KEY, {
        name: 'Nouveau nom',
        timezone: 'UTC',
      }),
    );
    // La modale se ferme après save
    await waitFor(() => expect(screen.queryByText('Modifier le trigger')).not.toBeInTheDocument());
  });

  it('C7 — bouton minimize → toggleNodeMinimized appelé', async () => {
    renderNode();
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());
    fireEvent.click(screen.getByTestId(`j10-trigger-node-minimize-${TRIGGER_KEY}`));
    expect(mockToggleNodeMinimized).toHaveBeenCalledWith(NODE_ID);
  });

  it('US-QA-TIM point 1 (CRITIQUE) — suppression carte = deleteNode V2 UNIQUEMENT, jamais deleteTrigger (le trigger reste sur les pages TIM)', async () => {
    renderNode();
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());
    fireEvent.click(screen.getByTestId(`j10-trigger-node-delete-${TRIGGER_KEY}`));
    // La modale de confirmation s'ouvre — message « le trigger reste disponible ».
    await waitFor(() => expect(screen.getAllByText('Retirer du workflow').length).toBeGreaterThan(0));
    // Confirmer (le bouton de la modale, pas le titre).
    const buttons = screen.getAllByText('Retirer du workflow');
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(mockDeleteNodeApi).toHaveBeenCalledWith(NODE_ID, { isAuthenticated: true, token: 'test-token' }, '64b2f0c1a2b3c4d5e6f70800'),
    );
    // Invariant critique : deleteTrigger (suppression du prototype TIM) JAMAIS appelé.
    expect(mockedService.deleteTrigger).not.toHaveBeenCalled();
    await waitFor(() => expect(mockDeleteNode).toHaveBeenCalledWith(NODE_ID));
  });

  it('bouton armer/désarmer → route #147 (trigger armé → disarm)', async () => {
    mockedService.disarmTrigger.mockResolvedValue({ ok: true, data: { trigger: { ...armedTrigger, armed: false } } });
    renderNode();
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());

    fireEvent.click(screen.getByTestId(`j10-trigger-node-arm-${TRIGGER_KEY}`));
    await waitFor(() => expect(mockedService.disarmTrigger).toHaveBeenCalledWith('64b2f0c1a2b3c4d5e6f70800', TRIGGER_KEY));
  });

  it('US-QA-TIM point 6 (a) — « Tester » MASQUÉ sur node cron (test = webhook uniquement)', async () => {
    renderNode(); // baseData : triggerKind = 'cron'
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());
    expect(screen.queryByTestId(`j10-trigger-node-test-${TRIGGER_KEY}`)).toBeNull();
    expect(screen.getByTestId(`j10-trigger-node-arm-${TRIGGER_KEY}`)).toBeTruthy();
  });

  it('bouton tester (webhook) → route #147', async () => {
    mockedService.testTrigger.mockResolvedValue({ ok: true, data: { runId: 'run-1', testDeliveryId: 'test:1' } });
    renderNode({ ...baseData, triggerKind: 'webhook', schedule: undefined });
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());

    fireEvent.click(screen.getByTestId(`j10-trigger-node-test-${TRIGGER_KEY}`));
    await waitFor(() => expect(mockedService.testTrigger).toHaveBeenCalledWith('64b2f0c1a2b3c4d5e6f70800', TRIGGER_KEY));
  });

  it('US-QA-TIM point 6 (b) — erreur arm DEPLOYMENT_NOT_ACTIVE → toast actionnable (jamais console nue)', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [{ ...armedTrigger, armed: false }] } });
    mockedService.armTrigger.mockResolvedValue({
      ok: false,
      code: 'DEPLOYMENT_NOT_ACTIVE',
      status: 422,
      message: 'Deployment not active',
    });
    renderNode();
    // Attendre le chargement du trigger (armed=false → libellé « Armer »),
    // sinon le clic partirait sur disarmTrigger (état enabled par défaut).
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-arm-${TRIGGER_KEY}`).textContent).toBe('j10_trigger_arm'));

    fireEvent.click(screen.getByTestId(`j10-trigger-node-arm-${TRIGGER_KEY}`));
    await waitFor(() => expect(mockedService.armTrigger).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockAddNotification).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Publiez/activez') })),
    );
  });

  it('US-QA-TIM point 5 — bouton plein écran → setFullscreenChatNodeId(id)', async () => {
    renderNode();
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-diode-${TRIGGER_KEY}`)).toBeTruthy());
    fireEvent.click(screen.getByTestId(`j10-trigger-node-fullscreen-${TRIGGER_KEY}`));
    expect(mockSetFullscreenChatNodeId).toHaveBeenCalledWith(NODE_ID);
  });
});
