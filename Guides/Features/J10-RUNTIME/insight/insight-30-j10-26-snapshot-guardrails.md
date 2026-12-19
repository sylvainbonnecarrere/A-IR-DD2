# Insight-30 — US-J10-26 : guardrails anti-faux-succès (snapshot bloquant + prototypeId garanti)

## Contexte

US-J10-26 résout insight-27 §A2 (priorité haute) : les instances agent créées sans `prototypeId`
étaient silencieusement exclues des snapshots de run/release, produisant des faux-succès (run
`completed` sans exécution du nœud) ou des échecs opaques (`RUNTIME_NOT_RESOLVED`).

## Règles notées (réutilisables)

1. **Toute issue de snapshot est bloquante à la création run/release** — jamais de nœud
   silencieusement exclu. Un run `completed` doit impliquer l'exécution effective des nœuds du
   graphe. Code dédié : `RUN_GRAPH_INVALID` (runs), `RELEASE_GRAPH_INVALID` (releases),
   `GRAPH_CYCLE` (parité publication).
2. **Un graphe vide (0 nœud V2) est aussi une issue bloquante** — cohérent entre runs et
   releases. Les tests qui créent des runs doivent seeder au moins un nœud V2 valide.
3. **`prototypeId` est requis à la création d'instance** sur TOUS les chemins (`v2/instances`
   comme `from-prototype`). `prototypeVersion` est résolu depuis le prototype (`updatedAt`) si
   absent du body — même logique que `from-prototype`.
4. **Ownership prototype vérifié à la création d'instance** — 404 si le prototype n'existe pas
   ou appartient à un autre utilisateur (pas de fuite d'existence).
5. **Le client j10 extrait `details` des réponses 422** — le composant `J10GraphIssuesError`
   affiche les issues lisibles avec i18n ×6. Pattern réutilisable pour toute erreur riche.

## Détections d'anomalies / recommandations pour @09

### A1 — Tests E2E J10-23 crée une instance sans prototypeId via `v2/instances`

- **Fait** : `tests/fonctionnels/EZIM.UX.j10-23.e2e.spec.ts:157` appelle
  `POST /api/workflows/:id/v2/instances` **sans** `prototypeId`. Avec Voie B (400 si absent),
  ce spec E2E cassera. Il doit être mis à jour pour soit créer un prototype puis utiliser
  `from-prototype`, soit fournir `prototypeId` dans le payload.
- **Recommandation** : corriger le spec J10-23 dans une US dédiée ou en follow-up immédiat.

### A2 — Route deployments bloque déjà toutes les issues (constat confirmé)

- **Fait** : `createReleaseFromDraft` dans `j10WorkflowDeployments.routes.ts` bloque déjà
  `built.issues.length > 0` → 422 `RELEASE_GRAPH_INVALID` avec details. Seule la route runs
  ne bloquait que `GRAPH_CYCLE`. L'alignement est fait dans US-J10-26.
- **Recommandation** : documenter cette parité dans le contrat domaine (workflowRelease.contract.ts)
  pour éviter toute régression future.

### A3 — Mongoose model `AgentInstance` : `prototypeId`/`prototypeVersion` toujours optionnels

- **Fait** : le schéma Mongoose garde `prototypeId` et `prototypeVersion` optionnels (pour ne
  pas casser les instances existantes sans migration). La garantie est portée par la validation
  zod de la route (`CreateInstanceBodySchema`).
- **Recommandation** : à long terme, envisager une migration qui marque les instances legacy
  sans prototype comme « orphaned » et les exclut du canvas, ou rend les champs requis en base
  avec une migration de données explicite (pas silencieuse).

### A4 — Tests unitaires runs sur graphes vides : pattern à corriger ailleurs

- **Fait** : deux fichiers de tests créaient des runs sur graphes vides et attendaient 201 :
  `j10-workflow-runs.routes.test.ts` (4 tests) et `j10Runs-phase3.routes.test.ts` (1 test).
  Corrigés dans US-J10-26 en seedant un nœud trigger.
- **Recommandation** : ajouter un guard lint/test qui détecte les tests qui appellent
  `POST /api/j10/workflows/:id/runs` sans seeder de nœud V2.

## Fichiers modifiés (US-J10-26)

- `backend/src/routes/j10WorkflowRuns.routes.ts` — Voie A : 422 RUN_GRAPH_INVALID sur toutes issues
- `backend/src/controllers/workflow.controller.ts` — Voie B : prototypeId requis + résolution prototypeVersion
- `backend/src/application/workflows/createWorkflowInstance.usecase.ts` — persist prototypeVersion
- `backend/src/types/persistence.ts` — type CreateInstanceRequestBody étendu
- `services/j10RuntimeService.ts` — extraction `details` des erreurs 422
- `components/workflow/J10GraphIssuesError.tsx` — nouveau composant d'affichage des issues
- `components/workflow/J10AtelierRunControls.tsx` — routage des erreurs graphe vers le composant
- `i18n/{fr,en,de,es,pt,ua}.ts` — clés j10_graph_*
- Tests : `j10-26-snapshot-guardrails.routes.test.ts` (9 tests), `J10GraphIssuesError.test.tsx` (5 tests)
- Tests mis à jour : `j10-workflow-runs.routes.test.ts`, `j10Runs-phase3.routes.test.ts`
