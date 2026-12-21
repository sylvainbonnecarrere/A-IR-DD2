import mongoose from 'mongoose';

import { AgentInstance } from '../models/AgentInstance.model';
import { Workflow } from '../models/Workflow.model';
import { buildWorkspaceSnapshot } from '../utils/workspaceSnapshot';

/**
 * US-J10-27 (insight-30 A4) — l'instance orpheline doit être VISIBLE côté front
 * dans le snapshot workspace (`GET /api/user/workspace`) : le champ additif
 * `snapshotStatus` traverse `transformAgentInstanceForFrontend` (spread `...rest`)
 * pour permettre le nœud canvas cassé + CTA de rattachement.
 */

describe('US-J10-27 — exfiltration snapshotStatus orphelin dans le snapshot workspace', () => {
  it('expose snapshotStatus=orphaned sur l’instance legacy sans prototype', async () => {
    const userId = new mongoose.Types.ObjectId();
    const workflow = await Workflow.create({
      _id: new mongoose.Types.ObjectId(),
      userId,
      name: 'Workflow J10-27 egress',
      isActive: true,
      isDefault: false,
    });

    const baseInstance = {
      workflowId: workflow._id,
      userId,
      executionId: `exec-j1027-egress-${Date.now()}`,
      status: 'stopped' as const,
      role: 'assistant',
      systemPrompt: 'agent legacy',
      llmProvider: 'openai',
      llmModel: 'gpt-4o-mini',
      robotId: 'AR_001' as const,
      position: { x: 0, y: 0 },
      metrics: { totalTokens: 0, totalErrors: 0, totalMediaGenerated: 0, callCount: 0 },
    };

    const orphaned = await AgentInstance.create({
      ...baseInstance,
      name: 'Instance orpheline',
      // Doc legacy d'avant US-J10-26 : pas de prototypeId, marqué orphelin par la migration 015
      snapshotStatus: 'orphaned',
    });
    await AgentInstance.create({
      ...baseInstance,
      executionId: `exec-j1027-egress-sain-${Date.now()}`,
      name: 'Instance saine',
      prototypeId: new mongoose.Types.ObjectId(),
      prototypeVersion: 'v1',
    });

    const snapshot = await buildWorkspaceSnapshot({ userId: userId.toString(), workflow });

    const orphanedDto = snapshot.agentInstances.find((instance) => instance.id === orphaned._id.toString());
    expect(orphanedDto).toBeDefined();
    expect(orphanedDto?.snapshotStatus).toBe('orphaned');

    const healthyDto = snapshot.agentInstances.find((instance) => instance.name === 'Instance saine');
    expect(healthyDto).toBeDefined();
    expect(healthyDto?.snapshotStatus).toBeUndefined();
  });
});
