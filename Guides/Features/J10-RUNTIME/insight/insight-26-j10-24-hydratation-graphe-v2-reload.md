# Insight-26 — US-J10-24 : au reload, la topologie vient du graphe V2 canonique, le snapshot ne porte que l'état runtime des agents

## Ce qui a été décidé

- **Split de responsabilité à l'hydratation** : le snapshot workspace (`/api/user/workspace`)
  ne porte que l'état **runtime des agents** (prototypes, instances, messages) ; la **topologie
  du graphe** (tous les nœuds + edges) vient de la lecture canonique `GET
  /api/workflows/:id/v2/graph`, relue à chaque hydratation authentifiée
  (`applyWorkspaceSnapshot` dans `useWorkspaceHydrationOrchestrator`). Avant US-J10-24, le
  snapshot construisait les `v2Nodes` UNIQUEMENT depuis `workspace.agentInstances` — les nœuds
  trigger/event/action posés sur la carte disparaissaient de l'UI au reload (gap §2.10 du rapport
  @09 US-J10-23, validé et résolu ici).
- **Identité des nœuds agent conservée côté snapshot** : les nœuds agent gardent l'id
  `node-<instanceId>` et `data.agent`/`data.agentInstance` (requis par `V2AgentNode` et par le
  store runtime qui clé les messages sur `node-<instanceId>`). Le graphe V2 ne fournit que leur
  **position** (vérité de persistance de la topologie). Dédoublonnage par `instanceId`
  (`data.agentInstance.id` snapshot ↔ `data.instanceId` graphe).
- **Nœuds non-agent ajoutés tels quels depuis le graphe V2** : id bare = `_id` du
  `WorkflowNodeV2`, `nodeData` préservé (`triggerKey`, `schedule`, …) — rendu via
  `projectWorkflowNodeToReactFlowNode` (`type: 'trigger'` → `customTrigger` → `J10TriggerNode`).
- **Edges résolues vers les ids React Flow du store fusionné** : une ref serveur (id de nœud V2
  OU instance legacy) est mappée vers l'id du nœud hydraté (`node-<instanceId>` pour un agent,
  id bare pour un non-agent) ; une edge dont une extrémité ne correspond à aucun nœud hydraté
  est ÉCARTÉE (jamais d'edge pendante). Helper pur et testable :
  `services/workspaceV2GraphMerge.ts` `mergeV2GraphWithSnapshot`.
- **Repli gracieux** : si la lecture du graphe V2 échoue au reload, l'hydratation retombe sur le
  snapshot seul (comportement pré-US-J10-24) — la topologie manquante se répare au reload
  suivant, sans bloquer le boot.
- **Route graphe serveur** : `GET /:id/v2/graph` inclut désormais le `nodeData` de TOUS les types
  non-agent (`toReactFlowNode(node, node.nodeType !== 'agent')`) — nécessaire à l'hydratation des
  nœuds event/action ; `sanitizeNodeData` retire `webhookSecretRef` (test backend US-J10-24).
  Comportement agent inchangé (pas de nodeData). **0 écriture** sur les champs legacy
  `Workflow.nodes/edges` — `useDesignStore` reste la source unique du graphe en édition.

## Règles notées (réutilisables)

- Au reload, **la topologie vient du graphe V2 canonique, le snapshot ne porte que l'état
  runtime** : ne jamais reconstruire la topologie depuis une projection partielle (instances
  seules) — les nœuds non-instance (trigger/event/action) en sont exclus par construction.
- Quand deux sources décrivent le même objet (snapshot vs graphe V2), conserver l'identité la
  plus riche (données agent) et ne prendre de l'autre que ce qu'elle alone possède (position) —
  dédoublonner par la clé métier (`instanceId`), pas par l'id technique.
- Une edge dont une extrémité n'a pas de nœud hydraté doit être filtrée à l'hydratation, pas
  laissée pendante dans React Flow.
- Lecture canonique d'un graphe : réutiliser les clients de service existants
  (`WorkflowNodeService.getNodesByWorkflow` / `WorkflowEdgeService.getEdgesByWorkflow`) plutôt
  que d'ajouter un endpoint — et prévoir le repli sur l'ancienne source en cas d'échec.
- Un `nodeData` exposé par une route de lecture doit passer par le sanitizer existant
  (`webhookSecretRef` retiré) — testé avec une valeur `vault://` factice.
- **Un trigger a SON nœud V2 auto-créé et lié depuis #147** (`trigger.nodeId`, nœud créé dans la
  route de création du trigger) : ne JAMAIS recréer un nœud pour un trigger existant — synchroniser
  le nœud lié (relu du graphe V2 canonique) dans le store. Recréer produisait un doublon même
  `triggerKey`, révélé au reload par l'hydratation US-J10-24 (deux nœuds restaurés → testids en
  violation strict Playwright). E2E : assertr `toHaveCount(1)` par scheduler après reload.

## Propositions d'amélioration (à arbitrer)

1. Fusionner les deux GET `/v2/graph` en un seul appel groupé (`nodes` + `edges`) côté service
   client (actuellement `Promise.all` des deux méthodes canoniques — même URL twice).
2. Étendre l'hydratation au **changement de workflow** (pas seulement au reload/resume) si le
   parcours multi-workflow US-J10-25 le nécessite.
