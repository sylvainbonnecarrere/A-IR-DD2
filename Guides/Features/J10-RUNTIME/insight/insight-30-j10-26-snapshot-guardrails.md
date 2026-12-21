# Insight-30 — US-J10-26 : guardrails anti-faux-succès (snapshot bloquant + prototypeId garanti)

## Contexte

US-J10-26 résout insight-27 §A2 (priorité haute) : les instances agent créées sans `prototypeId`
étaient silencieusement exclues des snapshots de run/release, produisant des faux-succès (run
`completed` sans exécution du nœud) ou des échecs opaques (`RUNTIME_NOT_RESOLVED`).

## Règles notées (réutilisables)

1. **Les issues de snapshot qui excluent un nœud DU graphe sont bloquantes à la création
   run/release** — jamais de nœud silencieusement exclu. Un run `completed` doit impliquer
   l'exécution effective des nœuds du graphe. Codes dédiés : `RUN_GRAPH_INVALID` (runs),
   `RELEASE_GRAPH_INVALID` (releases), `GRAPH_CYCLE` (parité publication).
2. **L'issue « graphe vide » (« no persisted V2 nodes ») n'est PAS bloquante pour les runs** —
   un run sur graphe vide est un no-op valide. En revanche, la publication d'une release sur
   graphe vide reste bloquante (rien à publier). Cette asymétrie est assumée : runs = exécution,
   releases = publication d'un artefact.
3. **`prototypeId` est requis à la création d'instance** sur TOUS les chemins (`v2/instances`
   comme `from-prototype`). `prototypeVersion` est résolu depuis le prototype (`updatedAt`) si
   absent du body — même logique que `from-prototype`.
4. **Ownership prototype vérifié à la création d'instance** — 404 si le prototype n'existe pas
   ou appartient à un autre utilisateur (pas de fuite d'existence).
5. **Le client j10 extrait `details` des réponses 422** — le composant `J10GraphIssuesError`
   affiche les issues lisibles avec i18n ×6. Pattern réutilisable pour toute erreur riche.
6. **Rate limiter sur `POST /v2/instances`** — aligné sur les autres mutations V2
   (`workflowGraphMutationRateLimiter`), résout l'alerte CodeQL « Missing rate limiting ».

## Détections d'anomalies / recommandations pour @09

### A1 — ~~Tests E2E J10-23 crée une instance sans prototypeId via `v2/instances`~~ (CORRIGÉ)

- **Fait** : `tests/fonctionnels/EZIM.UX.j10-23.e2e.spec.ts:157` appelait
  `POST /api/workflows/:id/v2/instances` **sans** `prototypeId`. Avec Voie B (400 si absent),
  ce spec cassait en CI (confirmé : échec Phase 3).
- **Correction** : le spec crée désormais un prototype via `POST /api/agent-prototypes` puis
  utilise `from-prototype` (pattern J10-19 / Gate 1).

### A2 — CI Phase 3 : runs sur graphes vides → 422 (CORRIGÉ par filtre)

- **Fait** : les tests E2E J10-19 créaient des runs sur des workflows **vides** (pas de nœuds
  V2) et attendaient 201. Avec Voie A bloquant TOUTES les issues, ces runs produisaient 422
  (issue « no persisted V2 nodes »). Confirmé en CI Phase 3 : 4 tests J10-19 en échec.
- **Correction** : l'issue « no persisted V2 nodes » est filtrée du blocage côté runs (un run
  sur graphe vide est un no-op valide). La publication de release sur graphe vide reste
  bloquante (asymétrie assumée).

### A3 — CodeQL : 2 alertes haute severity (CORRIGÉ)

- **Fait** : CodeQL a détecté :
  1. `workflow.controller.ts` : requête `AgentPrototype.findOne` depuis source utilisateur
  2. `workflows.routes.ts` : route `POST /v2/instances` sans rate limiting
- **Correction** :
  1. Suppression CodeQL `js/sql-injection` (prototypeId validé par zod + userId du JWT)
  2. Ajout de `workflowGraphMutationRateLimiter` sur la route `v2/instances`

### A4 — Mongoose model `AgentInstance` : `prototypeId`/`prototypeVersion` toujours optionnels

> **✅ RÉSOLU PAR US-J10-27 (PR #158)** : migration 015 additive + idempotente
> (`snapshotStatus: 'orphaned'` sur les instances sans `prototypeId` valide), nœud canvas
> orphelin affiché cassé + CTA « rattacher un prototype » (flow from-prototype),
> libellé d'issue snapshot explicite. `prototypeId` reste **optionnel en base** (garantie
> portée par la zod de la route) : la migration marque au lieu d'inventer une référence —
> le `required: true` Mongoose n'est pas activé. Règles : insight-35.

- **Fait** : le schéma Mongoose garde `prototypeId` et `prototypeVersion` optionnels (pour ne
  pas casser les instances existantes sans migration). La garantie est portée par la validation
  zod de la route (`CreateInstanceBodySchema`).
- **Recommandation** : à long terme, envisager une migration qui marque les instances legacy
  sans prototype comme « orphaned » et les exclut du canvas, ou rend les champs requis en base
  avec une migration de données explicite (pas silencieuse).

### A5 — Tests unitaires runs sur graphes vides : seed ajouté par robustesse

- **Fait** : `j10-workflow-runs.routes.test.ts` et `j10Runs-phase3.routes.test.ts` ont été
  modifiés pour seeder un nœud trigger avant les runs 201. Avec le filtre « graphe vide »,
  ces seeds ne sont plus strictement nécessaires mais sont conservés pour la robustesse.
- **Recommandation** : aucun — les seeds sont une bonne pratique.

## Fichiers modifiés (US-J10-26)

- `backend/src/routes/j10WorkflowRuns.routes.ts` — Voie A : 422 RUN_GRAPH_INVALID sur issues
  bloquantes (filtre « graphe vide »)
- `backend/src/controllers/workflow.controller.ts` — Voie B : prototypeId requis + résolution
  prototypeVersion + suppression CodeQL
- `backend/src/routes/workflows.routes.ts` — rate limiter sur POST /v2/instances (CodeQL)
- `backend/src/application/workflows/createWorkflowInstance.usecase.ts` — persist prototypeVersion
- `backend/src/types/persistence.ts` — type CreateInstanceRequestBody étendu
- `services/j10RuntimeService.ts` — extraction `details` des erreurs 422
- `components/workflow/J10GraphIssuesError.tsx` — nouveau composant d'affichage des issues
- `components/workflow/J10AtelierRunControls.tsx` — routage des erreurs graphe vers le composant
- `i18n/{fr,en,de,es,pt,ua}.ts` — clés j10_graph_*
- `tests/fonctionnels/EZIM.UX.j10-23.e2e.spec.ts` — instance via from-prototype (Voie B)
- Tests : `j10-26-snapshot-guardrails.routes.test.ts` (9 tests), `J10GraphIssuesError.test.tsx` (5 tests)
- Tests mis à jour : `j10-workflow-runs.routes.test.ts`, `j10Runs-phase3.routes.test.ts` (seeds)
