import { buildWorkflowRelease, type ReleaseSnapshot } from '../workflowRelease.contract';
import {
  assertDeploymentTransition,
  buildDeployment,
  buildDeploymentActivation,
  buildDeploymentDeactivation,
  buildDeploymentReleaseSwap,
  canTransitionDeployment,
  clearKillSwitch,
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

  it('US-EZIM-G1-02 : deactivate autorise active→inactive (et paused_error→inactive = fix), interdit depuis inactive', () => {
    const active = buildDeploymentActivation(goldenDeployment(), goldenRelease());
    expect(buildDeploymentDeactivation(active).status).toBe('inactive');
    expect(() => buildDeploymentDeactivation(goldenDeployment({ status: 'inactive' }))).toThrow(/Invalid WorkflowDeployment transition/);
    // paused_error → inactive est un fix autorisé (tableau des transitions §4.2).
    expect(buildDeploymentDeactivation(goldenDeployment({ status: 'paused_error' })).status).toBe('inactive');
    // not_configured → inactive est l'étape intermédiaire autorisée (activation en deux temps) ;
    // la route deactivate, elle, n'accepte que depuis 'active' (409 DEPLOYMENT_NOT_ACTIVE sinon).
    expect(canTransitionDeployment('not_configured', 'inactive')).toBe(true);
    expect(canTransitionDeployment('active', 'inactive')).toBe(true);
    expect(canTransitionDeployment('paused_error', 'inactive')).toBe(true);
    expect(canTransitionDeployment('inactive', 'inactive')).toBe(false);
  });
});

describe('workflowDeployment.contract — correctifs US-J10-14', () => {
  it('US-J10-14 #2 : activation préserve le kill switch (plus d effacement silencieux)', () => {
    const killed = goldenDeployment({ killSwitch: true });
    const activated = buildDeploymentActivation(killed, goldenRelease(), '2026-12-08T11:00:00.000Z');
    expect(activated.status).toBe('active');
    expect(activated.killSwitch).toBe(true);
    // kill switch actif : aucun nouveau trigger malgré le statut active
    expect(resolveActiveReleaseId(activated)).toBeNull();
    expect(deploymentAcceptsNewTriggers(activated)).toBe(false);
  });

  it('US-J10-14 #2 : clearKillSwitch exige une raison tracée (audit) et ne touche qu au flag', () => {
    const active = buildDeploymentActivation(goldenDeployment({ killSwitch: true }), goldenRelease());
    const { deployment, audit } = clearKillSwitch(active, 'incident INC-42 résolu, reprise validée par Bos', {
      clearedBy: '64b2f0c1a2b3c4d5e6f70700',
      now: '2026-12-08T12:00:00.000Z',
    });
    expect(deployment.killSwitch).toBe(false);
    expect(deployment.status).toBe('active');
    expect(deployment.activeReleaseId).toBe('64b2f0c1a2b3c4d5e6f70810');
    expect(resolveActiveReleaseId(deployment)).toBe('64b2f0c1a2b3c4d5e6f70810');
    expect(audit).toEqual({
      deploymentId: DEPLOYMENT_ID,
      workflowId: WORKFLOW_ID,
      reason: 'incident INC-42 résolu, reprise validée par Bos',
      clearedBy: '64b2f0c1a2b3c4d5e6f70700',
      clearedAt: '2026-12-08T12:00:00.000Z',
      previousKillSwitch: true,
    });
    // négatifs : raison vide interdite, kill switch déjà éteint
    expect(() => clearKillSwitch(active, '   ')).toThrow(/non-empty reason/);
    expect(() => clearKillSwitch(deployment, 'redo')).toThrow(/already off/);
  });

  it('US-J10-14 #3 : active→active swap de release atomique et journalisé, triggers non interrompus', () => {
    expect(canTransitionDeployment('active', 'active')).toBe(true);
    const active = buildDeploymentActivation(goldenDeployment(), goldenRelease());
    const v2 = buildWorkflowRelease({
      releaseId: '64b2f0c1a2b3c4d5e6f70811',
      workflowId: WORKFLOW_ID,
      version: 2,
      authorUserId: '64b2f0c1a2b3c4d5e6f70700',
      validation: { status: 'valid', issues: [] },
      snapshot: { ...CLOUD_SNAPSHOT, capabilities: ['web_search', 'calculator'] },
      createdAt: '2026-12-08T11:30:00.000Z',
    });
    const { deployment, journal } = buildDeploymentReleaseSwap(active, v2, {
      authorUserId: '64b2f0c1a2b3c4d5e6f70700',
      now: '2026-12-08T12:00:00.000Z',
    });
    expect(deployment.status).toBe('active');
    expect(deployment.activeReleaseId).toBe('64b2f0c1a2b3c4d5e6f70811');
    expect(deploymentAcceptsNewTriggers(deployment)).toBe(true);
    expect(journal).toEqual({
      deploymentId: DEPLOYMENT_ID,
      workflowId: WORKFLOW_ID,
      fromReleaseId: '64b2f0c1a2b3c4d5e6f70810',
      toReleaseId: '64b2f0c1a2b3c4d5e6f70811',
      authorUserId: '64b2f0c1a2b3c4d5e6f70700',
      swappedAt: '2026-12-08T12:00:00.000Z',
    });
    // l'activation classique refuse toujours un déploiement déjà actif (pointe vers le swap)
    expect(() => buildDeploymentActivation(active, v2)).toThrow(/buildDeploymentReleaseSwap/);
    // négatifs : swap depuis inactive, release identique, modèle local, autre workflow
    expect(() => buildDeploymentReleaseSwap(goldenDeployment(), v2, { authorUserId: '64b2f0c1a2b3c4d5e6f70700' })).toThrow(
      /requires an active/,
    );
    expect(() => buildDeploymentReleaseSwap(active, goldenRelease(), { authorUserId: '64b2f0c1a2b3c4d5e6f70700' })).toThrow(
      /already the active release/,
    );
    expect(() => buildDeploymentReleaseSwap(active, goldenRelease(true), { authorUserId: '64b2f0c1a2b3c4d5e6f70700' })).toThrow(
      /ARC-1 #9|never published/,
    );
    const foreign = buildWorkflowRelease({
      releaseId: '64b2f0c1a2b3c4d5e6f70812',
      workflowId: '64b2f0c1a2b3c4d5e6f70899',
      version: 1,
      authorUserId: '64b2f0c1a2b3c4d5e6f70700',
      validation: { status: 'valid', issues: [] },
      snapshot: CLOUD_SNAPSHOT,
      createdAt: '2026-12-08T11:30:00.000Z',
    });
    expect(() => buildDeploymentReleaseSwap(active, foreign, { authorUserId: '64b2f0c1a2b3c4d5e6f70700' })).toThrow(
      /does not belong to workflow/,
    );
    expect(() => buildDeploymentReleaseSwap(active, v2, { authorUserId: '  ' })).toThrow(/authorUserId/);
  });

  it('US-J10-14 #3 : le swap préserve aussi le kill switch', () => {
    const active = buildDeploymentActivation(goldenDeployment({ killSwitch: true }), goldenRelease());
    const v2 = buildWorkflowRelease({
      releaseId: '64b2f0c1a2b3c4d5e6f70811',
      workflowId: WORKFLOW_ID,
      version: 2,
      authorUserId: '64b2f0c1a2b3c4d5e6f70700',
      validation: { status: 'valid', issues: [] },
      snapshot: CLOUD_SNAPSHOT,
      createdAt: '2026-12-08T11:30:00.000Z',
    });
    const { deployment } = buildDeploymentReleaseSwap(active, v2, { authorUserId: '64b2f0c1a2b3c4d5e6f70700' });
    expect(deployment.killSwitch).toBe(true);
    expect(deploymentAcceptsNewTriggers(deployment)).toBe(false);
  });
});
