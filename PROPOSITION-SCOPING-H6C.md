# PROPOSITION — Scoping H6(c) du garde-fou `web_fetch` au graphe V2

**Lot :** H6(c) — chantier point 5 sécurité · **Branche :** `vibe/sec-h6c-2026-12-31` (base main `a0e391c9`)
**Statut :** PHASE 1 — proposition soumise à la **revue @02-sécurité (owner) OBLIGATOIRE avant tout code**.
Référentiels : insight-56 (H6(a,b) livrés PR #207), `recommandations-sec-h6-2026-12-31.md`, US-J9-05, US-J10-06.

## 1. Périmètre exact de « utilise réellement web_fetch dans le graphe V2 »

### État actuel (le problème)

`validateWebFetchGuardrails(instances)` (`backend/src/validators/workflow-validator.ts`) valide **toute** `AgentInstance` de la workflow dont `capabilities` contient `'Web Fetch Tool'`, **indépendamment de sa présence dans le graphe V2**. Appelants :

- `assertWebFetchGuardrails` (`j10WorkflowDeployments.routes.ts:225`) — releases + activate (l. 496, 695) : charge **toutes** les instances de la workflow ;
- `validateActivation` (`workflow-validator.ts:150`) — via `UpdateWorkflowUseCase` (`isActive: true`) : charge nodes+edges+instances.

Conséquence : une instance **orpheline en base** (jamais posée sur le canvas) ou sur un **nœud isolé** (toutes arêtes supprimées) avec la capability sans garde-fous **bloque la publication/activation** — faux positif.

### Critère proposé (C1 + C2)

Une instance est **« en scope »** (garde-fou applicable) **ssi** :

- **C1 — présente dans le graphe** : référencée par au moins un nœud agent V2 du workflow
  (`WorkflowNodeV2 { workflowId, nodeType: 'agent', instanceId = instance._id }`) ;
- **C2 — câblée** : ce nœud a au moins **une arête V2 valide** (`WorkflowEdge` avec `sourceNodeId`/`targetNodeId`
  référençant des nœuds existants du workflow) où le nœud est source **ou** cible.

- Les **arêtes legacy** (`sourceInstanceId`/`targetInstanceId` sans `sourceNodeId`/`targetNodeId`) sont **exclues** du critère — cohérent avec `releaseSnapshotBuilder` (graphe V2 canonique, arêtes legacy exclues des snapshots).
- **Fail-safe par construction** : le paramètre de scope est **optionnel** sur `validateWebFetchGuardrails` — un appelant qui ne le fournit pas conserve le comportement actuel strict. Tout nouvel appelant sans scope = garde-fou strict.

### Cas limites tranchés

| Cas | Décision proposée | Justification |
|---|---|---|
| Capability déclarée sur nœud câblé, jamais appelée à l'exécution | **Reste en scope → 422 si garde-fous manquants** | Capability déclarée = usage potentiel ; conservateur. La couche runtime (US-J10-06) reste le backstop fail-closed. |
| Edge supprimée (nœud isolé) | **Hors scope → pas de 422** | Un nœud sans arête ne peut pas s'exécuter dans le graphe canonique. |
| Nœud reconnecté après publication | **Re-scope au next publish/activate → 422 si garde-fous manquants** | La publication/activation re-calcule le scope sur l'état courant. |
| Instance orpheline en DB (jamais sur le canvas) | **Hors scope → pas de 422** | Faux positif n°1 supprimé ; aucune exécution possible. |
| Prototype/instance modifié après publication | **La release publiée est figée (snapshot immutable)** ; la modif affecte le draft ; la next publication re-valide | Release immutable : pas de ré-évaluation a posteriori de la release existante. |
| Nœud relié uniquement par arête legacy | **Hors scope V2** | Graphe non canonique — déjà signalé par les issues de snapshot de release. |

## 2. Faux positifs évités par la proposition

1. **Instance orpheline en base** (créée via l'UI puis retirée du canvas, ou résiduelle d'un delete) avec capability sans garde-fous → **plus de 422 bloquant** une publication dont le graphe ne contient pas cette instance.
2. **Nœud isolé** (toutes arêtes supprimées) avec capability sans garde-fous → **plus de 422** pour un nœud qui ne peut pas s'exécuter.
3. Conséquence UX : le 422 `WEB_FETCH_GUARDRAILS_MISSING` ne vise plus que les agents **réellement câblés** dans le graphe — message actionnable (H6(b)) PLUS pertinent.

## 3. Preuve de NON-affaiblissement

### Scénarios où le 422 DOIT toujours partir (et partira)

- **A. Vrai utilisateur web_fetch câblé sans `allowed_domains`/`max_uses`** : C1+C2 satisfaits → **422 `WEB_FETCH_GUARDRAILS_MISSING`** sur releases **et** activate **et** `UpdateWorkflowUseCase(isActive)` — les 3 chemins appliquent le MÊME scope (sinon bypass par l'autre chemin).
- **B. Nœud câblé avec garde-fous configurés** : publication OK — comportement inchangé.
- **C. Nœud câblé, capability retirée puis ré-ajoutée sans garde-fous** : en scope → 422.

### Pourquoi le scoping ne crée PAS de bypass (double couche)

1. **Release immutable** : la release publiée fige un **snapshot** du graphe à sa création. Un nœud reconnecté **après** publication n'y figure pas → ne peut pas s'exécuter dans un run de release.
2. **Run interactif** : snapshot figé à la création du run (US-J10-21 C4) + validation de snapshot bloquante à la création de run (US-J10-26, `RUN_GRAPH_INVALID`).
3. **Couche runtime US-J10-06 (fail-closed, indépendante)** : `web_fetch` est **refusé `WEB_FETCH_NOT_ALLOWED`** sans allowlist — allowlist résolue depuis le snapshot de release (`networkPolicy.webFetchAllowlist`, **vide par défaut** dans `DEFAULT_RELEASE_NETWORK_POLICY`) ou la config du run interactif. URL : https uniquement, pas d'IP littérale, IP privées/loopback bloquées, correspondance exacte hostname, redirections re-validées, résultat borné.
4. **Ré-activation/républication** : toute publication/activation re-calcule le scope → le 422 repart dès que le nœud est recâblé sans garde-fous.

**Conclusion** : même dans la fenêtre « nœud isolé à la publication puis reconnecté sans re-publier », l'exécution de `web_fetch` est **refusée au runtime** sans allowlist explicite. Le garde-fou n'est pas affaibli pour un vrai utilisateur ; il est **scopé aux agents réellement câblés**.

*Point d'attention résiduel (documenté, pas un bypass)* : un run interactif peut porter son propre `allowedHosts` dans le payload (choix explicite de l'utilisateur à la création du run) — l'utilisateur configure lui-même les hôtes, ce qui satisfait l'intention d'US-J9-05 (usage borné par config explicite).

## 4. Plan de tests

### Unitaires (validateur, fonctions pures)

- `scopeWebFetchGuardrailInstances` (nouvelle fonction pure) : C1 seul / C1+C2 / instance orpheline / nœud isolé / arête legacy seule / instance référencée par 2 nœuds dont 1 isolé / instance sans capability / garde-fous configurés.
- `validateWebFetchGuardrails(instances)` **sans scope** = comportement actuel strict (tests existants **inchangés**, non-régression).
- `validateWebFetchGuardrails(instances, inScopeIds)` : instance hors scope ignorée, instance en scope validée.

### Routes / intégration

- `j10Deployments.routes.test.ts` : 422 toujours pour nœud câblé sans garde-fous (releases **et** activate) ; **pas de 422** pour instance orpheline et nœud isolé ; 422 si nœud reconnecté (scope recalculé).
- `UpdateWorkflowUseCase` (`isActive: true`) : même scope que les routes deployments.
- Non-régression : `workflow-validator.test.ts`, `agent-instance-webfetch-default.test.ts`, `j10-26-snapshot-guardrails.routes.test.ts`.

### E2E impactés

- Identifier les specs utilisant web_fetch / guardrails (semi-E2E J7, gates J10) et les rejouer en CI.

## 5. Risques

1. **Hash contrat** : `validateWebFetchGuardrails` gagne un paramètre **optionnel** (additif) — aucun schéma zod touché, body du 422 inchangé pour les instances en scope (mêmes `issues[].details`).
2. **Release immutable** : le scope est calculé au moment de la publication/activation sur l'état courant ; la release fige son snapshot — pas de ré-évaluation a posteriori.
3. **Édition post-publication** : couverte par §3 (snapshot figé + runtime fail-closed US-J10-06).
4. **Perf lecture graphe au 422** : 2 requêtes additionnelles (`WorkflowNodeV2`, `WorkflowEdge`), indexées sur `workflowId` — négligeable ; `validateActivation` les charge déjà.
5. **Double chemin** : `assertWebFetchGuardrails` (deployments) et `validateActivation` (updateWorkflow) doivent appliquer le **même** scope — sinon bypass par l'autre chemin. Test dédié prévu.
6. **Arêtes legacy** : un nœud relié seulement par arêtes legacy est hors scope V2 — graphe non canonique, déjà traité par les issues de snapshot de release (à surveiller si des clients legacy subsistent).

## Prochaine étape

**Revue @02-sécurité (owner) OBLIGATOIRE** sur cette proposition (commentaire PR) — **aucune implémentation avant validation @02**. Arbitrage @09 en dernier recours.
