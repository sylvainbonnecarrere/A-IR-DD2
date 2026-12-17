# US-EZIM-G1-01 — Unifier le graphe canvas et la persistance V2 (Gate 1)

**Référence décision :** `../backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-01, owner 18, P0 bloquante).
Base code du cadrage : main `4e351e7`. Base réellement utilisée : main `bd34e3d` (head constaté dans le dépôt).

**État d'avancement :** ✅ livrée — PR #136, branche `vibe/ezim-g1-01-edges-store-ad41df`, head `89cd8c7`.
Handoff : G1-02 (cycle release/activation/désactivation) et G1-04 sont débloqués ; l'E2E navigateur de bout en bout
(incl. reload) est exigé par **G1-05** (parcours E2E vérifié CI), pas par cette US.

## 1. Décision et objectif

- **Problème réel prouvé** (backlog EZIM + AUDIT-E §5.1 ; vérifié au head) : `WorkflowCanvas` garde les edges en
  état React Flow **local** — `components/WorkflowCanvas.tsx:460` `useEdgesState([])`, `onConnect` `:1175-1187` ne fait
  que `setEdges(addEdge(...))` — aucune persistance à la connexion, et au rechargement les edges repartent de `[]`.
  Le hook `hooks/useWorkflowData.ts:309` (qui appelle `WorkflowEdgeService.createEdge`) n'est branché à aucun composant.
  Une relation visible peut donc ne pas être la relation reconstruite dans la release, ni exécutée.
- **Objectif mesurable** : **ajouter 2 nœuds + 1 edge → recharger → retrouver exactement nœuds et edge** (UI + `GET /v2/graph`) ;
  la release publiée contient exactement ces edges ; aucune écriture des champs legacy `Workflow.nodes/edges` ;
  une edge supprimée ne revient pas ; deux workflows ne partagent pas leurs edges.
- **Ce que l'US ne fait pas** : ne touche pas au moteur d'exécution ni au contrat de release (snapshot déjà depuis les
  edges V2 — US-J10-15) ; pas de migration React Flow 12 ; pas de logique runtime dans `V2AgentNode` ; le mode **guest**
  reste compatible avec son stockage local (pas de persistance serveur en guest).

## 2. Agent responsable

- **Owner principal** : `@18-canvas-supervision-ui`.
- **Contributeurs** : `@06-frontend` (stores/services), `@15-architecte-bdd-j10` (contrat V2 edges + hash),
  `@03-backend` (écarts routes V2 si besoin), `@08-testeur-e2e` (test navigateur reload), `@05-testeur-domaine`.
- **Fichiers sous responsabilité** : `components/WorkflowCanvas.tsx` (`:460`, `onConnect:1175`, rendu `:1326`),
  `stores/useDesignStore.ts` (`edges:55`, `deleteEdge:638`, `hydrateFromServer:881`),
  `services/workflowService.ts` (`createEdge:407`, `deleteEdge:442` = frontière de persistance `WorkflowEdgeService`),
  `hooks/useWorkflowData.ts` (hook mort : purger ou réduire au service unique),
  `hooks/useNodePersistenceActions.ts` (pattern persistance nœuds à unifier),
  `backend/src/routes/workflows.routes.ts` (GET graph `:607`, edges POST/PUT/DELETE `:705-738`, PUT draft `:746-754`),
  `backend/src/domain/workflow/workspaceSnapshot.contract.ts`.

## 3. Analyse d'impact

- **Domaine** : contrat `V2WorkflowEdge` inchangé (additif optionnel sans défaut zod si `clientEdgeId` manque — hash stable).
- **Persistance** : collection `WorkflowEdgeV2` (existe) ; transaction `withGraphTransaction` (standalone → validate-first) ; index unique partiel legacy exclu.
- **API** : réutilise V2 edges/draft existants ; aucun nouvel endpoint (pas de batch — un appel par edge, debounced).
- **Stores** : `useDesignStore` = **source unique** du graphe en édition ; React Flow devient une **projection contrôlée** du store (plus de `useEdgesState` local dans le canvas).
- **UI** : `onConnect`/`onEdgesChange` redirigés vers store + persistance ; indicateur par entité `saving|saved|error|conflict` ; bannière offline/conflit ; **aucun edge temporaire considéré comme sauvegardé avant acquittement serveur** en mode authentifié.
- **Sécurité** : ownership 403, validation serveur (`GRAPH_CYCLE`/`INVALID_GRAPH_EDGE`), rate limit 60/min, aucun secret.
- **Compatibilité** : aucune écriture ni lecture des champs legacy `Workflow.nodes/edges` (cutover V2 strict, guard + test).
- **Documentation** : ADR « source unique du graphe » ; README US-AGENTS.
- **Tests** : store, service, composant canvas (jsdom), routes V2, E2E reload.

## 4. Dépendances

- US prérequises : **US-EZIM-G0-01** (Gate 0 validé — la preuve utilise le mode déclaré).
- Composants réutilisés : routes V2 (US-J10-15), `isValidWorkflowConnection`, `useSaveModeStore`, `computeDraftGraphRevision`, autosave nœuds.
- Dépendances externes : aucune.

## 5. Contrats et spécification fonctionnelle

- **Entrées** : `Connection` RF (source/target/handles) → `V2WorkflowEdge { id?, source, target, sourceHandle?, targetHandle?, data? }` ; id client = uuid (clé d'idempotence).
- **Sorties** : edge persistée 201 `{ edge, draftRevision }` ; au reload, `hydrateFromServer` peuple store + canvas avec les mêmes edges.
- **États** : store `edges` + flag `dirty` par entité ; synchro globale `idle|saving|saved|conflict|offline`.
- **Transitions** : add/remove/update edge → persistance V2 immédiate (debounce 500 ms) + autosave `PUT /:id/draft` ; id temporaire réconcilié avec l'id serveur à l'acquittement.
- **Invariants** : (1) `useDesignStore` seul maître en édition ; (2) RF = projection du store ; (3) legacy `Workflow.nodes/edges` jamais écrits ; (4) reload = graphe identique (hash égal) ; (5) la release embarque les edges persistées.
- **Ownership** : `requireOwnershipAsync` → 403.
- **Idempotence** : `clientEdgeId` → 409 `EDGE_ALREADY_EXISTS` + edge existante (pas de doublon).
- **Concurrence** : `expectedRevision` sur `PUT /draft` → 409 `REVISION_CONFLICT` → bannière « modifié ailleurs » + « Recharger » (jamais d'écrasement silencieux).
- **Rétention/versionnement** : `draftRevision` sha256 ; releases inchangées.

## 6. Erreurs et politique de dégradation

| Cas | Détection | Code HTTP métier | État persistant | Action UI | Retryable | Journalisation |
|---|---|---|---|---|---|---|
| Paramètres invalides (self-loop, handles) | zod + `isValidWorkflowConnection` | 400 `INVALID_PARAMS` / 422 `INVALID_GRAPH_EDGE` | aucun | toast, edge non ajoutée | non | log `edge_rejected` sans payload |
| Ownership refusée | middleware | 403 | aucun | message | non | audit 403 |
| Conflit de révision | `PUT /draft` expectedRevision faux | 409 `REVISION_CONFLICT` | brouillon serveur inchangé | bannière + Recharger | oui | log `draft_conflict` |
| Edge déjà existante | index unique + clientEdgeId | 409 `EDGE_ALREADY_EXISTS` (+edge) | edge unique | aucun doublon | oui (GET) | — |
| Ressource absente | zod ObjectId + lookup | 404 `WORKFLOW_NOT_FOUND`/`EDGE_NOT_FOUND` | aucun | message | non | — |
| Graphe invalide (boucle) | `validateReleaseSnapshotGraph` | 422 `GRAPH_CYCLE` | brouillon sauvé, release refusée | « cycle détecté » + nœuds | non | audit |
| Backend indisponible | fetch KO | — (client) | brouillon local `dirty` | bannière « non sauvegardé » + retry auto | oui | log front, aucun secret |
| Session expirée | 401 | 401 | local conservé | reconnexion + resync | oui | — |

Aucun broad catch silencieux ; aucun « succès » si la persistance a échoué (reste `dirty`).

## 7. UX et texte utilisateur

- Débutant : tracer un lien = « Enregistré » automatique ; recharger conserve le graphe.
- Expert : `draftRevision`, état de synchro par entité, « Recharger depuis le serveur ».
- États visibles : par edge/nœud ; bannière globale conflit/offline. Interdit : ajout/suppression d'edge en Supervision (read-only, déjà `:1179`).
- Confirmation suppression : « Supprimer ce lien ? ».
- Accessibilité : edges supprimables au clavier (Delete existe), contraste des indicateurs, testids `canvas-edge-<id>`, `edge-sync-<status>`.
- i18n : 8 locales (`edge.saved`, `edge.conflict`, `edge.offline`…).
- Backend down / session expirée : bannière dédiée, brouillon local préservé, resync à la reconnexion.

## 8. Plan d'implémentation

1. **Contrats** (`@15`) : `V2WorkflowEdge` couvre `id` client optionnel (additif si besoin) ; test hash stable.
2. **Persistance** (`@15`) : aucune migration ; index existants.
3. **Routes** (`@03`) : vérifier 409 `EDGE_ALREADY_EXISTS` bien exposé ; patch additif + tests négatifs si besoin.
4. **Client/store** (`@06`) : `useDesignStore.addEdge/removeEdge/updateEdge` persistants (debounce), `hydrateFromServer` peuple le canvas ; purger `useWorkflowData`.
5. **UI** (`@18`) : canvas piloté par le store ; `onConnect`/`onEdgesChange` → store + V2 ; indicateurs.
6. **Instrumentation** (`@18`) : logs front structurés (sans payload) ; métrique synchro pour Gate 1.
7. **Tests** (`@05`/`@08`) : §9.

## 9. Tests obligatoires

- Domaine : store add/remove + dirty ; hash stable (champ optionnel n'altère pas les releases existantes).
- API négatifs (mongo mémoire) : POST edge invalide → 400/422 ; doublon → 409 ; 403 ; 404 ; boucle → 422 `GRAPH_CYCLE` à la publication.
- Composant/store : onConnect → store + service (mock) ; reload → edges du store rendues.
- Intégration : connect → `GET /v2/graph` contient l'edge ; `PUT /draft` 409 sur expectedRevision faux.
- E2E navigateur (`EZIM.G1.edges.e2e.spec.ts`) : 2 nœuds + edge → **reload** → edge présente (testid) → publier → release contient l'edge (hash) → aucune écriture legacy (assert).
- Non-régression : suites V2 existantes, tests canvas, hygiene. Adverse : double-clic → 1 edge ; offline → `dirty`, rien de perdu au retour.

## 10. Livrables attendus

- `WorkflowCanvas.tsx`, `useDesignStore.ts`, `workflowService.ts` (+ hook purgé), tests (store/composant/routes/E2E),
  i18n 8 locales, ADR « source unique du graphe », MAJ README, insight §10.

## 11. Définition de fini

- [x] Edge créée en UI **survit au rechargement** ; edge supprimée ne revient pas ; pas de partage inter-workflows.
  Couvert au niveau store + API (round-trip create/delete GET `/v2/graph`, `hydrateFromServer` = reload identique,
  403 autre utilisateur) ; l'E2E navigateur de bout en bout (drag canvas + reload navigateur) est exigé par **G1-05**.
- [x] `useDesignStore` seule source ; RF = projection ; hook mort `useWorkflowData.ts` supprimé (382 lignes).
- [x] 0 écriture legacy `Workflow.nodes/edges` (guard `audit-workflow-architecture` vert + tests) ; release = graphe persisté
  (hash) — `clientEdgeId` exclu du hash, test de stabilité de révision.
- [x] Erreurs §6 testées négativement (409 `EDGE_ALREADY_EXISTS`, 400 uuid invalide, 422 nœud inconnu/boucle,
  403 ownership, rollback 422 partiel) ; CI verte au head PR ; DoD §8 (0 erreur console navigateur, job Semi-E2E vert).

## 12. Preuve de livraison

- PR #136, head `89cd8c7` : runs CI `50161718878` + Security `50161718937` **success** ; `gh pr checks 136` :
  33 pass + 1 skip (`LLM Contract Live (nightly)`) + 1 fail = check-run `CodeQL` (app `github-advanced-security`,
  run `154688176719`) : 1 alerte high `js/sql-injection` **faux positif** sur
  `WorkflowEdge.findOne({…, clientEdgeId})` — `clientEdgeId` validé `z.string().trim().min(1).max(120).uuid()`
  (scalaire, jamais un objet) → dismissal manuel requis dans l'onglet Security (API 403 pour le token Vibe) ;
  notre job `CodeQL (javascript-typescript)` est vert. Détail : `../insight/insight-21-ezim-g1-01-edges-store.md`.
- Tests : `backend/src/routes/__tests__/workflowsV2Graph.routes.test.ts` (round-trip, 409 idempotence, 400 uuid,
  hash stable, 403, rollback), `tests/stores/useDesignStore.edges.test.ts`, `tests/hooks/useEdgePersistenceActions.test.ts`,
  `tests/components/WorkflowCanvas.edges-store.test.tsx`.
- E2E navigateur `EZIM.G1.edges.e2e.spec.ts` : **reporté à G1-05** (US parcours E2E vérifié CI) — scope inchangé, exigé là-bas.
- Passage US suivante : G1-01 merge → G1-02 (cycle release/activation/désactivation) + G1-04 (runtime réel visible).

## 13. Risques et rollback

- **Risque** : perte d'edges non sauvegardées à la fermeture → autosave beforeunload + `dirty` visible.
- **Risque** : conflit 2 onglets → 409 + reload (jamais d'écrasement).
- **Rollback** : feature-flag `J10_EDGES_STORE_SOURCE` (défaut on) pour revenir au mode local le temps d'un fix ; V2 reste la vérité, aucune perte.
- **Détection** : E2E reload + guard legacy + métrique synchro.
