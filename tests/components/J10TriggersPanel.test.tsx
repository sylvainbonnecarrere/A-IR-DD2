/**
 * Tests UX H3 — J10TriggersPanel (panneau Webhooks, page /tim/triggers) :
 * - webhooks ONLY (les triggers CRON sont filtrés — gérés par Scheduling) ;
 * - création/modification/suppression de webhooks via modale (SANS CRON) ;
 * - URL publique en lecture seule + copie/test (jamais de secret) ;
 * - diode armé/désarmé + libellés UX (pas de jargon enabled/deployed) ;
 * - bouton « Ajouter au workflow » (désarmé par défaut, H4).
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { J10TriggersPanel } from '../../components/workflow/J10TriggersPanel';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import { buildJ10TriggerV2Node } from '../../services/j10TriggerNode';

const buildJ10TriggerV2NodeMock = buildJ10TriggerV2Node as unknown as jest.Mock;

import * as authSessionService from '../../utils/authSessionService';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    listTriggers: jest.fn(),
    createTrigger: jest.fn(),
    updateTrigger: jest.fn(),
    deleteTrigger: jest.fn(),
    armTrigger: jest.fn(),
    disarmTrigger: jest.fn(),
    testTrigger: jest.fn(),
  },
  isValidJ10WorkflowId: jest.fn(() => true),
}));

const mockT = (key: string, fallback?: string) => fallback ?? key;

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: mockT,
  }),
}));

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: (selector?: (state: { currentWorkflowId: string | null }) => unknown) =>
    selector ? selector({ currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' }) : { currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' },
}));

jest.mock('../../services/j10TriggerNode', () => ({
  syncJ10TriggerNode: jest.fn(),
  buildJ10TriggerV2Node: jest.fn(() => ({ id: 'node-1', type: 'trigger', position: { x: 0, y: 0 }, data: {} })),
}));

const mockGetNodesByWorkflow = jest.fn();
const mockCreateNode = jest.fn();

jest.mock('../../services/workflowService', () => ({
  WorkflowNodeService: {
    // US-QA-TIM point 2 : comptage des instances existantes (suffixe numérique).
    getNodesByWorkflow: (...args: unknown[]) => mockGetNodesByWorkflow(...args),
    createNode: (...args: unknown[]) => mockCreateNode(...args),
  },
}));

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: jest.fn(() => ({ accessToken: 'token' })),
}));

const mockedService = j10RuntimeService as unknown as {
  listTriggers: jest.Mock;
  createTrigger: jest.Mock;
  updateTrigger: jest.Mock;
  deleteTrigger: jest.Mock;
  armTrigger: jest.Mock;
  disarmTrigger: jest.Mock;
  testTrigger: jest.Mock;
};

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';

const webhookTrigger = {
  triggerId: '64b2f0c1a2b3c4d5e6f70901',
  workflowId: WORKFLOW_ID,
  triggerKey: 'webhook:11111111-2222-3333-4444-555555555555',
  kind: 'webhook' as const,
  name: 'Mon webhook',
  description: 'Notification clients',
  webhookUrl: 'https://example.com/webhook/abc',
  armed: true,
  enabled: true,
  deployed: false,
  status: 'armed' as const,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
};

const cronTrigger = {
  ...webhookTrigger,
  triggerKey: 'cron:11111111-2222-3333-4444-555555555555',
  kind: 'cron' as const,
  name: 'Mon CRON',
  schedule: '* * * * *',
  webhookUrl: undefined,
};

describe('J10TriggersPanel — UX H3 (webhooks only)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (authSessionService.readStoredAuthDataForSession as jest.Mock).mockReturnValue({ accessToken: 'token' });
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [webhookTrigger, cronTrigger] } });
    // H4 : addToWorkflow désarme le trigger si armé — mock par défaut ok.
    mockedService.disarmTrigger.mockResolvedValue({ ok: true, data: { trigger: { ...webhookTrigger, armed: false } } });
    mockGetNodesByWorkflow.mockResolvedValue([]);
    mockCreateNode.mockResolvedValue({ id: 'node-1' });
  });

  it('n’affiche QUE les webhooks (CRON filtré — géré par Scheduling)', async () => {
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => {
      expect(screen.getByTestId(`j10-trigger-item-${webhookTrigger.triggerKey}`)).toBeInTheDocument();
    });
    expect(screen.queryByText('Mon CRON')).not.toBeInTheDocument();
  });

  it('affiche le nom, la diode armé et l’URL publique en lecture seule (sans secret)', async () => {
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => {
      expect(screen.getByText('Mon webhook')).toBeInTheDocument();
    });
    const urlInput = screen.getByTestId('j10-webhook-url') as HTMLInputElement;
    expect(urlInput.readOnly).toBe(true);
    expect(urlInput.value).toBe('https://example.com/webhook/abc');
    // Diode présente.
    expect(screen.getByTestId(`j10-webhook-diode-${webhookTrigger.triggerKey}`)).toBeInTheDocument();
  });

  it('création d’un webhook via modale SANS CRON (nom uniquement — backend .strict())', async () => {
    mockedService.createTrigger.mockResolvedValue({
      ok: true,
      data: { trigger: { ...webhookTrigger, triggerKey: 'webhook:new', name: 'Nouveau webhook' } },
    });
    // QA 2026-12-30 : plus de bouton Créer dans le panneau (unique bouton dans le header
    // de TimEventsPage) — la modale s'ouvre via la prop createOpen.
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} createOpen onCreateOpenChange={() => undefined} />);
    expect(screen.queryByTestId('j10-webhook-create-open')).toBeNull();
    expect(screen.getByTestId('j10-webhook-form')).toBeInTheDocument();
    // Pas de champ CRON ni description dans le formulaire (backend .strict()).
    expect(screen.queryByTestId('j10-trigger-cron-expression')).not.toBeInTheDocument();
    expect(screen.queryByTestId('j10-webhook-description')).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId('j10-webhook-name'), { target: { value: 'Nouveau webhook' } });
    fireEvent.click(screen.getByTestId('j10-webhook-save'));

    await waitFor(() => {
      expect(mockedService.createTrigger).toHaveBeenCalledWith(WORKFLOW_ID, { kind: 'webhook', name: 'Nouveau webhook' });
    });
  });

  it('suppression d’un webhook avec confirmation', async () => {
    mockedService.deleteTrigger.mockResolvedValue({ ok: true, data: { triggerKey: webhookTrigger.triggerKey, deleted: true } });
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-item-${webhookTrigger.triggerKey}`)).toBeInTheDocument());

    fireEvent.click(screen.getByTestId(`j10-webhook-delete-${webhookTrigger.triggerKey}`));
    await waitFor(() => {
      expect(mockedService.deleteTrigger).toHaveBeenCalledWith(WORKFLOW_ID, webhookTrigger.triggerKey);
    });
  });

  it('bouton Armer/Désactiver bascule l’état (modèle armé/désarmé)', async () => {
    mockedService.disarmTrigger.mockResolvedValue({ ok: true, data: { trigger: { ...webhookTrigger, armed: false } } });
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-item-${webhookTrigger.triggerKey}`)).toBeInTheDocument());

    fireEvent.click(screen.getByTestId(`j10-trigger-arm-toggle-${webhookTrigger.triggerKey}`));
    await waitFor(() => {
      expect(mockedService.disarmTrigger).toHaveBeenCalledWith(WORKFLOW_ID, webhookTrigger.triggerKey);
    });
  });

  it('bouton Tester envoie le test webhook', async () => {
    mockedService.testTrigger.mockResolvedValue({ ok: true, data: { testDeliveryId: 'test:1' } });
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-item-${webhookTrigger.triggerKey}`)).toBeInTheDocument());

    fireEvent.click(screen.getByTestId(`j10-trigger-test-${webhookTrigger.triggerKey}`));
    await waitFor(() => {
      expect(mockedService.testTrigger).toHaveBeenCalledWith(WORKFLOW_ID, webhookTrigger.triggerKey);
    });
  });

  it('état vide affiche le bouton Créer un webhook', async () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [] } });
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => expect(screen.getByTestId('j10-triggers-empty')).toBeInTheDocument());
    // QA 2026-12-30 : le bouton Créer n'est plus dans le panneau (header de page).
    expect(screen.queryByTestId('j10-webhook-create-open')).toBeNull();
  });

  it('US-QA-TIM point 2 — « Ajouter au workflow » demande le nom d’instance (modale) puis crée le node avec data.name', async () => {
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-item-${webhookTrigger.triggerKey}`)).toBeInTheDocument());

    fireEvent.click(screen.getByTestId(`j10-webhook-add-${webhookTrigger.triggerKey}`));
    // La modale de nom d'instance s'ouvre, pré-remplie avec le nom du trigger.
    const input = (await screen.findByTestId('j10-instance-name-input')) as HTMLInputElement;
    expect(input.value).toBe('Mon webhook');
    expect(mockCreateNode).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'Notification clients 2' } });
    fireEvent.click(screen.getByTestId('j10-instance-name-confirm'));

    await waitFor(() => expect(mockCreateNode).toHaveBeenCalled());
    expect(buildJ10TriggerV2NodeMock).toHaveBeenCalledWith(
      expect.objectContaining({ triggerKey: webhookTrigger.triggerKey }),
      WORKFLOW_ID,
      { x: 240, y: 80 },
      'Notification clients 2',
    );
  });

  it('US-QA-TIM point 2 — suffixe numérique par défaut si une instance du même trigger est déjà sur la carte', async () => {
    mockGetNodesByWorkflow.mockResolvedValue([{ id: 'n1', data: { triggerKey: webhookTrigger.triggerKey } }]);
    render(<J10TriggersPanel workflowId={WORKFLOW_ID} />);
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-item-${webhookTrigger.triggerKey}`)).toBeInTheDocument());

    fireEvent.click(screen.getByTestId(`j10-webhook-add-${webhookTrigger.triggerKey}`));
    const input = (await screen.findByTestId('j10-instance-name-input')) as HTMLInputElement;
    expect(input.value).toBe('Mon webhook 2');
  });
});
