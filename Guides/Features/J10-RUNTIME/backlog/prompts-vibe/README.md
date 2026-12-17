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
- `us-ezim-g1-01-completion.prompt.md` — ▶️ **actionnable maintenant** : reprendre la PR draft **#136** en place
  (`vibe/ezim-g1-01-edges-store-ad41df`), corriger la cause CodeQL NoSQL sans suppression, exécuter le vrai E2E
  navigateur reload/suppression/isolation/offline/release et ajouter ADR + `insight-21`. Head analysé : `89cd8c7`, à
  re-vérifier au lancement (lead `@18` + `@06` + `@15` + `@03` + `@08`).
- `us-ezim-g1-06.prompt.md` — G1-06 : contrat `ArtifactRef` commun, résolveur unique, 0 chemin absolu, hash vérifié.
  PR draft **#137**, CI verte au head documentaire `b6ab055` (33 pass, 1 skip nightly) ; **en attente de revue/merge**,
  pas encore une dépendance satisfaite (lead `@15` + `@16` + `@11`).
- `us-ezim-g1-02.prompt.md` — 📝 **prêt, lancement bloqué** : cycle release→activation→désactivation, six méthodes
  client, UI et E2E wired + Vault. Lancer seulement après merge de **#136 et #137**, depuis le dernier `origin/main` ;
  exécutable ensuite en parallèle de G1-04 (lead `@15` + `@03` + `@06` + `@18` + `@08`).
- `us-ezim-g1-04.prompt.md` — 📝 **prêt, lancement bloqué** : endpoint de statut runtime sans secret, store/UI trois
  états et préflight CI réutilisable. Mêmes conditions de merge/rebase que G1-02 ; exécutable en parallèle. Le prompt
  impose l’arbitrage ADR `@09` : G1-04 fournit `j10-gate1-runtime-preflight`, sans casser les E2E stub ni prétendre
  réaliser le job de parcours G1-05 (lead `@16` + `@03` + `@04` + `@06` + `@08`).
- **Non préparés comme prompts actionnables** : G1-03 (triggers CRON/armed/webhook, après G1-02) et G1-05 (parcours E2E
  Gate 1 CI, après G1-01…G1-04). Leurs dépendances ne sont pas satisfaites ; ne pas les lancer avec cette vague.
- Règle commune aux trois prompts : re-vérifier le head réel, PR **draft** et branche `vibe/...-<suffix>` (exception :
  #136 mise à jour en place), six locales existantes `fr/en/de/es/pt/ua` sans en inventer, preuves négatives/E2E/
  concurrence/ownership, CodeQL sans masquage et CI verte au head. **Gate 1 reste en cours / non validé** jusqu’à G1-05
  et la décision `@09`.
