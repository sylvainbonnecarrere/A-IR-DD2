# US-J10-SEC-R2 — Correctif H6(c) : preuves multi-chemins réelles + scope C1 (amendement de proposition, revue @02 obligatoire)

**Référence de décision :** revue groupée point 5, PR #212 — avis @03 #issuecomment-8267077361 écart n°2 + @10 #issuecomment-8267075184 §3.2 ; arbitrage @09 #issuecomment-8267986634 (lot R2, chantier point 5-bis). Base code : main `732fb8d` (H6(c) mergé #211 `ccffe1d`).

**État d'avancement :** 📋 spec prête — à lancer en session Vibe locale. Branche : `vibe/sec-5bis-r2-<suffix>`. Handoff : avec R1 + garde n°2, débloque la levée définitive §4.3.

## 1. Décision et objectif

- **Problèmes prouvés** (revue groupée, probes @03/@10) :
  1. Le test dit « croisé » (`backend/src/routes/__tests__/j10Deployments.routes.test.ts:916-938`) compare `POST /releases` à `new WorkflowValidator().validateActivation()` — il n'appelle **ni** `POST .../deployments/activate` **ni** `UpdateWorkflowUseCase.execute({ isActive: true })`, et ne compare pas les verdicts globaux.
  2. Sur `activate` avec `releaseId`, la garde web_fetch valide le **brouillon courant** (`j10WorkflowDeployments.routes.ts:702-704`) **avant** de charger la release (`:724-733`), puis active la release (`:773-775`) → la garde ne valide pas toujours le graphe réellement activé.
  3. « Hors scope = non exécutable » est **faux** : les nœuds isolés sont conservés dans les snapshots (`isolatedNodesPolicy` défaut `warn`, `workflowRelease.contract.ts:274-275,309-312`) et l'orchestrateur les déclare prêts quand `edges.length === 0` (`graphRunOrchestrator.ts:234-241`) ; probe @03 : nœud agent isolé → `executeNode` appelé 1×.
  4. `UpdateWorkflowUseCase` rend le validateur **optionnel** (`updateWorkflow.usecase.ts:18-34`) ; son test unitaire le construit sans validateur → chemin `isActive` non couvert.
  5. Réserve H6(b) : `services/workflowService.ts:256-263` ne propage que `status`/`code`, perd `issues`.
- **Arbitrage @09 acté** : **C2 retiré — le scope H6(c) = C1** (instance référencée par ≥1 nœud agent V2 présent sur le canvas), car les nœuds isolés **sont** exécutables ; seules les instances **orphelines en DB** (aucun nœud) restent hors scope. C'est un amendement de la proposition H6(c) validée → **revue @02 obligatoire avant code** (même processus : proposition écrite → avis @02 → code dans la même PR).
- **Objectif mesurable** : pour un même état de graphe, **mêmes verdicts** sur `POST /releases`, `POST .../deployments/activate` (avec et sans `releaseId`, brouillon ≠ release) et `UpdateWorkflowUseCase.execute({ isActive: true })` ; activate avec `releaseId` valide le graphe de la **release** (snapshot), pas le brouillon ; `issues` propagées sur le chemin legacy.

## 2. Agent responsable

- **Owner principal** : `@03-backend` (validateur, routes deployments, use case) + `@16-runtime-engine-specialist` (orchestrateur/snapshots).
- **Contributeurs** : `@02-securite` (revue owner **bloquante** — amendement de garde-fou), `@06-frontend` (`workflowService.ts` issues), `@08-testeur-e2e`, `@09` (verdict).
- **Fichiers** : `backend/src/validators/workflow-validator.ts`, `backend/src/routes/j10WorkflowDeployments.routes.ts`, `backend/src/application/workflows/updateWorkflow.usecase.ts`, `backend/src/services/j10/releaseSnapshotBuilder.ts`, `services/workflowService.ts`, tests (`workflow-validator.test.ts`, `j10Deployments.routes.test.ts`, `updateWorkflow.usecase.test.ts`).

## 3. Analyse d'impact

- **Domaine** : `scopeWebFetchGuardrailInstanceIds(instances, nodes, edges)` → scope C1 uniquement (paramètre `edges` supprimé ou ignoré — décider proprement, fonction pure conservée). `validateWebFetchGuardrails(instances, inScope?)` inchangé (param optionnel fail-safe conservé — insight-60 : ne jamais inverser ce défaut).
- **activate avec releaseId** : la garde web_fetch doit être calculée sur le **graphe de la release** chargée (snapshot), pas sur le brouillon courant. Si la release est immuable, son scope est figé au publish — recalculer sur le snapshot de la release.
- **API/contrats** : aucun changement de contrat ; `issues` propagées côté front legacy (422 actionnable partout — corrige la réserve H6(b)).
- **Sécurité** : non-affaiblissement prouvé par tests multi-chemins réels (même graphe → même verdict, 422 ciblant exactement les nœuds en scope sans garde-fous) + runtime fail-closed US-J10-06 inchangé.
- **Compatibilité** : releases existantes immuables (hash stable) ; comportement publish inchangé pour les graphes câblés ; les nœuds isolés passent **en scope** (plus de faux négatif) — c'est le point de sécurité.

## 4. Dépendances

- H6(c) mergé (#211 `ccffe1d`) ; revue @02 de l'**amendement** (C1 seul) bloquante avant code.
- CI 37 checks verts au head. Aucune dépendance externe.

## 5. Contrats et spécification fonctionnelle

- Scope H6(c) v2 : instance en scope **ssi** référencée par ≥1 `WorkflowNodeV2 { nodeType:'agent', instanceId }` du workflow (C1). Arêtes non prises en compte (les nœuds isolés exécutent).
- `assertWebFetchGuardrails` (releases + activate) : sans `releaseId` → scope sur l'état courant (recalculé à chaque appel, jamais de cache) ; avec `releaseId` → scope sur le **snapshot de la release**.
- `validateActivation` (UpdateWorkflowUseCase) : même scope, validateur **obligatoire** dans le use case (retirer l'optionnel ou le rendre requis en prod — arbitrer avec @02 : le rendre requis, le test unitaire l'injecte).
- 422 `WEB_FETCH_GUARDRAILS_MISSING` avec `issues[].instanceName` ciblant les instances en scope ; front legacy propage `issues` (`workflowService.ts`).

## 6. Erreurs et politique de dégradation

| Cas | HTTP | Code | Note |
|---|---|---|---|
| Nœud agent en scope (câblé OU isolé) sans garde-fous | 422 | `WEB_FETCH_GUARDRAILS_MISSING` | `issues` avec noms ; UI actionnable |
| Instance orpheline DB (aucun nœud) sans garde-fous | — | aucune 422 | hors scope (C1) |
| activate avec releaseId, brouillon ≠ release | 422 si la **release** manque de garde-fous | idem | jamais validé sur le brouillon |
| Runtime sans allowlist | refus | `WEB_FETCH_NOT_ALLOWED` | couche fail-closed inchangée |

## 7. UX et texte utilisateur

Aucun changement d'UI ; le composant `J10WebFetchGuardrailsError` s'affiche aussi via le chemin legacy (issues propagées).

## 8. Plan d'implémentation

1. Branche `vibe/sec-5bis-r2-<suffix>`. **Phase 1** : proposition écrite de l'amendement (C1 seul + activate/releaseId + validateur requis) en commentaire PR → revue @02 bloquante → **Phase 2** : code dans la même PR.
2. `scopeWebFetchGuardrailInstanceIds` → C1 seul (signature nettoyée) ; `validateWebFetchGuardrails` inchangé (optionnel fail-safe).
3. Routes deployments : scope calculé sur snapshot release quand `releaseId` fourni ; sinon état courant.
4. `UpdateWorkflowUseCase` : validateur requis ; test unitaire l'injecte.
5. `workflowService.ts` : propager `issues`.
6. Tests multi-chemins réels + non-régression ; docs (proposition amendée, insight, §10, TODO).

## 9. Tests obligatoires

- Unitaires : scope C1 (orphelin hors scope, nœud présent en scope même isolé) ; param absent = strict (fail-safe).
- Routes : `POST /releases` vs `activate` (sans releaseId) vs `activate` avec releaseId (brouillon volontairement différent) vs `UpdateWorkflowUseCase.execute({isActive:true})` — **mêmes verdicts** sur même graphe ; 422 ne vise que les instances en scope.
- Non-régression : suites #211 existantes mises à jour (C1), Phase 3, semi-E2E.

## 10. Livrables attendus

- PR dédiée, ready-for-review au 1er push, CI 37/1/0 au head ; proposition amendée + revue @02 + verdict @09 en commentaires.
- `PROPOSITION-SCOPING-H6C.md` amendé (ou addendum), insight (règles : preuve multi-chemins réelle, scope = exécutable, jamais de cache), §10/TODO, reco.
- Contrats additifs, locks non touchés, releases immuables (hash stable).

## 11. Définition de fini

- DoD §8 (codes HTTP) : graphe avec agent web_fetch **câblé** sans `webSearchParams` → `POST /releases` **422** ; agent **isolé** sans garde-fous → **422** aussi (C1) ; instance orpheline DB → **pas de 422** ; `activate` avec `releaseId` dont la release manque de garde-fous (brouillon OK) → **422** ; `isActive:true` via use case → même verdict. Aucune erreur console navigateur en publication.
- CI verte au head ; revue @02 + verdict @09 ; merge autorisé.

## 12. Preuve de livraison

- Runs CI au head, commentaires PR, matrice de verdicts multi-chemins (tableau graphe → verdict par chemin), probes curl des codes §11.

## 13. Risques et rollback

- **Risque** : C1 élargit le scope (nœuds isolés) → plus de 422 qu'avant pour des graphes avec nœuds isolés non configurés — **c'est voulu** (ils s'exécutent). À communiquer dans la reco.
- **Risque** : activate/releaseId — si le scope release est figé au publish, une modif du brouillon ne revalide pas la release active (immuable) : conforme, la prochaine publication revalide.
- **Rollback** : revert de la PR (1 lot = 1 PR) ; aucun contrat cassé (additif).
