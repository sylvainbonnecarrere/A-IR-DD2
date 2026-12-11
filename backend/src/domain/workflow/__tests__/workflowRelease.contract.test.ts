import { computeReleaseContentHash, sha256Hex, stableStringify } from '../releaseHash';
import {
  assertReleaseImmutable,
  assertReleasePublishableAutonomously,
  buildWorkflowRelease,
  releaseUsesLocalModel,
  validateReleaseSnapshotGraph,
  WorkflowReleaseSchema,
  type ReleaseSnapshot,
  type WorkflowRelease,
} from '../workflowRelease.contract';

const GOLDEN_SNAPSHOT: ReleaseSnapshot = {
  nodes: [
    {
      nodeId: 'node-1',
      prototypeId: '64b2f0c1a2b3c4d5e6f70801',
      prototypeVersion: 'v3',
      llm: { provider: 'OpenAI', model: 'gpt-5', modelDescriptorHash: 'a'.repeat(64) },
      capabilities: ['web_search'],
      tools: [{ toolId: '64b2f0c1a2b3c4d5e6f70899', versionTag: 'v2', contentHash: 'b'.repeat(64) }],
      config: { temperature: 0.2 },
    },
    {
      nodeId: 'node-2',
      kind: 'trigger',
      triggerKey: 'cron:daily-report',
      schedule: '0 8 * * *',
      webhookSecretRef: 'vault://credentials/webhook-main',
      capabilities: [],
      tools: [],
      config: {},
    },
  ],
  edges: [{ edgeId: 'edge-1', sourceNodeId: 'node-1', targetNodeId: 'node-2', edgeType: 'default' }],
  capabilities: ['web_search'],
  networkPolicy: { mode: 'restricted', webFetchAllowlist: ['https://example.com'] },
  timeouts: { stepTimeoutMs: 30000, runTimeoutMs: 600000 },
  budgets: {
    maxStepsPerRun: 50,
    maxLlmTurnsPerRun: 20,
    maxToolCallsPerRun: 30,
    maxWallTimeMs: 600000,
    maxTokensIn: 100000,
    maxTokensOut: 20000,
    maxCostUsdPerRun: 5,
  },
  secretRefs: ['vault://credentials/openai-main'],
};

function buildGoldenRelease(overrides: Partial<Parameters<typeof buildWorkflowRelease>[0]> = {}): WorkflowRelease {
  return buildWorkflowRelease({
    releaseId: '64b2f0c1a2b3c4d5e6f70810',
    workflowId: '64b2f0c1a2b3c4d5e6f70800',
    version: 1,
    authorUserId: '64b2f0c1a2b3c4d5e6f70700',
    validation: { status: 'valid', issues: [] },
    snapshot: GOLDEN_SNAPSHOT,
    createdAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  });
}

describe('releaseHash (pur, sans DOM/Node)', () => {
  it('vecteurs golden SHA-256 connus', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('encode correctement l UTF-8 (accents, emoji)', () => {
    expect(sha256Hex('\u00e9')).toHaveLength(64);
    expect(sha256Hex('\u00e9')).not.toBe(sha256Hex('e'));
    expect(sha256Hex('\u{1F680}')).toHaveLength(64);
    expect(sha256Hex('\u00e9\u00e8\u00ea')).not.toBe(sha256Hex('eee'));
  });

  it('stableStringify est independant de l ordre des cles', () => {
    expect(stableStringify({ a: 1, b: { c: 2, d: 3 } })).toBe(stableStringify({ b: { d: 3, c: 2 }, a: 1 }));
    expect(stableStringify({ a: undefined, b: 1 })).toBe('{"b":1}');
  });
});

describe('workflowRelease.contract (US-J10-01)', () => {
  it('golden : valide la release golden et round-trip JSON stable', () => {
    const release = buildGoldenRelease();
    const parsed = WorkflowReleaseSchema.parse(JSON.parse(JSON.stringify(release)));
    expect(parsed).toEqual(release);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(JSON.parse(JSON.stringify(release)));
    expect(parsed.compatibilitySchemaVersion).toBe(1);
    expect(parsed.contentHash).toMatch(/^[a-f\d]{64}$/);
  });

  it('hash inchange si contenu inchange (meme snapshot, ordre des cles different)', () => {
    const release = buildGoldenRelease();
    const reordered: ReleaseSnapshot = {
      secretRefs: GOLDEN_SNAPSHOT.secretRefs,
      budgets: GOLDEN_SNAPSHOT.budgets,
      timeouts: GOLDEN_SNAPSHOT.timeouts,
      networkPolicy: GOLDEN_SNAPSHOT.networkPolicy,
      capabilities: GOLDEN_SNAPSHOT.capabilities,
      edges: GOLDEN_SNAPSHOT.edges,
      nodes: GOLDEN_SNAPSHOT.nodes,
    };
    expect(computeReleaseContentHash(reordered)).toBe(release.contentHash);
    expect(computeReleaseContentHash(GOLDEN_SNAPSHOT)).toBe(computeReleaseContentHash(GOLDEN_SNAPSHOT));
  });

  it('hash change des qu un champ du snapshot change', () => {
    const base = buildGoldenRelease();
    const mutated = buildGoldenRelease({
      snapshot: { ...GOLDEN_SNAPSHOT, nodes: [{ ...GOLDEN_SNAPSHOT.nodes[0], config: { temperature: 0.9 } }, GOLDEN_SNAPSHOT.nodes[1]] },
    });
    expect(mutated.contentHash).not.toBe(base.contentHash);
  });

  it('rejette un snapshot mutile apres coup (contentHash ne correspond plus)', () => {
    const release = buildGoldenRelease();
    const tampered = { ...release, snapshot: { ...release.snapshot, capabilities: ['web_search', 'file_write'] } };
    expect(WorkflowReleaseSchema.safeParse(tampered).success).toBe(false);
  });

  it('rejette un contentHash mal forme ou une version non entiere', () => {
    const release = buildGoldenRelease();
    expect(WorkflowReleaseSchema.safeParse({ ...release, contentHash: 'zz' }).success).toBe(false);
    expect(WorkflowReleaseSchema.safeParse({ ...release, version: 1.5 }).success).toBe(false);
    expect(WorkflowReleaseSchema.safeParse({ ...release, compatibilitySchemaVersion: 2 }).success).toBe(false);
  });

  it('immuabilite : toute mutation = nouvelle release (id distinct, version +1)', () => {
    const v1 = buildGoldenRelease();
    const v2 = buildGoldenRelease({
      releaseId: '64b2f0c1a2b3c4d5e6f70811',
      version: 2,
      snapshot: { ...GOLDEN_SNAPSHOT, capabilities: ['web_search', 'calculator'] },
    });
    expect(() => assertReleaseImmutable(v1, v2)).not.toThrow();
    expect(() => assertReleaseImmutable(v1, { ...v2, releaseId: v1.releaseId })).toThrow(/new release/);
    expect(() => assertReleaseImmutable(v1, { ...v2, version: 3 })).toThrow(/version/);
    expect(() => assertReleaseImmutable(v1, { ...v2, workflowId: '64b2f0c1a2b3c4d5e6f70899' })).toThrow(/workflowId/);
  });

  it('ARC-1 #9 : modele local detecte et refuse en publication autonome', () => {
    const localRelease = buildGoldenRelease({
      snapshot: {
        ...GOLDEN_SNAPSHOT,
        nodes: [
          { ...GOLDEN_SNAPSHOT.nodes[0], llm: { provider: 'LLM local (on premise)', model: 'qwen3', localLLMProfileId: 'profile-1' } },
          GOLDEN_SNAPSHOT.nodes[1],
        ],
      },
    });
    expect(releaseUsesLocalModel(localRelease)).toBe(true);
    expect(releaseUsesLocalModel(buildGoldenRelease())).toBe(false);
    expect(() => assertReleasePublishableAutonomously(localRelease)).toThrow(/never published as autonomous|ARC-1 #9/);
    expect(() => assertReleasePublishableAutonomously(buildGoldenRelease())).not.toThrow();
  });

  it('refuse la publication autonome d une release invalide', () => {
    const invalid = buildGoldenRelease({ validation: { status: 'invalid', issues: ['cycle detecte'] } });
    expect(() => assertReleasePublishableAutonomously(invalid)).toThrow(/not valid/);
  });
});

describe('workflowRelease.contract — correctifs US-J10-14', () => {
  it('US-J10-14 #4 : arête vers un nœud inexistant rejetée (superRefine référentiel)', () => {
    expect(() =>
      buildGoldenRelease({
        snapshot: {
          ...GOLDEN_SNAPSHOT,
          edges: [{ edgeId: 'edge-x', sourceNodeId: 'node-1', targetNodeId: 'node-inexistant', edgeType: 'default' }],
        },
      }),
    ).toThrow(/does not exist in nodes/);
    const graph = validateReleaseSnapshotGraph({ nodes: GOLDEN_SNAPSHOT.nodes, edges: GOLDEN_SNAPSHOT.edges });
    expect(graph.errors).toEqual([]);
    expect(graph.isolatedNodeIds).toEqual([]);
  });

  it('US-J10-14 #4 : nœud isolé = warning dans validation (jamais rejet hors politique strict)', () => {
    const lonely: ReleaseSnapshot = { ...GOLDEN_SNAPSHOT, edges: [], nodes: [GOLDEN_SNAPSHOT.nodes[0]] };
    const release = buildGoldenRelease({ snapshot: lonely });
    expect(release.validation.status).toBe('valid');
    expect(release.validation.warnings).toEqual(["node 'node-1' is isolated (no edge references it)"]);
    // round-trip : le warning est recalculé de façon déterministe
    const parsed = WorkflowReleaseSchema.parse(JSON.parse(JSON.stringify(release)));
    expect(parsed).toEqual(release);
    // politique stricte : rejet
    expect(() => buildGoldenRelease({ snapshot: { ...lonely, isolatedNodesPolicy: 'strict' } })).toThrow(/isolated/);
  });

  it('US-J10-14 #4 : hash inchangé pour un snapshot existant sans les nouveaux champs', () => {
    const legacyNode = {
      nodeId: 'node-1',
      prototypeId: '64b2f0c1a2b3c4d5e6f70801',
      prototypeVersion: 'v3',
      llm: { provider: 'OpenAI', model: 'gpt-5' },
      capabilities: [] as string[],
      tools: [],
      config: {},
    };
    const legacySnapshot = { ...GOLDEN_SNAPSHOT, nodes: [legacyNode], edges: [] };
    const release = buildGoldenRelease({ snapshot: legacySnapshot });
    expect(release.contentHash).toBe(computeReleaseContentHash(legacySnapshot));
    expect(release.snapshot.nodes[0].kind).toBeUndefined();
  });

  it('US-J10-14 #6 : kind trigger/event/action sans prototype ni llm ; agent exige les trois', () => {
    const triggerNode = {
      nodeId: 't1',
      kind: 'trigger' as const,
      triggerKey: 'cron:x',
      schedule: '0 8 * * *',
      capabilities: [],
      tools: [],
      config: {},
    };
    const eventNode = { nodeId: 'e1', kind: 'event' as const, eventKey: 'ticket.created', capabilities: [], tools: [], config: {} };
    const actionNode = { nodeId: 'a1', kind: 'action' as const, actionKey: 'send_email', capabilities: [], tools: [], config: {} };
    const ok = buildGoldenRelease({
      snapshot: { ...GOLDEN_SNAPSHOT, nodes: [GOLDEN_SNAPSHOT.nodes[0], triggerNode, eventNode, actionNode], edges: [] },
    });
    expect(ok.snapshot.nodes).toHaveLength(4);
    // agent sans llm rejeté
    expect(() =>
      buildGoldenRelease({
        snapshot: {
          ...GOLDEN_SNAPSHOT,
          edges: [],
          nodes: [
            { nodeId: 'n1', prototypeId: '64b2f0c1a2b3c4d5e6f70801', prototypeVersion: 'v3', capabilities: [], tools: [], config: {} },
          ],
        },
      }),
    ).toThrow(/requires llm/);
    // trigger portant un llm rejeté
    expect(() =>
      buildGoldenRelease({
        snapshot: {
          ...GOLDEN_SNAPSHOT,
          edges: [],
          nodes: [{ ...triggerNode, llm: { provider: 'OpenAI', model: 'gpt-5' } }],
        },
      }),
    ).toThrow(/must not carry prototypeId/);
    // trigger sans triggerKey rejeté
    expect(() =>
      buildGoldenRelease({
        snapshot: {
          ...GOLDEN_SNAPSHOT,
          edges: [],
          nodes: [{ nodeId: 't2', kind: 'trigger' as const, capabilities: [], tools: [], config: {} }],
        },
      }),
    ).toThrow(/requires triggerKey/);
  });

  it('US-J10-14 #6 : webhookSecretRef doit être une référence vault://, jamais la valeur', () => {
    const withSecretValue = {
      nodeId: 't1',
      kind: 'trigger' as const,
      triggerKey: 'wh1',
      webhookSecretRef: 'sk-live-abcdef1234567890',
      capabilities: [],
      tools: [],
      config: {},
    };
    expect(() => buildGoldenRelease({ snapshot: { ...GOLDEN_SNAPSHOT, edges: [], nodes: [withSecretValue] } })).toThrow(/vault:\/\//);
    const withVaultRef = { ...withSecretValue, webhookSecretRef: 'vault://credentials/wh1' };
    expect(() => buildGoldenRelease({ snapshot: { ...GOLDEN_SNAPSHOT, edges: [], nodes: [withVaultRef] } })).not.toThrow();
  });
});

describe('workflowRelease.contract — US-J10-22 C1 (champs optionnels, hash stable)', () => {
  const NODE_ID = '64b2f0c1a2b3c4d5e6f70801';

  it('hash inchangé pour un snapshot existant SANS les nouveaux champs (règle hash stable)', () => {
    const release = buildGoldenRelease();
    expect(release.snapshot.startNodeId).toBeUndefined();
    expect(release.snapshot.inputs).toBeUndefined();
    expect(release.snapshot.inputSource).toBeUndefined();
    expect(release.snapshot.nodes.every((node) => node.enabled === undefined)).toBe(true);
    expect(release.contentHash).toBe(computeReleaseContentHash(GOLDEN_SNAPSHOT));
    // round-trip JSON : reparse identique, hash identique
    const reparsed = WorkflowReleaseSchema.parse(JSON.parse(JSON.stringify(release)));
    expect(reparsed.contentHash).toBe(release.contentHash);
    expect(reparsed).toEqual(release);
  });

  it('accepte startNodeId / inputs / inputSource / enabled quand ils sont valides', () => {
    const snapshot: ReleaseSnapshot = {
      ...GOLDEN_SNAPSHOT,
      edges: [],
      startNodeId: NODE_ID,
      inputSource: 'pinned',
      inputs: [
        {
          relativePath: 'inputs/test/data.json',
          sha256: 'c'.repeat(64),
          contentType: 'application/json',
          sizeBytes: 12,
        },
      ],
      nodes: [{ ...GOLDEN_SNAPSHOT.nodes[0], nodeId: NODE_ID, enabled: false }],
    };
    const release = buildGoldenRelease({ snapshot });
    expect(release.snapshot.startNodeId).toBe(NODE_ID);
    expect(release.snapshot.inputSource).toBe('pinned');
    expect(release.snapshot.inputs?.[0].relativePath).toBe('inputs/test/data.json');
    expect(release.snapshot.nodes[0].enabled).toBe(false);
    expect(release.contentHash).toBe(computeReleaseContentHash(snapshot));
  });

  it('rejette un startNodeId qui ne référence aucun nœud du snapshot', () => {
    const snapshot = { ...GOLDEN_SNAPSHOT, startNodeId: '64b2f0c1a2b3c4d5e6f70999' };
    expect(() => buildGoldenRelease({ snapshot })).toThrow(/startNodeId/);
  });

  it('rejette un startNodeId mal formé (pas un ObjectId) et un inputSource inconnu', () => {
    expect(() => buildGoldenRelease({ snapshot: { ...GOLDEN_SNAPSHOT, startNodeId: 'node-1' } })).toThrow();
    expect(() => buildGoldenRelease({ snapshot: { ...GOLDEN_SNAPSHOT, inputSource: 'livee' as never } })).toThrow();
    expect(() =>
      buildGoldenRelease({
        snapshot: {
          ...GOLDEN_SNAPSHOT,
          inputs: [{ relativePath: '../escape', sha256: 'c'.repeat(64), contentType: 'application/json', sizeBytes: 1 }],
        },
      }),
    ).toThrow(/relative/);
  });

  it('rejette enabled non booléen sur un nœud', () => {
    const node = { ...GOLDEN_SNAPSHOT.nodes[0], enabled: 'oui' as never };
    expect(() => buildGoldenRelease({ snapshot: { ...GOLDEN_SNAPSHOT, nodes: [node] } })).toThrow();
  });
});
