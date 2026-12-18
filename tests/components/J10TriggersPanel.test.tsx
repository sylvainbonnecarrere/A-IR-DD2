import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { J10TriggersPanel } from '../../components/workflow/J10TriggersPanel';
import { j10RuntimeService, type J10WorkflowTrigger } from '../../services/j10RuntimeService';
import { useDesignStore } from '../../stores/useDesignStore';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    listTriggers: jest.fn(),
    createTrigger: jest.fn(),
    armTrigger: jest.fn(),
    disarmTrigger: jest.fn(),
    testTrigger: jest.fn(),
  },
  isValidJ10WorkflowId: jest.fn((id?: string | null) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id)),
}));

jest.mock('../../hooks/useLocalization', () => {
  const t = (key: string) => key;
  return { useLocalization: () => ({ t }) };
});

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const OTHER_WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70900';
const CRON_KEY = 'cron:test-1';
const WEBHOOK_KEY = 'webhook:test-1';
const mocked = j10RuntimeService as jest.Mocked<typeof j10RuntimeService>;

function trigger(overrides: Partial<J10WorkflowTrigger> = {}): J10WorkflowTrigger {
  return {
    triggerId: '64b2f0c1a2b3c4d5e6f70801',
    workflowId: WORKFLOW_ID,
    deploymentId: '64b2f0c1a2b3c4d5e6f70802',
    nodeId: '64b2f0c1a2b3c4d5e6f70803',
    triggerKey: CRON_KEY,
    kind: 'cron',
    name: 'Every minute',
    schedule: '* * * * *',
    timezone: 'UTC',
    missedRuns: 'skip',
    nextRunAt: '2026-12-08T10:01:00.000Z',
    consecutiveFailures: 0,
    armed: true,
    enabled: true,
    deployed: true,
    status: 'armed',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

const cron = trigger();
const webhook = trigger({
  triggerId: '64b2f0c1a2b3c4d5e6f70811',
  nodeId: '64b2f0c1a2b3c4d5e6f70812',
  triggerKey: WEBHOOK_KEY,
  kind: 'webhook',
  name: 'Hook',
  schedule: undefined,
  nextRunAt: undefined,
  webhookUrl: 'http://127.0.0.1:3001/api/j10/webhooks/webhook%3Atest-1',
});

describe('J10TriggersPanel — US-EZIM-G1-03', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useDesignStore.getState().resetAll();
    useDesignStore.getState().setCurrentWorkflowId(WORKFLOW_ID);
    mocked.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [cron, webhook] } });
    mocked.disarmTrigger.mockResolvedValue({
      ok: true,
      data: { trigger: trigger({ armed: false, status: 'disarmed', nextRunAt: undefined }) },
    });
    mocked.armTrigger.mockResolvedValue({ ok: true, data: { trigger: cron } });
    mocked.testTrigger.mockResolvedValue({ ok: true, data: { testDeliveryId: 'test:delivery-1', runId: 'run-1' } });
  });

  it('affiche les statuts, nextRunAt, les distinctions et URL sans secret', async () => {
    render(<J10TriggersPanel />);

    expect(await screen.findByTestId(`j10-trigger-item-${CRON_KEY}`)).toHaveAttribute('data-status', 'armed');
    expect(screen.getByTestId('j10-trigger-next-run')).toHaveAttribute('data-trigger-key', CRON_KEY);
    expect(screen.getByTestId(`j10-trigger-arm-toggle-${CRON_KEY}`)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('j10-webhook-url')).toHaveValue(webhook.webhookUrl);
    expect(screen.getAllByText('j10_trigger_enabled_node', { exact: false })).toHaveLength(2);
    expect(screen.getAllByText('j10_trigger_armed_runtime', { exact: false })).toHaveLength(2);
    expect(screen.getAllByText('j10_trigger_deployed', { exact: false })).toHaveLength(2);
    expect(document.body.textContent).not.toContain('vault://');
    expect(document.body.textContent).not.toContain('webhookSecretRef');
  });

  it('désarme avec aria-pressed et affiche explicitement zéro run', async () => {
    render(<J10TriggersPanel />);
    const toggle = await screen.findByTestId(`j10-trigger-arm-toggle-${CRON_KEY}`);
    fireEvent.click(toggle);

    await waitFor(() => expect(mocked.disarmTrigger).toHaveBeenCalledWith(WORKFLOW_ID, CRON_KEY));
    expect(await screen.findByText('j10_trigger_disarmed_no_run')).toBeTruthy();
    expect(screen.getByTestId(`j10-trigger-arm-toggle-${CRON_KEY}`)).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('j10-trigger-next-run')).toHaveTextContent('tim_none');
  });

  it('affiche 422 DEPLOYMENT_NOT_ACTIVE sans faux succès', async () => {
    mocked.armTrigger.mockResolvedValue({
      ok: false,
      kind: 'error',
      status: 422,
      code: 'DEPLOYMENT_NOT_ACTIVE',
    });
    mocked.listTriggers.mockResolvedValue({
      ok: true,
      data: { triggers: [trigger({ armed: false, status: 'disarmed' })] },
    });
    render(<J10TriggersPanel />);
    fireEvent.click(await screen.findByTestId(`j10-trigger-arm-toggle-${CRON_KEY}`));

    expect(await screen.findByText('j10_trigger_error_deployment_inactive')).toBeTruthy();
    expect(screen.queryByText('j10_trigger_armed')).toBeNull();
  });

  it('envoie le test webhook et copie uniquement son URL publique', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<J10TriggersPanel />);

    fireEvent.click(await screen.findByTestId(`j10-trigger-test-${WEBHOOK_KEY}`));
    await waitFor(() => expect(mocked.testTrigger).toHaveBeenCalledWith(WORKFLOW_ID, WEBHOOK_KEY));
    expect((await screen.findByTestId('j10-trigger-message')).textContent).toContain('j10_trigger_test_webhook_ok');

    fireEvent.click(screen.getByTestId(`j10-trigger-copy-${WEBHOOK_KEY}`));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(webhook.webhookUrl));
  });

  it('crée un CRON depuis le formulaire et persiste le nœud V2 dans le store', async () => {
    const created = trigger({
      triggerKey: 'cron:created',
      nodeId: '64b2f0c1a2b3c4d5e6f70820',
      name: 'Created cron',
    });
    mocked.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [] } });
    mocked.createTrigger.mockResolvedValue({ ok: true, data: { trigger: created } });
    render(<J10TriggersPanel />);
    await screen.findByTestId('j10-triggers-empty');

    fireEvent.click(screen.getByTestId('j10-trigger-create-open'));
    fireEvent.change(screen.getByTestId('j10-trigger-name'), { target: { value: 'Created cron' } });
    fireEvent.change(screen.getByTestId('j10-trigger-cron-expression'), { target: { value: '*/5 * * * *' } });
    fireEvent.change(screen.getByTestId('j10-trigger-timezone'), { target: { value: 'Europe/Paris' } });
    fireEvent.change(screen.getByTestId('j10-trigger-missed-runs'), { target: { value: 'runOnce' } });
    fireEvent.click(screen.getByTestId('j10-trigger-create-submit'));

    await waitFor(() =>
      expect(mocked.createTrigger).toHaveBeenCalledWith(WORKFLOW_ID, {
        kind: 'cron',
        name: 'Created cron',
        cronExpression: '*/5 * * * *',
        timezone: 'Europe/Paris',
        missedRuns: 'runOnce',
      }),
    );
    await screen.findByTestId('j10-trigger-item-cron:created');
    expect(useDesignStore.getState().nodes).toEqual([
      expect.objectContaining({
        id: created.nodeId,
        type: 'trigger',
        data: expect.objectContaining({ triggerKey: 'cron:created', schedule: '* * * * *', enabled: true }),
      }),
    ]);
  });

  it('ne pollue pas le canvas courant lors d’une création depuis un autre workflow', async () => {
    const created = trigger({
      workflowId: OTHER_WORKFLOW_ID,
      triggerKey: 'cron:other-workflow',
      nodeId: '64b2f0c1a2b3c4d5e6f70901',
    });
    mocked.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [] } });
    mocked.createTrigger.mockResolvedValue({ ok: true, data: { trigger: created } });
    render(<J10TriggersPanel workflowId={OTHER_WORKFLOW_ID} />);
    await screen.findByTestId('j10-triggers-empty');

    fireEvent.click(screen.getByTestId('j10-trigger-create-open'));
    fireEvent.click(screen.getByTestId('j10-trigger-create-submit'));

    await screen.findByTestId('j10-trigger-item-cron:other-workflow');
    expect(mocked.createTrigger).toHaveBeenCalledWith(OTHER_WORKFLOW_ID, expect.objectContaining({ kind: 'cron' }));
    expect(useDesignStore.getState().nodes).toEqual([]);
  });

  it('crée le CRON minimal depuis la palette Trigger', async () => {
    const created = trigger({ triggerKey: 'cron:palette', nodeId: '64b2f0c1a2b3c4d5e6f70821' });
    mocked.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [] } });
    mocked.createTrigger.mockResolvedValue({ ok: true, data: { trigger: created } });
    render(<J10TriggersPanel />);
    await screen.findByTestId('j10-triggers-empty');

    fireEvent.click(screen.getByTestId('j10-trigger-palette-open'));
    fireEvent.click(await screen.findByTestId('node-palette-template-tim-trigger'));

    await waitFor(() =>
      expect(mocked.createTrigger).toHaveBeenCalledWith(WORKFLOW_ID, {
        kind: 'cron',
        cronExpression: '* * * * *',
        timezone: expect.any(String),
        missedRuns: 'skip',
      }),
    );
    expect(useDesignStore.getState().nodes.some((node) => node.data.triggerKey === 'cron:palette')).toBe(true);
  });

  it('conserve la liste en cache périmé quand le rechargement échoue', async () => {
    render(<J10TriggersPanel />);
    await screen.findByTestId(`j10-trigger-item-${CRON_KEY}`);
    mocked.listTriggers.mockResolvedValue({ ok: false, kind: 'backend-down', message: 'down' });
    fireEvent.click(screen.getByText('j10_trigger_refresh'));

    expect(await screen.findByText('j10_trigger_stale')).toBeTruthy();
    expect(screen.getByTestId(`j10-trigger-item-${CRON_KEY}`)).toBeTruthy();
  });

  it('ne fait aucune requête pour une sentinelle workflowId', async () => {
    useDesignStore.getState().setCurrentWorkflowId('default-workflow');
    render(<J10TriggersPanel />);
    expect(await screen.findByText('j10_trigger_invalid_workflow')).toBeTruthy();
    expect(mocked.listTriggers).not.toHaveBeenCalled();
  });
});
