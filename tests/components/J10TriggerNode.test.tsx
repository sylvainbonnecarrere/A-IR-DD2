/**
 * Tests US-J10-23 (section 3) — node CRON dédié ROUGE sur la carte :
 * - charte TIM rouge (bordure/fond), handles source + target (sphères) ;
 * - affiche : nom du trigger (repli triggerKey si sans nom), cron lisible +
 *   brute, badge armé/désarmé, prochain lancement ;
 * - boutons : éditer (navigation SPA vers /tim/scheduling?edit=<key>),
 *   armer/désarmer, tester — testids `j10-trigger-node-<action>-<key>`.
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
  },
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => (typeof fallback === 'string' ? fallback : key),
  }),
}));

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: (selector?: (state: { currentWorkflowId: string | null }) => unknown) =>
    selector ? selector({ currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' }) : { currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' },
}));

const mockedService = j10RuntimeService as unknown as {
  listTriggers: jest.Mock;
  armTrigger: jest.Mock;
  disarmTrigger: jest.Mock;
  testTrigger: jest.Mock;
};

const TRIGGER_KEY = 'cron:11111111-2222-3333-4444-555555555555';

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
  const props = { data, selected: false } as unknown as NodeProps<ReactFlowAgentNodeData>;
  return render(<J10TriggerNode {...props} />);
}

describe('J10TriggerNode — node CRON rouge (US-J10-23)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-enabled-${TRIGGER_KEY}`)).toBeTruthy());
    expect(screen.getByTestId(`j10-trigger-node-next-run-${TRIGGER_KEY}`)).toBeTruthy();
  });

  it('trigger sans nom → nom affiché = triggerKey (non-régression graphes existants)', () => {
    mockedService.listTriggers.mockResolvedValue({ ok: true, data: { triggers: [] } });
    renderNode({ ...baseData, name: undefined, label: 'Trigger CRON' });
    expect(screen.getAllByText(TRIGGER_KEY, { exact: false }).length).toBeGreaterThan(0);
  });

  it('bouton éditer → navigation SPA vers /tim/scheduling?edit=<key>', () => {
    renderNode();
    fireEvent.click(screen.getByTestId(`j10-trigger-node-edit-${TRIGGER_KEY}`));
    expect(useAppShellStore.getState().currentPath).toBe(`/tim/scheduling?edit=${encodeURIComponent(TRIGGER_KEY)}`);
  });

  it('bouton armer/désarmer → route #147 (trigger armé → disarm)', async () => {
    mockedService.disarmTrigger.mockResolvedValue({ ok: true, data: { trigger: { ...armedTrigger, armed: false } } });
    renderNode();
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-enabled-${TRIGGER_KEY}`)).toBeTruthy());

    fireEvent.click(screen.getByTestId(`j10-trigger-node-arm-${TRIGGER_KEY}`));
    await waitFor(() => expect(mockedService.disarmTrigger).toHaveBeenCalledWith('64b2f0c1a2b3c4d5e6f70800', TRIGGER_KEY));
  });

  it('bouton tester → route #147', async () => {
    mockedService.testTrigger.mockResolvedValue({ ok: true, data: { runId: 'run-1', testDeliveryId: 'test:1' } });
    renderNode();
    await waitFor(() => expect(screen.getByTestId(`j10-trigger-node-enabled-${TRIGGER_KEY}`)).toBeTruthy());

    fireEvent.click(screen.getByTestId(`j10-trigger-node-test-${TRIGGER_KEY}`));
    await waitFor(() => expect(mockedService.testTrigger).toHaveBeenCalledWith('64b2f0c1a2b3c4d5e6f70800', TRIGGER_KEY));
  });
});
