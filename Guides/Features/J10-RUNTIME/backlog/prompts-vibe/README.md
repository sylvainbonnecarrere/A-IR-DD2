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
- `us-j10-17.prompt.md` — §11 : résilience/concurrence worker J10 (isolation d'erreur par run en fan-out, relais events socket depuis le process API, contrainte un seul epoch worker documentée) — `feat/j10-17`. ▶️ **prêt, lancer maintenant** (séquentiel, lead `@16-runtime-engine-specialist` + `@15-architecte-bdd-j10`) (QA-testable : oui).
- `us-j10-13.prompt.md` — correctif US-J10-02 (state machine) — `feat/j10-13`. ✅ mergé #107.
- `us-j10-14.prompt.md` — correctif US-J10-01 (contrats) — `feat/j10-14`. ✅ mergé #108.
- Prompts restants à écrire au fil des phases : ~~RunWorkspace (04 ✅), moteur serveur (05 ✅), replay (06 ✅), releases (07 ✅), graphe multi-nœuds (16 ✅ #118)~~ puis **US-J10-09/10** (UX Atelier/Supervision + overlay — seuil « après 3 US » atteint, lead `@18-canvas-supervision-ui`), **US-J10-11** (worker dédié prod + métriques), **US-J10-12** (egress sandbox — le réordonnancement « avant Tim » a été contredit par la livraison de 08 ; à réévaluer dans le prochain sweep §12).
- Règle ajoutée 2026-12-08 (audit externe) : tests négatifs systématiques + relecture adverse non-auteur sur tout contrat/state machine J10.
- J11-MEDIAS (séparé) : voir `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` — prompts à écrire après J10 phases 2–3.
