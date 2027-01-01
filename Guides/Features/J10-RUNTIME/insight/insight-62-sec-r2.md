# Insight-62 — LOT R2 (point 5-bis) : preuves multi-chemins réelles + scope H6(c) = C1

**Contexte :** chantier point 5-bis, lot R2 — branche `vibe/sec-5bis-r2-2026-12-31` (base main `5634a78` + addendum `7fba1686`). Spec : `US-AGENTS/US-J10-SEC-R2-h6c-preuves-multichemins-scope-c1.md`. Amendement de proposition (C1 seul) en addendum de `PROPOSITION-SCOPING-H6C.md`, revue @02 obligatoire (arbitrage @09 #8267986634 : C2 retiré).

## §10 — Règles notées (réutilisables)

### 1. « Hors scope = non exécutable » est une affirmation à PROuver, pas un axiome

- Probe @03 : nœuds isolés conservés dans les snapshots (`isolatedNodesPolicy` défaut `warn`) et exécutés (`graphRunOrchestrator` : `edges.length === 0` → prêt, `executeNode` 1×). Conséquence : le scope d'un garde-fou de sécurité doit être **l'ensemble des exécutions possibles**, pas celui des arêtes. Règle : avant d'exclure quoi que ce soit d'un contrôle, prouver par probe que ce chemin ne s'exécute jamais.

### 2. Scope = C1 seul (présence d'un nœud agent V2), arêtes retirées du critère

- `scopeWebFetchGuardrailInstanceIds(instances, nodes)` — paramètre `edges` supprimé, fonction pure conservée. `validateWebFetchGuardrails(instances, scope?)` **inchangé** : param optionnel fail-safe, jamais inversé (insight-60) — sans scope explicite, TOUTES les instances sont validées (strict par défaut).

### 3. Un test « croisé » doit appeler les vrais chemins, pas un validator nu

- L'ancien test comparait `POST /releases` à `new WorkflowValidator().validateActivation()` — ni `activate`, ni le use case. Règle : une preuve multi-chemins appelle chaque chemin réel (`POST /releases`, `POST .../activate` sans/avec `releaseId`, `UpdateWorkflowUseCase.execute({isActive:true})`) et compare les **verdicts globaux** sur le même graphe.

### 4. Valider le graphe RÉELLEMENT activé : avec `releaseId`, scope sur le snapshot de la release

- `activate` validait le brouillon courant avant de charger la release. Fix : la release est chargée d'abord, le scope est calculé sur `release.snapshot.nodes` (`scopeWebFetchGuardrailInstanceIdsFromSnapshot`) ; les capabilities effectives viennent du snapshot (graphe immuable réellement activé). Fail-closed : un nœud agent web_fetch du snapshot dont l'instance n'est plus résolvable → issue 422 (pas un trou).
- Sans `releaseId` : scope sur l'état courant, **recalculé à chaque appel, jamais de cache**.

### 5. Validateur requis dans le use case + issues propagées côté front

- `UpdateWorkflowUseCase` : `workflowValidator` rendu **obligatoire** (plus de chemin `isActive:true` sans validation d'activation). Test unitaire : injecte toujours le validateur.
- `services/workflowService.ts` : `WorkflowApiError.issues` + `getWorkflowApiErrorIssues()` — le 422 `WEB_FETCH_GUARDRAILS_MISSING` reste actionnable sur le chemin legacy (corrige la réserve H6(b)).
