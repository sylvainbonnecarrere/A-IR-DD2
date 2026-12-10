# Insight 13 — Vues Atelier / Supervision : séparer la vue du graphe de la logique runtime (US-J10-09)

## Constat

Le canvas V2 (`WorkflowCanvas` + `V2AgentNode`) était un monolithe éditorial : le même rendu
servait à éditer le brouillon et à observer une release déployée. La règle d'or ARC-1
(#15/#27) interdit toute logique runtime dans `V2AgentNode` — la tentation était grande
d'y coller des badges de run.

## Décision

- **Wrapper, pas modification** : `RuntimeWorkflowNodeRenderer` rend `V2AgentNode` avec ses
  props React Flow inchangées et superpose un `RuntimeNodeOverlay` séparé. Zéro ligne de
  logique runtime ajoutée dans `V2AgentNode` (vérifié par revue + test du wrapper qui
  mocke `V2AgentNode`).
- **État overlay keyed `runId` + `nodeId`** dans un store Zustand dédié
  (`useJ10RunOverlayStore`), avec **dé-dup par `seq` strictement croissant** : un
  `runtime:event` rejoué (reconnexion socket, reconstitution par `GET /api/j10/runs/:runId`)
  est idempotent. C'est le même mécanisme qui rend l'hydration sûre.
- **Deux vues, un store de vue** (`useCanvasViewStore`) : l'aiguillage à l'ouverture est
  une **fonction pure** (`resolveCanvasViewMode`) — testable sans rendu — qui lit le
  déploiement j10 : `active` → Supervision read-only, sinon Atelier. Passer en Atelier ne
  touche jamais à la release active (#19) : le store conserve `activeReleaseId`.
- **Read-only par défense en profondeur** (#20) : props React Flow (`nodesDraggable`,
  `nodesConnectable`, `deleteKeyCode=null`) **et** handlers de mutation gelés
  (`onNodesChange`/`onEdgesChange` filtrent `position`/`remove`/`add`, `onConnect` et
  `onNodeDragStop` no-op) — le serveur refuserait de toute façon, le front rend
  read-only avec bannière.
- **Client j10 unique** (`services/j10RuntimeService.ts`) : gating `isBackendDown()` =
  zéro requête (zéro erreur console), mode invité = zéro requête (aucune route j10 en
  invité), erreurs 401/403/404/409 mappées en résultat discriminé — jamais de throw.

## Pièges évités

- Pagination de la liste des runs sur `(createdAt, _id)` décroissant (pas sur `runId`
  seul) pour rester stable quand deux runs partagent le même `createdAt`.
- `lastEvent` de la liste whitelisté côté serveur (`seq/type/nodeId/status/stage/occurredAt`)
  : aucun payload brut d'event n'est exposé à la liste (les chemins absolus/secrets restent
  exclus du contrat event).
- Historique (#26) : la release affichée est celle portée par le run (`run.releaseId` →
  `GET .../releases`), jamais le brouillon courant — le backend renvoie désormais
  `workflowId` + `releaseId` sur `GET /api/j10/runs/:runId`.

## Suivi

US-J10-10 branche sur `RuntimeNodeOverlay` (état `waiting_human` + input humain) sans
toucher au wrapper ni au store de vue.
