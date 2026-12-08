import { buildWorkflowRelease, type ReleaseSnapshot } from '../workflowRelease.contract';
import {
  assertDeploymentTransition,
  buildDeployment,
  buildDeploymentActivation,
  buildDeploymentDeactivation,
  canTransitionDeployment,
  deploymentAcceptsNewTriggers,
  resolveActiveReleaseId,
  WorkflowDeploymentSchema,
  type WorkflowDeployment,
} from '../workflowDeployment.contract';

const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const DEPLOYMENT_ID = '64b2f0c1a2b3c4d5e6f70820';

const CLOUD_SNAPSHOT: ReleaseSnapshot = {
  nodes: [
    {
      nodeId: 'node-1',
      prototypeId: '64b2f0c1a2b3c4d5e6f70801',
      prototypeVersion: 'v3',
      llm: { provider: 'Mistral', model: 'mistral-large' },
      capabilities: [],
      tools: [],
      config: {},
    },
  ],
  edges: [],
  capabilities: [],
  networkPolicy: { mode: 'restricted', webFetchAllowlist: [] },
  timeouts: {},
  budgets: { maxStepsPerRun: 10, maxLlmTurnsPerRun: 5, maxToolCallsPerRun: 5, maxWallTimeMs: 60000 },
  secretRefs: [],
};

function goldenDeployment(overrides: Partial<Parameters<typeof buildDeployment>[0]> = {}): WorkflowDeployment {
  return buildDeployment({
    deploymentId: DEPLOYMENT_ID,
    workflowId: WORKFLOW_ID,
    status: 'inactive',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  });
}

function goldenRelease(localModel = false) {
  return buildWorkflowRelease({
    releaseId: '64b2f0c1a2b3c4d5e6f70810',
    workflowId: WORKFLOW_ID,
    version: 1,
    authorUserId: '64b2f0c1a2b3c4d5e6f70700',
    validation: { status: 'valid', issues: [] },
    snapshot: localModel
      ? {
          ...CLOUD_SNAPSHOT,
          nodes: [{ ...CLOUD_SNAPSHOT.nodes[0], llm: { provider: 'LLM local (on premise)', model: 'qwen3', localLLMProfileId: 'p1' } }],
        }
      : CLOUD_SNAPSHOT,
    createdAt: '2026-12-08T10:00:00.000Z',
  });
}

describe('workflowDeployment.contract (US-J10-01)', () => {
  it('golden : valide le deploiement golden et round-trip JSON stable', () => {
    const deployment = goldenDeployment();
    const parsed = WorkflowDeploymentSchema.parse(JSON.parse(JSON.stringify(deployment)));
    expect(parsed).toEqual(deployment);
    expect(parsed.maxConcurrentRuns).toBe(1);
    expect(parsed.killSwitch).toBe(false);
  });

  it('state machine §4.2 : transitions autorisees / interdites', () => {
    expect(canTransitionDeployment('not_configured', 'inactive')).toBe(true);
    expect(canTransitionDeployment('inactive', 'active')).toBe(true);
    expect(canTransitionDeployment('active', 'inactive')).toBe(true);
    expect(canTransitionDeployment('active', 'paused_error')).toBe(true);
    expect(canTransitionDeployment('paused_error', 'inactive')).toBe(true);
    expect(canTransitionDeployment('not_configured', 'active')).toBe(false);
    expect(canTransitionDeployment('paused_error', 'active')).toBe(false);
    expect(canTransitionDeployment('inactive', 'inactive')).toBe(false);
    expect(() => assertDeploymentTransition('not_configured', 'active', WORKFLOW_ID)).toThrow(/Invalid WorkflowDeployment transition/);
  });

  it('invariants : active exige activeReleaseId, not_configured l interdit', () => {
    const inactive = goldenDeployment();
    expect(WorkflowDeploymentSchema.safeParse({ ...inactive, status: 'active', activeReleaseId: null }).success).toBe(false);
    expect(
      WorkflowDeploymentSchema.safeParse({ ...inactive, status: 'not_configured', activeReleaseId: '64b2f0c1a2b3c4d5e6f70810' }).success,
    ).toBe(false);
    expect(WorkflowDeploymentSchema.safeParse({ ...inactive, status: 'active', activeReleaseId: '64b2f0c1a2b3c4d5e6f70810' }).success).toBe(
      true,
    );
  });

  it('activation atomique : inactive + release cloud valide -> active avec activeReleaseId', () => {
    const activated = buildDeploymentActivation(goldenDeployment(), goldenRelease(), '2026-12-08T11:00:00.000Z');
    expect(activated.status).toBe('active');
    expect(activated.activeReleaseId).toBe('64b2f0c1a2b3c4d5e6f70810');
    expect(resolveActiveReleaseId(activated)).toBe('64b2f0c1a2b3c4d5e6f70810');
    expect(deploymentAcceptsNewTriggers(activated)).toBe(true);
  });

  it('ARC-1 #9 : activation refusee si la release depend d un modele local', () => {
    expect(() => buildDeploymentActivation(goldenDeployment(), goldenRelease(true))).toThrow(/ARC-1 #9|never published as autonomous/);
  });

  it('activation refusee depuis not_configured (passer par inactive d abord)', () => {
    expect(() => buildDeploymentActivation(goldenDeployment({ status: 'not_configured' }), goldenRelease())).toThrow(
      /Invalid WorkflowDeployment transition/,
    );
  });

  it('activation refusee si la release appartient a un autre workflow', () => {
    const other = buildWorkflowRelease({
      releaseId: '64b2f0c1a2b3c4d5e6f70811',
      workflowId: '64b2f0c1a2b3c4d5e6f70899',
      version: 1,
      authorUserId: '64b2f0c1a2b3c4d5e6f70700',
      validation: { status: 'valid', issues: [] },
      snapshot: CLOUD_SNAPSHOT,
      createdAt: '2026-12-08T10:00:00.000Z',
    });
    expect(() => buildDeploymentActivation(goldenDeployment(), other)).toThrow(/does not belong to workflow/);
  });

  it('seul activeReleaseId actif decide des nouveaux triggers (kill switch + statuts)', () => {
    const active = buildDeploymentActivation(goldenDeployment(), goldenRelease());
    expect(resolveActiveReleaseId(active)).not.toBeNull();
    expect(resolveActiveReleaseId({ ...active, killSwitch: true })).toBeNull();
    expect(deploymentAcceptsNewTriggers({ ...active, killSwitch: true })).toBe(false);
    const inactive = buildDeploymentDeactivation(active);
    expect(inactive.status).toBe('inactive');
    expect(resolveActiveReleaseId(inactive)).toBeNull();
    expect(deploymentAcceptsNewTriggers(inactive)).toBe(false);
    // activeReleaseId conserve pour l'historique des runs, mais n'alimente plus les triggers.
    expect(inactive.activeReleaseId).toBe('64b2f0c1a2b3c4d5e6f70810');
  });
});
