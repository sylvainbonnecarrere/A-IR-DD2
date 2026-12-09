# Insight-06 — Persistance V2 des liens du graphe + brouillon (US-J10-15)

## Ce qui a été décidé

- **L'arête V2 canonique référence des NŒUDS** (`WorkflowEdge.sourceNodeId`/`targetNodeId`,
  ref `WorkflowNodeV2`), pas des instances — conforme au contrat US-J10-14
  (`ReleaseSnapshotEdgeSchema.sourceNodeId/targetNodeId`) et à la sémantique React Flow
  (les liens du canvas connectent des ids de nœuds). Les champs legacy
  `sourceInstanceId`/`targetInstanceId` (migration 008) restent lisibles mais ne sont plus
  requis ; `GET /:id/v2/graph` retombe sur eux en repli.
- **Validation à l'écriture via le contrat** : `validateReleaseSnapshotGraph` (domain/,
  lecture seule) est appelé côté serveur avec le graphe courant + l'arête candidate →
  `422 INVALID_GRAPH_EDGE` avec issues explicites ; la boucle `source === target` est
  rejetée explicitement (le contrat ne la couvre pas). Doublon → index unique partiel →
  `409 DUPLICATE_GRAPH_EDGE` (création idempotente).
- **Transactions avec repli standalone** : `withGraphTransaction` — session Mongo sur
  replica set (rollback réel), exécution séquentielle hors session sur standalone (CI =
  `mongo:6.0` standalone). Sur standalone, l'observable « échec partiel → aucune
  écriture » est garanti par **validate-first** (toutes les validations avant la 1re
  écriture), testé par le scénario 422 brouillon.
- **`draftRevision` optionnel SANS défaut** sur `Workflow` et `WorkflowNodeV2` (trim,
  max 120 — bornes du contrat run J10) : aucun impact sur les documents existants, et
  le `contentHash` des releases existantes est inchangé (règle US-J10-14 : tout nouveau
  champ de contrat reste optionnel sans défaut zod).
- **Zéro régression invité** : `WorkflowEdgeService`/`WorkflowNodeService` ne touchent
  le localStorage qu'en mode guest ; en authentifié ils appellent les routes V2
  (plus de `throw « Deprecated V1 »`) et exigent un `workflowId` (erreur claire sinon).

## Règles notées (réutilisables)

- Toute mutation de graphe V2 passe par une route canonique transactionnelle avec
  ownership `requireOwnershipAsync` → 403 ; la validation référentielle (edges→nœuds)
  est faite à l'écriture via le contrat domaine, jamais confiance au producteur.
- Un sous-document Mongoose ne se spread pas tel quel dans une réponse JSON
  (`$__` interne) → `toObject()` / champs scalaires (`position: { x, y }`).
- Standalone ≠ replica set : ne jamais supposer les transactions ; écrire validate-first
  pour que l'invariant « pas d'écriture partielle » tienne dans les deux cas.
- La migration qui ajoute un index unique partiel doit exclure les documents legacy
  (`partialFilterExpression` sur la présence des nouveaux champs).
