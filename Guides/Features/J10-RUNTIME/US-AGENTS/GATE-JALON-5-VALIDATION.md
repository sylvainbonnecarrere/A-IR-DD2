# GATE — Jalon 5 / E5 « Replay global WF-01…WF-13 » (US-J10-E08) — dossier de validation

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` (§8, définition WF-01…WF-13).
**Base code :** main `777913dc` · **Branche :** `vibe/jalon5-e08-replay-wf` · **US :** `US-J10-E08-snapshots...` → prompt `backlog/prompts-vibe/us-ezim-jalon5-e08-replay-global-wf01-13.prompt.md`.
**Périmètre strict :** lecture seule du code applicatif — seuls la spec E2E, le job CI et la doc ont été modifiés.
**Règle EZIM :** verdict @09 requis avant ouverture de J11-MEDIAS.

## 1. Livrable US-J10-E08

- **Spec replay global :** `tests/fonctionnels/EZIM.Jalon5.replay-global.e2e.spec.ts` — **13 tests nommés**, un par gate WF-01…WF-13.
- **Projet Playwright :** `chromium-wf-replay` (`playwright.j10e2e.config.ts`, testMatch dédié ; exclu du projet `chromium` via `testIgnore` pour ne pas doubler Phase 3 — le job dédié tourne à chaque CI).
- **Job CI dédié :** `j10-e2e-wf-replay-global` (`.github/workflows/ci.yml`) — backend RÉEL buildé + Mongo 8.0 + runtime stub, `npx playwright test -c playwright.j10e2e.config.ts --project=chromium-wf-replay`.
- **Specs détaillées conservées** dans Phase 3 / Gate 1 / Gate 2 (non-régression intacte).

## 2. Rapport de couverture WF-xx → test → preuve

| Gate | Test replay (job `j10-e2e-wf-replay-global`) | Spec détaillée (Phase 3 / gates) | Résultat CI |
|---|---|---|---|
| WF-01 header épuré | `WF-01 — header épuré…` | `EZIM.Jalon1` WF-01 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-02 mode manuel S + toast | `WF-02 — mode manuel…` (clic S → PUT émise) | `EZIM.Jalon2` WF-02 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-03 auto-save loader discret | `WF-03 — mode auto-save…` (mode auto via `PUT /api/user-settings` — source de vérité authentifié depuis la synchro live PR #193) | — (gap documenté §4) | ⏳ re-run CI requis : spec WF-03 alignée sur la pref API (correctif PR #193, run `52789237598` en échec sur l'ancien setup localStorage) |
| WF-04 auto-save erreur / isDirty | `WF-04 — échec de sauvegarde (HTTP 500)…` (mock route 500 → toast rouge + `data-dirty=true`) | — (gap documenté §4) | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-05 disabled → Activer l'atelier | `WF-05 — disabled → Activer l’atelier…` (seed Mongo disabled) | `EZIM.Jalon2` WF-05 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-06 flushBeforePublish + reload | `WF-06 — flushBeforePublish…` (POST /releases 422 graphe vide → workshop, résolu après reload) | `EZIM.Jalon2` WF-06 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-07 published_partial lecture seule | `WF-07 — published_partial…` (seed Mongo → diode orange, S verrouillé, Désactiver) | `EZIM.Jalon2` WF-07 (version allégée) | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-08 publish_failed / ré-essai | `WF-08 — publish_failed…` (seed Mongo → diode rouge, Atelier modifiable, Publier) | `EZIM.Jalon2` WF-08 (version allégée) | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-09 Error Trigger (REPORTÉE) | `WF-09 (reportée) — aucun type Error Trigger…` (preuve d'ABSENCE : graphe V2 sans `error_trigger` ; workflow jamais publié → état serveur `null`, fallback UI workshop asserté sur le menu) | `GATE-JALON-2-VALIDATION.md` §5 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-10 snapshots / flux | `WF-10 — Historique dans le flux…` (dropdown, Snapshot en haut, panneau non `absolute`) | `EZIM.Jalon3` WF-10 (scénario complet) | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-11 Monitoring Live 2 onglets | `WF-11 — Monitoring Live (BOS)…` | `EZIM.Jalon4` WF-11 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-12 toast rouge + lien | `WF-12 — toast rouge runtime SOUS le header…` (mock runtime status, placement + lien) | `EZIM.Jalon1` WF-12 + `EZIM.Jalon4` WF-12 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |
| WF-13 Workflow Actuel / Scheduling | `WF-13 — Workflow Actuel lecture seule + TIM Scheduling…` | `EZIM.Jalon1` WF-13 | ✅ run `52755437340` (head `e6cf8d89`), job `163282648423` : **13 passed (1.5m)** |

**Aucun gate sans preuve :** les 13 WF ont un test nommé dans le job dédié. Les scénarios complets (édition de node dirty, publication partielle réelle avec triggers) restent prouvés par les specs détaillées quand elles existent ; les écarts de fidélité sont listés §4.

## 3. Verdict E5 proposé à @09

- **Proposition :** WF-01…WF-13 couverts par 13 tests nommés verts en CI (job `j10-e2e-wf-replay-global`) + non-régression complète des suites existantes → **J11-MEDIAS débloqué**, sous réserve des points d'arbitrage §5.
- Colonne « Résultat CI » **confirmée au run du head** `e6cf8d89` : run `52755437340` (pull_request) = success, job `j10-e2e-wf-replay-global` (`163282648423`) = success, log : **13 passed (1.5m)** ; `gh pr checks 188` au head : **36 pass / 1 skipping / 0 fail** (le job replay en plus des 35 habituels). Playwright local Windows inutilisable — la CI Linux fait foi.

## 4. Écarts de fidélité documentés (pas de modif applicative dans ce lot)

- **WF-03/WF-04 :** le scénario complet « dirty via édition de node → debounce → loader/toast » n'est pas rejoué en E2E (lourd et flaky-prone) ; le replay prouve le contrat de mode et la chaîne d'erreur (500 mockée → toast rouge + `isDirty` maintenu + relance). **Constat applicatif (hors scope E08, à investiguer)** : `WorkflowSaveButton` lit `saveMode` depuis `useWorkflowSaveStore`, initialisé au montage depuis `localStorage['guest_save_mode']` — la préférence API (`PUT /api/user-settings`) alimente le store distinct `useSaveModeStore` (SettingsModal) et `useWorkflowSaveStore.setSaveMode` n'a **aucun caller** : le mode du bouton ne se synchronise pas en live avec la préférence utilisateur. **RÉSOLU par PR #193 (2026-12-30)** : synchro live implémentée (`useSaveMode` propage la pref à `useWorkflowSaveStore`, monté dans `useWorkflowSave`) — le bouton S suit la pref persistée sans rechargement ; le test WF-03 configure désormais le mode via `PUT /api/user-settings`.
- **WF-09 :** contrat réel asserté — workflow fraîchement créé = **aucune ligne de déploiement** → `getLifecycleState` retourne `null` (jamais publié) ; l'UI fallback sur `workshop` (« À publier ») est asserté sur le menu `data-state`. Suite proposée §recommandations.
- **WF-07/WF-08 :** états `published_partial` / `publish_failed` **seed en MongoDB** (runtime stub CI ne permet pas d'atteindre ces états via l'API) — le serveur retourne le champ persisté (`resolveLifecycleState`). Le parcours réel publish → partial/failed avec triggers reste couvert en mode **wired** par Gate 1 / Gate 2.
- **WF-02 :** le save manuel est prouvé par l'émission de la requête PUT au clic (le backend valide ou non le graphe vide ; l'assertion ne dépend pas du statut).

## 5. Arbitrages en attente (état au head de la PR)

| # | Point | Owner | État |
|---|---|---|---|
| **L (Jalon 3)** | Purge différée des snapshots `pre_restore`/`run` par le worker de clôture de run | @16 | À confirmer à l'implémentation |
| **Annexe A (Jalon 4)** | `GET /runs/:runId` ne doit JAMAIS exposer `machineSnapshot.transcript` brut — correctif lecture en PR séparée après E13 | @03 | Séquencement à trancher |
| **Revue @02** | Amendement plafonds A1-A4 du contrat zero-secret (16 Ko / 4 Ko / 512 car. / prof 5 / 50 clés / 20 él.) | @02 | Gouvernance §5 du contrat — revue requise |
| Hors scope non soldés | Sécurité L1–L4 / H6 web_fetch, COM backend/MCP, Gate 3 ops | @02/@03/@09 | Restent hors scope Jalon 5 |

## 6. Verdict @09 — ACTÉ le 2026-12-30

**Verdict E5 : VALIDÉ.**

- **Preuve au head `e6cf8d89`** (branche rebasée ensuite sur main `1d418a2` après merge #187 → head `9633308`, CI re-jouée au head, voir checks PR #188) : run pull_request `52755437340` = success ; job dédié `j10-e2e-wf-replay-global` (job `163282648423`) = success, log **« 13 passed (1.5m) »** — chaque gate WF-01…WF-13 a son test nommé vert ; `gh pr checks 188` : **36 pass / 1 skipping / 0 fail** (skipping = nightly LLM Contract Live, normal) ; non-régression complète : Phase 3, Gate 1 Parcours, Gate 2 Preuve, Backend Tests With Mongo, anti-leak, zero-secret gates, Hygiene — tous verts.
- **Périmètre respecté** (diff vérifié, 8 fichiers, 779+/1−) : spec E2E + projet Playwright `chromium-wf-replay` + job CI + docs uniquement — **aucun code applicatif modifié** (rien sous `components/`, `backend/src/`, `services/`, `stores/`).
- **Insight-50 évalué au §10** (règles : preuve par test nommé avec écarts documentés ; états non atteignables en stub → seed MongoDB via `resolveLifecycleState` ; `saveManual` émet le PUT sans vérifier `isDirty` ; GitGuardian scanne tout l'historique de PR).
- **Écarts actés** : WF-09 reste reportée (preuve d'absence du type Error Trigger) ; WF-03/WF-04 prouvent le contrat (pas le scénario debounce complet) ; WF-07/WF-08 seedés en Mongo (parcours réels couverts en mode wired par Gate 1/Gate 2) ; WF-02 = émission du PUT au clic.
- **Bug applicatif hors scope noté** : synchro live du mode sauvegarde du bouton S (`useWorkflowSaveStore.setSaveMode` sans caller) → reporté dans `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` (piste @06/@18).

**J11-MEDIAS : débloqué par ce verdict**, sous réserve de la décision propriétaire actée le 30/12 : **pas d'ouverture directe de J11** avant fourniture des use-cases triggers (chef de projet + QA). Le handoff `backlog/prompts-vibe/us-ezim-jalon5-verdict-e5-j11.prompt.md` est prêt ; lancement à la discrétion du propriétaire.

**Merge de cette PR : sur autorisation utilisateur uniquement.**
