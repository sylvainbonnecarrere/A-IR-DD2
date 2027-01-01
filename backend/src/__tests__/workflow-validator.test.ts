import {
  WorkflowValidator,
  validateWebFetchGuardrails,
  isWebFetchGuardrailsConfigured,
  excludeWebFetchToolWithoutGuardrails,
  scopeWebFetchGuardrailInstanceIds,
  scopeWebFetchGuardrailInstanceIdsFromSnapshot,
  WEB_FETCH_TOOL_CAPABILITY,
} from '../validators/workflow-validator';
import type { IWorkflowNodeV2 } from '../models/WorkflowNodeV2.model';

describe('WorkflowValidator', () => {
  const validator = new WorkflowValidator();

  it('accepts an empty graph and a simple acyclic graph', () => {
    expect(validator.validateGraph([], []).valid).toBe(true);

    const result = validator.validateGraph(
      [
        { _id: 'node-1', nodeType: 'agent', instanceId: 'inst-1' } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>,
        { _id: 'node-2', nodeType: 'agent', instanceId: 'inst-2' } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>,
      ],
      [{ sourceInstanceId: 'inst-1', targetInstanceId: 'inst-2' }],
    );

    expect(result).toEqual({ valid: true, issues: [] });
  });

  it('rejects agent nodes without executable instance references', () => {
    const result = validator.validateGraph(
      [{ _id: 'node-1', nodeType: 'agent', instanceId: undefined } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>],
      [],
    );

    expect(result.valid).toBe(false);
    expect(result.issues[0]).toEqual(expect.objectContaining({ code: 'MISSING_AGENT_INSTANCE' }));
  });

  it('rejects agent nodes bound to instance ids not present in the workflow instance set', () => {
    const result = validator.validateGraph(
      [{ _id: 'node-1', nodeType: 'agent', instanceId: 'inst-2' } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>],
      [],
      ['inst-1'],
      true,
    );

    expect(result.valid).toBe(false);
    expect(result.issues[0]).toEqual(expect.objectContaining({ code: 'MISSING_AGENT_INSTANCE' }));
  });

  it('rejects agent nodes bound to instance ids when the workflow instance set is empty in strict activation mode', () => {
    const result = validator.validateGraph(
      [{ _id: 'node-1', nodeType: 'agent', instanceId: 'inst-2' } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>],
      [],
      [],
      true,
    );

    expect(result.valid).toBe(false);
    expect(result.issues[0]).toEqual(expect.objectContaining({ code: 'MISSING_AGENT_INSTANCE' }));
  });

  it('rejects edges pointing to missing instances', () => {
    const result = validator.validateGraph(
      [{ _id: 'node-1', nodeType: 'agent', instanceId: 'inst-1' } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>],
      [{ sourceInstanceId: 'inst-1', targetInstanceId: 'inst-2' }],
    );

    expect(result.valid).toBe(false);
    expect(result.issues[0]).toEqual(expect.objectContaining({ code: 'BROKEN_EDGE_REFERENCE' }));
  });

  it('rejects cyclic graphs', () => {
    const result = validator.validateGraph(
      [
        { _id: 'node-1', nodeType: 'agent', instanceId: 'inst-1' } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>,
        { _id: 'node-2', nodeType: 'agent', instanceId: 'inst-2' } as unknown as Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>,
      ],
      [
        { sourceInstanceId: 'inst-1', targetInstanceId: 'inst-2' },
        { sourceInstanceId: 'inst-2', targetInstanceId: 'inst-1' },
      ],
    );

    expect(result.valid).toBe(false);
    expect(result.issues[0]).toEqual(expect.objectContaining({ code: 'CYCLE_DETECTED' }));
  });

  it('blocks workflow activation when validator findings are invalid', () => {
    const invalid: import('../validators/workflow-validator').WorkflowValidationResult = {
      valid: false,
      issues: [
        {
          code: 'MISSING_AGENT_INSTANCE',
          message: 'Un nœud agent référence une instance absente du workflow.',
          details: { instanceId: 'inst-404' },
        },
      ],
    };

    expect(() => validator.assertCanActivate(invalid)).toThrow('Workflow IR validation failed');
  });
});

describe('WorkflowValidator — US-J9-05 : garde-fous web_fetch à la publication/activation', () => {
  // import ESM en tête de fichier (ratchet R2 : 0 warning no-require-imports)

  it('accepte une instance sans capability Web Fetch Tool (garde-fou non requis)', () => {
    expect(validateWebFetchGuardrails([{ _id: 'i1', capabilities: ['Chat'], webSearchParams: undefined }])).toEqual([]);
    expect(validateWebFetchGuardrails([])).toEqual([]);
  });

  it('refuse une instance Web Fetch Tool sans allowed_domains ni max_uses (webSearchParams absent)', () => {
    const issues = validateWebFetchGuardrails([{ _id: 'i2', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toEqual(
      expect.objectContaining({
        code: 'WEB_FETCH_GUARDRAILS_MISSING',
        details: expect.objectContaining({ instanceId: 'i2', missing: ['allowed_domains', 'max_uses'] }),
      }),
    );
  });

  it('refuse si allowed_domains est vide même avec max_uses renseigné, et inversement', () => {
    const noDomains = validateWebFetchGuardrails([
      { _id: 'i3', capabilities: [WEB_FETCH_TOOL_CAPABILITY], webSearchParams: { allowed_domains: [], max_uses: 5 } },
    ]);
    expect(noDomains[0]).toEqual(expect.objectContaining({ code: 'WEB_FETCH_GUARDRAILS_MISSING' }));
    expect((noDomains[0].details as { missing: string[] }).missing).toEqual(['allowed_domains']);

    const noMaxUses = validateWebFetchGuardrails([
      { _id: 'i4', capabilities: [WEB_FETCH_TOOL_CAPABILITY], webSearchParams: { allowed_domains: ['example.com'] } },
    ]);
    expect(noMaxUses[0]).toEqual(expect.objectContaining({ code: 'WEB_FETCH_GUARDRAILS_MISSING' }));
    expect((noMaxUses[0].details as { missing: string[] }).missing).toEqual(['max_uses']);
  });

  it('accepte une instance Web Fetch Tool avec allowed_domains non vide ET max_uses >= 1', () => {
    expect(
      validateWebFetchGuardrails([
        {
          _id: 'i5',
          capabilities: [WEB_FETCH_TOOL_CAPABILITY],
          webSearchParams: { allowed_domains: ['example.com', 'docs.example.com'], max_uses: 3 },
        },
      ]),
    ).toEqual([]);
  });

  it('H6(b) — inclut instanceName dans les details de l issue (422 actionnable UI)', () => {
    const issues = validateWebFetchGuardrails([{ _id: 'i6', name: 'Agent Recherche', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }]);
    expect(issues).toHaveLength(1);
    expect(issues[0].details).toEqual(
      expect.objectContaining({ instanceId: 'i6', instanceName: 'Agent Recherche', missing: ['allowed_domains', 'max_uses'] }),
    );
  });
});

describe('H6(a) — helpers d attribution par défaut de la capability Web Fetch Tool', () => {
  it('isWebFetchGuardrailsConfigured : false si webSearchParams absent ou incomplet', () => {
    expect(isWebFetchGuardrailsConfigured(undefined)).toBe(false);
    expect(isWebFetchGuardrailsConfigured({})).toBe(false);
    expect(isWebFetchGuardrailsConfigured({ allowed_domains: [], max_uses: 5 })).toBe(false);
    expect(isWebFetchGuardrailsConfigured({ allowed_domains: ['example.com'] })).toBe(false);
    expect(isWebFetchGuardrailsConfigured({ allowed_domains: ['example.com'], max_uses: 0 })).toBe(false);
  });

  it('isWebFetchGuardrailsConfigured : true si allowed_domains non vide ET max_uses >= 1', () => {
    expect(isWebFetchGuardrailsConfigured({ allowed_domains: ['example.com'], max_uses: 1 })).toBe(true);
    expect(isWebFetchGuardrailsConfigured({ allowed_domains: ['example.com'], max_uses: 5 })).toBe(true);
  });

  it('excludeWebFetchToolWithoutGuardrails : retire la capability si garde-fous non configurés', () => {
    expect(excludeWebFetchToolWithoutGuardrails(['Chat', WEB_FETCH_TOOL_CAPABILITY], undefined)).toEqual(['Chat']);
    expect(excludeWebFetchToolWithoutGuardrails(['Chat', WEB_FETCH_TOOL_CAPABILITY], { allowed_domains: [], max_uses: 5 })).toEqual([
      'Chat',
    ]);
  });

  it('excludeWebFetchToolWithoutGuardrails : conserve la capability si garde-fous configurés', () => {
    expect(
      excludeWebFetchToolWithoutGuardrails(['Chat', WEB_FETCH_TOOL_CAPABILITY], { allowed_domains: ['example.com'], max_uses: 5 }),
    ).toEqual(['Chat', WEB_FETCH_TOOL_CAPABILITY]);
  });

  it('excludeWebFetchToolWithoutGuardrails : ne touche pas aux capabilities sans Web Fetch Tool', () => {
    expect(excludeWebFetchToolWithoutGuardrails(['Chat', 'Function Calling'], undefined)).toEqual(['Chat', 'Function Calling']);
  });
});

// H6(c) — scoping du garde-fou web_fetch au graphe V2 câblé (C1 présente + C2 câblée).
describe('H6(c) R2 — scope C1 seul (PR #213) + validateWebFetchGuardrails scopé', () => {
  const wfInstances = [
    { _id: 'inst-wired', capabilities: [WEB_FETCH_TOOL_CAPABILITY] },
    { _id: 'inst-orphan', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }, // jamais sur le canvas
    { _id: 'inst-isolated', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }, // nœud présent, aucune arête
  ];
  const nodes = [
    { _id: 'node-wired', nodeType: 'agent', instanceId: 'inst-wired' },
    { _id: 'node-isolated', nodeType: 'agent', instanceId: 'inst-isolated' },
    { _id: 'node-trigger', nodeType: 'trigger' },
  ];

  it('C1 : instance référencée par un nœud agent V2 présent = en scope (câblé OU isolé)', () => {
    const scope = scopeWebFetchGuardrailInstanceIds(wfInstances, nodes);
    expect(scope.has('inst-wired')).toBe(true);
    expect(scope.has('inst-isolated')).toBe(true); // R2 : les nœuds isolés s'exécutent → EN scope
    expect(scope.has('inst-orphan')).toBe(false); // orpheline DB seule = hors scope
  });

  it('C1 : les arêtes ne changent PAS le scope (nœud isolé reste en scope même sans arête valide)', () => {
    // R2 : C2 retiré — aucune arête du tout
    const scope = scopeWebFetchGuardrailInstanceIds(wfInstances, nodes);
    expect(scope.has('inst-isolated')).toBe(true);
    // nœud agent sans instanceId : ignoré
    const scope2 = scopeWebFetchGuardrailInstanceIds(wfInstances, [...nodes, { _id: 'node-noinst', nodeType: 'agent' }]);
    expect(scope2.size).toBe(2);
  });

  it('validateWebFetchGuardrails scopé C1 : 422 pour nœud présent (câblé ou isolé) sans garde-fous, silencieux pour orphelin', () => {
    const scope = scopeWebFetchGuardrailInstanceIds(wfInstances, nodes);
    const issues = validateWebFetchGuardrails(wfInstances, scope);
    expect(issues).toHaveLength(2); // inst-wired + inst-isolated
    expect(issues.map((i) => i.details?.instanceId).sort()).toEqual(['inst-isolated', 'inst-wired']);
  });

  it('validateWebFetchGuardrails SANS scope = comportement strict actuel (fail-safe, non-régression — insight-60)', () => {
    // sans second argument : TOUTES les instances sont validées (comportement d'avant H6(c))
    const issues = validateWebFetchGuardrails(wfInstances);
    expect(issues).toHaveLength(3);
  });

  it('validateWebFetchGuardrails scopé : garde-fous configurés sur les nœuds présents = publication OK', () => {
    const instances = [
      { _id: 'inst-wired', capabilities: [WEB_FETCH_TOOL_CAPABILITY], webSearchParams: { allowed_domains: ['example.com'], max_uses: 2 } },
      {
        _id: 'inst-isolated',
        capabilities: [WEB_FETCH_TOOL_CAPABILITY],
        webSearchParams: { allowed_domains: ['example.com'], max_uses: 2 },
      },
      { _id: 'inst-orphan', capabilities: [WEB_FETCH_TOOL_CAPABILITY] },
    ];
    const scope = scopeWebFetchGuardrailInstanceIds(instances, nodes);
    expect(validateWebFetchGuardrails(instances, scope)).toEqual([]);
  });

  it('scope depuis le SNAPSHOT de release : instance résolue via le nœud courant, nœud web_fetch non résolu = fail-closed', () => {
    const snapshotNodes = [
      { nodeId: 'node-wired', kind: 'agent', capabilities: [WEB_FETCH_TOOL_CAPABILITY] },
      { nodeId: 'node-isolated', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }, // kind absent = agent (rétrocompat)
      { nodeId: 'node-deleted', kind: 'agent', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }, // plus dans le brouillon
      { nodeId: 'node-trigger', kind: 'trigger', capabilities: [] },
    ];
    const currentNodes = [
      { _id: 'node-wired', nodeType: 'agent', instanceId: 'inst-wired' },
      { _id: 'node-isolated', nodeType: 'agent', instanceId: 'inst-isolated' },
      { _id: 'node-trigger', nodeType: 'trigger' },
    ];
    const { inScopeInstanceIds, unresolvedWebFetchNodeIds } = scopeWebFetchGuardrailInstanceIdsFromSnapshot(
      snapshotNodes,
      currentNodes,
      new Set(['inst-wired', 'inst-isolated']),
    );
    expect(inScopeInstanceIds.has('inst-wired')).toBe(true);
    expect(inScopeInstanceIds.has('inst-isolated')).toBe(true);
    expect(unresolvedWebFetchNodeIds).toEqual(['node-deleted']); // fail-closed
  });

  it('scope depuis le snapshot : nœud non résolu SANS capability web_fetch = pas d issue fail-closed', () => {
    const snapshotNodes = [{ nodeId: 'node-gone', kind: 'agent', capabilities: ['web_search'] }];
    const { inScopeInstanceIds, unresolvedWebFetchNodeIds } = scopeWebFetchGuardrailInstanceIdsFromSnapshot(snapshotNodes, [], new Set());
    expect(inScopeInstanceIds.size).toBe(0);
    expect(unresolvedWebFetchNodeIds).toEqual([]);
  });

  it('R3 (alerte #213) : nœuds dupliqués sur la MÊME instance — capabilities fusionnées (union), jamais écrasées', () => {
    const snapshotNodes = [
      { nodeId: 'node-a', kind: 'agent', capabilities: [] }, // traité en dernier côté écrasement avant R3
      { nodeId: 'node-b', kind: 'agent', capabilities: [WEB_FETCH_TOOL_CAPABILITY] },
    ];
    const currentNodes = [
      { _id: 'node-a', nodeType: 'agent', instanceId: 'inst-same' },
      { _id: 'node-b', nodeType: 'agent', instanceId: 'inst-same' },
    ];
    const existing = new Set(['inst-same']);
    const { snapshotCapabilitiesByInstanceId, inScopeInstanceIds } = scopeWebFetchGuardrailInstanceIdsFromSnapshot(
      snapshotNodes,
      currentNodes,
      existing,
    );
    expect(inScopeInstanceIds.has('inst-same')).toBe(true);
    // union : web_fetch présent même si le 1er nœud (vide) était posé après
    expect(snapshotCapabilitiesByInstanceId.get('inst-same')).toContain(WEB_FETCH_TOOL_CAPABILITY);
  });

  it('R3 (alerte #213) : instance SUPPRIMÉE de la base mais nœud web_fetch toujours dans le snapshot → fail-closed (unresolved)', () => {
    const snapshotNodes = [{ nodeId: 'node-wired', kind: 'agent', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }];
    const currentNodes = [{ _id: 'node-wired', nodeType: 'agent', instanceId: 'inst-deleted' }];
    const existing = new Set<string>(); // inst-deleted supprimée de AgentInstance
    const { unresolvedWebFetchNodeIds, inScopeInstanceIds } = scopeWebFetchGuardrailInstanceIdsFromSnapshot(
      snapshotNodes,
      currentNodes,
      existing,
    );
    expect(inScopeInstanceIds.has('inst-deleted')).toBe(true); // le nœud existe encore côté graphe
    expect(unresolvedWebFetchNodeIds).toEqual(['node-wired']); // mais l'instance n'existe plus → 422 fail-closed
  });

  it('R3 + critique @02 #218 : existingInstanceIds est REQUIS (TS) — un appel sans set est un fail-open impossible ; set vide = tout nœud web_fetch non résolu est fail-closed', () => {
    const snapshotNodes = [{ nodeId: 'node-gone', kind: 'agent', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }];
    const { unresolvedWebFetchNodeIds } = scopeWebFetchGuardrailInstanceIdsFromSnapshot(snapshotNodes, [], new Set());
    expect(unresolvedWebFetchNodeIds).toEqual(['node-gone']);
  });
});
