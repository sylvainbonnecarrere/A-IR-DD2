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
