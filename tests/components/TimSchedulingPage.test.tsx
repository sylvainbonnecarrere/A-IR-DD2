/**
 * Tests US-J10-23 — page TIM « Scheduling » (charte rouge) :
 * - liste vide + CTA « Créer un scheduler » ;
 * - blocs schedulers (`j10-scheduler-block-<triggerKey>`) : nom, cron lisible +
 *   brute, badge déployé, nombre de runs, activité ;
 * - formulaire (`j10-scheduler-form`) : nom obligatoire (zod 120), presets CRON
 *   → expression générée + lisible, timezone affichée ;
 * - modifier (formulaire pré-rempli → updateTrigger), supprimer (confirmation →
 *   deleteTrigger), armer/désarmer, tester ;
 * - `?edit=<triggerKey>` (navigation SPA) ouvre le formulaire pré-rempli.
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { TimSchedulingPage } from '../../components/TimSchedulingPage';
import { useAppShellStore } from '../../stores/useAppShellStore';
import { useDesignStore } from '../../stores/useDesignStore';
import { j10RuntimeService } from '../../services/j10RuntimeService';

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const TRIGGER_KEY = 'cron:11111111-2222-3333-4444-555555555555';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    listTriggers: jest.fn(),
    createTrigger: jest.fn(),
    updateTrigger: jest.fn(),
    deleteTrigger: jest.fn(),
    armTrigger: jest.fn(),
    disarmTrigger: jest.fn(),
    testTrigger: jest.fn(),
    // US-QA-TIM point 3 : état de deployment (lifecycleState du header de page).
    getDeployment: jest.fn(),
  },
  isValidJ10WorkflowId: (id?: string | null) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id),
}));

jest.mock('../../hooks/useLocalization', () => {
  // `t` STABLE entre les renders (comme le service de localisation réel) — une
  // fonction recréée à chaque render fait boucler les useCallback/useEffect.
  const t = (key: string, fallback?: string | Record<string, string | number>) => {
    if (typeof fallback === 'string') return fallback;
    if (fallback && typeof fallback === 'object' && 'count' in fallback) return `${fallback.count} scheduler(s)`;
    return key;
  };
  return { useLocalization: () => ({ t }) };
});

jest.mock('../../stores/useDesignStore', () => {
  // État mutable unique (partagé par les selectors et getState) pour permetre
  // les tests d'hydratation/synchronisation du store (US-J10-24) et le
  // sélecteur multi-workflow (US-J10-25).
  const state: {
    currentWorkflowId: string | null;
    nodes: Array<Record<string, unknown>>;
    setNodes: jest.Mock;
    workflows: Array<{ _id?: string; name?: string }>;
  } = {
    currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800',
    nodes: [],
    setNodes: jest.fn(),
    workflows: [],
  };
  return {
    useDesignStore: Object.assign((selector?: (s: typeof state) => unknown) => (selector ? selector(state) : state), {
      getState: () => state,
    }),
  };
});

const mockGetNodesByWorkflow = jest.fn();
const mockCreateNode = jest.fn();
const mockUpdateNode = jest.fn();

jest.mock('../../services/workflowService', () => ({
  WorkflowNodeService: {
    getNodesByWorkflow: (...args: unknown[]) => mockGetNodesByWorkflow(...args),
    createNode: (...args: unknown[]) => mockCreateNode(...args),
    // US-QA-TIM point 2 : nom d'instance appliqué au nœud lié (PUT /v2/nodes).
    updateNode: (...args: unknown[]) => mockUpdateNode(...args),
  },
}));

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: () => ({ accessToken: 'test-token' }),
}));

const designStoreMockState = () =>
  (
    useDesignStore as unknown as {
      getState: () => {
        nodes: Array<Record<string, unknown>>;
        setNodes: jest.Mock;
        workflows: Array<{ _id?: string; name?: string }>;
      };
    }
  ).getState();

const mockedService = j10RuntimeService as unknown as {
  listTriggers: jest.Mock;
  createTrigger: jest.Mock;
  updateTrigger: jest.Mock;
  deleteTrigger: jest.Mock;
  armTrigger: jest.Mock;
  disarmTrigger: jest.Mock;
  testTrigger: jest.Mock;
  getDeployment: jest.Mock;
};

const cronTrigger = {
  triggerId: '64b2f0c1a2b3c4d5e6f70901',
  workflowId: WORKFLOW_ID,
  deploymentId: '64b2f0c1a2b3c4d5e6f70902',
  nodeId: '64b2f0c1a2b3c4d5e6f70903',
  triggerKey: TRIGGER_KEY,
  kind: 'cron' as const,
  name: 'Rapport de nuit',
  schedule: '*/15 * * * *',
  timezone: 'UTC',
  missedRuns: 'skip' as const,
  nextRunAt: '2026-12-19T00:15:00.000Z',
  lastRunAt: '2026-12-18T23:45:00.000Z',
  consecutiveFailures: 0,
  armed: true,
  enabled: true,
  deployed: true,
  status: 'armed' as const,
  runCount: 42,
  activeReleaseId: '64b2f0c1a2b3c4d5e6f70904',
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
};

describe('TimSchedulingPage (US-J10-23)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAppShellStore.getState().setCurrentPath('/tim/scheduling');
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [] } });
    designStoreMockState().workflows = [];
    // H4 : addToWorkflow désarme le trigger si armé — mock par défaut ok.
    mockedService.disarmTrigger.mockResolvedValue({ ok: true, data: { trigger: { ...cronTrigger, armed: false } } });
    // US-QA-TIM point 3 : graphe V2 vide + pas de deployment par défaut.
    mockGetNodesByWorkflow.mockResolvedValue([]);
    mockedService.getDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: null, acceptsNewTriggers: false, audit: [] },
    });
    mockUpdateNode.mockImplementation((id: string, updates: { data?: Record<string, unknown> }) =>
      Promise.resolve({ id, type: 'trigger', position: { x: 240, y: 80 }, data: updates.data }),
    );
  });

  it('liste vide : état explicite + CTA « Créer un scheduler »', async () => {
    render(<TimSchedulingPage />);
    expect(await screen.findByTestId('j10-scheduler-empty')).toBeTruthy();
    expect(screen.getAllByTestId('j10-scheduler-create').length).toBeGreaterThan(0);
  });

  it('bloc scheduler : nom, cron lisible + brute, badges carte (US-QA-TIM point 3), nombre de runs, activité', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [cronTrigger] } });
    // 2 instances du même triggerKey sur la carte du workflow.
    mockGetNodesByWorkflow.mockResolvedValue([
      { id: 'n1', data: { triggerKey: TRIGGER_KEY } },
      { id: 'n2', data: { triggerKey: TRIGGER_KEY } },
    ]);
    render(<TimSchedulingPage />);

    const block = await screen.findByTestId(`j10-scheduler-block-${TRIGGER_KEY}`);
    expect(block.textContent).toContain('Rapport de nuit');
    expect(block.textContent).toContain('toutes les 15 minutes');
    expect(block.textContent).toContain('*/15 * * * *');
    expect(block.textContent).toContain('42');
    // US-QA-TIM point 3 : « Déployé sur la carte : 2 » + « Armés : 2 »
    // (trigger.armed = true → toutes les instances suivent l’état armé).
    await waitFor(() => expect(screen.getByTestId(`j10-scheduler-deployed-on-canvas-${TRIGGER_KEY}`).textContent).toContain('2'));
    expect(screen.getByTestId(`j10-scheduler-armed-count-${TRIGGER_KEY}`).textContent).toContain('2');
    expect(screen.getByTestId(`j10-scheduler-status-${TRIGGER_KEY}`)).toBeTruthy();
    expect(screen.getByTestId(`j10-scheduler-next-run-${TRIGGER_KEY}`)).toBeTruthy();
    expect(screen.getByTestId(`j10-scheduler-last-run-${TRIGGER_KEY}`)).toBeTruthy();
  });

  it('US-QA-TIM point 3 — header de page : statut du workflow (lifecycleState résolu serveur)', async () => {
    mockedService.getDeployment.mockResolvedValue({
      ok: true,
      data: { deployment: { lifecycleState: 'published' }, acceptsNewTriggers: true, audit: [] },
    });
    render(<TimSchedulingPage />);
    const status = await screen.findByTestId('j10-scheduling-workflow-status');
    expect(status.textContent).toContain('Publié');
  });

  it('US-QA-TIM point 3 — badges carte : trigger désarmé → Armés : 0', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [{ ...cronTrigger, armed: false }] } });
    mockGetNodesByWorkflow.mockResolvedValue([{ id: 'n1', data: { triggerKey: TRIGGER_KEY } }]);
    render(<TimSchedulingPage />);
    await waitFor(() => expect(screen.getByTestId(`j10-scheduler-deployed-on-canvas-${TRIGGER_KEY}`).textContent).toContain('1'));
    expect(screen.getByTestId(`j10-scheduler-armed-count-${TRIGGER_KEY}`).textContent).toContain('0');
  });

  it('formulaire création : nom obligatoire + preset minutes → expression générée + lisible', async () => {
    mockedService.createTrigger.mockResolvedValue({ ok: true, data: { trigger: cronTrigger } });
    render(<TimSchedulingPage />);
    await screen.findByTestId('j10-scheduler-empty');

    fireEvent.click(screen.getAllByTestId('j10-scheduler-create')[0]);
    const form = await screen.findByTestId('j10-scheduler-form');
    expect(form).toBeTruthy();

    // Nom vide → erreur, pas de création.
    fireEvent.submit(screen.getByTestId('j10-scheduler-form'));
    await waitFor(() => expect(screen.getByTestId('j10-scheduler-form-error')).toBeTruthy());
    expect(mockedService.createTrigger).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('j10-scheduler-name'), { target: { value: 'Rapport de nuit' } });
    fireEvent.change(screen.getByTestId('j10-scheduler-preset'), { target: { value: 'minutes' } });
    fireEvent.change(screen.getByTestId('j10-scheduler-preset-value'), { target: { value: '15' } });

    // Aperçu : expression générée + libellé lisible + timezone.
    const preview = screen.getByTestId('j10-scheduler-cron-preview');
    expect(preview.textContent).toContain('toutes les 15 minutes');
    expect(preview.textContent).toContain('*/15 * * * *');

    fireEvent.submit(screen.getByTestId('j10-scheduler-form'));
    await waitFor(() =>
      expect(mockedService.createTrigger).toHaveBeenCalledWith(WORKFLOW_ID, {
        kind: 'cron',
        name: 'Rapport de nuit',
        cronExpression: '*/15 * * * *',
        timezone: expect.any(String),
        missedRuns: 'skip',
      }),
    );
  });

  it('preset secondes non multiple de 60 → erreur inline, pas de création', async () => {
    render(<TimSchedulingPage />);
    await screen.findByTestId('j10-scheduler-empty');

    fireEvent.click(screen.getAllByTestId('j10-scheduler-create')[0]);
    await screen.findByTestId('j10-scheduler-form');
    fireEvent.change(screen.getByTestId('j10-scheduler-name'), { target: { value: 'Test' } });
    fireEvent.change(screen.getByTestId('j10-scheduler-preset'), { target: { value: 'secondes' } });
    fireEvent.change(screen.getByTestId('j10-scheduler-preset-value'), { target: { value: '30' } });

    expect(screen.getByTestId('j10-scheduler-cron-preview').textContent).toContain('seconde');
    fireEvent.submit(screen.getByTestId('j10-scheduler-form'));
    await waitFor(() => expect(screen.getByTestId('j10-scheduler-form-error')).toBeTruthy());
    expect(mockedService.createTrigger).not.toHaveBeenCalled();
  });

  it('modifier : formulaire pré-rempli → updateTrigger', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [cronTrigger] } });
    mockedService.updateTrigger.mockResolvedValue({ ok: true, data: { trigger: { ...cronTrigger, name: 'Nouveau nom' } } });
    render(<TimSchedulingPage />);
    await screen.findByTestId(`j10-scheduler-block-${TRIGGER_KEY}`);

    fireEvent.click(screen.getByTestId(`j10-scheduler-edit-${TRIGGER_KEY}`));
    const form = await screen.findByTestId('j10-scheduler-form');
    expect(form).toBeTruthy();
    expect((screen.getByTestId('j10-scheduler-name') as HTMLInputElement).value).toBe('Rapport de nuit');

    fireEvent.change(screen.getByTestId('j10-scheduler-name'), { target: { value: 'Nouveau nom' } });
    fireEvent.submit(screen.getByTestId('j10-scheduler-form'));

    await waitFor(() =>
      expect(mockedService.updateTrigger).toHaveBeenCalledWith(WORKFLOW_ID, TRIGGER_KEY, expect.objectContaining({ name: 'Nouveau nom' })),
    );
  });

  it('supprimer : confirmation → deleteTrigger → bloc retiré', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [cronTrigger] } });
    mockedService.deleteTrigger.mockResolvedValue({ ok: true, data: { triggerKey: TRIGGER_KEY, deleted: true } });
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    render(<TimSchedulingPage />);
    await screen.findByTestId(`j10-scheduler-block-${TRIGGER_KEY}`);

    fireEvent.click(screen.getByTestId(`j10-scheduler-delete-${TRIGGER_KEY}`));

    await waitFor(() => expect(mockedService.deleteTrigger).toHaveBeenCalledWith(WORKFLOW_ID, TRIGGER_KEY));
    await waitFor(() => expect(screen.queryByTestId(`j10-scheduler-block-${TRIGGER_KEY}`)).toBeNull());
    jest.restoreAllMocks();
  });

  it('H2 — les blocs schedule N’ONT PAS les boutons Armer/Tester (actions = node carte uniquement)', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [cronTrigger] } });
    render(<TimSchedulingPage />);
    await screen.findByTestId(`j10-scheduler-block-${TRIGGER_KEY}`);

    // Les boutons arm/test sont RETIRÉS de la page (H2).
    expect(screen.queryByTestId(`j10-scheduler-arm-${TRIGGER_KEY}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`j10-scheduler-test-${TRIGGER_KEY}`)).not.toBeInTheDocument();
    // Modifier est une icône dans le header du bloc.
    expect(screen.getByTestId(`j10-scheduler-edit-${TRIGGER_KEY}`)).toBeInTheDocument();
    expect(screen.getByTestId(`j10-scheduler-delete-${TRIGGER_KEY}`)).toBeInTheDocument();
  });

  it('US-J10-24 — « ajouter au workflow » synchronise le nœud LIÉ du graphe V2 (jamais de doublon)', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [cronTrigger] } });
    designStoreMockState().nodes = [];
    // Le nœud V2 lié au trigger (auto-créé à sa création #147, id = nodeId).
    mockGetNodesByWorkflow.mockResolvedValue([
      {
        id: cronTrigger.nodeId,
        type: 'trigger',
        position: { x: 240, y: 80 },
        data: { robotId: 'TI_005', label: 'Rapport de nuit', triggerKey: TRIGGER_KEY },
      },
    ]);
    render(<TimSchedulingPage />);
    await screen.findByTestId(`j10-scheduler-block-${TRIGGER_KEY}`);

    fireEvent.click(screen.getByTestId(`j10-scheduler-add-${TRIGGER_KEY}`));
    // US-QA-TIM point 2 : la modale de nom d'instance s'ouvre (défaut = nom du
    // trigger), puis confirmation.
    const input = (await screen.findByTestId('j10-instance-name-input')) as HTMLInputElement;
    expect(input.value).toBe('Rapport de nuit');
    fireEvent.click(screen.getByTestId('j10-instance-name-confirm'));
    await waitFor(() => expect(designStoreMockState().setNodes).toHaveBeenCalled());

    // Le nœud LIÉ est synchronisé depuis le graphe V2 — AUCUNE création (pas de doublon).
    expect(mockCreateNode).not.toHaveBeenCalled();
    // US-QA-TIM point 2 : le nom d'instance est appliqué au nœud lié via updateNode.
    expect(mockUpdateNode).toHaveBeenCalledWith(
      cronTrigger.nodeId,
      expect.objectContaining({ data: expect.objectContaining({ name: 'Rapport de nuit' }) }),
      expect.objectContaining({ isAuthenticated: true }),
      WORKFLOW_ID,
    );
    const setNodesArg = designStoreMockState().setNodes.mock.calls[0][0] as Array<{ id: string }>;
    expect(setNodesArg).toHaveLength(1);
    expect(setNodesArg[0].id).toBe(cronTrigger.nodeId);
  });

  it('US-J10-E03 — pas de sélecteur multi-workflow : la page scope les appels API sur le workflow courant du store', async () => {
    designStoreMockState().workflows = [
      { _id: WORKFLOW_ID, name: 'Workflow courant' },
      { _id: '64b2f0c1a2b3c4d5e6f70811', name: 'Autre workflow' },
    ];
    render(<TimSchedulingPage />);
    // US-J10-E03 (audit v3 §2.1) : le sélecteur multi-workflows est RETIRÉ
    expect(screen.queryByTestId('j10-scheduling-workflow-select')).toBeNull();
    // Le scoping reste sur le workflow courant du design store
    await waitFor(() => expect(mockedService.listTriggers).toHaveBeenCalledWith(WORKFLOW_ID));
  });

  it('US-J10-E03 / P1/P1b — contraintes CRON visibles AVANT soumission (secondes multiple de 60, fixe répétée chaque année)', async () => {
    render(<TimSchedulingPage />);
    fireEvent.click(screen.getByTestId('j10-scheduler-create'));
    const form = await screen.findByTestId('j10-scheduler-form');
    expect(form).toBeTruthy();

    // P1 : preset « secondes » — hint « multiple de 60 — précision à la minute »
    fireEvent.change(screen.getByTestId('j10-scheduler-preset'), { target: { value: 'secondes' } });
    const secondsHint = await screen.findByTestId('j10-scheduler-seconds-hint');
    expect(secondsHint).toHaveTextContent('multiple de 60');

    // P1b (option A) : preset « fixe » — hint « répétée chaque année »
    fireEvent.change(screen.getByTestId('j10-scheduler-preset'), { target: { value: 'fixe' } });
    const fixedHint = await screen.findByTestId('j10-scheduler-fixed-hint');
    expect(fixedHint).toHaveTextContent('répétée chaque année');
  });

  it('?edit=<triggerKey> (navigation SPA) ouvre le formulaire pré-rempli', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [cronTrigger] } });
    useAppShellStore.getState().setCurrentPath(`/tim/scheduling?edit=${encodeURIComponent(TRIGGER_KEY)}`);
    render(<TimSchedulingPage />);

    const form = await screen.findByTestId('j10-scheduler-form');
    expect(form).toBeTruthy();
    expect((screen.getByTestId('j10-scheduler-name') as HTMLInputElement).value).toBe('Rapport de nuit');
    // Param consommé : le path redevient /tim/scheduling.
    await waitFor(() => expect(useAppShellStore.getState().currentPath).toBe('/tim/scheduling'));
  });
});
