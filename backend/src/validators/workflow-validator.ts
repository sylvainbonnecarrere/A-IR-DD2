import { AgentInstance } from '../models/AgentInstance.model';
import { WorkflowEdge } from '../models/WorkflowEdge.model';
import { IWorkflowNodeV2, WorkflowNodeV2 } from '../models/WorkflowNodeV2.model';

/**
 * US-J9-05 : valeur de la capability front `LLMCapability.WebFetchTool`
 * (`types.ts`) déclarée sur une instance d'agent quand son provider/modèle
 * expose l'outil natif `web_fetch` — dupliquée ici pour garder le validateur
 * sans dépendance front (domaine backend pur).
 */
export const WEB_FETCH_TOOL_CAPABILITY = 'Web Fetch Tool';

export type WorkflowValidationIssueCode =
  'MISSING_AGENT_INSTANCE' | 'BROKEN_EDGE_REFERENCE' | 'CYCLE_DETECTED' | 'WEB_FETCH_GUARDRAILS_MISSING' | 'WEB_FETCH_INSTANCE_UNRESOLVED';

export interface WorkflowValidationIssue {
  code: WorkflowValidationIssueCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface WorkflowValidationResult {
  valid: boolean;
  issues: WorkflowValidationIssue[];
}

export class WorkflowValidationError extends Error {
  constructor(public readonly issues: WorkflowValidationIssue[]) {
    super('Workflow IR validation failed');
    this.name = 'WorkflowValidationError';
  }
}

/** Forme minimale d'une instance pour le contrôle des garde-fous web_fetch. */
export interface WebFetchGuardrailInstance {
  _id?: unknown;
  /** H6(b) : nom de l'instance — rend le 422 actionnable dans l'UI (message nommé). */
  name?: unknown;
  capabilities?: unknown;
  webSearchParams?: unknown;
}

/** Champs manquants des garde-fous web_fetch pour des webSearchParams donnés (règle US-J9-05). */
function webFetchGuardrailMissing(webSearchParams: unknown): string[] {
  const params =
    webSearchParams && typeof webSearchParams === 'object'
      ? (webSearchParams as { allowed_domains?: unknown; max_uses?: unknown })
      : undefined;
  const allowedDomains = Array.isArray(params?.allowed_domains) ? (params.allowed_domains as unknown[]).length : 0;
  const maxUses = typeof params?.max_uses === 'number' ? params.max_uses : undefined;
  const missing: string[] = [];
  if (allowedDomains === 0) missing.push('allowed_domains');
  if (maxUses === undefined || maxUses < 1) missing.push('max_uses');
  return missing;
}

/**
 * H6(a) : true si les garde-fous web_fetch sont configurés
 * (`allowed_domains` non vide ET `max_uses >= 1`). Fonction pure.
 */
export function isWebFetchGuardrailsConfigured(webSearchParams: unknown): boolean {
  return webFetchGuardrailMissing(webSearchParams).length === 0;
}

/**
 * H6(a) : ne pas attribuer par DÉFAUT la capability 'Web Fetch Tool' sans garde-fous
 * configurés. Renvoie les capabilities sans 'Web Fetch Tool' quand les
 * webSearchParams ne satisfont pas les garde-fous ; sinon les capabilities
 * inchangées. Fonction pure — utilisée par la création d'instance d'agent
 * (attribution par fallback prototype, `agent-instances.routes.ts`).
 * Un choix EXPLICITE du frontend de conserver la capability est respecté :
 * le 422 `WEB_FETCH_GUARDRAILS_MISSING` de publication sera alors actionnable
 * dans l'UI (H6(b)). Garde-fou de publication non affaibli.
 */
export function excludeWebFetchToolWithoutGuardrails(capabilities: string[], webSearchParams: unknown): string[] {
  if (!capabilities.includes(WEB_FETCH_TOOL_CAPABILITY)) return capabilities;
  if (isWebFetchGuardrailsConfigured(webSearchParams)) return capabilities;
  return capabilities.filter((capability) => capability !== WEB_FETCH_TOOL_CAPABILITY);
}

/** Forme minimale d'un nœud V2 pour le scoping des garde-fous web_fetch (H6(c)). */
export interface WebFetchGuardrailNode {
  _id?: unknown;
  nodeType?: unknown;
  instanceId?: unknown;
}

/** Forme minimale d'un nœud de snapshot de release pour le scoping H6(c) R2. */

export interface WebFetchGuardrailSnapshotNode {
  nodeId?: unknown;
  kind?: unknown;
  capabilities?: unknown;
}

/**
 * H6(c) R2 (amendement validé @02, PR #213) : scope du garde-fou web_fetch = **C1 seul**.
 * Une instance est « en scope » ssi référencée par au moins un nœud agent V2 **présent**
 * du workflow (`nodeType: 'agent'`, `instanceId`). Les arêtes ne participent PAS au
 * critère : les nœuds isolés sont conservés dans les snapshots (`isolatedNodesPolicy`
 * défaut 'warn') et exécutés par l'orchestrateur (`edges.length === 0` → prêt,
 * `graphRunOrchestrator.ts`), donc « isolé = non exécutable » est faux — C2 était un
 * faux négatif de sécurité (arbitrage @09, écart n°2 avis @03 PR #212).
 * Seules les instances orphelines en DB (aucun nœud) restent hors scope.
 * Fonction pure. Renvoie l'ensemble des ids d'instances en scope.
 */

export function scopeWebFetchGuardrailInstanceIds(instances: WebFetchGuardrailInstance[], nodes: WebFetchGuardrailNode[]): Set<string> {
  // C1 : instanceId -> nœuds agents qui la référencent (présence seule, arêtes ignorées)
  const agentInstanceIds = new Set<string>();
  for (const node of nodes) {
    if (node.nodeType !== 'agent' || node.instanceId == null) continue;
    agentInstanceIds.add(String(node.instanceId));
  }

  const inScope = new Set<string>();
  for (const instance of instances) {
    if (agentInstanceIds.has(String(instance._id))) inScope.add(String(instance._id));
  }
  return inScope;
}

/**
 * H6(c) R2 : scope du garde-fou web_fetch calculé sur le **snapshot d'une release**
 * (chemin `activate` avec `releaseId`) — jamais sur le brouillon courant.
 * Le snapshot fige les nœuds (`nodeId`) mais pas les `instanceId` : ils sont résolus
 * via les nœuds V2 courants (le `nodeId` du snapshot = `_id` du `WorkflowNodeV2`).
 * **Fail-closed** : un nœud agent du snapshot déclarant la capability 'Web Fetch Tool'
 * dont l'instance n'est plus résolvable (nœud supprimé du brouillon après publication)
 * est rapporté dans `unresolvedWebFetchNodeIds` → l'appelant émet une issue 422.
 * Fonction pure.
 */

export interface WebFetchGuardrailReleaseScope {
  inScopeInstanceIds: Set<string>;
  /** Capabilities EFFECTIVES du snapshot par instanceId résolue — le graphe réellement
   * activé est le snapshot de la release (immuable), pas le brouillon courant. */
  snapshotCapabilitiesByInstanceId: Map<string, unknown[]>;
  /** Nœuds agent web_fetch du snapshot dont l'instance n'est plus résolvable — fail-closed. */
  unresolvedWebFetchNodeIds: string[];
}

export function scopeWebFetchGuardrailInstanceIdsFromSnapshot(
  snapshotNodes: ReadonlyArray<WebFetchGuardrailSnapshotNode>,
  nodes: WebFetchGuardrailNode[],
  // R3 + critique @02 #218 : param REQUIS — optionnel = fail-open silencieux quand absent.
  existingInstanceIds: ReadonlySet<string>,
): WebFetchGuardrailReleaseScope {
  const instanceIdByNodeId = new Map<string, string>();
  for (const node of nodes) {
    if (node.nodeType !== 'agent' || node.instanceId == null || node._id == null) continue;
    instanceIdByNodeId.set(String(node._id), String(node.instanceId));
  }

  const inScopeInstanceIds = new Set<string>();
  const snapshotCapabilitiesByInstanceId = new Map<string, unknown[]>();
  const unresolvedWebFetchNodeIds: string[] = [];
  for (const snapshotNode of snapshotNodes) {
    if ((snapshotNode.kind ?? 'agent') !== 'agent' || snapshotNode.nodeId == null) continue;
    const nodeId = String(snapshotNode.nodeId);
    const capabilities = Array.isArray(snapshotNode.capabilities) ? (snapshotNode.capabilities as unknown[]) : [];
    const instanceId = instanceIdByNodeId.get(nodeId);
    const hasWebFetch = capabilities.includes(WEB_FETCH_TOOL_CAPABILITY);
    if (instanceId !== undefined) {
      inScopeInstanceIds.add(instanceId);
      // Lot R3 (alerte revue sécurité #213) : nœuds dupliqués résolvant la MÊME
      // instance — on fusionne (union) les capabilities, jamais d'écrasement :
      // un seul nœud web_fetch suffit à soumettre l'instance au garde-fou.
      const merged = new Set([...(snapshotCapabilitiesByInstanceId.get(instanceId) ?? []), ...capabilities]);
      snapshotCapabilitiesByInstanceId.set(instanceId, [...merged]);
      // Lot R3 : instance supprimée de la base après publication -> le nœud du
      // snapshot déclarant web_fetch reste fail-closed (422), jamais ignoré.
      if (hasWebFetch && !existingInstanceIds.has(instanceId)) {
        unresolvedWebFetchNodeIds.push(nodeId);
      }
      continue;
    }
    if (hasWebFetch) unresolvedWebFetchNodeIds.push(nodeId);
  }
  return { inScopeInstanceIds, snapshotCapabilitiesByInstanceId, unresolvedWebFetchNodeIds };
}

/**
 * US-J9-05 : garde-fous `web_fetch` à la publication/activation d'un workflow.
 * Toute instance d'agent dont les capabilities déclarent l'outil natif
 * `web_fetch` (`Web Fetch Tool`) doit avoir des garde-fous configurés :
 * `webSearchParams.allowed_domains` non vide ET `webSearchParams.max_uses >= 1`.
 * H6(c) R2 : `inScopeInstanceIds` optionnel — si fourni, seules les instances du scope
 * (graphe V2 présent, C1 — `scopeWebFetchGuardrailInstanceIds`) sont validées ; si ABSENT,
 * comportement strict actuel (toutes les instances) — fail-safe pour tout appelant.
 * Fonction pure — testée unitairement ; branchée sur `validateActivation`
 * (bloquant avant les runs autonomes J10).
 */
export function validateWebFetchGuardrails(
  instances: WebFetchGuardrailInstance[],
  inScopeInstanceIds?: ReadonlySet<string>,
): WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = [];

  for (const instance of instances) {
    // H6(c) R2 : scoping au graphe V2 présent (C1) — hors scope = ignorée (orphelins DB).
    if (inScopeInstanceIds && !inScopeInstanceIds.has(String(instance._id))) continue;
    const capabilities = Array.isArray(instance.capabilities) ? (instance.capabilities as unknown[]) : [];
    if (!capabilities.includes(WEB_FETCH_TOOL_CAPABILITY)) continue;

    const missing = webFetchGuardrailMissing(instance.webSearchParams);

    if (missing.length > 0) {
      issues.push({
        code: 'WEB_FETCH_GUARDRAILS_MISSING',
        message: `L'agent utilise l'outil web_fetch : les garde-fous ${missing.join(' + ')} sont obligatoires (webSearchParams) avant publication/activation.`,
        details: {
          instanceId: instance._id?.toString?.() ?? String(instance._id ?? ''),
          // H6(b) : nom de l'instance pour un message 422 actionnable dans l'UI.
          instanceName: typeof instance.name === 'string' && instance.name.length > 0 ? instance.name : undefined,
          missing,
        },
      });
    }
  }

  return issues;
}

export class WorkflowValidator {
  async selfHealStaleAgentReferences(workflowId: string, userId: string): Promise<{ removedNodeCount: number; removedEdgeCount: number }> {
    const [nodes, edges, instances] = await Promise.all([
      WorkflowNodeV2.find({ workflowId, ownerId: userId }).lean(),
      WorkflowEdge.find({ workflowId, userId }).lean(),
      AgentInstance.find({ workflowId, userId }).select('_id').lean(),
    ]);

    const validInstanceIds = new Set(instances.map((instance) => instance._id.toString()));
    const staleNodeIds = nodes
      .filter((node) => node.nodeType === 'agent' && !!node.instanceId && !validInstanceIds.has(node.instanceId.toString()))
      .map((node) => node._id.toString());

    const staleEdgeIds = edges
      .filter((edge) => {
        const sourceId = edge.sourceInstanceId?.toString();
        const targetId = edge.targetInstanceId?.toString();
        return !sourceId || !targetId || !validInstanceIds.has(sourceId) || !validInstanceIds.has(targetId);
      })
      .map((edge) => edge._id?.toString?.() ?? String(edge._id));

    if (staleNodeIds.length > 0) {
      await WorkflowNodeV2.deleteMany({ _id: { $in: staleNodeIds } });
    }

    if (staleEdgeIds.length > 0) {
      await WorkflowEdge.deleteMany({ _id: { $in: staleEdgeIds } });
    }

    return {
      removedNodeCount: staleNodeIds.length,
      removedEdgeCount: staleEdgeIds.length,
    };
  }

  async validateActivation(workflowId: string, userId: string): Promise<WorkflowValidationResult> {
    const [nodes, edges, instances] = await Promise.all([
      WorkflowNodeV2.find({ workflowId, ownerId: userId }).lean(),
      WorkflowEdge.find({ workflowId, userId }).lean(),
      AgentInstance.find({ workflowId, userId }).select('_id name capabilities webSearchParams').lean(),
    ]);

    const graphResult = this.validateGraph(
      nodes,
      edges,
      instances.map((instance) => instance._id.toString()),
      true,
    );

    // US-J9-05 + H6(c) : garde-fous web_fetch bloquants à l'activation/publication —
    // un workflow publié avec l'outil web_fetch sans `allowed_domains` ni
    // `max_uses` configurés est refusé (bloquant avant les runs autonomes J10).
    // Scope H6(c) = C1 : seules les instances référencées par ≥1 nœud agent V2 présent
    // sont validées (nœuds isolés inclus — ils s'exécutent) ; nodes déjà chargés
    // ci-dessus — état courant, recalculé à chaque appel, jamais de cache.
    const guardrailIssues = validateWebFetchGuardrails(instances, scopeWebFetchGuardrailInstanceIds(instances, nodes));

    return {
      valid: graphResult.valid && guardrailIssues.length === 0,
      issues: [...graphResult.issues, ...guardrailIssues],
    };
  }

  assertCanActivate(result: WorkflowValidationResult): void {
    if (!result.valid) {
      throw new WorkflowValidationError(result.issues);
    }
  }

  validateGraph(
    nodes: Array<Pick<IWorkflowNodeV2, '_id' | 'nodeType' | 'instanceId'>>,
    edges: Array<{
      _id?: unknown;
      // US-J10-15 : arêtes V2 référençant des nœuds (sourceNodeId/targetNodeId) ou legacy des instances.
      sourceInstanceId?: { toString(): string } | string;
      targetInstanceId?: { toString(): string } | string;
      sourceNodeId?: { toString(): string } | string;
      targetNodeId?: { toString(): string } | string;
      sourceHandle?: string;
      targetHandle?: string;
    }>,
    existingInstanceIds: string[] = [],
    requireExistingInstanceIds: boolean = false,
  ): WorkflowValidationResult {
    const issues: WorkflowValidationIssue[] = [];

    const agentInstanceIds = new Set<string>(existingInstanceIds);
    nodes.forEach((node) => {
      if (node.nodeType !== 'agent') {
        return;
      }

      const instanceId = node.instanceId?.toString();

      if (!instanceId) {
        issues.push({
          code: 'MISSING_AGENT_INSTANCE',
          message: 'Un nœud agent ne référence aucune instance exécutable.',
          details: { nodeId: node._id?.toString?.() ?? String(node._id) },
        });
        return;
      }

      if (requireExistingInstanceIds && !agentInstanceIds.has(instanceId)) {
        issues.push({
          code: 'MISSING_AGENT_INSTANCE',
          message: 'Un nœud agent référence une instance absente du workflow.',
          details: {
            nodeId: node._id?.toString?.() ?? String(node._id),
            instanceId,
          },
        });
        return;
      }

      agentInstanceIds.add(instanceId);
    });

    const adjacency = new Map<string, Set<string>>();
    const validEdges: Array<{ source: string; target: string }> = [];

    // US-J10-15 : extrémités valides = instance existante OU nœud V2 existant.
    const nodeIds = new Set(nodes.map((node) => node._id?.toString?.() ?? String(node._id)));

    edges.forEach((edge) => {
      const source = (edge.sourceNodeId ?? edge.sourceInstanceId)?.toString();
      const target = (edge.targetNodeId ?? edge.targetInstanceId)?.toString();

      if (
        !source ||
        !target ||
        !(agentInstanceIds.has(source) || nodeIds.has(source)) ||
        !(agentInstanceIds.has(target) || nodeIds.has(target))
      ) {
        issues.push({
          code: 'BROKEN_EDGE_REFERENCE',
          message: 'Une connexion référence une instance source ou cible absente du workflow.',
          details: { sourceInstanceId: source, targetInstanceId: target },
        });
        return;
      }

      validEdges.push({ source, target });
      const targets = adjacency.get(source) ?? new Set<string>();
      targets.add(target);
      adjacency.set(source, targets);
    });

    const visited = new Set<string>();
    const visiting = new Set<string>();

    const detectCycle = (nodeId: string): boolean => {
      if (visiting.has(nodeId)) {
        return true;
      }
      if (visited.has(nodeId)) {
        return false;
      }

      visiting.add(nodeId);
      const targets = adjacency.get(nodeId);
      if (targets) {
        for (const target of targets) {
          if (detectCycle(target)) {
            return true;
          }
        }
      }

      visiting.delete(nodeId);
      visited.add(nodeId);
      return false;
    };

    for (const instanceId of agentInstanceIds) {
      if (detectCycle(instanceId)) {
        issues.push({
          code: 'CYCLE_DETECTED',
          message: 'Le graphe contient un cycle interdit pour l’activation du workflow.',
          details: { edgeCount: validEdges.length },
        });
        break;
      }
    }

    return {
      valid: issues.length === 0,
      issues,
    };
  }
}
