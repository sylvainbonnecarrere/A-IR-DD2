# Prompt Vibe — US-J10-26 : plus de faux-succès — issues de snapshot BLOQUANTES + prototypeId garanti sur tous les chemins de création d'instance (insight-27 A2)

> **PRÊT — lancer depuis le dernier `origin/main`** (main post-#154 : Gate 1 complet G1-01…G1-06, US-J10-23/24/25 livrés).
> **Source (contrat)** : `Guides/Features/J10-RUNTIME/insight/insight-27-ezim-g1-05-anomalies-parcours-ci.md` **A2** (priorité haute, consigné dans `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md`) — instance créée via `POST /api/workflows/:id/v2/instances` sans `prototypeId`/`prototypeVersion` → son nœud est **silencieusement exclu** du snapshot de run/release (`releaseSnapshotBuilder.buildAgentNode` pousse une issue mais le nœud est ignoré) → run stub peut finir `completed` SANS exécuter le nœud agent ; en `wired` → `RUNTIME_NOT_RESOLVED` + event rejeté. Aujourd'hui seule `GRAPH_CYCLE` est bloquante (`j10WorkflowRuns.routes.ts` ~:248-251 et `j10WorkflowDeployments.routes.ts` `createReleaseFromDraft`).
> Agents : **`@15-architecte-bdd-j10`** (lead) + **`@03-backend`** + **`@18-canvas-supervision-ui`** (surfaçage UI) + **`@08-testeur-e2e`** + **`@10-revue-securite`**.
> Arbitrage `@09`. Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/j10-26-snapshot-guardrails-<suffix>`, 6 locales existantes, CI verte au head (`gh pr checks <N>`), ≥1 insight, DoD §8, testids stables (`canvas-mode-*`, `j10-run-history-item-*`, `j10-trigger-item-*`, parcours Gate 1 non régressé).

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/j10-26-snapshot-guardrails-<suffix> origin/main`.
2. Lire insight-27 §A2 et vérifier au head réel :
   - `backend/src/services/j10/releaseSnapshotBuilder.ts` `buildAgentNode` (issues non bloquantes : `prototypeId`/`prototypeVersion`/`llmProvider`/`llmModel` manquants, tools invalides…) ;
   - `backend/src/routes/j10WorkflowRuns.routes.ts` ~:248 (création de run : seul `GRAPH_CYCLE` → 422 ; autres issues ignorées) ;
   - `backend/src/routes/j10WorkflowDeployments.routes.ts` `createReleaseFromDraft` (même pattern : `RELEASE_GRAPH_INVALID` sur `built.issues` — vérifier si les issues non-cycle y sont déjà bloquantes ou non) ;
   - `backend/src/routes/workflows.routes.ts` `POST /:id/v2/instances` → `createInstance` (`agentConfig.prototypeId?` optionnel) et le modèle `AgentInstance` (`prototypeId` requis ? vérifier le niveau zod vs Mongoose — insight-25 a déjà montré un écart `systemPrompt`).

## 1. Voie A (recommandée, bloquante) — issues de snapshot = 422 détaillé à la création du run/release

1. À la création de run (`POST /api/j10/workflows/:workflowId/runs`) : si `buildReleaseSnapshotFromGraph` retourne des issues (hors ou incluant `GRAPH_CYCLE`), répondre **422** avec code dédié (ex. `RUN_GRAPH_INVALID`) + `details: issues` — **aucun run créé** (invariant « état inchangé » déjà testé pour le cycle, à étendre).
2. Même chose côté release/activate (`createReleaseFromDraft`) si ce n'est pas déjà le cas pour toutes les issues.
3. **Non-régression Gate 1** : le parcours `EZIM.Gate1.parcours.e2e.spec.ts` crée son instance AVEC prototype — il doit rester vert ; ajouter un test route prouvant le 422 détaillé sur instance sans prototype + 0 run persisté.
4. UI : surfacer le 422 détaillé (liste des issues lisibles, i18n ×6) dans les flux « Tester » / « Publier » / « Activer » — aujourd'hui un échec opaque. Composant + test.

## 2. Voie B (défense en profondeur) — `prototypeId`/`prototypeVersion` garantis à la création d'instance

1. `POST /:id/v2/instances` : si `agentConfig.prototypeId` absent → soit dériver du `robotId` (prototype par défaut du robot, si déterministe), soit **400 explicite** listant le champ manquant — JAMAIS d'instance persistée sans prototype. Aligner zod (route) et Mongoose (modèle) sur le même requis.
2. Migration/lecture : les instances existantes sans prototype (créées avant ce fix) doivent apparaître comme issue bloquante côté Voie A (pas de migration de données silencieuse).
3. Tests : 400 sans prototypeId (rien persisté), dérivation par défaut si retenue, 200 avec prototypeId, non-régression des tests existants de création d'instance.

## 3. Tests obligatoires

- Routes : 422 `RUN_GRAPH_INVALID`/`RELEASE_GRAPH_INVALID` avec `details` sur instance sans prototype (run non créé / release non créée, état inchangé) ; 400 création instance sans prototype ; parcours Gate 1 toujours vert (`j10-e2e-gate1-parcours`).
- Composant : message d'erreur 422 détaillé affiché au clic Tester/Publier/Activer.
- E2E : non-régression `EZIM.UX.j10-23`, `J10.US-J10-19`, semi-E2E (testids stables).

## 4. Documents et livraison

1. Insight-27 §A2 marqué « résolu par US-J10-26 (PR #N) » ; ≥1 nouvel insight (ex. règle « toute issue de snapshot est bloquante à la création run/release — jamais de nœud silencieusement exclu ; un run `completed` doit impliquer l'exécution effective des nœuds »).
2. README prompts + §10 côté revue. PR ready au 1er push, CI verte au head avant merge.

## 5. Hors scope

- Gates 2-5 (cadrage `GATES-2-5-CADRE.md` — verrouillés tant que Gate 1 non validé par @09) ; US-SEC (Monaco ESM / CSP) ; J11-MEDIAS ; rate-limiter lecture/mutation (A3, documenté) ; provisioning Python CI (A4) ; overlays (règle A2 entérinée) ; toute écriture legacy `Workflow.nodes/edges`.
