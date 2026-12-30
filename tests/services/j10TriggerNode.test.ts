/**
 * Tests US-QA-TIM point 2 — nom d'instance des nodes TIM :
 * - `buildJ10TriggerV2Node` : 4e paramètre optionnel `instanceName` → `data.name`
 *   (additif, sans défaut zod — nodeData backend = record libre optionnel) ;
 *   défaut préservé = nom du trigger.
 * - `syncJ10TriggerNode` : NE DOIT PAS écraser le nom d'instance existant avec
 *   le nom du prototype lors d'une resynchronisation.
 */
import { buildJ10TriggerV2Node, syncJ10TriggerNode } from '../../services/j10TriggerNode';
import { useDesignStore } from '../../stores/useDesignStore';
import type { J10WorkflowTrigger } from '../../services/j10RuntimeService';
import type { V2WorkflowNode } from '../../types';

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';

const trigger = {
  triggerId: '64b2f0c1a2b3c4d5e6f70901',
  workflowId: WORKFLOW_ID,
  deploymentId: '64b2f0c1a2b3c4d5e6f70902',
  nodeId: 'node-1',
  triggerKey: 'cron:11111111-2222-3333-4444-555555555555',
  kind: 'cron',
  name: 'Prototype CRON',
  schedule: '*/15 * * * *',
  timezone: 'UTC',
  missedRuns: 'skip',
  armed: false,
  enabled: true,
  deployed: false,
  status: 'inactive',
  consecutiveFailures: 0,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
} as unknown as J10WorkflowTrigger;

describe('j10TriggerNode — US-QA-TIM point 2 (nom d’instance)', () => {
  beforeEach(() => {
    useDesignStore.setState({ currentWorkflowId: WORKFLOW_ID, nodes: [] } as never);
  });

  it('buildJ10TriggerV2Node : instanceName → data.name = nom d’instance ; défaut = nom du trigger', () => {
    const withInstance = buildJ10TriggerV2Node(trigger, WORKFLOW_ID, { x: 0, y: 0 }, 'Notification clients 2');
    expect(withInstance.data.name).toBe('Notification clients 2');
    // Non-régression : sans instanceName, comportement historique préservé.
    const withoutInstance = buildJ10TriggerV2Node(trigger, WORKFLOW_ID, { x: 0, y: 0 });
    expect(withoutInstance.data.name).toBe('Prototype CRON');
  });

  it('syncJ10TriggerNode préserve le nom d’instance existant (pas de réécriture prototype)', () => {
    const existing = {
      id: 'node-1',
      type: 'trigger',
      position: { x: 10, y: 20 },
      data: { triggerKey: trigger.triggerKey, name: 'Notification clients 2' },
    } as unknown as V2WorkflowNode;
    useDesignStore.setState({ currentWorkflowId: WORKFLOW_ID, nodes: [existing] } as never);

    const synced = syncJ10TriggerNode(trigger, WORKFLOW_ID);
    expect(synced.data.name).toBe('Notification clients 2');
    const storeNode = useDesignStore.getState().nodes.find((node) => node.id === 'node-1');
    expect(storeNode?.data?.name).toBe('Notification clients 2');
  });
});
