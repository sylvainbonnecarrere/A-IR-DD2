# Runbook US-J10-15 — Persistance V2 des liens du graphe + brouillon (draftRevision)

## 1. Migration (idempotente)

```bash
cd backend
npm run migrate:j10-graph-v2     # = node --env-file=.env --import tsx src/migrations/011_workflow_v2_edges_draft.ts up
```

Effets (rejouable sans effet de bord au 2e passage) :

- `syncIndexes()` sur `workflow_edges`, `workflow_nodes_v2`, `workflows` — crée notamment
  l'index unique partiel `workflow_edges` sur `(workflowId, sourceNodeId, targetNodeId, sourceHandle, targetHandle)`
  (les arêtes legacy sans nœuds sont exclues du filtre partiel) + index `(workflowId, sourceNodeId)` / `(workflowId, targetNodeId)` ;
- **validation des arêtes existantes** : chaque extrémité doit résoudre vers un nœud V2 existant
  (`sourceNodeId`/`targetNodeId` → `workflow_nodes_v2._id`, repli legacy `sourceInstanceId`/`targetInstanceId`
  → nœud dont `instanceId` correspond) ; les arêtes orphelines sont supprimées et loggées
  (`[Migration 011] arête orpheline supprimée`).

Vérification :

```bash
mongosh "$MONGODB_URI" --quiet --eval 'db.workflow_edges.getIndexes().forEach(i => print(i.name, JSON.stringify(i.key), JSON.stringify(i.partialFilterExpression ?? null)))'
# attendu : index unique partiel présent sur sourceNodeId/targetNodeId
```

## 2. Nouvelles routes V2 (authentifiées, ownership `requireOwnershipAsync` → 403 non-owner)

| Route | Rôle | Codes |
|---|---|---|
| `POST /api/workflows/:id/v2/nodes` | création nœud V2 (transaction) | 201 / 400 / 403 / 404 |
| `PUT /api/workflows/:id/v2/nodes/:nodeId` | remplacement champs mutables (transaction) | 200 / 400 / 403 / 404 |
| `DELETE /api/workflows/:id/v2/nodes/:nodeId` | cascade existante (edges incluses désormais par nœud) | 200 / 403 / 404 |
| `POST /api/workflows/:id/v2/edges` | création arête (refs nœuds, validation contrat US-J10-14) | 201 / 400 / 403 / 404 / **422** edge invalide / **409** doublon |
| `PUT /api/workflows/:id/v2/edges/:edgeId` | mise à jour arête (mêmes validations) | 200 / 400 / 403 / 404 / **422** |
| `DELETE /api/workflows/:id/v2/edges/:edgeId` | suppression arête (transaction) | 200 / 403 / 404 |
| `PUT /api/workflows/:id/draft` | brouillon : `draftRevision` workflow + nœuds (transaction) | 200 / 400 / 403 / 404 / **422** nœud inconnu |
| `GET /api/workflows/:id/v2/graph` | lecture inchangée (rétro-compatible) + `draftRevision` exposé | 200 / 403 / 404 |

Transactions : session Mongo quand le déploiement la supporte (replica set) ; repli hors session
sur Mongo standalone (même pattern que `createInstance`/`deleteNode`). En cas d'échec partiel,
aucune écriture n'est persistée (validation avant écriture + rollback transactionnel).

## 3. QA manuel (DoD §8)

1. Connecté : créer un lien entre deux nœuds → `201`, recharger le workflow →
   `GET /:id/v2/graph` contient l'edge (`edges[0].source/target` = ids des nœuds).
2. Edge vers un nœud supprimé → `422 INVALID_GRAPH_EDGE` (et aucune arête persistée).
3. Boucle (source === target) → `422` ; doublon → `409`.
4. Autre utilisateur → `403 OWNERSHIP_DENIED` sur toutes les mutations.
5. Invité → aucune route appelée, `guest_workflow_edges_v1` en localStorage (inchangé).
6. Brouillon : `PUT /:id/draft { draftRevision: "draft-x", nodes: [{ nodeId, draftRevision }] }` → `200`,
   relu via `GET /:id/v2/graph` (`workflow.draftRevision`) ; nœud inconnu → `422` et aucun brouillon modifié.
