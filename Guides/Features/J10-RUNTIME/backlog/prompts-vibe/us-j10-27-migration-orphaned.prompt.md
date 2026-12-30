# Prompt Vibe — US-J10-27 : migration « orphaned » des instances legacy sans prototype (insight-30 A4)

> **PRÊT — lancer depuis le dernier `origin/main`** (post-#155 : Gate 1 VALIDÉ `b65d6d7`, US-J10-26 livrée — `prototypeId` requis à la création).
> **Source** : `insight/insight-30-j10-26-snapshot-guardrails.md` §A4 (faisabilité évaluée en revue : faisable, ~1 US, additif) + `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md`. **Gate 1 est VALIDÉ** — ce lot est autorisé en parallèle (ne touche pas le parcours).
> Agents : **`@15-architecte-bdd-j10`** (lead) + **`@03-backend`** + **`@16-ops-migrations`** + **`@18-canvas-supervision-ui`** + **`@08-testeur-e2e`**.
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/j10-27-orphaned-<suffix>`, 6 locales, CI verte au head, ≥1 insight, DoD §8, testids stables.

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/j10-27-orphaned-<suffix> origin/main`.
2. Lire insight-30 §A4 et vérifier au head réel :
   - modèle `backend/src/models/AgentInstance.model.ts` (`prototypeId`/`prototypeVersion` optionnels) ;
   - usecase `createWorkflowInstance.usecase.ts` (depuis #155 : `prototypeId` requis côté route zod) ;
   - migrations existantes : `backend/src/migrations/` (numérotation, pattern `014` vault de #147) — standalone ≠ replica set, validate-first ;
   - hydratation canvas : `hooks/useWorkspaceHydrationOrchestrator.ts` + `services/workspaceV2GraphMerge.ts` (nœuds agent sans instance valide) ;
   - `releaseSnapshotBuilder.buildAgentNode` (issues sur instance sans prototype — désormais bloquantes côté run/release depuis #155).

## 1. Migration additive idempotente

1. Nouvelle migration numérotée (suivre le pattern existant) : marquer `snapshotStatus: 'orphaned'` (champ additif, défaut `undefined`/`'ok'`) sur les `AgentInstance` dont `prototypeId` est absent/invalide. **Idempotente** (rejouable), **sans perte de données**, validate-first, testée sur Mongo standalone (memory server) comme les autres.
2. AUCUN changement de contrat cassant : `workflowRun.contract.ts`, contrats V2 inchangés (additifs uniquement, champs optionnels SANS default zod — hash stable).

## 2. Comportement UI/backend après migration

1. Backend : les instances `orphaned` produisent l'issue de snapshot explicite (déjà le cas depuis #155) — vérifier le libellé ; aucune route ne les « répare » silencieusement.
2. Front : au chargement du canvas, un nœud agent lié à une instance `orphaned` s'affiche **cassé** (badge/état explicite, testid `j10-agent-node-orphaned-<nodeId>`) avec CTA « rattacher un prototype » (création d'instance from-prototype) — jamais supprimé silencieusement.
3. Optionnel si simple : rendre `prototypeId` `required: true` dans le schéma Mongoose **après** la migration (les docs legacy ayant été marqués) — uniquement si la migration couvre 100 % des docs ; sinon laisser optionnel avec commentaire.

## 3. Tests obligatoires

- Migration : idempotence (2 exécutions = même état), marquage correct, 0 perte ; test sur memory server.
- Routes : instance orphaned → issue bloquante 422 `RUN_GRAPH_INVALID` (déjà #155 — non-régression).
- Composant : nœud orphelin affiché cassé + CTA ; hydratation au reload (US-J10-24) conserve l'état cassé.
- E2E non-régression : parcours Gate 1 (`j10-e2e-gate1-parcours`) et `EZIM.UX.j10-23` verts (testids stables).

## 4. Documents et livraison

1. insight-30 §A4 marqué « résolu par US-J10-27 (PR #N) » ; ≥1 insight (règle : migration = additive + idempotente + testée standalone, jamais silencieuse).
2. README prompts + §10 côté revue. PR ready au 1er push, CI verte au head.

## 5. Hors scope

- Gates 2-5 (cadrage séparé) ; changement de schéma cassant ; suppression de données ; US-SEC ; rate limiter lecture/mutation (A3 insight-27) ; provisioning Python CI (A4 insight-27).
