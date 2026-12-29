# US-EZIM-G1-04 — Rendre le runtime réel explicitement installable et visible (Gate 1)

**Référence décision :** `../backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-04, owner 16, P0 bloquante).
Base code vérifiée : main `4e351e7`.

## 1. Décision et objectif

- **Problème réel prouvé** (backlog EZIM + AUDIT-E §4.4/§5.3 ; vérifié au head) : le runtime réel exige
  `J10_EFFECT_HANDLERS=wired` + un mode worker, mais cette configuration n'est pas exposée dans le parcours local
  standard (`.env.example` sans `J10_*` — US-EZIM-G0-01), et rien dans l'UI ne distingue un runtime **stub** d'un
  runtime **réel** : un utilisateur peut croire faire tourner une automatisation réelle sur des stubs (le fail-closed
  serveur bloque l'activation 422, mais l'UI ne le rend pas lisible en amont).
- **Objectif mesurable** : l'écran affiche un indicateur d'état runtime rattaché au statut réel du backend
  (`GET /api/j10/workflows/:id/deployments` expose déjà `runtimeWired`) : **`Simulation`** (stub) / **`Runtime prêt`**
  (wired) / **`Runtime bloqué`** (wired mais prérequis manquants, ex. storage/Mongo) ; un contrôle de préparation
  runtime lisible guide l'installation locale (lien doc 3 modes) ; **la preuve E2E Gate 1 est refusée si le process
  tourne en mode stub** (assert dans le job CI) ; le fail-closed serveur (422 `RUNTIME_NOT_WIRED`, run stub → `failed`/`security`)
  est conservé.
- **Ce que l'US ne fait pas** : ne change pas les defaults (stub reste le défaut sûr hors prod) ; ne supprime pas le mode
  démo ; ne fait pas la preuve staging (Gate 3).

## 2. Agent responsable

- **Owner principal** : `@16-runtime-engine-specialist`.
- **Contributeurs** : `@04-cicd-installation` (job CI assert wired, docs install), `@10-securite-audit` (aucun secret UI/logs),
  `@08-testeur-e2e` (assert stub-refusé dans le job Gate 1), `@18-canvas-supervision-ui` + `@07-designer-ux` (indicateur UI),
  `@06-frontend` (client statut runtime).
- **Fichiers sous responsabilité** : `services/j10RuntimeService.ts` (+ `getRuntimeStatus` global, ex. `GET /api/j10/runtime/status`
  nouveau endpoint read-only qui agrège `effectHandlersWiring` + workerMode + storage + mongo), bandeau/toolbar
  (`WorkflowToolbar.tsx`, `automation-badge-not-wired` existant), page/panneau « Préparation du runtime » (doc 3 modes liée),
  `.github/workflows/ci.yml` (job `j10-e2e-gate1-parcours` assert `runtimeWired === true`), docs, i18n, tests.

## 3. Analyse d'impact

- **Domaine/contrats** : aucun changement de contrat métier ; **nouveau endpoint read-only** `GET /api/j10/runtime/status`
  → 200 `{ effectHandlers: 'stub'|'wired', workerMode, storageRootWritable, mongoVersion, runtimeReady: boolean, label: 'Simulation'|'Runtime prêt'|'Runtime bloqué' }`.
- **Persistance** : lecture seule.
- **API** : 1 nouvel endpoint GET (requireAuth, rate limit, aucun secret — jamais de chemin absolu complet ? `storageRoot`
  affiché tronqué/résolu relatif ; aucun secret).
- **Stores/UI** : store léger `useJ10RuntimeStatusStore` (poll 30 s + au focus) ; bandeau global : `Simulation` (gris/ambre),
  `Runtime prêt` (vert), `Runtime bloqué` (rouge) avec lien « Préparer le runtime » (doc 3 modes + `runtime:check`).
- **Sécurité** : l'endpoint ne sert aucun secret, aucun chemin absolu complet (tronquer), requireAuth.
- **Compatibilité** : additif ; le bandeau `automation-badge-not-wired` existant est réconcilié avec ce nouvel indicateur.
- **CI** : le job Gate 1 (G1-05) assert `runtimeWired===true` avant le parcours et échoue sinon ("preuve refusée en mode stub").
- **Tests** : endpoint (3 états), store, composant bandeau, job CI.

## 4. Dépendances

- US prérequises : **US-EZIM-G0-01** (3 modes documentés — le panneau pointe dessus).
- Composants réutilisés : `effectHandlersWiring.ts`, `workerMode.ts`, `environment.ts`, `getDeployment` (`runtimeWired`),
  bandeau existant, `runtime:check`.
- Dépendances externes : aucune.

## 5. Contrats et spécification fonctionnelle

- **Entrées** : session authentifiée ; poll `GET /api/j10/runtime/status`.
- **Sorties** : `{ effectHandlers, workerMode, workerRunning?, storageWritable, mongoVersion, runtimeReady, label }`.
- **États** : `Simulation` = handlers stub ; `Runtime prêt` = wired + prérequis OK ; `Runtime bloqué` = wired mais storage/Mongo/worker KO (détail sans secret).
- **Transitions** : aucune (read-only).
- **Invariants** : (1) jamais de run simulé présenté comme réel (fail-closed + UI) ; (2) aucun secret/chemin absolu servi ;
  (3) le Gate 1 E2E refuse le mode stub ; (4) un run sur stub en prod reste `failed`/`security`.
- **Ownership** : requireAuth (pas d'ownership, c'est un statut global).
- **Idempotence/concurrence** : GET pur.
- **Payloads** : ci-dessus.

## 6. Erreurs et politique de dégradation

| Cas | Détection | Code HTTP métier | État persistant | Action UI | Retryable | Journalisation |
|---|---|---|---|---|---|---|
| Non authentifié | middleware | 401 | — | reconnexion | oui | — |
| Backend indisponible | fetch KO | — | dernier statut connu « périmé » | bandeau « statut inconnu » | oui | log front |
| Sonde storage/Mongo KO (wired) | endpoint sonde | 200 avec `runtimeReady:false`, `label:'Runtime bloqué'` + cause | — | panneau « Préparer le runtime » | oui | log serveur sans secret |
| Mode stub détecté | endpoint | 200 `label:'Simulation'` | — | bandeau « Simulation » + lien doc | oui | — |

Aucun broad catch ; le bandeau reflète fidèlement l'indisponibilité.

## 7. UX et texte utilisateur

- Bandeau global visible : **Simulation** / **Runtime prêt** / **Runtime bloqué** (+ cause courte, ex. « Mongo < {min}.0 » — seuil 7.0 en prod/dedicated, 6.0 en local/embedded depuis le 2026-12-29).
- Panneau « Préparer le runtime » : 3 modes (démo / local réel / prod), commandes (`runtime:check`), liens runbooks ; jamais de secret saisi dans l'UI.
- Textes : « Ce processus exécute des handlers stub — aucune automatisation réelle » (Simulation) ; « Runtime réel câblé (wired) » (prêt).
- Interdit : lancer la preuve Gate 1 depuis l'UI en mode Simulation (bouton désactivé + tooltip).
- Accessibilité : bandeau aria-live, contraste, testids `j10-runtime-status-badge`, `j10-runtime-prepare-panel`. i18n : 8 locales.

## 8. Plan d'implémentation

1. **Endpoint** (`@03`+`@16`) : `GET /api/j10/runtime/status` (read-only, sondes storage/Mongo/wiring) + tests (3 labels).
2. **Client/store** (`@06`) : `getRuntimeStatus` + store poll.
3. **UI** (`@18`+`@07`) : bandeau global + panneau préparation (lien doc 3 modes) ; réconciliation avec `automation-badge-not-wired`.
4. **CI** (`@04`) : job Gate 1 assert `runtimeWired===true` (preuve refusée sinon).
5. **Tests** (`@05`/`@08`) : §9.

## 9. Tests obligatoires

- Endpoint : stub → `Simulation` ; wired OK → `Runtime prêt` ; wired + storage KO → `Runtime bloqué` + cause ; 401 sans token ; aucun secret/chemin absolu dans la réponse (assert).
- Store/composant : bandeau 3 états + aria-live ; panneau liens doc.
- CI : job `j10-e2e-gate1-parcours` échoue si `J10_EFFECT_HANDLERS != wired` (assert explicite, message « preuve refusée en mode stub »).
- Non-régression : `runtimeWired` (US-J10-21) toujours exposé ; suites existantes ; hygiene.
- Adverse : endpoint avec storage non writable → `Runtime bloqué` (pas de 500).

## 10. Livrables attendus

- Endpoint `GET /api/j10/runtime/status` + tests, client + store, bandeau + panneau UI, i18n, assert CI Gate 1,
  docs (lien 3 modes), README US-AGENTS, insight §10.

## 11. Définition de fini

- [x] L'écran affiche `Simulation` / `Runtime prêt` / `Runtime bloqué`, rattaché au statut réel backend.
  Bandeau global `j10-runtime-status-badge` (toolbar canvas, poll 30 s + focus, aria-live) alimenté par
  `GET /api/j10/runtime/status` ; 4e état « statut inconnu » / suffixe « périmé » si fetch KO ;
  panneau « Préparer le runtime » `j10-runtime-prepare-panel` (3 modes + `runtime:check` + lien
  `GATE-0-VALIDATION.md`) ; 30 clés i18n dans les 6 locales réelles (fr/en/de/es/pt/ua — le cadrage
  disait « 8 locales », écart documenté dans l'insight-22 comme pour G1-06).
- [x] Impossible d'interpréter un runtime stub comme réel (bandeau + 422 fail-closed + assert CI Gate 1).
  L'endpoint lit `isJ10EffectHandlersWired()` — même source que le garde 422 et que `runtimeWired`
  (US-J10-21) ; badge par workflow `automation-badge-not-wired` réconcilié sur le store partagé ;
  job CI `j10-e2e-gate1-parcours` : assert shell `J10_EFFECT_HANDLERS=wired` (« preuve refusée en mode
  stub ») + `runtime:check` coherent + spec `j10-gate1-runtime-wired.e2e.spec.ts` (sondes réelles →
  `runtimeReady === true`). Fail-closed vérifié localement dans les deux sens.
- [x] Une installation documentée atteint l'activation sans lire le code ; aucun secret UI/logs.
  Panneau « Préparer le runtime » (3 modes, commandes, lien doc Gate 0) + section dédiée dans
  `Guides/Features/J10-RUNTIME/README.md` ; contrat de réponse whitelisté (8 clés), `storageRoot`
  jamais exposé, `causes` en codes courts — test « aucun secret ni chemin absolu » dédié.
- [x] CI verte au head PR ; DoD §8. — `gh pr checks 144` : **34 pass, 0 fail, 1 skip**
  (`LLM Contract Live (nightly)`, job nightly hors PR — identique aux autres PRs) ; runs CI
  `50193939407` + `50193939468`. Inclus : `J10 E2E Gate 1 Parcours (wired requis)` **pass**,
  `J10 No Raw FS Gate` **pass** (après correctif `2d23d4d`, cf. insight-22 §Retour CI),
  Backend Tests With Mongo, Hygiene Gate (format:changed), CodeQL ×2, Semi-E2E Playwright.

## 12. Preuve de livraison

- Endpoint prouvé par tests HTTP (supertest + Mongo réel) dans les 3 configs : stub → `Simulation`,
  wired OK → `Runtime prêt`, wired + storage/Mongo KO → `Runtime bloqué` + cause (200, jamais 500) ;
  401 sans token ; assert « aucun secret/chemin absolu + clés whitelistées ». Spec Gate 1 exécutée
  localement sans `wired` → échec « preuve refusée en mode stub » (fail-closed) ; avec `wired` +
  storage + Mongo → `runtimeReady === true`, `label 'Runtime prêt'`.
- Tests : `backend/src/services/j10/__tests__/runtimeStatus.service.test.ts` (8),
  `backend/src/routes/__tests__/j10RuntimeStatus.routes.test.ts` (6),
  `backend/src/__tests__/j10-gate1-runtime-wired.e2e.spec.ts` (2) — 16/16 via
  `npm --prefix backend run test:j10:gate1` ; non-régression backend 29/29 (gate0 guard,
  deployments, runtime-check-report) ; frontend 13/13 nouveaux (store 5 + badge/panneau 8) et
  44/44 sur les suites liées existantes.
- Job CI `j10-e2e-gate1-parcours` créé (mongo:8.0, env wired, mkdir storage, migration 010,
  runtime:check, jest gate1) + ajouté aux `needs` du job `report` ; spec Gate 1 exclue de la suite
  par défaut et de `jest.j10e2e.config.js` (vérifié par `--listTests`).
- PR : draft **#144** (branche `vibe/ezim-g1-04-runtime-status-7a7d77`) — `gh pr checks 144` :
  **34 pass, 0 fail, 1 skip** (nightly) ; runs `50193939407`/`50193939468`.
  Premier run `50191948523` : 1 échec `J10 No Raw FS Gate` → corrigé (`2d23d4d`, sonde déplacée dans
  `runWorkspace.ts`) puis runs verts complets. Insight détaillé (avec retour d'expérience CI) :
  `../insight/insight-22-ezim-g1-04-runtime-reel-installable.md`.
- Passage US suivante : G1-04 merge → G1-05 (parcours E2E) qui s'appuie sur cet indicateur et
  branchera le parcours UI complet sur le job `j10-e2e-gate1-parcours`.

## 13. Risques et rollback

- **Risque** : faux sentiment de réalité (stub maquillé) → assert CI + bandeau + fail-closed serveur (3 couches).
- **Risque** : fuite de chemin/secret via l'endpoint → réponse tronquée, test assert, relecture `@10`.
- **Rollback** : endpoint read-only + UI → retrait du bandeau suffit ; aucun état modifié.
- **Détection** : poll 30 s + assert CI + tests endpoint.
