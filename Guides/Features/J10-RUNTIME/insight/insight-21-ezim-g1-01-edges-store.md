# Insight 21 — US-EZIM-G1-01 : unifier le graphe canvas et la persistance V2 des edges (Gate 1)

**Date :** 2026-12-17 · **Auteur :** @18-canvas-supervision-ui (relecture revue : @09) · **Gate :** 1 (P0)

## Règles notées

1. **Idempotence par clé client, pas par contrainte d'unicité métier** : `clientEdgeId`
   (uuid v4 généré au `onConnect`) est persisté optionnel **sans défaut** sur
   `WorkflowEdge` avec un index **non unique** `{workflowId, clientEdgeId}`. Un index
   unique sur `(source, target)` aurait interdit le rejeu légitime après suppression ;
   la clé client permet le rejeu tout en détectant le doublon → `409 EDGE_ALREADY_EXISTS`
   avec l'arête existante en payload, et le client re-synchronise (jamais de doublon
   local, jamais d'écrasement silencieux).
2. **Hash de révision stable garanti par contrat + test** : `clientEdgeId` est exclu de
   `computeDraftGraphRevision` (champ optionnel sans défaut zod, `stableStringify`
   ignore `undefined`) — test `workflowsV2Graph.routes.test.ts` « clientEdgeId absent →
   hash de révision stable » vérifie `revisionWith === revisionWithout` (sha256 hex).
   Conséquence : un rejeu d'idempotence ne change jamais la révision du brouillon.
3. **`useDesignStore` seule source, React Flow = projection** : `addEdge` retourne l'id
   (uuid client `edge-…`), `edgeSyncStatus` par edge (`saving|saved|error|conflict`,
   jamais `saved` avant acquittement serveur), `reconcileEdgeId(tempId, serverEdge)` à
   l'acquittement. Le hook mort `useWorkflowData.ts` (382 lignes, double source) est
   **supprimé** ; `WorkflowCanvas.onConnect` délègue à `useEdgePersistenceActions`
   (debounce 500 ms en création authentifiée ; mode guest = localStorage inchangé).
4. **Handles React Flow persistés** : `sourceHandle`/`targetHandle` ajoutés au contrat
   `SnapshotEdgeDoc` + `V2WorkflowEdge` + `transformWorkflowEdgeForFrontend` — la
   relecture après reload rend exactement la connexion tracée (sinon React Flow
   rebranche sur le handle par défaut et le graphe affiché diffère du graphe exécuté).
5. **CodeQL advanced-security ≠ notre job CodeQL** : le commentaire
   `// codeql[js/sql-injection]` + pack `AlertSuppression.ql` ne couvrent que notre job
   CI « CodeQL (javascript-typescript) ». La suite par défaut `github-advanced-security`
   (check-run `CodeQL` de la PR) remonte quand même 1 alerte high `js/sql-injection` sur
   `WorkflowEdge.findOne({…, clientEdgeId: body.clientEdgeId})` — **faux positif**
   (`clientEdgeId` = `z.string().trim().min(1).max(120).uuid()`, scalaire string, jamais
   un objet de requête) → **dismissal manuel requis dans l'onglet Security** (API 403
   pour le token Vibe). Règle : un jour, préférer un vrai type guard (`isUuid(v)`) à un
   commentaire si l'alerte persiste sur d'autres requêtes.

## Preuve

- PR #136, head `89cd8c7` : runs CI `50161718878` + Security `50161718937` **success** ;
  `gh pr checks 136` = 33 pass + 1 skip + 1 fail, le seul fail étant le check-run
  `CodeQL` (app `github-advanced-security`, run `154688176719`) = l'alerte FP ci-dessus.
- Tests branche : routes V2 graph (hash stable, 409 `EDGE_ALREADY_EXISTS`, 400 uuid
  invalide), store `useDesignStore.edges`, hook `useEdgePersistenceActions`, composant
  `WorkflowCanvas.edges-store`.
- Hors scope respecté : 0 écriture legacy `Workflow.nodes/edges`, 0 logique runtime dans
  `V2AgentNode`, aucune route de déploiement touchée.

## Limites / suites

- La synchro par edge couvre création/suppression ; l'**édition** d'edge (label,
  condition) reste à brancher sur `updateEdge` (posé par le store) dans une US suivante.
- Pas de stratégie « 2 onglets simultanés » au-delà du 409 + resync : pas de verrou
  optimiste cross-tab (Socket.IO signale, Mongo fait autorité — conforme EZIM).
