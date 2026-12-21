# Prompts Vibe — J10-RUNTIME (recadré RAPPORT-ARC-1, 2026-12-08)

Phases **séquentielles** (décision 2026-12-08) ; l'UX canvas démarre après 3 US. Chaque US :
branche `feat/j10-XX` depuis main, PR ouverte dès le 1er push, CI verte constatée au head avant
« livré », ≥1 insight, scénarios QA manuels déclarés si feature visible (DoD §8).

- `us-j10-00.prompt.md` — Phase 0 : terminologie + contrats écrits + gate CI — `feat/j10-00`. ✅ mergé #104 (QA-testable : non).
- `us-j10-01.prompt.md` — Phase 1 : domaine pur (WorkflowRelease/Deployment/Run) — `feat/j10-01`. ✅ mergé #105 (QA-testable : non).
- `us-j10-02.prompt.md` — Phase 1 : state machine partagée front+back — `feat/j10-02`. ✅ mergé #106 (QA-testable : non).
- `us-j10-03.prompt.md` — Phase 2 : persistance + queue durable Mongo (leases, worker générique embedded/dedicated) — `feat/j10-03`. ✅ mergé #109.
- `us-j10-04.prompt.md` — Phase 2 : RunWorkspace isolé par runId + chemins artefacts sûrs — `feat/j10-04`. ✅ mergé #110.
- `us-j10-15.prompt.md` — Persistance V2 des liens + brouillon `draftRevision` — `feat/j10-15`. ✅ mergé #112.
- `us-j10-05.prompt.md` — Phase 3 : moteur serveur interactif, **tranche verticale d'abord** (1 agent/1 outil/1 run manuel, adaptateurs réels + re-dispatch des `fail` + dédup externe idempotencyKey, déclenchement manuel 201/200) — `feat/j10-05`. ✅ livré sur main (push direct `52b21ed` + correctifs revue `9d8b584`) (QA-testable : oui).
- `us-j10-06.prompt.md` — Phase 3 : replay/relecture + annulation + garde-fous web_fetch au niveau run (422 sans allowlist) — `feat/j10-06`. ✅ mergé #113 (QA-testable : oui).
- `us-j10-07.prompt.md` — Phase 4 : activation transactionnelle + releases immuables (publication snapshot+hash, activate 200/422/409, swap active→active journalisé, kill switch préservé, budgets atomiques) — `feat/j10-07`. ✅ mergé #114 (US-J10-15 requise, mergée ; QA-testable : oui).
- `us-j10-08.prompt.md` — Phase 5 : Tim (scheduler Mongo, webhooks HMAC, CRON, concurrence bornée, circuit breaker, kill switch) — `feat/j10-08`. ✅ mergé #117 (`701f4e8`) (QA-testable : oui).
- `us-j10-19.prompt.md` — batterie E2E Playwright Phase 3 (run manuel, web_fetch 422, cancel 409, replay, releases/activation/swap/kill switch, 401/403) — `feat/j10-19`. ✅ mergé #116 (`12bfc6b`, job `j10-e2e-playwright` 6/6).
- `us-j10-16.prompt.md` — Phase 3 : sémantique d'exécution du graphe (ordre topo, cycle→422, chaînage données via artefacts RunWorkspace, arêtes conditionnelles/fan-out/join, stratégie d'échec par nœud, worker multi-nœuds) — `feat/j10-16`. ✅ mergé #118 (`a80f61c`, rebasé sur main propre, CI 29/29 au head `40a943a`) (QA-testable : oui).
- `us-j10-17.prompt.md` — §11 : résilience/concurrence worker J10 (relais events socket depuis le process API via tailer, isolation fan-out, single-epoch, métriques admin) — `feat/j10-17`. ✅ mergé #119 (`cee54a5`, CI 29/29 au head `715f1271`) (QA-testable : oui).
- `us-j10-13.prompt.md` — correctif US-J10-02 (state machine) — `feat/j10-13`. ✅ mergé #107.
- `us-j10-14.prompt.md` — correctif US-J10-01 (contrats) — `feat/j10-14`. ✅ mergé #108.
- `us-j10-09.prompt.md` — Phase 6 : vues Atelier / Supervision — ✅ mergé #120 (`4d7bed8`, branche `vibe/feat-j10-09-25b9f8`, CI 29/29 au head `8c00e47`) (QA-testable : oui).
- `us-j10-10.prompt.md` — Phase 6 : overlay runtime hors `V2AgentNode` (badges, panneau `waiting_human` via `POST /api/j10/runs/:runId/human-input`) — ✅ mergé #124 (`eff0a1d`, CI 29/29 au head `420ec6f`) (QA-testable : oui).
- `us-j10-11.prompt.md` — Phase 7 : **partie A Atelier** (bouton « Lancer » → `createRun`, cancel/replay, overlay live + décision humaine) + **partie B prod** (worker dédié `worker:j10`, transfert d'epoch, métriques agrégées multi-process, alertes, tests de charge N=20) — `vibe/j10-11-3cd94f`. ✅ **mergé #125 (`b2365fa`, 2026-12-11)** — revue Vibe : CI+Security verts au head `071e63f`, backend 25/25 suites / 217/217 tests rejoués en local (mongod 8.0 mémoire), front 10/10, tsc 0, V2AgentNode inchangé, insight-15 évalué §10 — ▶️ (lead `@03-backend` + `@04-cicd-installation` + `@18-canvas-supervision-ui` + `@06-frontend`) (QA-testable : oui).
- Prompts restants à écrire au fil des phases : ~~RunWorkspace (04 ✅), moteur (05 ✅), replay (06 ✅), releases (07 ✅), graphe (16 ✅ #118), résilience (17 ✅ #119), vues Atelier/Supervision (09 ✅ #120), overlay waiting_human (10 ✅ #124), prod+Atelier (11 ✅ #125)~~ puis J11-MEDIAS. US-J10-12 (egress sandbox L3/L4) : prompt prêt `us-j10-12.prompt.md`, lancer après us-j10-11.
- Règle ajoutée 2026-12-08 (audit externe) : tests négatifs systématiques + relecture adverse non-auteur sur tout contrat/state machine J10.
- `us-j10-12.prompt.md` — Phase 7 : egress sandbox durci L3/L4 (iptables/nft DOCKER-USER côté hôte gateway ou proxy egress dédié ; prérequis bloquant des runs autonomes prod, avec US-J10-21) — `feat/j10-12`. ✅ **mergé #126 (`3243691`, 2026-12-11)** — revue Vibe : CI 30/30 au head `7dccf21`, 26/26 tests locaux, guards PASS, insight-16 évalué §10 (lead `@02-securite` + `@04-cicd-installation`) (QA-testable : oui + QA L3 manuels hôte staging, runbook §7).
- `us-j10-21.prompt.md` — **dernier US de J10 : runtime RÉEL en production** (6 critères de clôture du rapport archi/QA §D : vrais handlers câblés + activation 422 `RUNTIME_NOT_WIRED` + contexte par nœud + résultats persistés sans fabrication + intent-before-execute + snapshot brouillon figé + 409 révision + web_fetch IP épinglée + E2E faux fournisseur LLM) — `feat/j10-21`. ✅ **mergé #128 (`e5a9e2d`, 2026-12-11)** — revue Vibe : CI 31/31 au head `601cbfa` (incl. E2E Real LLM 45s), 26/26 suites / 229/229 tests locaux, 12 guards PASS, insight-17 §10 (lead `@01-architecte-applicatif` + `@03-backend` + `@02-securite` + `@06-frontend` + `@04-cicd-installation`) (QA-testable : oui). Voir aussi `Guides/TODO/J10-RUNTIME-archi-qa-todo.md`.
- `us-j10-22.prompt.md` — nettoyage en-tête Atelier/Supervision (rapport §B : retirer commandes V1, sélecteur de mode visible, vocabulaire unique) + champs optionnels C1 (`startNodeId`/`inputs`/`inputSource`/`enabled`) — `feat/j10-22`. ✅ **mergé #130 (`a40c497`, 2026-12-11)** — revue finale Vibe : CI 31/31 au head `6fa38fd`, front 24/24 + back 36/36 locaux, insight-18 §10 (lead `@06-frontend` + `@18-canvas-supervision-ui` + `@01-architecte-applicatif`) (QA-testable : oui).
- J11-MEDIAS (séparé) : voir `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` — prompts à écrire après J10 phases 2–3.
- **Note environnement sandbox agent (2026-12-11)** : les sandboxes Vibe tournent en **Node v22.23.5** → le job `ci:node25:runtime` échoue localement (pin `v24.22.1`), **identique sur `main` non modifiée** → purement environnemental, la CI (Node 24.22.1) fait autorité. Ne PAS toucher au pin. En local sur Node 22 : `npx --yes npm@11 ci` (npm 10 wipe `node_modules` en cas d'échec), suites Mongo via mongodb-memory-server, batches ciblés (la suite complète OOM en local). Le workflow Runtime (Trivy) ne se déclenche que sur les chemins docker/backend — normal qu'il ne tourne pas sur un commit docs/code.

## EZIM — consolidation post-audit (2026-12-17, GO conditionnel reçu)

Ordre autorisé (backlog `j10-backlog-consolidation.md` + `US-AGENTS/README.md`) : **G0-01** d'abord, puis
G1-01 + G1-06 en parallèle, puis G1-02 + G1-04, puis G1-03, puis G1-05. Validation Gate 0 consignée dans
`US-AGENTS/GATE-0-VALIDATION.md` avant tout lancement G1. Aucun code G1 avant. Agents 15-18 sur leurs
domaines, 09 arbitre, 08 valide les preuves E2E, 10 revue sécurité avant merge routes/triggers/artefacts.

- `us-ezim-g0-01.prompt.md` — Gate 0 : standardiser les 3 modes runtime (`.env.example` J10_*, `runtime:check`
  3 modes + `--json`, guard `guard-env-example.mjs`, job `j10-gate0-validation`, docs, GATE-0-VALIDATION.md) —
  branche `feat/ezim-g0-01`. ▶️ **à lancer en premier** (lead `@16` + `@04` + `@10` + `@08`).
- `us-ezim-g0-01.prompt.md` ✅ livré #134 (`2e13c72`) — **Gate 0 VALIDÉ dans son périmètre** (décision 09,
  2026-12-17, commit `5287ab8`) : modes 1–2 exécutés en CI, mode 3 documenté/diagnostiqué/fail-closed ;
  preuves staging/egress/worker reportées au Gate 3. **Gate 1 autorisé.**
- `us-ezim-g1-01.prompt.md` — cadrage initial G1-01 (graphe canvas ↔ persistance V2). **Remplacé pour l’exécution par le
  prompt de complétion ci-dessous**, qui part de la PR existante au lieu d’ouvrir un nouveau lot.
- `us-ezim-g1-01.prompt.md` + `us-ezim-g1-01-completion.prompt.md` — ✅ **G1-01 livrée : PR #136 mergée `187f040`**
  (head `6b190ff`, CI verte sauf 1 FP CodeQL advanced-security `js/sql-injection` sur `clientEdgeId` uuid → dismissal
  manuel onglet Security ; `insight-21` ajouté en revue ; E2E navigateur reload reporté à G1-05) (lead `@18`).
- `us-ezim-g1-06.prompt.md` — ✅ **G1-06 livrée : PR #137 mergée `d8aa2f1`** (head `b6ab055`, 34 pass/skipping 0 fail ;
  ADR-001 + `insight-20`) (lead `@15`).
- `us-ezim-g1-04.prompt.md` — ✅ **G1-04 livrée : PR #144 mergée `e05665d`** (head `08f0b50`, 35 pass/skipping 0 fail,
  incl. job `j10-e2e-gate1-parcours` avec assert « preuve refusée en mode stub » ; `insight-22`) (lead `@16`).
- `us-ezim-g1-02.prompt.md` — ✅ **G1-02 livrée : PR #140 mergée `3d1a5e6`** (head `7b31673` après rebase+revue, 35 pass/skipping 0 fail ; insight-23 ; E2E API + composants UI, parcours 100 % UI = G1-05) (lead `@15`).
- `us-ezim-g1-03.prompt.md` — ✅ **G1-03 livrée : PR #147 mergée `0b31872`** (head `cc77dcb` rebasé, 35 pass/skipping 0 fail ; insight-24 = `insight-vibe-01`) — le flake CI Monaco était un flake CDN jsdelivr, corrigé test-only par #149 (`c62e722`). : triggers CRON
  configurables + `armed` additif hors hash + URL/test webhook (réalise `insight-vibe-01`), routes
  `j10WorkflowTriggers.routes.ts`, panneau Tim J10, E2E `EZIM.G1.triggers.e2e.spec.ts` (lead `@17` + `@15` + `@03` +
  `@06` + `@18` + `@02` + `@08`).
- `us-ezim-g1-05.prompt.md` — ✅ **LIVRÉ ET MERGÉ : PR #153 → `6b981c2`** (CI head `e23592a` : 34 pass/1 skipping/0 fail ; job `j10-e2e-gate1-parcours` PASS run `50379583202` ; insight-27) (G1-01 #136, G1-02 #140, G1-03 #147, G1-04 #144 toutes mergées + US-J10-23 #151 + US-J10-24 #152 (hydratation graphe V2 au reload, prérequis « recharger » du parcours)) : parcours E2E 100 % UI en CI, puis validation Gate 1 par @09. :
  parcours E2E de vérité 100 % UI en CI sur le job `j10-e2e-gate1-parcours` (spec `EZIM.Gate1.parcours.e2e.spec.ts`),
  seed vault de test + faux provider étiqueté « protocole », `GATE-1-PARCOURS-E2E.md` (lead `@08` + `@18` + `@17` +
  `@16` + `@04` + `@02`).
- Règle commune : re-vérifier le head réel, PR **ready-for-review dès le 1er push** (les drafts ne déclenchent aucun
  run `pull_request`), branche `vibe/...-<suffix>`, six locales existantes `fr/en/de/es/pt/ua` sans en inventer,
  preuves négatives/E2E/concurrence/ownership, CodeQL sans masquage et CI verte au head. **Gate 1 reste en cours /
  non validé** jusqu’à G1-05 et la décision `@09`. Dépendabot : ne jamais pusher dans une branche dependabot (lock
  regen sous npm 11 → dual gate rouge) — reprendre le bump sur branche dédiée, lock régénéré sous npm 10
  (cf. #139/#145/#146, §10 2026-12-17).

- `us-j10-23-ux-atelier-tim-scheduling.prompt.md` — ✅ **LIVRÉE ET MERGÉE : PR #151 → `05f689f`** (CI verte au head `9243421` : 34 pass/1 skipping/0 fail ; revue locale front 63/63 + back 20/20, tsc 0 ; insight-25 évalué §10 ; arbitrages §2.1–§2.10 validés dont fix createInstance §2.9) — lot UX post-G1-03 — supprimer le bouton
  doublon « historique des runs » (liste via le mode Historique, taille fixe + scroll + bouton supprimer par ligne avec
  `DELETE /api/j10/workflows/:workflowId/runs/:runId` neuf), retirer « Trigger J10 » de la carte, créer la page TIM **Scheduling** (charte
  rouge, blocs avec état déployé/infos/activité, header « Créer un scheduler », formulaires avec nom + presets CRON
  simplifiés), et **node CRON dédié rouge** sur la carte avec handles de connexion (décision @09). Branche
  `vibe/j10-23-ux-2f568d`, PR ready-for-review. Livrable avant G1-05
  (testids carte conservés stables). Contrat : `erreurs/2026-12-18-qa-ux-atelier-tim-csp.md` (point CSP/eval Monaco documenté hors scope,
  fix US-SEC). Lead `@18` + `@07` + `@17` + `@03` + `@15` + `@08`. Insight 25.
  Rapport architecte (@09) : `rapport-us-j10-23-architecte.prompt.md` (arbitrages §2.1–§2.10, dont le fix
  `createInstance` §2.9 et le gap d'hydratation des nœuds trigger §2.10).
- `us-j10-24-hydratation-graphe-v2-reload.prompt.md` — ✅ **LIVRÉ ET MERGÉ : PR #152 → `83f0000`** (CI head `bb3ebd6` : 34 pass/1 skipping/0 fail ; revue locale front 21/21 + back 18/18, tsc 0 ; insight-26 §10) — initialement ▶️ à lancer avant G1-05 (le parcours Gate 1 assert l’identité UI après « recharger ») : hydrater le graphe V2 complet au reload (nœuds trigger/event/action + edges V2 absents du snapshot workspace — gap §2.10 du rapport, confirmé en revue : `applyWorkspaceSnapshot` ne rehydrate que les instances agent ; lecture canonique `GET /:id/v2/graph`) ; `useDesignStore` reste source unique, 0 écriture legacy. Branche `vibe/j10-24-hydratation-<suffix>`, PR ready au 1er push (lead `@18` + `@06` + `@03` + `@08`).
- `us-j10-25-supervision-audit-scheduling-multiwf.prompt.md` — ✅ **LIVRÉ ET MERGÉ : PR #154 → `b909e34`** (CI head `6349dbd` : 34 pass/1 skipping/0 fail ; Gate 1 Parcours + Phase 3 verts ; insight-28/29 §10 ; fix revue A4 type instanceId) — initialement ▶️ après G1-05 : insight-25 propositions 2-3 — panneau d’audit lisible en Supervision (dont `run_deleted`, route GET audit additive si absente) + page Scheduling multi-workflow (sélecteur de workflow en header). Hors scope : Monaco ESM/CSP = US-SEC. Branche `vibe/j10-25-...-<suffix>` (lead `@18` + `@06` + `@03` + `@17` + `@15` + `@08`). + insight-26 prop. #1 (un seul appel groupé nodes+edges au lieu de 2) et #2 (hydratation aussi au changement de workflow).
- `us-j10-26-snapshot-guardrails-bloquants.prompt.md` — ✅ **LIVRÉ ET MERGÉ : PR #155 → `b65d6d7`** (CI head `a961c6f` : 34 pass/1 skipping/0 fail ; Gate 1 Parcours + Phase 3 + Gate 0 verts ; insight-30 §10 ; insight-27 A2 résolu) (insight-27 A2, priorité haute) : issues de snapshot BLOQUANTES (422 détaillé) à la création run/release + `prototypeId`/`prototypeVersion` garantis sur tous les chemins de création d’instance (`POST /:id/v2/instances`) — plus de run `completed` sans exécuter le nœud agent. Hors scope : Gates 2-5 (verrouillés tant que Gate 1 non validé @09), US-SEC Monaco/CSP, J11. Branche `vibe/j10-26-snapshot-guardrails-<suffix>`, PR ready au 1er push (lead `@15` + `@03` + `@18` + `@08` + `@10`).
- `us-j10-27-migration-orphaned.prompt.md` — ✅ **LIVRÉ ET MERGÉ : PR #158 → `756c81c`** ( (en revue, CI verte au head `974322e` : runs `50830836206` CI + `50830836196` Security en success — Gate 1 Parcours 4m56s, Phase 3 4m3s, Backend Tests Mongo 4m20s, CodeQL OK)** (insight-30 A4 résolu, insights-33/34) : migration 015 idempotente additive `snapshotStatus:'orphaned'` des instances legacy sans prototype + nœuds orphelins affichés cassés (testid `j10-agent-node-orphaned-<nodeId>`) + CTA rattacher via flow from-prototype ; `prototypeId` reste optionnel en base (marquage ≠ référence inventée — pas de `required` Mongoose). Branche `vibe/j10-27-orphaned-9c0667` (lead @15 + @03 + @16 + @18 + @08).
- `us-j10-28-reattach-in-place.prompt.md` — ✅ **LIVRÉ** (pour l’équipe G2-01 @18 lead + @15 + @03 + @08) : reattach-in-place `PUT /:workflowId/v2/instances/:instanceId/prototype` (ownership, prototypeVersion résolu, `snapshotStatus:'ok'` sur l’instance existante — débloque le graphe sans supprimer le nœud orphelin, run 422→201) + CTA du nœud cassé en reattach + 409 `INSTANCE_NOT_ORPHANED`. i18n ×6. Insight-36 (insight-34 soldé, insight-32 rec 3 vérifié, insight-28 reporté). Branche `vibe/j10-28-reattach-39c389`.
- `us-ezim-g2-01-supervision-run-historique-fidele.prompt.md` — ✅ **LIVRÉ ET MERGÉ : PR #156 → `0e884b7`** (CI head `31fb6ce` : 33 pass/1 skipping/0 fail, Phase 3 + Gate 1 Parcours PASS ; fix revue config ; insight-31/32 §10 ; GitGuardian = incident historique d0a17fe, dashboard manuel) (1re US du Gate 2, cadrage GATES-2-5-CADRE.md, Gate 1 VALIDÉ b65d6d7) : run historique = release exacte figée (hash + snapshot whitelisté sur `GET /runs/:id`, `release: null` explicite si interactif) + agrégation `nodes[]` par nœud sur `GET /runs/:id/trace` (statut, durée, tokens/coût, erreur) + badge release active vs historique + section « Détail par nœud » repliable dans le flux (`J10RunSupervisionPanel`). i18n ×6. Insight-31 + **insight-32 (correctif infra CI E2E : auth MongoDB + storage root)**. Branche `vibe/g2-01-supervision-39c389` (lead @18 + @15 + @08 + @07). E2E Gate 2 reporté à G2-05. CI : Gate 1 Parcours ✅, Phase 3 échecs fonctionnels restants (hors scope).
- `us-ezim-g2-02-replay-identique-release.prompt.md` — ✅ **LIVRÉ ET MERGÉ : PR #157 → `a4e9f3d`** (CI head `dcee505` : 34 pass/1 skipping/0 fail ; insight-33 §10) (2e US du Gate 2) : rejouer à l’identique depuis la Supervision = nouveau run depuis le snapshot de la **release figée** du run d’origine (jamais le brouillon), `releaseId`/`replayOf` tracés, idempotent, bouton `j10-run-replay-identical-<runId>` dans `J10RunSupervisionPanel`, 409 `RELEASE_NOT_FOUND` si release supprimée. i18n ×6 (`supervisionReplay*`). Insight-33. Branche `vibe/g2-02-replay-identique-39c389` (lead `@15` + `@03` + `@18` + `@08`).
