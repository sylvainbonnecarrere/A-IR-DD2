# Insight-61 — LOT R2 (point 5-bis) : H6(c) amendé — scope C1 seul + preuves multi-chemins réelles

**Contexte :** chantier point 5-bis, lot R2 — PR #213, branche `vibe/sec-5bis-r2-2026-12-31` (base main `5634a78`). Amendement de la proposition H6(c) (PR #211 `ccffe1d`) : **C2 retiré, scope = C1** (arbitrage @09 #issuecomment-8267986634, écart n°2 avis @03 #issuecomment-8267077361 + @10 #issuecomment-8267075184 §3.2, revue groupée PR #212). Proposition amendée = ADDENDUM R2 de `PROPOSITION-SCOPING-H6C.md`, revue @02 VALIDATION bloquante avant code (#issuecomment-8268466192).

## §10 — Règles notées (réutilisables)

### 1. « Hors scope = non exécutable » est une affirmation à PROuver, pas à supposer

- Le critère C2 (nœud câblé) partait de l'hypothèse « un nœud isolé ne s'exécute pas ». **Faux** : les snapshots conservent les nœuds isolés (`isolatedNodesPolicy` défaut `warn`) et l'orchestrateur les déclare prêts (`edges.length === 0`, `graphRunOrchestrator.ts`) — probe @03 : `executeNode` appelé 1×. **Règle** : le scope d'un garde-fou de publication doit être calqué sur ce qui **peut réellement s'exécuter** (ici : présence du nœud = C1), prouvé par probe, pas par lecture superficielle.
- Conséquence : C1 **élargit** le scope (nœuds isolés en scope) — c'est un **durcissement**, pas un affaiblissement. Communiquer ce changement de comportement dans la reco (plus de 422 pour graphes avec nœuds isolés non configurés = voulu).

### 2. Un contrôle sur plusieurs chemins exige une PREUVE multi-chemins réelle

- Le test « croisé » de #211 comparait `POST /releases` à `validateActivation()` **sans appeler** `activate` ni `UpdateWorkflowUseCase` — ce n'était pas une preuve. **Règle** : le test multi-chemins doit appeler **chaque chemin réel** (ici 4 : `POST /releases`, `activate` sans releaseId, `activate` avec releaseId, `UpdateWorkflowUseCase.execute({isActive:true})`) et comparer les **verdicts globaux** (mêmes issues, mêmes `instanceId`) sur le **même graphe seedé**.
- Un use case avec dépendance optionnelle (`workflowValidator?`) est un **chemin de contournement** : le rendre **requis** (le seul appelant prod l'injecte déjà) et couvrir `isActive:true` au test unitaire.

### 3. activate avec releaseId doit valider le graphe réellement activé (snapshot de la release)

- La garde web_fetch s'exécutait sur le **brouillon courant avant** de charger la release → la release activée n'était pas toujours validée. **Règle** : avec `releaseId`, le scope se calcule sur le **snapshot de la release chargée** (immuable) ; sans `releaseId`, sur l'état courant **recalculé à chaque appel, jamais de cache**.
- Le snapshot fige les nœuds mais pas les `instanceId` : résolution via les nœuds V2 courants (`nodeId` = `_id`), capabilities **effectives prises du snapshot**. Un nœud agent web_fetch du snapshot non résolvable dans le brouillon = **fail-closed** (issue 422), jamais un trou.
- Le scope reste un paramètre **optionnel fail-safe** de `validateWebFetchGuardrails` — ne jamais inverser (insight-60).

### 4. Un 422 n'est actionnable que si ses `issues` traversent toute la chaîne

- `workflowService._fetchFromAPI` perdait `issues` (réserve H6(b)) → 422 non actionnable côté front legacy. **Règle** : propager `issues` sur l'erreur typée (+ getter), 422 actionnable partout. Le runtime fail-closed US-J10-06 (`WEB_FETCH_NOT_ALLOWED`) reste le backstop indépendant — la preuve de non-affaiblissement passe par les tests multi-chemins, pas par des affirmations.
