import {
  WorkflowValidator,
  validateWebFetchGuardrails,
  isWebFetchGuardrailsConfigured,
  excludeWebFetchToolWithoutGuardrails,
  scopeWebFetchGuardrailInstanceIds,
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
describe('H6(c) — scopeWebFetchGuardrailInstanceIds + validateWebFetchGuardrails scopé', () => {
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
  const wiredEdges = [{ sourceNodeId: 'node-wired', targetNodeId: 'node-trigger' }];

  it('C1+C2 : instance sur nœud câblé en scope, orpheline et isolée hors scope', () => {
    const scope = scopeWebFetchGuardrailInstanceIds(wfInstances, nodes, wiredEdges);
    expect(scope.has('inst-wired')).toBe(true);
    expect(scope.has('inst-orphan')).toBe(false);
    expect(scope.has('inst-isolated')).toBe(false);
  });

  it('arête legacy (sourceInstanceId) exclue du scope V2 canonique', () => {
    const scope = scopeWebFetchGuardrailInstanceIds(wfInstances, nodes, [
      { sourceInstanceId: 'inst-isolated', targetInstanceId: 'inst-wired' } as never,
    ]);
    expect(scope.has('inst-isolated')).toBe(false);
    expect(scope.has('inst-wired')).toBe(false);
  });

  it('arête vers un nœud absent exclue ; instance avec 2 nœuds dont 1 câblé en scope', () => {
    const scope = scopeWebFetchGuardrailInstanceIds(
      [{ _id: 'inst-2nodes', capabilities: [WEB_FETCH_TOOL_CAPABILITY] }],
      [
        { _id: 'n1', nodeType: 'agent', instanceId: 'inst-2nodes' },
        { _id: 'n2', nodeType: 'agent', instanceId: 'inst-2nodes' },
        { _id: 'n3', nodeType: 'trigger' },
      ],
      [
        { sourceNodeId: 'n1', targetNodeId: 'n3' },
        { sourceNodeId: 'n2', targetNodeId: 'nX-absent' },
      ],
    );
    expect(scope.has('inst-2nodes')).toBe(true); // n1 câblé suffit
  });

  it('validateWebFetchGuardrails scopé : 422 pour câblé sans garde-fous, silencieux pour orphelin/isolé', () => {
    const scope = scopeWebFetchGuardrailInstanceIds(wfInstances, nodes, wiredEdges);
    const issues = validateWebFetchGuardrails(wfInstances, scope);
    expect(issues).toHaveLength(1);
    expect(issues[0].details).toEqual(expect.objectContaining({ instanceId: 'inst-wired' }));
  });

  it('validateWebFetchGuardrails SANS scope = comportement strict actuel (fail-safe, non-régression)', () => {
    // sans second argument : TOUTES les instances sont validées (comportement d'avant H6(c))
    const issues = validateWebFetchGuardrails(wfInstances);
    expect(issues).toHaveLength(3);
  });

  it('validateWebFetchGuardrails scopé : garde-fous configurés sur le nœud câblé = publication OK', () => {
    const instances = [
      { _id: 'inst-wired', capabilities: [WEB_FETCH_TOOL_CAPABILITY], webSearchParams: { allowed_domains: ['example.com'], max_uses: 2 } },
      { _id: 'inst-orphan', capabilities: [WEB_FETCH_TOOL_CAPABILITY] },
    ];
    const scope = scopeWebFetchGuardrailInstanceIds(instances, nodes, wiredEdges);
    expect(validateWebFetchGuardrails(instances, scope)).toEqual([]);
  });
});
