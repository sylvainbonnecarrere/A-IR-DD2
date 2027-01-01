# Recommandations — LOT H6(c) sécurité : scoping du garde-fou web_fetch au graphe V2 câblé — 2026-12-31

**Branche :** `vibe/sec-h6c-2026-12-31` · **PR :** #211 · **Chantier :** point 5 @09 L1-L4/H6 (worktree séparé `worktree-sec-h6c`, base main `a0e391c9`).
**Processus :** PHASE 1 = proposition (`PROPOSITION-SCOPING-H6C.md`) + revue @02 **VALIDATION** (#issuecomment-8260894027) AVANT code ; PHASE 2 = implémentation.

## 1. Ce qui a été livré

### Scoping du garde-fou US-J9-05 au graphe V2 câblé

- **Critère (validé @02)** : une instance est « en scope » ssi **C1** référencée par ≥1 nœud agent V2 **ET C2** ce nœud a ≥1 arête V2 valide (câblé). Arêtes legacy exclues (graphe V2 canonique, cohérent avec `releaseSnapshotBuilder`).
- **`workflow-validator.ts`** :
  - nouvelle fonction pure `scopeWebFetchGuardrailInstanceIds(instances, nodes, edges)` → `Set<string>` des ids en scope ;
  - `validateWebFetchGuardrails(instances, inScopeInstanceIds?)` : paramètre **optionnel additif** — si absent, comportement strict actuel (fail-safe pour tout appelant, tests existants inchangés) ;
  - `validateActivation` : scope calculé depuis les nodes/edges **déjà chargés** (état courant, recalculé à chaque appel).
- **`j10WorkflowDeployments.routes.ts`** (`assertWebFetchGuardrails`, releases + activate) : charge `WorkflowNodeV2` + `WorkflowEdge` (V2 uniquement) en plus des instances, calcule le scope, le passe au validateur — **même scope** que `validateActivation` (chemin `UpdateWorkflowUseCase`).

### Faux positifs supprimés

- Instance **orpheline en base** (jamais sur le canvas) avec capability web_fetch sans garde-fous → **plus de 422** bloquant la publication.
- **Nœud isolé** (toutes arêtes supprimées) → **plus de 422** pour un nœud qui ne peut pas s'exécuter.

### Non-affaiblissement (preuve par tests + double couche)

- Le 422 part **toujours** pour un vrai utilisateur web_fetch **câblé** sans garde-fous — sur les 3 chemins (releases, activate, `UpdateWorkflowUseCase`), avec le **même** verdict de scope (test croisé dédié).
- **Couche runtime US-J10-06 fail-closed et indépendante** : `web_fetch` refusé `WEB_FETCH_NOT_ALLOWED` sans allowlist (allowlist vide par défaut dans `DEFAULT_RELEASE_NETWORK_POLICY`) — même dans la fenêtre « nœud reconnecté sans re-publier », l'exécution est refusée au runtime.
- Release **immutable** (snapshot figé à la publication) + snapshot de run interactif figé à la création (C4) + issues de snapshot bloquantes (US-J10-26).

## 2. Vérifications

- Unitaires validateur : **tous verts** (6 nouveaux tests H6(c) + non-régression sans scope = strict).
- Routes deployments : **tous verts** (4 nouveaux tests H6(c) : orphelin, isolé, câblé+isolé ne vise que le câblé, croisé 3 chemins).
- Non-régression : `agent-instance-webfetch-default`, `j10-26-snapshot-guardrails` (en cours à la rédaction).
- tsc backend clean. Prettier/eslint : via gates CI.
- Contraintes : zéro-secret, contrats additifs sans défaut zod (paramètre optionnel, aucun schéma zod touché), locks non touchés, `index.html` intact.

## 3. Points d'attention (tracés, non bloquants)

- **Run interactif avec `allowedHosts` fourni par le payload** : choix explicite de l'utilisateur à la création du run — satisfait l'intention US-J9-05 (usage borné par config explicite), documenté dans la proposition.
- **Numérotation insight** : PR #210 (L3b) utilise insight-59 ; si #210 merge avant #211, renuméroter à l Insight-60 au rebase (@09 fusionne).
- **QA staging DoD §8** : publication web_fetch câblée sans garde-fous → 422 documenté ; run interactif sans allowlist → `WEB_FETCH_NOT_ALLOWED`.

## 4. Sort

PR #211 ready-for-review ; CI verte au head ; revue @02 de conformité + verdict @09 ; merge sur « Go pour N » uniquement. Restant après H6(c) : **L4** (ops egress staging) puis **revue groupée @02/@03/@10 + synthèse** pour débloquer le chantier COM/MCP (§4.3).

---

# ADDENDUM R2 — lot R2 (point 5-bis, PR #213) — 2026-12-31

**Branche :** `vibe/sec-5bis-r2-2026-12-31` (base main `5634a78`). **Processus :** PHASE 1 = ADDENDUM R2 de `PROPOSITION-SCOPING-H6C.md` + revue @02 **VALIDATION** bloquante (#issuecomment-8268466192) AVANT code ; PHASE 2 = code + tests dans la même PR #213.

## Ce qui a été livré (amendement H6(c), arbitrage @09 : C2 retiré — scope = C1)

- **Scope C1 seul** : instance en scope ssi référencée par ≥1 nœud agent V2 **présent** (arêtes ignorées — les nœuds isolés s'exécutent : `graphRunOrchestrator` `edges.length === 0` → prêt, probe @03). Instances orphelines DB seules : hors scope. `scopeWebFetchGuardrailInstanceIds(instances, nodes)` (paramètre `edges` supprimé) ; `validateWebFetchGuardrails(instances, scope?)` **inchangé** (optionnel fail-safe, insight-60).
- **`assertWebFetchGuardrails(workflowId, userId, res, releaseSnapshot?)`** : sans `releaseId` → scope sur l'état courant (recalculé à chaque appel, jamais de cache) ; **avec `releaseId` → scope sur le snapshot de la release chargée** (jamais le brouillon — écart n°2 PR #212). Nœud agent web_fetch du snapshot non résolvable = **fail-closed** (issue 422). Capabilities effectives prises du snapshot.
- **`UpdateWorkflowUseCase` : validateur REQUIS** (plus optionnel) — test unitaire l'injecte et couvre `isActive:true` (succès + 422 sans écriture).
- **`services/workflowService.ts` : `issues` propagées** sur `WorkflowApiError` + `getWorkflowApiErrorIssues` → 422 actionnable partout (réserve H6(b) corrigée).
- **Preuves multi-chemins RÉELLES** (`j10Deployments.routes.test.ts`) : 4 chemins appelés sur même graphe — `POST /releases`, `activate` sans releaseId, `activate` avec releaseId, `UpdateWorkflowUseCase.execute({isActive:true})` — **mêmes verdicts** (422 `WEB_FETCH_GUARDRAILS_MISSING`, mêmes `instanceId`) ; succès quand garde-fous configurés ; activate avec releaseId dont la release manque de garde-fous (brouillon OK) → **422**.

## Vérifications

- Unitaires validateur : 7 tests H6(c) R2 (C1, isolé en scope, orphelin hors scope, param absent = strict, scope snapshot + fail-closed) — verts.
- Routes : 6 tests R2 (orphelin, isolé → 422, câblé+isolé, multi-chemins 422, multi-chemins succès, releaseId/brouillon≠release) — 49/49 verts. Use case : 4/4 verts.
- Non-régression : suite backend complète + front en CI. tsc backend clean.
- Contraintes : aucun schéma zod touché, releases immuables (hash stable), contrats additifs, locks non touchés, runtime US-J10-06 fail-closed inchangé.

## Points d'attention

- **C1 élargit le scope** : plus de 422 pour les graphes avec nœuds isolés non configurés — **voulu** (ils s'exécutent). À communiquer aux utilisateurs (reco livrée ici).
- **Release immuable** : le scope release est figé au publish ; une modif du brouillon ne revalide pas la release active — la prochaine publication revalide.
