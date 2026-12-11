# Backlog J10-RUNTIME — recadré par RAPPORT-ARC-1 (2026-12-08)

Cadrage : `../RAPPORT-ARC-1-ARCHITECTURE-RUNTIME.md` (verdict GO conditionnel, 27 critères
§14). Plan : `j10-plan.md`. **Décisions responsable 2026-12-08** : phases séquentielles (UX canvas
après 3 US) ; worker = `embedded` en dev / `dedicated` en prod (confirmé) ; rétention (recommandation
responsable adoptée) : releases conservées jusqu'à suppression explicite, events 30 j, transcripts
selon politique existante, payloads webhook effacés après traitement, médias éphémères TTL 24 h.

## US-J10-00 — Phase 0 : terminologie produit + contrats écrits (séquentiel, 1er)

- **Agents responsables** : `@01-architecte-applicatif` (lead) + `@10-documentaliste`.
- **Criticité** : haute (tout le jalon dépend du vocabulaire : sélection ≠ déploiement ≠ release ≠ run).
- **Dépendances** : RAPPORT-ARC-1 §1/§5 ; J9-LLM clos. Aucun code runtime.
- **Risques** : confusion `isActive` (sélection) vs déploiement (critère ARC-1 risque #1).
- **Impacts/tests** : doc de terminologie + mapping ancien→nouveau ; test de non-régression grep
  (interdire `isActive` comme flag de déploiement dans les nouveaux contrats).
- **Critères d'acceptation** : glossaire validé (workflow sélectionné / brouillon / release /
  déploiement / run), vues Atelier/Supervision nommées, politique missedRuns écrite, chantier
  médias isolé (J11).
- **QA testable** : ❌ non (doc).
- **État d'avancement** : ✅ livré 2026-12-08 — terminologie validée + gate CI en place (CI verte
  constatée au head, voir Handoff).
- **Handoff US-J10-00** : glossaire de référence = `backlog/terminologie.md` (vocabulaire verrouillé :
  workflow sélectionné / brouillon / release immuable+hash / déploiement `activeReleaseId` / run ;
  vues **Atelier**/**Supervision** + règle de vue par défaut 3 cas ; activation transactionnelle
  « Activer l'automatisation » = create release + bascule atomique `activeReleaseId` ; arrêt
  gracieux des triggers puis arrêt forcé explicite ; `missedRuns: skip|runOnce` défaut `skip` ;
  rétention adoptée 2026-12-08 : releases jusqu'à suppression explicite, events 30 j, transcripts
  politique existante, payloads webhook effacés après traitement, médias éphémères TTL 24 h ;
  médias/voix = **J11-MEDIAS** hors J10). Gate CI `j10-terminology-gate` (ci.yml) +
  `scripts/ci/guard-j10-terminology.mjs` (self-test) bloque toute réutilisation d'`isActive` comme
  flag de déploiement dans les nouveaux contrats (allowlist : `workspaceSnapshot.contract.ts`).
  Insight : `../insight/insight-00-terminologie-contrats.md`. **Pour US-J10-01** : créer
  `WorkflowRelease` / `WorkflowDeployment` / `WorkflowRun` en additif dans `backend/src/domain/`
  avec ce vocabulaire exact — le gate tourne sur chaque PR.

## US-J10-01 — Phase 1 : domaine pur — contrats WorkflowRelease / WorkflowDeployment / WorkflowRun

- **Agents** : `@01-architecte-applicatif` + `@03-backend`.
- **Criticité** : critique (fondation ; 0 dépendance DOM/Node).
- **Dépendances** : US-J10-00 (terminologie). Contrat `domain/` additif uniquement.
- **Risques** : divergence reducers front/back (risque ARC-1) ; snapshot non immuable.
- **Impacts/tests** : contrats Zod purs + snapshot + hash + événements `seq` ; tests golden +
  idempotence de création de run.
- **Critères** : release immuable (hash), run atomique, seq monotone. **QA testable** : ❌ (tests).
- **État d'avancement** : ✅ livré 2026-12-08 — PR #105 (branche `feat/j10-01`, un commit par
  contrat + format + docs), CI verte constatée au head `bac4196` (24 checks pass, 1 nightly
  skipping — inclut `backend-tests-mongo` et `j10-terminology-gate`).
- **Handoff US-J10-01** : contrats purs livrés dans `backend/src/domain/workflow/` (additif
  uniquement, aucune dépendance DOM/Node, aucun import croisé front↔back) :
  - `workflowRelease.contract.ts` + `releaseHash.ts` — `WorkflowRelease` immuable
    (`contentHash` = SHA-256 **pur** vérifié par `superRefine` ; toute mutation = nouvelle release
    via `assertReleaseImmutable`, `version` +1) ; snapshot fige nœuds/edges/outils/capabilities/
    provider-modèle-descripteur/garde-fous web_fetch/locus/budgets/timeouts/politique réseau/
    `secretRefs` (jamais les secrets) ; `releaseUsesLocalModel` pour ARC-1 #9.
  - `workflowDeployment.contract.ts` — `WorkflowDeployment` (`status` +
    `activeReleaseId` atomique, state machine §4.2, `maxConcurrentRuns` défaut 1, kill switch) ;
    `buildDeploymentActivation` = bascule atomique qui refuse les modèles locaux (ARC-1 #9) ;
    `resolveActiveReleaseId` = seul `activeReleaseId` d'un déploiement `active` alimente les
    nouveaux triggers.
  - `workflowRun.contract.ts` — `WorkflowRun` (état §4.3, `seq`, budget figé
    `checkRunBudget`, `executionLocus: 'server' | 'browser-loopback'`, run autonome =
    `releaseId` + `server` uniquement) ; création atomique idempotente
    (`resolveRunCreation` sur `idempotencyKey`, index unique Mongo `(workflowId,
    idempotencyKey)` côté persistance US-J10-03) ; retry = nouveau `runId`, jamais de retour en
    `queued` depuis un terminal ; `WorkflowRunEvent` à `seq` strictement monotone par run.
  - Tests : golden + round-trip + « hash inchangé si contenu inchangé » (135 tests domaine verts,
    `tsc` 0, `format:changed`/`hygiene`/`j10-terminology-gate`/`contract:check` PASS). Insight :
    `../insight/insight-01-contrats-purs-release-run.md` (hash 100 % pur testé sur vecteurs connus ;
    immuabilité prouvée par recalcul dans le schéma).
  - **Pour US-J10-02** : `domain/agentTurn/` même principe (pur, fixtures communes rejouées des
    deux côtés) ; réutiliser `releaseHash.ts` côté front si besoin, jamais `node:crypto`.

## US-J10-02 — Phase 1 : state machine partagée `AgentTurnStateMachine` (front+back, fixtures communes)

- **Agents** : `@01-architecte-applicatif` + `@06-frontend` + `@03-backend`.
- **Criticité** : critique (critère ARC-1 #23 : mêmes fixtures front/back).
- **Dépendances** : US-J10-01. Package partagé sans import croisé front↔back.
- **Risques** : import croisé `frontend -> backend/src` (interdit ARC-1 arbitrage 8).
- **Impacts/tests** : package `domain/agentTurn/` + fixtures de transitions communes rejouées
  des deux côtés.
- **Critères** : transitions pures, effets = adaptateurs injectés. **QA testable** : ❌.
- **État d'avancement** : ✅ livré 2026-12-08 — branche `feat/j10-02`, PR #106 ouverte dès le 1er
  push, CI verte constatée au head `a2419b5` (inclut `j10-agent-turn-gate`) ; **mergé #106**
  (revue indépendante : voir §10 — le bug `svn` de fin de session agent a été investigué, aucune
  trace dans le repo).
- **Handoff US-J10-02** : package partagé pur `backend/src/domain/agentTurn/` + miroir front
  byte-à-byte `types/agentTurn/` (aucune dépendance DOM/Node, aucune dépendance npm ajoutée) :
  - `agentTurnStateMachine.ts` — `AgentTurnStateMachine` pure (états `pending/running/tool_call/
    waiting_human/blocked/done/error`, événements, table `AGENT_TURN_ALLOWED_TRANSITIONS`, `seq`
    de trace) ; décisions §3.3-A encodées : finale vs tool call, validation des tool calls,
    déduplication (`agentToolCallKey`), construction du transcript, limite de tours (`maxTurns`),
    classification erreur `provider`/`protocol`/`tool` ; effets = ports `AgentTurnEffect`
    (`call_llm`/`run_tool`/`request_human`/`emit_final`) exécutés UNIQUEMENT via adaptateurs
    injectés (`executeAgentTurnEffects` + `AgentTurnEffectHandlers`), jamais importés ;
  - `agentTurnFixtures.ts` — 12 fixtures de transitions COMMUNES avec trace attendue embarquée,
    rejouées à l'identique des deux côtés (ARC-1 #23) : `__tests__/agentTurnFixtures.parity.test.ts`
    (back, 30 tests) et `tests/unitaires/agentTurn/agentTurnFixtures.parity.test.ts` (front, 16 tests)
    comparent `formatTrace` au `expectedTrace` ; tsc 0 front+back ;
  - gate anti-import-croisé `scripts/ci/guard-agent-turn-isolation.mjs` (+ self-test, job CI
    `j10-agent-turn-gate`, scripts `audit:gate:agent-turn-isolation*`) : parité byte-à-byte du
    miroir, pureté du package (scan `node:*`/`require`/`process`/`window`/`document`/`fetch`/…),
    aucun import `front -> backend/` ni `backend -> front`. Insight :
    `../insight/insight-02-agent-turn-state-machine.md`. **Pour US-J10-03** : la persistance Mongo
    consomme les `AgentTurnTraceEntry`/`seq` comme journal de contrôle ; les runners serveur
    (US-J10-05) et navigateur injectent leurs adaptateurs d'effets dans `AgentTurnEffectHandlers`.

## US-J10-03 — Phase 2 : persistance + queue durable Mongo (leases, worker générique)

- **Agents** : `@15-architecte-bdd-j10` (lead) + `@03-backend`.
- **Criticité** : critique. **Dépendances** : US-J10-01/02. ex-P8 (leases Mongo, pas de Map).
- **Risques** : worker global dans le processus API (risque ARC-1) → split embedded/dedicated.
- **Impacts/tests** : modèles+indexes idempotents, création atomique, reprise après crash worker.
- **Critères** : ARC-1 #5/#6/#7 (idempotence webhook/CRON, reprise worker). **QA testable** : ✅.
- **État d'avancement** : ✅ **livré** 2026-12-08 — branche `feat/j10-03`, PR #109 — **mergé #109** (`e617110`, revue indépendante Vibe : 20/20 tests Mongo J10 rejoués localement + 87/87 contrats domaine, CI 26/26 au head) — PR ouverte
  dès le 1er push ; **CI verte constatée au head `b520f7f`** (`gh pr checks 109` : 26 checks pass,
  1 nightly skipping — inclut `backend-tests-mongo`, `backend-build` et `hygiene-gate`).
  tsc 0 (backend) ; 20 tests Mongo J10 verts (`npx jest src/services/j10`) ; suite backend complète
  1370 passed (1 flaky websocket-auth, vert en isolation sur main aussi, hors scope) ; migration
  010 rejouée 2× localement (idempotente) ; Prettier + eslint 0 warning sur les nouveaux fichiers.
- **Handoff US-J10-03** : persistance 100 % Mongo (aucune `Map` en mémoire), contrats
  `backend/src/domain/` consommés **tels quels** (lecture seule) :
  - Modèles (`backend/src/models/`) : `WorkflowRelease`, `WorkflowDeployment`, `WorkflowRun`,
    `WorkflowRunEvent`, `WorkflowQueueJob`, `AgentTurnTrace` — contrats Zod **re-parsés à chaque
    sauvegarde** (hash de release re-vérifié à la persistance, scan valeurs sensibles des events) ;
    index unique `(workflowId, idempotencyKey)` sur les runs, unique `(runId, seq)` + **TTL 30 j**
    sur `workflow_run_events.occurredAt`, index de queue `(status, queuedAt)` ;
  - Queue durable `services/j10/MongoWorkflowQueue.service.ts` (`workflow_queue_jobs`) : enqueue
    atomique idempotent (index unique `idempotencyKey`, rattrapage 11000), **claim atomique**
    `findOneAndUpdate` (`lockedBy`/`lockedUntil`), heartbeat réservé au détenteur, reprise après
    crash (leases expirés re-claimables), `complete`/`fail` avec `errorClass`, claim FIFO ;
  - Worker générique `services/j10/GenericWorkflowWorker.ts` : claim → exécute → persiste les
    `AgentTurnTraceEntry` (`seq` monotone + clés `runEffectIdempotencyKey` + checkpoint machine) →
    ack/fail ; reprise d'un run interrompu par **replay de la trace** (`planReplayFromTrace`) sans
    ré-exécuter les effets déjà persistés (insight-02 §4 / ARC-1 #13). Stub d'effets borné et
    documenté (`stubAgentTurnEffectHandlers.ts`) — vrais adaptateurs LLM/outils/sandbox en
    US-J10-05. Mode `J10_WORKER_MODE=embedded|dedicated` (défaut `embedded` hors prod, `dedicated`
    en prod) : embedded = tâche async de fond dans le process API, jamais bloquante pour Express,
    erreurs isolées par job ; dedicated = `npm run worker:j10` (`scripts/j10WorkerMain.ts`) ;
  - Migration `010_j10_runtime_persistence.ts` idempotente (`npm run migrate:j10-runtime`) +
    runbook `Guides/Features/J10-RUNTIME/runbook-j10-03.md` ; insight
    `../insight/insight-04-queue-durable-leases-worker-j10-03.md` (dont la leçon : Mongo ne
    conserve pas les objets vides d'un `Mixed` → snapshot re-parsé par le schéma Zod pour
    préserver le `contentHash`).
  - **Scénarios QA manuels (DoD §8)** (détail + commandes dans le runbook §5 ; endpoints HTTP de
    trigger en Phase 5) : (1) **double POST idempotent** même `idempotencyKey` → 1 seul run + 1
    seul job (index unique), API attendu `201` puis `200` même `runId` ; (2) **reprise après
    crash** (kill worker, lease 30 s) → job re-claimé, run `completed`, events/trace `seq` sans
    trou, effets persistés non ré-exécutés, API attendu `GET` run → `200` ; (3) **activation de
    déploiement** → release valide `200` + `activeReleaseId`, invalide/locale `422`, déjà actif
    `409` (swap `active -> active`).
  - **Pour US-J10-04/05** : `RunWorkspace` isolé par `runId` (US-J10-04) ; le worker injectera les
    vrais adaptateurs d'effets (LLM/outils/sandbox) à la place du stub, avec déduplication externe
    sur `runEffectIdempotencyKey` (ferme la fenêtre résiduelle crash entre exécution et
    persistance de la trace).

## US-J10-04 — Phase 2 : RunWorkspace isolé par runId + chemins artefacts sûrs

- **Agents** : `@03-backend` + `@02-securite`.
- **Criticité** : critique (collision fichiers runs concurrents, échapement de chemin).
- **Critères** : ARC-1 #24/#25. **QA testable** : ✅.
- **État d'avancement** : ✅ livré 2026-12-08 — branche `feat/j10-04` (PR ouverte dès le 1er push ; CI verte constatée au head avant « livré »). **Mergé #110** (`6cf1c7e`) — revue indépendante Vibe : 49 tests j10 rejoués localement (Mongo memory : 29 traversal/symlink + routes), tsc 0, CI 25/26 au head `42fcacf`.
- **Handoff US-J10-04** : `RunWorkspace` isolé `<storageRoot>/runs/<runId>/` (sous-répertoires `input/ scratch/ output/ checkpoint/`, ARC-1 §14.B) créé à la création du run (API via `WorkflowRuntimeStore.createRunAtomically`, worker via `GenericWorkflowWorker.processJob` → `ensureRunDir`) — `backend/src/services/j10/runWorkspace.ts` ; résolveur unique `resolveRunArtifactPath(runId, relativePath)` : `path.resolve` + préfixe résolu + `path.sep`, rejet NUL / `..` / absolu hors préfixe / `..%2f` (formes brute + décodée) / symlink (lstat par composant) → erreur typée `PATH_ESCAPE` (HTTP 400, jamais de 500) ; métadonnées artefacts Mongo `run_artifacts` (index `runId`, unique `(runId, relativePath)`, sha256 + taille + contentType + createdAt) — `backend/src/models/RunArtifact.model.ts` ; le worker US-J10-03 reçoit le `RunWorkspace` (`effectHandlersFactory(runId, workspace)`), le stub `run_tool` écrit via le résolveur et reste borné (PATH_ESCAPE borné en résultat d'erreur outil, aucune écriture hors du run) ; rétention : artefacts supprimés AVEC le run (`WorkflowRuntimeStore.deleteRunCascade` → `RunWorkspace.deleteRun` : répertoire + métadonnées), TTL events 30 j inchangé ; routes QA `GET /api/j10/runs/:runId/artifacts` + `GET .../artifacts/content?path=<relatif>` — références d'artefact relatives UNIQUEMENT, jamais de chemin absolu serveur renvoyé au front (`backend/src/routes/j10Runs.routes.ts`) ; `domain/` inchangé (lecture seule) ; config `J10_STORAGE_ROOT` (défaut `backend/storage/j10`). Tests : `j10-runWorkspace.test.ts` (collision 2 runs concurrents, traversal `../../etc` / `..%2f` / absolu / NUL / symlink rejetés, round-trip artefact + hash vérifié, cascade rétention, worker, stub) + `j10Runs.routes.test.ts` (codes HTTP QA) — suite Mongo (CI a Mongo).
- **Scénarios QA manuels (DoD §8)** — endpoints `GET /api/j10/runs/:runId/artifacts` et `GET /api/j10/runs/:runId/artifacts/content?path=<relatif>` (JWT requis) :
  1. Sans header `Authorization` → attendu **401** ;
  2. `runId` non ObjectId (ex. `not-an-id`) → attendu **400** `INVALID_PARAMS` ;
  3. `runId` valide mais inconnu → attendu **404** `RUN_NOT_FOUND` ;
  4. Run appartenant à un autre utilisateur → attendu **403** `RUN_FORBIDDEN` ;
  5. Liste des artefacts d'un run avec artefact écrit → attendu **200**, body = références relatives (`relativePath`, `sha256`, `sizeBytes`, `contentType`), aucun chemin absolu serveur ;
  6. `?path=output/result.json` valide → attendu **200** + contenu + header `X-Artifact-Sha256` ;
  7. `?path=../../etc/passwd`, `?path=..%2f..%2fetc%2fpasswd`, `?path=/etc/passwd` → attendu **400** `PATH_ESCAPE` (jamais de 500) ;
  8. `?path=output/missing.json` → attendu **404** `ARTIFACT_NOT_FOUND` ;
  9. `?path` absent → attendu **400** `INVALID_PARAMS`.
## US-J10-05 — Phase 3 : moteur serveur interactif (migration agent loop cloud)

- **Agents** : `@16-runtime-engine-specialist` (lead) + `@13-providers-llm` + `@06-frontend` (adaptateur navigateur).
- **Criticité** : critique. **Dépendances** : US-J10-02/03. 0 logique métier dans V2AgentNode.
- **Risques** : boucle encore front (état actuel ARC-1 §2.2).
- **Critères** : ARC-1 #1/#2/#9. **QA testable** : ✅.
- **État d'avancement** : 🟡 **en cours** 2026-12-09 — tranche verticale livrée (branche `feat/j10-05`) :
  - **Adaptateurs d'effets RÉELS** (`backend/src/services/j10/realAgentTurnEffectHandlers.ts`) : `callLlm` via port `LlmCallerPort` (proxy BFF `LLMOrchestrationProxy.complete()`, vault côté serveur), `runTool` borné 1 outil `web_fetch` sandboxé (SSRF guard `validateUrl`), `requestHuman`/`emitFinal` persistés en trace. Conversion transcript J9 `AgentTranscriptMessage[]` → `UnifiedChatMessage[]` (`transcriptToUnifiedMessages`). Déduplication externe sur `runEffectIdempotencyKey` (insight-04).
  - **Routes de déclenchement manuel** (`backend/src/routes/j10WorkflowRuns.routes.ts`, montées sur `/api/j10`) : `POST /api/j10/workflows/:workflowId/runs` (201 création / 200 rejeu idempotent même runId, ownership 403, 404, 422 `budget_exceeded`/`INVALID_RUN_MODE`, rate limit 60/min/user) + `GET /api/j10/runs/:runId` (200 statut+events+transcript sans chemins absolus, 403, 404).
  - **Worker** `GenericWorkflowWorker` généralisé (`EffectHandlersBundle`) pour accepter stub ou vrais handlers via `effectHandlersFactory`.
  - **Tests** : `j10-05-vertical-slice.test.ts` (7 tests : run manuel→completed, tool exécuté 1× même après replay, LLM_NOT_CONFIGURED→failed provider, budget_exceeded, fail isolé par run, conversion transcript, double POST idempotent) + `j10-workflow-runs.routes.test.ts` (9 tests routes : 201/200/403/404/422/400 + GET 200/404/400). tsc 0, prettier OK. **Mongo requis en CI** (`backend-tests-mongo`).
  - **Handoff US-J10-05** : le front en mode interactif appelle `POST /api/j10/workflows/:id/runs` puis `GET /api/j10/runs/:runId` (ou SSE/socket ultérieur) — le chat canvas délègue au serveur sans réécrire l'UI J9. Prochaine étape : connecter `LLMOrchestrationProxy` comme `LlmCallerPort` réel dans `server.ts` + worker dedicated.
  - **Scénarios QA manuels (DoD §8)** :
    1. `POST /api/j10/workflows/<id>/runs` avec `{ idempotencyKey: "qa-1", draftRevision: "draft-v1" }` → **201** `{ runId, status: "queued" }` ; rejouer avec même `idempotencyKey` → **200** même `runId`, `replayed: true`.
    2. `GET /api/j10/runs/<runId>` → **200** `{ status, events[], transcript[] }` (pas de chemins absolus).
    3. `POST` sur workflow d'un autre user → **403** `{ code: "WORKFLOW_FORBIDDEN" }` ; workflow inexistant → **404**.
    4. `POST` sans `draftRevision` ni `releaseId` → **422** `{ code: "INVALID_RUN_MODE" }` ; budget incohérent → **422** `budget_exceeded`.
    5. Provider LLM off → run → **failed** avec `errorClass: "provider"` (422 `LLM_NOT_CONFIGURED` côté proxy).

## US-J10-06 — Phase 3 : replay/relecture + annulation + garde-fous web_fetch au niveau run (ex-P4)

- **Agents** : `@03-backend` + `@02-securite`.
- **Critères** : ARC-1 #8/#11, web_fetch 422 sans allowlist au niveau run. **QA testable** : ✅.
- **État d'avancement** : ✅ livré 2026-12-09 — branche `feat/j10-06` (PR ouverte dès le 1er push ; CI verte constatée au head avant « livré ») :
  - **Garde-fous web_fetch au niveau run** (`backend/src/services/j10/webFetchGuard.ts` + `realAgentTurnEffectHandlers.ts`) : allowlist résolue par run — snapshot de release (`networkPolicy.webFetchAllowlist`) autoritaire si `releaseId`, sinon config run `allowedHosts` (body `webFetchAllowedHosts` de `POST /api/j10/workflows/:id/runs`, 400 `INVALID_BODY` si entrée invalide/IP littérale, portée par le payload du job) ; **sans allowlist → `WEB_FETCH_NOT_ALLOWED` avant tout appel réseau** (422 côté `POST /runs/:id/replay`, `tool_result` d'erreur avec `output.code` côté worker) ; `validateUrl` + allowlist (correspondance exacte hostname) + blocage IP privée/loopback ; fetch borné (512 KiB max, content-type allowlisté, timeout 10 s, redirections re-validées une par une) persisté en artefacts RunWorkspace (méta + body, références relatives, jamais de chemin absolu) — port `WebFetchPort` injectable (compteur réseau en test) ;
  - **Annulation** `POST /api/j10/runs/:runId/cancel` → 200 `running→cancelled` (tout statut non terminal, `finishedAt` + event `run:cancelled`, trace conservée), 409 `RUN_ALREADY_TERMINAL`, 403 `RUN_FORBIDDEN`, 404 `RUN_NOT_FOUND` ; le worker respecte `cancelled` (job re-claimé acquitté sans reprise) et stoppe les effets non exécutés au prochain checkpoint de la boucle ;
  - **Replay/relecture** : `GET /api/j10/runs/:runId/trace` (200, seq monotone, events, transcript, clés d'idempotence — lecture seule) et `POST /api/j10/runs/:runId/replay` → 201 nouveau run depuis la trace (409 `RUN_NOT_TERMINAL` si source non terminal, 422 `WEB_FETCH_NOT_ALLOWED` si trace source avec web_fetch et allowlist vide) ; le worker amorce les effets persistés de la trace source (clés recalculées pour le nouveau runId + clés d'effet) → **jamais de ré-exécution d'effet externe** (compteur fetch inchangé) ;
  - **Tests** : `j10-06-webFetchGuard.test.ts` (12 tests purs : normalisation fail-closed, check URL, fetch borné mocké), `j10-06-phase3.test.ts` (7 tests worker Mongo : 422-equivalent sans allowlist avec fetcher 0, succès allowlisté + artefacts, hôte hors allowlist, cancel avant claim / mid-run, replay sans ré-exécution, trace monotone), `j10Runs-phase3.routes.test.ts` (15 tests HTTP : 200 trace, 200/409/403/404 cancel, 201/409/422/403/404 replay, 400/201 webFetchAllowedHosts) ; test US-J10-05 mis à jour (allowlist + fetcher injecté). tsc 0, prettier OK, **118/118 tests j10 PASS** (Mongo local). `domain/` inchangé (lecture seule).
- **Handoff US-J10-06** : le front appelle `GET /api/j10/runs/:runId/trace` pour la relecture (seq monotone + clés d'idempotence sans ré-exécution), `POST .../cancel` pour annuler (409 si terminal), `POST .../replay` pour rejouer un run terminal (nouveau `runId`, effets persistés sautés) ; `webFetchAllowedHosts` optionnel à la création du run interactif (release = allowlist du snapshot). Insight : `insight-08-garde-fous-web-fetch-run-j10-06.md`.
- **Scénarios QA manuels (DoD §8)** :
  1. `POST /api/j10/workflows/<id>/runs` `{ draftRevision, webFetchAllowedHosts: ["example.com"] }` → **201** ; avec `webFetchAllowedHosts: ["127.0.0.1"]` → **400** `INVALID_BODY` ;
  2. `GET /api/j10/runs/<runId>/trace` → **200** `{ trace[] seq monotone, events[], transcript[], effectIdempotencyKeys }` ; run inconnu → **404**, autre user → **403**, sans token → **401** ;
  3. `POST /api/j10/runs/<runId>/cancel` sur run running → **200** `{ status: "cancelled" }` ; rejouer → **409** `RUN_ALREADY_TERMINAL` ; autre user → **403** ; inconnu → **404** ;
  4. `POST /api/j10/runs/<runId>/replay` sur run terminal avec effets web_fetch SANS allowlist → **422** `WEB_FETCH_NOT_ALLOWED` ; avec allowlist → **201** `{ runId (nouveau), replayOf, plan }` ; sur run non terminal → **409** `RUN_NOT_TERMINAL` ; autre user → **403** ; inconnu → **404**.

## US-J10-07 — Phase 4 : activation transactionnelle + releases (rollback, blocage modèles browser en prod, budgets atomiques + kill switch)

- **Agents** : `@03-backend` + `@01-architecte-applicatif`.
- **Critères** : ARC-1 #10/#13/#14, une seule action « Activer l'automatisation ». **QA testable** : ✅.
- **État d'avancement** : ✅ livrée (branche `feat/j10-07`) — `POST/GET /api/j10/workflows/:id/releases` (snapshot immuable du graphe V2 persisté + `contentHash` sha256, 201 ; graphe invalide → 422 `RELEASE_GRAPH_INVALID` ; aucune route de mutation), `POST .../deployments/activate` (200 ; 409 `DEPLOYMENT_ALREADY_ACTIVE` + hint swap ; 404 `RELEASE_NOT_FOUND` ; 422 `LOCAL_MODEL_NOT_ALLOWED` (ARC-1 #9) / `RELEASE_INVALID` ; kill switch préservé ; transaction Mongo sur replica set, validate-first sur standalone), `POST .../deployments/swap` (200 journalisé `active→active`, jamais de désactivation ; 409 `RELEASE_ALREADY_ACTIVE` ; 422 `DEPLOYMENT_NOT_ACTIVE` ; rollback = swap vers l'ancienne release), `POST .../deployments/kill-switch` (200, 409 si déjà on) + `.../kill-switch/clear` (200 tracé avec raison obligatoire, 409 si déjà off, 422 raison vide), `GET .../deployments` (`acceptsNewTriggers` pour Tim US-J10-08 + journal d'audit `workflow_deployment_audit`), budgets du snapshot de release appliqués à la création du run (`releaseId` → budget de la release, 404 si inconnue). Tests : **21/21** `j10Deployments.routes.test.ts` (Mongo) + 165/165 suites J10 existantes rejouées ; tsc 0 ; gates PASS ; prettier OK. Insight : `insight-09-activation-transactionnelle-releases-j10-07.md`.
- **Handoff US-J10-07** : Tim (US-J10-08) consomme `GET /api/j10/workflows/:id/deployments` → `deployment.acceptsNewTriggers` + `deployment.activeReleaseId` (résolu via `resolveActiveReleaseId` : `active` + kill switch off) ; les runs autonomes créés par trigger portent `releaseId` + `mode: 'production'` + `executionLocus: 'server'` et héritent du budget figé du snapshot ; le front publie via `POST .../releases` puis active via `POST .../deployments/activate` (une seule action « Activer l'automatisation ») ; rollback = `POST .../deployments/swap` vers l'ancienne release. Jamais de modèle local en release autonome (422 `LOCAL_MODEL_NOT_ALLOWED`).
- **Scénarios QA manuels (DoD §8)** :
  1. `POST /api/j10/workflows/<id>/releases` (graphe V2 valide) → **201** `{ release: { version: 1, contentHash: <sha256> } }` ; rejouer → **201** `version: 2`, **même `contentHash`** ; graphe avec arête vers nœud inexistant → **422** `RELEASE_GRAPH_INVALID` ; autre user → **403**, workflow inconnu → **404**, sans token → **401** ;
  2. `POST /api/j10/workflows/<id>/deployments/activate` `{ releaseId }` → **200** `{ deployment: { status: "active", activeReleaseId } }` ; rejouer avec une autre release → **409** `DEPLOYMENT_ALREADY_ACTIVE` ; release inconnue → **404** ; release avec modèle `lmstudio` → **422** `LOCAL_MODEL_NOT_ALLOWED` ;
  3. `POST .../deployments/swap` `{ releaseId: <v2> }` → **200** `{ journal: { fromReleaseId: <v1>, toReleaseId: <v2> } }` ; rollback `swap` vers `<v1>` → **200** ; swap vers la release déjà active → **409** ; swap sans activation → **422** `DEPLOYMENT_NOT_ACTIVE` ;
  4. `POST .../deployments/kill-switch` `{ enabled: true }` → **200** `killSwitch: true` (répéter → **409**) ; `GET .../deployments` → `acceptsNewTriggers: false` ; `POST .../kill-switch/clear` `{ reason: "" }` → **422** `KILL_SWITCH_REASON_REQUIRED` ; avec raison → **200** + audit `kill_switch_clear` tracé ; répéter → **409** `KILL_SWITCH_ALREADY_OFF` ;
  5. `POST /api/j10/workflows/<id>/runs` `{ releaseId, draftRevision }` sans budget → **201**, le run persisté porte le budget du snapshot de la release ; `releaseId` inconnu → **404** `RELEASE_NOT_FOUND`.

## US-J10-08 — Phase 5 : Tim — scheduler Mongo, webhooks HMAC, CRON, concurrence bornée (défaut 1), circuit breaker

- **Agents** : `@17-tim-triggers-specialist` (lead) + `@03-backend` + `@04-cicd-installation`.
- **Critères** : ARC-1 #5/#6. **QA testable** : ✅.
- **État d'avancement** : ✅ livrée 2026-12-09 — branche `vibe/feat-j10-08-6480b8`, **PR #117**, **mergé `701f4e8`** (CI 27/27 PASS au head, revue Vibe §10) — scheduler 100% Mongo
  (`workflow_triggers`, aucun `setInterval`/`Map` d'état : `TriggerScheduler.tick()` sync les
  nœuds `kind:'trigger'` du snapshot de la release active de chaque déploiement `active`, fire
  les CRON dus en UTC (parser cron pur 5 champs `domain/workflow/workflowTrigger.contract.ts`),
  **tick idempotent** (clé `cron:<triggerKey>:<fireTime>` + index unique `(workflowId,
  idempotencyKey)` → double tick = 1 run, testé), **missedRuns** `skip` (défaut, exécutions
  manquées ignorées) / `runOnce` (au plus 1 rattrapage), reprise après crash (état `nextRunAt`
  persisté, nouveau scheduler repart du fireTime). Webhooks : `POST /api/j10/webhooks/:triggerKey`
  (body raw monté avant le parser JSON, pas de JWT) — HMAC-SHA256 `sha256=<hex>` de
  `<timestamp>.<rawBody>` vérifié en temps constant (secret lu côté serveur via `webhookSecretRef`
  `vault://…`, jamais la valeur), timestamp anti-replay ±5 min → **202** (enqueue idempotent,
  rejeu = même `runId`) / **401** signature invalide ou triggerKey inconnu / **400** timestamp
  expiré ou headers malformés / **409** kill switch ON (`TRIGGERS_DISABLED`) / **429** rate limit
  30 req/min par triggerKey+IP. **Payload effacé après traitement** (décision 2026-12-08,
  US-J10-20) : jamais persisté, seule l'empreinte sha256 sert de clé d'idempotence (vérifié en
  Mongo : scan de toutes les collections). Concurrence bornée : `maxConcurrentRuns` du
  déploiement — au-delà, le run est créé `queued` SANS job et admis quand une capacité se
  libère (`admitAllWaitingRuns` au tick). Kill switch ON ⇒ aucun nouveau trigger. Circuit
  breaker : N=5 échecs consécutifs d'un trigger (hook `onRunSettled` du worker) → déploiement
  `paused_error` + audit `circuit_breaker_open`. Audit append-only : actions `trigger_received`,
  `trigger_fired`, `trigger_throttled`, `circuit_breaker_open` ajoutées à
  `WorkflowDeploymentAudit`. Migration `012_j10_triggers_persistence.ts`
  (`npm run migrate:j10-triggers`). Tests : **23/23** nouveaux (cron 8, scheduler 8, webhooks
  HTTP 7) + 120/120 suites J10 rejouées ; tsc 0 ; gates PASS (`guard-j10-no-raw-fs`,
  `guard-j10-terminology`) ; prettier OK. Insight :
  `insight-10-triggers-scheduler-webhooks-j10-08.md`.
- **Handoff US-J10-08** : le scheduler tourne en embedded dans le process API
  (`TriggerScheduler.start()` dans `server.ts`, arrêté au shutdown) ; en
  `J10_WORKER_MODE=dedicated` le worker reste dans son process mais le scheduler reste embedded
  (état 100% Mongo, donc multi-instance sûr). QA front/US-J10-09 : badge « Automatisation active »
  lu depuis `GET /api/j10/workflows/:id/deployments` (`acceptsNewTriggers`, `paused_error` visible
  quand le circuit breaker a ouvert). Prochaine US (J10-11) : worker dédié prod + métriques
  queue/latence. Scénarios QA manuels (DoD §8) :
  1. Déploiement actif avec nœud trigger CRON `*/15 * * * *` → attendre le prochain quart
     d'heure : 1 run `origin: cron` créé (`mode: production`, `releaseId` = release active) ;
     rejouer le tick (redémarrer le backend) → toujours 1 run pour ce fireTime ;
  2. Webhook : `POST /api/j10/webhooks/hook-main` avec `x-j10-signature: sha256=<hmac>` et
     `x-j10-timestamp` frais → **202** `{ accepted: true, runId }` ; rejouer → **202** même
     `runId` ; signature avec mauvais secret → **401** ; timestamp de +10 min → **400**
     `WEBHOOK_TIMESTAMP_EXPIRED` ; triggerKey inconnu → **401** ; kill switch ON → **409**
     `TRIGGERS_DISABLED` ; 31 requêtes/min → **429** ;
  3. `maxConcurrentRuns: 1` + 1 run en cours → fire trigger : run créé `queued` sans job ;
     terminer le run en cours → au tick suivant le job est admis (run `running`) ;
  4. 5 runs `failed` consécutifs d'un même trigger → `GET .../deployments` → `status:
     "paused_error"` + audit `circuit_breaker_open` ; kill switch ON → aucun nouveau run de
     trigger (webhook 409, CRON skippé).

## US-J10-09 — Phase 6 : UX canvas — vues Atelier / Supervision (après 3 US, décision 2026-12-08)

- **Agents** : `@18-canvas-supervision-ui` (lead) + `@07-designer-ux` + `@14-designer-blur` (design overlay néon).
- **Criticité** : haute. **Dépendances** : US-J10-05 (moteur) ; démarre après 3 US (décision).
- **Risques** : logique runtime dans V2AgentNode (interdit) → `RuntimeWorkflowNodeRenderer` +
  overlay séparés.
- **Critères** : ARC-1 #16–#22, #26/#27. **QA testable** : ✅. ▶️ **prompt prêt : `backlog/prompts-vibe/us-j10-09.prompt.md`** (branche `feat/j10-09`, vues Atelier/Supervision read-only, wrapper `RuntimeWorkflowNodeRenderer` + overlay Zustand par nodeId, client j10 front, liste des runs à ajouter si absente, relais `runtime:event` + reconstitution par seq).

- **État d'avancement** : ✅ **livrée et mergée** — branche `vibe/feat-j10-09-25b9f8`, **PR #120** ready-for-review dès le 1er push (non-draft), **mergé `4d7bed8`** (revue Vibe point par point, voir §10) — **CI verte constatée au head `8c00e47`** (`gh pr checks 120` : 29 pass + 1 skipping nightly, 0 fail — dont Backend Tests With Mongo incl. `j10-workflow-runs-list.routes.test.ts`, Hygiene Gate, contract:check).
  - **Backend** : `GET /api/j10/workflows/:workflowId/runs?status=&limit=&cursor=` ajouté (additif, zod, ownership 403, rate limit, pagination stable `(createdAt, runId)` décroissant, `lastEvent` whitelisté `seq/type/nodeId/stage/occurredAt`, aucun chemin absolu) ; `GET /api/j10/runs/:runId` renvoie désormais `workflowId` + `releaseId` (#26). Tests : `backend/src/routes/__tests__/j10-workflow-runs-list.routes.test.ts` (200/400/401/403/404 + whitelist + pagination cursor).
  - **Front** : `services/j10RuntimeService.ts` (apiClient JWT, gating `isBackendDown()` = 0 requête, invité = 0 requête, 401/403/404/409 mappés) ; `stores/useJ10RunOverlayStore.ts` (keyed `runId`+`nodeId`, dé-dup `seq` strictement croissant, `hydrateRun` idempotent pour la reconnexion) ; `stores/useCanvasViewStore.ts` + `hooks/useCanvasViewResolution.ts` (aiguillage #16/#17/#18) ; `components/workflow/RuntimeWorkflowNodeRenderer.tsx` (wrapper — **V2AgentNode inchangé**, 0 ligne de logique runtime ajoutée) + `RuntimeNodeOverlay.tsx` ; `hooks/useJ10RuntimeEvents.ts` (abonnement `runtime:event` + reconstitution par `GET /api/j10/runs/:runId` au reconnect) ; `WorkflowCanvas.tsx` (read-only Supervision #20 : `nodesDraggable/nodesConnectable=false`, `deleteKeyCode=null`, handlers de mutation gelés, bannière « lecture seule ») ; `WorkflowAutomationBadge` sur `WorkflowCard` (#22 « Automatisation active » vs « Sélectionné », kill switch / `paused_error` visibles) ; `hooks/useRunReleaseSnapshot.ts` + `RunHistoryReleaseBadge` (#26 : release du run, jamais le brouillon).
  - **Tests front** (23) : `tests/services/j10RuntimeService.test.ts`, `tests/stores/useJ10RunOverlayStore.test.ts`, `tests/stores/useCanvasViewStore.test.ts`, `tests/hooks/useCanvasViewResolution.test.ts`, `tests/components/RuntimeWorkflowNodeRenderer.test.tsx`. `tsc` 0 front+back, jest ciblé OK, gates PASS (hygiene ratchet, contract:check, no-secret-localstorage, sanitized-render), prettier OK, eslint 0 warning sur fichiers modifiés.
  - **Handoff US-J10-09** : la vue Supervision consomme `useCanvasViewStore.activeReleaseId` + `useJ10RunOverlayStore` (badges live). US-J10-10 branche sur `RuntimeNodeOverlay` (états `waiting_human` + input humain) sans toucher au wrapper. Le mode invité reste sur l'ancien flux localStorage (aucune route j10). Point d'attention QA : backend down au chargement → Atelier par défaut, re-résolution au recouvrement via `subscribeBackendReachability`.
  - **Scénarios QA manuels (DoD §8)** :
    1. Workflow sans trigger → ouverture en **Atelier** (mutations actives).
    2. Workflow déployé (`GET /api/j10/workflows/:id/deployments` → 200 `deployment.status: "active"`) → ouverture en **Supervision** read-only : bannière visible, aucun drag/ajout d'arête/suppression possible ; `GET /api/j10/workflows/:id/runs` → 200 `{"runs":[…],"nextCursor"}` ; sans token → **401** ; autre user → **403** `WORKFLOW_FORBIDDEN`.
    3. Run en cours → badges temps réel via socket `runtime:event` (`run:progressed` + `seq`/`nodeId`) ; couper/remettre le réseau → reconstitution par `GET /api/j10/runs/:runId` (events séquencés, dé-dup front) ; `lastEvent` de la liste whitelisté (pas de champ hors `seq/type/nodeId/stage/occurredAt`).
    4. Historique d'un run → `GET /api/j10/runs/:runId` renvoie `releaseId` → badge « Release vN — snapshot du run » (jamais le brouillon courant).
    5. Page Bos → badge « Automatisation active » (ou « kill switch » / « en pause (erreur) ») distinct du bouton « Sélectionné ».

## US-J10-10 — Phase 6 : overlay runtime hors V2AgentNode (badges par run/nœud, waiting_human)

- **Agents** : `@18-canvas-supervision-ui` (lead) + `@14-designer-blur`.
- **Critères** : ARC-1 #21/#27. **QA testable** : ✅. ▶️ **prompt prêt : `backlog/prompts-vibe/us-j10-10.prompt.md`** (branche `feat/j10-10`, après 09 — badges par état, endpoint additif `POST /api/j10/runs/:runId/human-input` typé par toolCallId, overlay de décision waiting_human).

- **État d'avancement** : ✅ **livrée et mergée** — branche `feat/j10-10`, **PR #124**, **mergé `eff0a1d`** (revue minutieuse Vibe, voir §10). CI verte au head `420ec6f` (29 pass / 1 skipping nightly — dont CodeQL résolu par l'agent `736b70b` : dédup `toolCallId` comparé en JS hors objet de requête).
  - **Backend** : contrat additif `run:human_input` (payload whitelisté `decision`+`toolCallId`, jamais de secret/texte libre) + `AgentHumanInputSchema` Zod (contrat domaine `AgentHumanInput`, `toolCallId` 24-hex|UUID, `input` max 4000) dans `domain/workflow/workflowRun.contract.ts` ; route `POST /api/j10/runs/:runId/human-input` (422 body invalide, 404, 403, 409 `RUN_NOT_WAITING_HUMAN`, 401, rate limit, idempotence par `toolCallId` → 200 `replayed:true`) dans `j10Runs.routes.ts` ; event persisté + transition `waiting_human→running` + **job de reprise** `enqueueRunFollowUpJob` (clés uniques `followup:`, jobId distinct du job initial acquitté) ; worker consomme la décision comme event `human_input` à la reprise (tranche verticale + nœud de graphe, `RunEffectContext.humanInput` validé par le schéma) ; tailer relaie `run:human_input` → `run:progressed` (statut exposé `running`).
  - **Front** : `RuntimeNodeOverlay` badges néon par état (`queued`, `running`+stage, `waiting_human` + bouton **Décider**, `failed`+errorCode, `completed`…) — **V2AgentNode inchangé** (grep vérifié) ; panneau de décision approve/reject + input optionnel → `submitHumanInput` (erreurs 409/422 affichées, panneau ouvert) ; reconstitution REST immédiate après 200 puis event socket `run:progressed` ; store overlay + `errorCode`/`message` whitelistés ; fallback REST : poll `GET /api/j10/runs/:runId` si socket down (gated `isBackendDown()`, hydrate par `seq` dé-dup) dans `useJ10RuntimeEvents` ; tout payload affiché sanitizé via wrapper DOMPurify `sanitizeHtml`.
  - **Tests** : backend 13 (`j10-human-input.routes.test.ts` : 200 approve/reject, 409, 422×3, 403, 401, 404, idempotence toolCallId, persistance whitelisté sans texte libre, job de reprise) — **407 PASS** sur routes/services j10/domain ; front **413 PASS** (overlay 9, store, client) ; `tsc` 0 front+back ; gates PASS (isolation agentTurn, sanitized-render, ci:node25:runtime, audit strict, audit:all 0 high/critical) ; prettier OK.
  - **Handoff US-J10-10** : l'overlay de décision branche sur `RuntimeNodeOverlay` (état `waiting_human` du store keyed `runId`+`nodeId`) ; la réponse n'est acceptée que pour le `toolCallId` attendu (#21 — dédup serveur, 200 `replayed:true`) ; après réponse, l'overlay se met à jour via l'event socket `run:progressed` suivant (ou la reconstitution REST immédiate). Le texte libre `input` ne transite QUE dans le payload du job serveur (jamais dans l'event persisté ni le socket). Prochaine US (J10-13) : state machine `unblock` câblée bout-en-bout côté worker dédié prod.
  - **Scénarios QA manuels (DoD §8, codes HTTP)** :
    1. Run avec outil `requireHumanForTools` → badge `waiting_human` (ambre, « Décider ») → approve via overlay → **POST 200** `{runId, status:"running", seq, replayed:false}` + event socket `run:progressed` ; reject → **200**, run repris avec refus.
    2. POST sur run non `waiting_human` → **409 `RUN_NOT_WAITING_HUMAN`** ; autre user → **403 `RUN_FORBIDDEN`** ; sans token → **401** ; body invalide (décision hors enum / champ inconnu / toolCallId invalide / input > 4000) → **422 `INVALID_BODY`** ; même `toolCallId` rejoué → **200 `replayed:true`**, même `seq`, un seul event `run:human_input`.
    3. Socket coupé (backend up) → poll REST 5 s met à jour les badges par `seq` ; backend down → zéro requête (`isBackendDown()`), badges figés sans erreur console.

## US-J10-11 — Phase 7 : worker dédié prod + métriques queue/latence + alertes + tests de charge

- **Agents** : `@03-backend` + `@04-cicd-installation`.
- **Criticité** : élevée. Split confirmé : `embedded` dev / `dedicated` prod. **QA testable** : ✅. ▶️ **prompt prêt : `backlog/prompts-vibe/us-j10-11.prompt.md`** (branche `feat/j10-11`, lead `@03-backend` + `@04-cicd-installation` + `@18`/`@06` pour la partie Atelier) — **partie A** : brancher `createRun` dans l'Atelier (bouton « Lancer » visible en Atelier uniquement, jamais en Supervision ; cancel 200/409, replay 201/409 ; overlay live + décision waiting_human via le panneau #124 ; historique cliquable → release du run #26) — **partie B** : worker dédié prod (`worker:j10`, transfert d'epoch runbook §7), métriques agrégées multi-process (snapshot worker dans Mongo + `GET /api/j10/admin/metrics`), alertes à seuils (backlog queue, taux d'échec, leases expirés), tests de charge (N=20 runs, `maxConcurrentRuns: 2`, 0 seq dupliqué).
- **État d'avancement** : ✅ **livré 2026-12-11 — PR #125** (branche `vibe/j10-11-3cd94f`, 1 commit, basée sur main `7f58f36`, PR ready dès le 1er push, mergeState CLEAN) — **mergé #125 (`b2365fa`)** après revue Vibe indépendante : CI + Security **success au head `071e63f`** (29 checks pass, 1 nightly skipping) ; local : tsc front+back 0, front 10/10 (`J10AtelierRunControls`), backend **25/25 suites / 217/217 tests** rejoués avec mongod 8.0 mémoire (dont les 4 nouvelles suites j10-11 = 14 tests : alertes à seuils, métriques multi-process, charge N=20/cap=2/0 seq dupliqué, route admin agrégée — rejouées localement car non rejouables dans le sandbox agent sans mongod, la CI `backend-tests-mongo` les avait déjà passées), gate `mongoose-no-new-option` PASS, prettier PASS, `V2AgentNode` **inchangé** (diff vide), 0 `new:`. Note : le job `j10-worker-dedicated` (runtime.yml) ne tourne que sur push main (path-filtered) — à surveiller au head `b2365fa`. **Partie A (Atelier)** : `components/workflow/J10AtelierRunControls.tsx` branché dans `WorkflowToolbar` — bouton « Lancer » (Atelier uniquement, `useCanvasViewStore` + `isCanvasReadOnly` ; jamais en Supervision) → `createRun(workflowId, { idempotencyKey })` 201/200 idempotent (clé réutilisée tant que le lancement n'a pas abouti) → `useJ10RunOverlayStore.setActiveRunId` + badges live (socket + fallback REST) ; « Annuler » → cancel 200/409 `RUN_ALREADY_TERMINAL`/403/404 affichés ; « Rejouer » → replay 201 (nouveau runId activé)/409 `RUN_NOT_TERMINAL` ; historique cliquable (`listWorkflowRuns`) → clic → vue Supervision de CE run (release portée par le run #26, `openForWorkflow`) + artefacts (`listRunArtifacts`, chemins relatifs) en lecture seule. Client : `listRunArtifacts` ajouté à `services/j10RuntimeService.ts`. Tests front `tests/components/J10AtelierRunControls.test.tsx` **10/10** (visibilité Atelier vs Supervision, 201→run actif, retry même clé → 200 même runId, 403 affiché, waiting_human→badge+Annuler, 409 cancel, replay 201/409, historique→supervision+artefacts, erreur 401 panneau). **Partie B (backend/CI)** : worker dédié prod documenté (runbook-j10-03 §7.1 + commentaire `deploy.yml`) ; `j10WorkerMain.ts` persiste un snapshot métriques toutes les 10 s dans `j10_worker_metrics_snapshots` (1 doc/workerId, TTL 15 min) et évalue les alertes toutes les 30 s ; `GET /api/j10/admin/metrics` agrège process API + `workers[]` + `queue` (jobs pending/locked/failed/completed, staleLocked, `oldestPendingAgeMs` = latence queue, runs queued/running) + `alerts.thresholds` ; alertes `j10Alerts.service.ts` (évaluation PURE testée unitairement : backlog > 10 min, taux échec > 20 %/5 min avec échantillon ≥ 5, lease expiré > 60 s → log structuré `alert:*`) ; test de charge `j10-11-load.test.ts` (N=20, cap=2, porte LLM déterministe : ≤2 running, 0 seq dupliqué, 20 terminaux, latence exposée) ; job CI dédié `j10-worker-dedicated` dans `runtime.yml` (tests + smoke process `worker:j10` SIGTERM propre). Tests : front 10/10 PASS, tsc front+back 0 ; backend Mongo en CI (job `j10-worker-dedicated` + suite `backend-tests-mongo`). Insight : `insight/insight-15-worker-dedie-metriques-alertes-charge-us-j10-11.md`.
- **Handoff US-J10-11** : partie A — le bouton « Lancer » n'apparaît qu'en Atelier (`viewMode !== 'supervision'`) ; la clé d'idempotence est regénérée après chaque succès (retry après échec = même clé → 200 `replayed:true` même runId) ; après Lancer, l'overlay suit le run via `runtime:event` + poll REST 5 s (gated `isBackendDown()`), `waiting_human` décidable via le panneau US-J10-10 ; l'historique ouvre la vue Supervision du run avec sa release (#26). Partie B — un seul process worker par déploiement (règle d'exploitation §7) ; le snapshot worker a un TTL 15 min (pas de snapshot fantôme) ; les alertes queue sont globales → log `alert:*` (les alertes liées à un déploiement passent par `WorkflowDeploymentAudit`, ex. `circuit_breaker_open`). Prochaine US (J10-12) : egress sandbox durci L3/L4, prérequis bloquant des runs autonomes prod.
- **Scénarios QA manuels (DoD §8, codes HTTP)** :
  1. Atelier → « Lancer » → **POST /api/j10/workflows/:id/runs 201** `{runId, status:"queued"}` ; double lancement même clé → **200** même `runId` (`replayed:true`) ; run actif → badge live (socket `runtime:event`) ; `waiting_human` → panneau Décider → **POST /api/j10/runs/:runId/human-input 200** puis badge `running`.
  2. Run actif → « Annuler » → **POST /api/j10/runs/:runId/cancel 200** `cancelled` ; sur run terminal → **409 `RUN_ALREADY_TERMINAL`** ; autre user → **403** ; sans token → **401** ; run terminal → « Rejouer » → **POST /api/j10/runs/:runId/replay 201** nouveau `runId` ; run non terminal → **409 `RUN_NOT_TERMINAL`**.
  3. Historique → **GET /api/j10/workflows/:id/runs 200** (401 sans token / 403 autre user) → clic → vue Supervision du run (release portée) + **GET /api/j10/runs/:runId/trace 200** et **GET /api/j10/runs/:runId/artifacts 200** (chemins relatifs uniquement) en lecture seule ; **GET /api/j10/admin/metrics 200 (admin) / 403 (non-admin) / 401** — réponse agrégée `metrics` (process API) + `workers[]` (snapshots dédiés) + `queue` (dont `oldestPendingAgeMs`) + `alerts.thresholds`.
  4. `worker:j10` dédié (`J10_WORKER_MODE=dedicated`) → reprend les jobs après crash (lease expiré re-claimé, un seul claim — test single-epoch j10-17), persiste son snapshot toutes les 10 s (visible dans `admin/metrics`), s'arrête gracieusement sur SIGTERM (smoke CI `j10-worker-dedicated`).

## US-J10-12 — Phase 7 : egress sandbox durci L3/L4 (ex-P6, prérequis bloquant runs autonomes)

- **Agents** : `@02-securite` (lead) + `@04-cicd-installation`.
- **Criticité** : critique sécurité. **Source** : `J9-LLM/insight/insight-02-securite.md` §1/§3
  (iptables DOCKER-USER gateway ou proxy egress allowlist).
- **Critères** : tentative egress depuis run sandbox bloquée au noyau + loguée. **QA testable** : ✅.
- **Réordonné 2026-12-08 (audit externe)** : US-J10-12 est un **prérequis bloquant des runs
  autonomes** → il passe **avant US-J10-08 (Tim)** (phase 5). Ordre corrigé : …US-J10-07 →
  **US-J10-12 (egress)** → US-J10-08 (Tim) → … (US-J10-08 livré depuis #117 ; US-J10-12 reste le
  durcissement egress L3/L4 **bloquant avant les runs autonomes réels en prod**, avec US-J10-21).
  ⏭️ **prompt prêt : `backlog/prompts-vibe/us-j10-12.prompt.md`** (branche `feat/j10-12`, lancer
  après US-J10-11 ; lead `@02-securite` + `@04-cicd-installation`).

- **État d'avancement** : ✅ **livré 2026-12-11 — PR #126** (branche `feat/j10-12`, 2 commits, basée sur main `5554eed`, PR ready dès le 1er push, mergeState CLEAN) — **mergé #126 (`3243691`)** après revue Vibe indépendante : CI 30/30 pass + 1 skipping au head `7dccf21` (incl. `j10-egress-sandbox-it`, CodeQL PASS) ; local : 26/26 tests unitaires rejoués, tsc back 0, `guard-gateway-egress` PASS + self-test exit 1, script `bash -n` OK + `--self-test` OK, prettier PASS, gate mongoose PASS, 0 `new:`, `V2AgentNode` inchangé. Option A retenue (iptables/ip6tables
  `DOCKER-USER` scopé `docker0` + ipset `airdd2-egress-allowed` par run, résolu/fail-closed côté
  gateway au lancement, retiré au kill/fin avec refcount). Fichiers : `gatewayEgressFirewall.ts`
  (pur) + `gatewayEgressFirewallHost.ts` (hôte) + câblage `DockerGatewayServer.ts` /
  `dockerGatewayMain.ts` (rétrogradation fail-closed en `none` si provision échoue) +
  `backend/docker/gateway-egress-setup.sh` (install idempotent `--check/--remove/--self-test`) +
  tests 26/26 + garde `scripts/ci/guard-gateway-egress.mjs` + job CI `j10-egress-sandbox-it` +
  runbook `runbook-j10-12-egress.md` + `insight-16-egress-l3l4-gateway-us-j10-12.md`.
- **Handoff US-J10-12** : installer UNE FOIS sur l'hôte gateway de staging
  (`sudo backend/docker/gateway-egress-setup.sh`, puis `--check`), redémarrer le gateway (sweep
  orphelins), rejouer les QA §8 ci-dessous sur l'hôte staging, puis rollout prod (runbook §4).
  Rollback idempotent : `--remove`. Sans barrière installée, tout run `restricted` est fail-closed
  en `none` (log `gateway egress L3 fail-closed`).
- **QA manuels (DoD §8)** : (1) conteneur `none` + `curl https://example.com` → échec noyau ;
  (2) `restricted` allowlist `bing.com` (outil natif) → OK ; (3) même conteneur, domaine hors
  allowlist → bloqué L3 (log kernel `airdd2-egress-drop`) ; (4) IP privée littérale
  (`169.254.169.254`) → bloqué ; (5) conteneur détruit → `iptables -S DOCKER-USER` sans résidu +
  ipset vidé des IPs du run + fichier d'état supprimé ; (6) allowlist illisible au lancement →
  conteneur en `none` fail-closed + log explicite.

## US-J10-19 — Phase 3 : batterie E2E Playwright (QA complète post-US-J10-06)

- **Agents** : `@04-cicd-installation` + `@06-frontend`. Parallèle US-J10-08 (fichiers
  disjoints : tests E2E + config CI uniquement).
- **Critères** : ARC-1 §14 + QA. **QA testable** : ✅ par construction (c'est la batterie).

- **État d'avancement** : ✅ **livré** 2026-12-09 — branche `vibe/j10-19-d3f40e`, **PR #116** (draft
  ouverte dès le 1er push), **mergé `12bfc6b`** (revue Vibe §10). **CI verte constatée au head** (run
  `48321850378`) :
  28/28 checks pass (1 nightly skipping by design), job `j10-e2e-playwright` PASS —
  **6/6 scénarios E2E passés en 27,8 s** contre backend buildé + Mongo 8.0. Spec
  `tests/fonctionnels/J10.US-J10-19.e2e.spec.ts` + config
  `playwright.j10e2e.config.ts` (backend buildé + migration 010 + serveur réel, webServer
  frontend ; la spec ne matche PAS le glob `*.semi-e2e.spec.ts` du job existant → aucun test
  existant impacté) + job CI `j10-e2e-playwright` (service **Mongo 8.0**, backend buildé,
  `npx playwright test -c playwright.j10e2e.config.ts`, ajouté au `report.needs`) + script
  `npm run test:j10:e2e`. CI verte à constater au head (`gh pr checks <N>`) avant « livré ».

- **Scénarios couverts** (6/6 de la mission) :
  1. **Run manuel interactif** : `POST /api/j10/workflows/:id/runs` → 201 puis 200 même
     `runId` (idempotent), statut suivi jusqu'à `completed`, transcript structuré non vide,
     réponses run/trace/artefacts scannées (aucun marqueur de chemin absolu `/home/`,
     `/Users/`, `/workspace/`, `/tmp/`, lettre de lecteur ; `relativePath` d'artefacts
     jamais absolu ni `..`), transcript relu **depuis le navigateur** (fetch in-page, CORS dev).
  2. **web_fetch** : allowlist run — IP littérale / schéma+chemin / credentials / >32
     entrées → 400 `INVALID_BODY` (fail closed à la frontière API, avant toute exécution) ;
     hostname RFC 1123 valide → 201 ; replay d'un run non terminal → 409 `RUN_NOT_TERMINAL`.
     Le 422 `WEB_FETCH_NOT_ALLOWED` du replay (trace source contenant `web_fetch` sans
     allowlist) et la matrice URL hors allowlist / IP privée / redirect metadata restent
     couverts niveau route par `j10Runs-phase3.routes.test.ts` + tests `webFetchGuard` : non
     atteignables en HTTP pur tant que le serveur embarque le stub d'effets borné
     (`GenericWorkflowWorker` par défaut, aucun effet `web_fetch` produit sans handler réel).
  3. **Annulation** : cancel 200 (`cancelled`) puis 409 `RUN_ALREADY_TERMINAL`, event
     `run:cancelled` tracé, statut toujours `cancelled` après 3,5 s (> 3 cycles de poll du
     worker) → jamais repris.
  4. **Replay** : 201 nouveau `runId` ≠ source, `replayOf` = source, `plan.skipped` =
     nombre d'effets persistés de la trace source et `plan.execute` = 0 (aucune
     ré-exécution), run replayé → `completed`.
  5. **Releases** : publication 201 + `contentHash` sha256 64 hex, activation 200,
     re-activation 409 `DEPLOYMENT_ALREADY_ACTIVE`, modèle local (lmstudio/loopback) en prod
     → 422 `LOCAL_MODEL_NOT_ALLOWED`, swap `active→active` 200 journalisé (from/to dans le
     journal d'audit), swap vers la release déjà active → 409 `RELEASE_ALREADY_ACTIVE`,
     kill switch ON → `acceptsNewTriggers: false`, 409 `KILL_SWITCH_ALREADY_ON`, clear sans
     raison → 422 `KILL_SWITCH_REASON_REQUIRED`, clear avec raison → 200 + raison tracée dans
     l'audit, re-clear → 409 `KILL_SWITCH_ALREADY_OFF`.
  6. **Auth** : 401 sans token sur les 13 routes J10 (runs create/read/trace/artifacts/
     cancel/replay, releases create/list, activate, swap, kill-switch, kill-switch/clear,
     deployments) ; 403 cross-user (`RUN_FORBIDDEN`, `WORKFLOW_FORBIDDEN`, deployments,
     releases).

- **Couverture ARC-1 §14 (27 critères)** : cochés par cette batterie — #25 (chemins d'artefact
  relatifs au run, aucun chemin absolu exposé), #12 (aucun chemin/secret serveur dans les
  runtime events/transcript), #13 (kill switch bloque les nouveaux triggers sans toucher aux
  runs), #9 (modèle loopback non publiable en autonome → 422), #14 (ancienne release
  rejouable : swap journalisé + replay de trace), #4/#10 (run interactif idempotent +
  déterministe via budget/worker). Restent couverts ailleurs ou non encore applicables :
  #1/#7/#8 (reprise worker/WebSocket — US-J10-11), #5/#6 (triggers dédupliqués — US-J10-08
  Tim), #2/#3 (concurrence multi-runs — US-J10-08), #11 (quarantaine — US-J10-05 real
  handlers), #15/#26/#27 (V2AgentNode hors moteur — US-J10-09/10), #16–#22 (vues
  Atelier/Supervision — US-J10-09), #23 (fixtures partagées state machine — gate
  `j10-agent-turn-gate`), #24 (scratch/output isolés par runId — `j10-runWorkspace.test.ts`).

- **Handoff US-J10-19** : pour rejouer la batterie en local il faut un Mongo (`MONGODB_URI`,
  défaut `mongodb://127.0.0.1:27017/irdd-j10-e2e`) puis `npm ci && npm --prefix backend ci`
  puis `npm run test:j10:e2e` (la config webServer build le backend, applique la migration
  010 et démarre serveur + vite). En CI : job `j10-e2e-playwright` (mongo:8.0). La spec
  n'utilise que HTTP + un fetch in-page navigateur : aucune dépendance ajoutée, aucun import
  front→back. Point d'attention : le scénario 2 (422 replay `WEB_FETCH_NOT_ALLOWED`) exige une
  trace contenant `web_fetch` — impossible à produire via HTTP tant que le serveur embarque
  le stub d'effets ; à rebrancher en E2E quand les handlers réels (US-J10-05+) seront câblés
  dans `server.ts`. Insight : `insight/insight-10-batterie-e2e-playwright-phase3.md`.

## §11 — Correctifs issus de l'audit externe 2026-12-08 (triage : `insight/insight-audit-externe-j10-02-triage.md`)

Tous les points reproductibles de l'audit ont été **re-vérifiés indépendamment** (probe tsx
sur la state machine + lecture des contrats + greps) : CONFIRMÉS. US correctives à lancer
**avant US-J10-03** (la persistance figerait les contrats) pour 13/14 :

- **US-J10-13 — Correctif US-J10-02 (state machine)** : ✅CONFIRMÉ en exécution isolée.
  (1) décision `approve|reject` **typée par `toolCallId`**, deny par défaut (aujourd'hui
  `human_input="reject"` exécute quand même l'outil) ; (2) dédup **par `toolCallId`** (pas
  nom+args) + tout appel reçoit exactement un résultat (p.ex. `deduplicated`) — aujourd'hui
  un rappel d'outil connu est lâché sans résultat ; (3) outil connu + inconnu dans le même
  tour : le connu doit recevoir son résultat aussi ; (4) cohérence table/dispatch
  (`block` depuis `tool_call` est autorisé par la table mais `throw` dans le dispatch) +
  `unblock` restaure l'état d'avant (`running` OU `tool_call` avec ses pending), pas
  `running` à vide ; (5) `executeAgentTurnEffects` **async** : `await` chaque effet,
  try/catch → événement `fail` (`errorClass: 'protocol'`), plus d'`unhandledRejection` ;
  (6) transcript au format J9 (`UnifiedChatMessage` : toolCalls structurés, toolCallId, blocs
  de raisonnement signés) — aujourd'hui aplati en texte. Agents : `@01-architecte-applicatif`
  + `@06-frontend` + `@03-backend`. Miroir byte-à-byte à recopier des 2 côtés (gate). Tests
  négatifs obligatoires (reject, outil inconnu, transition interdite) + fixtures
  approve **et** reject + relecture adverse non-auteur. **Bloquant avant US-J10-03.**
  - **État d'avancement** : ✅ livré 2026-12-08 — branche `feat/j10-13`, PR #107 — **mergé #107** (`bb2e9c3`, revue indépendante Vibe : sonde tsx rejouée 6/6 FIXED, gate PASS + self-test, miroir byte-à-byte, jest front 23/23) ; PR ouverte dès le 1er
    push (voir Handoff). Les 6 défauts de l'audit externe §1 sont corrigés dans
    `backend/src/domain/agentTurn/` + miroir byte-à-byte `types/agentTurn/` (gate
    `guard-agent-turn-isolation` PASS) : décision humaine typée `{decision, toolCallId?, input?}`
    deny par défaut, dédup par `toolCallId` avec résultat `deduplicated`, un résultat par appel
    même en tour mixte connu/inconnu, cohérence table/dispatch (test qui énumère la table) +
    `unblock` restaure `blockedFrom` (run_tool/request_human réémis), `executeAgentTurnEffects`
    async avec routage `fail` (`errorClass: 'protocol'`), transcript format J9 (`toolCalls:
    {id,name,arguments}[]`, `toolCallId`+`name`, `thinking?: {text, signature}[]`). 12 fixtures
    existantes à jour + 6 fixtures négatives ajoutées (reject, approve ciblé par toolCallId, tour
    mixte, block/unblock depuis `tool_call` et `waiting_human`, transition interdite), rejouées
    à l'identique des deux côtés. tsc 0 front+back, jest front 23/23 + back 45/45 (parité traces),
    prettier OK. Preuve : `insight/insight-us-j10-13-correctif-state-machine.md` (sonde tsx
    rejouant les 6 points de l'audit : 13/13 FIXED).
  - **Handoff US-J10-13** : contrats purs livrés dans `backend/src/domain/agentTurn/`
    (`agentTurnStateMachine.ts`, `agentTurnFixtures.ts`) + miroir `types/agentTurn/` byte-à-byte ;
    API publique : `AgentHumanInput`, `executedToolCallIds` (remplace `executedToolCallKeys`,
    `agentToolCallKey` supprimé), `blockedFrom`, `AgentThinkingBlock`,
    `executeAgentTurnEffects` renvoie désormais `Promise<AgentTurnEvent[]>` (événements `fail`
    à re-dispatcher par le runner — un package pur ne peut pas dispatcher lui-même). Aucun autre
    code du repo n'importait ces symboles (grep vérifié). Relecture adverse non-auteur :
    relecture adversarial + sonde tsx indépendante (quoi testé, par qui) consignées dans
    `insight/insight-us-j10-13-correctif-state-machine.md` §Relecture adverse. US-J10-03 peut
    reprendre sur ces contrats figés.
- **US-J10-14 — Correctif US-J10-01 (contrats domaine)** : (1) filtre « donnée sensible » :
  remplacer la blacklist de clés en sous-chaîne (`tokensIn` rejeté car contient « token »)
  par un payload typé par type d'événement + allowlist des clés métriques + scan des
  **valeurs** (patterns `sk-`, `Bearer `, haute entropie — aujourd'hui `Bearer sk-…` dans
  `message` passe) ; (2) `buildDeploymentActivation` ne doit plus remettre `killSwitch:
  false` silencieusement (préserver ou acquittement explicite tracé) ; (3) ajouter la
  transition explicite `active→active` « swap de release » (aujourd'hui impossible sans
  désactiver, ce qui interrompt les triggers) ; (4) `ReleaseSnapshotSchema.superRefine` :
  validation référentielle edges→nodes (arête vers nœud inexistant rejetée) ; (5) règle
  origines autonomes (`cron/webhook/event`) ⇒ `mode: 'production'` ; (6) discriminateur
  `kind` de nœud pour trigger/event/action **sans** prototype/llm obligatoires ; (7)
  documenter + tester le replay depuis la trace `seq` (retry = nouveau run, reprise par
  journal, effets idempotents — insight-02 §4). Agents : `@01-architecte-applicatif` +
  `@03-backend`. **Bloquant avant US-J10-03.**
  - **État d'avancement** : 🔄 livré 2026-12-08 — PR **#108** (branche `feat/j10-14`) — **mergé #108** (`71a4ebf`, revue indépendante Vibe : sonde tsx 14/14 PASS, gate terminologie PASS) : 7/7
    correctifs livrés en additif (payload typé + scan valeurs, kill switch préservé/reset tracé,
    `active→active` swap journalisé, superRefine edges→nodes + nœuds isolés en warning, origines
    autonomes ⇒ `mode production`, discriminateur `kind`, replay `seq` idempotent) ; tsc 0,
    178 tests domaine verts (42/42 sur `domain/workflow`, 13 tests négatifs nouveaux), gate
    `j10-terminology` PASS, prettier OK, hash inchangé pour les snapshots existants ; **CI verte
    constatée au head `cfd2aac`** (`gh pr checks 108` : 26 pass, 1 nightly skipping by design —
    inclut `Backend Tests With Mongo`, `Backend Build`, `J10 Terminology Gate`).
  - **Handoff US-J10-14** : contrats dans `backend/src/domain/workflow/` — `workflowRun.contract.ts`
    (`WorkflowRunEventSchema` = union discriminée sur `type` + `RUN_EVENT_METRIC_KEYS` +
    `RUN_EVENT_SENSITIVE_VALUE_PATTERNS`/haute entropie sur les **valeurs** ; règle origines
    autonomes ⇒ `mode: 'production'` ; `runEffectIdempotencyKey` + `planReplayFromTrace`,
    `worker_lost` reste terminal, reprise par replay de la trace `seq`) ;
    `workflowDeployment.contract.ts` (`buildDeploymentActivation` préserve `killSwitch`,
    `clearKillSwitch(deployment, reason, …)` journalisé, transition `active→active` via
    `buildDeploymentReleaseSwap` atomique+journalisée) ; `workflowRelease.contract.ts`
    (`validateReleaseSnapshotGraph` + superRefine edges→nodes, `validation.warnings` pour nœuds
    isolés sauf `isolatedNodesPolicy: 'strict'`, discriminateur `kind` optionnel sans défaut —
    absent = `agent`, `webhookSecretRef` en `vault://` uniquement). Insight :
    `../insight/insight-03-correctifs-contrats-us-j10-14.md`. Règle notée : tout nouveau champ
    de contrat J10 doit rester **optionnel sans défaut zod** pour préserver le `contentHash`
    des releases existantes. **Pour US-J10-03** : persistance Mongo consomme ces contrats tels
    quels (journal `seq` + clés d'idempotence des effets).
- **US-J10-15 — Persistance V2 des liens + brouillon** (audit §3.1, **critique** : en
  authentifié, `createEdge/deleteEdge` jettent « Deprecated V1 » et aucune route V2
  d'écriture d'edge n'existe — les liens restent en état React Flow local ; une release
  figerait un graphe sans liens) : routes V2 canoniques de mutation du graphe
  (nodes+edges, transactionnelles, ownership), `draftRevision` sur les modèles
  Workflow/Node, migration des edges existantes. Agents : `@15-architecte-bdd-j10` +
  `@03-backend` + `@06-frontend`. **Avant US-J10-07 (releases).**
  - **État d'avancement** : ✅ livré 2026-12-09 — branche `feat/j10-15`, PR #112 — **mergé #112** (`10f8d9a`, revue indépendante Vibe : 13/13 tests routes V2 rejoués localement + 7/7 front + 38/38 j10, tsc 0 x2, CI 26/26 au head) (draft,
    CI verte constatée au head `554925d` : 26/26 PASS + nightly skipping, incluant `Backend
    Tests With Mongo`, `CodeQL`, `J10 Terminology Gate`, `lockfile-dual-npm-ci`) : routes V2 canoniques
    `POST/PUT/DELETE /:id/v2/nodes` + `POST/PUT/DELETE /:id/v2/edges` (transactionnelles,
    ownership → 403, validation edges→nœuds via `validateReleaseSnapshotGraph` US-J10-14 +
    anti-boucle → 422, doublon → 409), `draftRevision` optionnel sur `Workflow`/`WorkflowNodeV2`
    + `PUT /api/workflows/:id/draft`, migration 011 idempotente (index unique partiel +
    validation arêtes existantes), front `workflowService`/`useWorkflowData` branchés sur les
    routes V2 en authentifié (guest localStorage inchangé). Tests : 13/13 Mongo (round-trip,
    rollback observable, 403, 422, 409, brouillon, migration) ; tsc 0 ; back 1413/1413 ;
    front 1089/1089 ; prettier OK. Scénarios QA manuels (DoD §8) : voir
    `../runbook-j10-15.md` §3.
  - **Handoff US-J10-15** : arête V2 canonique = références **nœuds**
    (`WorkflowEdge.sourceNodeId/targetNodeId`, repli lecture legacy `sourceInstanceId`) ;
    `GET /:id/v2/graph` inchangé + expose `draftRevision` ; suppression nœud cascade aussi
    sur les arêtes par nœud ; `withGraphTransaction` (session replica set, repli standalone +
    validate-first) dans `backend/src/controllers/workflow.controller.ts` ; contrats
    `domain/` lecture seule ; insight :
    `../insight/insight-06-persistance-v2-liens-brouillon-j10-15.md`. **Pour US-J10-07
    (releases)** : le snapshot de release consomme les arêtes persistées telles quelles
    (déjà validées à l'écriture edges→nœuds).
- **US-J10-16 — Sémantique d'exécution du graphe** (ordre de parcours, données transmises
  entre nœuds, branches, échecs) : cœur du moteur, avant les releases. Agent :
  `@16-runtime-engine-specialist` (lead) + `@01-architecte-applicatif`.
  - **État d'avancement** : ✅ **livré et mergé** — branche `feat/j10-16`, **PR #118** (ouverte
    dès le 1er push), **rebasée par la revue Vibe sur main propre `5b4ecce`** (post-mongoose-9 +
    `returnDocument`, 0 conflit, 0 `new:` réintroduit — gate `mongoose-no-new-option` PASS),
    **mergé `a80f61c`** — **CI verte constatée au head `40a943a`** (`gh pr checks 118` : 29/29 PASS, 1
    skipping nightly by design, incluant `Backend Tests With Mongo`, `CodeQL`, `J10 No Raw
    FS Gate`, `J10 E2E Playwright Phase 3`). Livré : (1) contrat domaine additif optionnel sans défaut (hash des snapshots
    existants inchangé, testé) — `condition` sur arête (prédicat `field/op/value`, ops
    eq/ne/gt/gte/lt/lte/contains/exists), `onFailure` (`fail-fast` défaut sémantique /
    `continue` / `retry` borné `maxRetries` défaut 2) sur nœud, `ReleaseNodeOutput` +
    `ArtifactRef` (chaînage typé), `detectGraphCycles` + `planGraphExecution` (tri
    topologique déterministe depuis trigger/event, Kahn par niveaux, tri stable nodeId) +
    `evaluateEdgeCondition` dans `backend/src/domain/workflow/workflowRelease.contract.ts` ;
    (2) `422 GRAPH_CYCLE` à la publication (`POST /api/j10/workflows/:id/releases`, via
    `releaseSnapshotBuilder` + mapping dédié dans la route) ; `condition` porté par
    `WorkflowEdge` (champ Mixed optionnel) + `POST/PUT /:id/v2/edges` ; (3) orchestrateur
    multi-nœuds `backend/src/services/j10/graphRunOrchestrator.ts` (pur, I/O injectées) :
    parcours topo, arêtes conditionnelles, fan-out borné par `maxConcurrentRuns` du
    déploiement, join (tous les prédécesseurs terminaux), stratégies d'échec par nœud,
    chaînage d'artefacts `output/nodes/<nodeId>/result.json` (sha256 vérifié à la lecture),
    reprise par nœud sans ré-exécution ; (4) worker `GenericWorkflowWorker` : run avec
    graphe (release ou brouillon V2) → orchestration multi-nœuds, sinon tranche verticale
    historique inchangée ; trace taguée `nodeId`, `step:*` events par nœud, compteur `seq`
    de trace partagé + appends d'events sérialisés par run (fan-out parallèle). Tests :
    13/13 contrat pur + 7/7 worker Mongo (linéaire 3 nœuds + chaînage hash, branche V/F,
    fan-out/join maxConcurrentRuns=2, fail-fast isolé, continue, retry 2+succès, retry
    épuisé) + 3/3 routes HTTP (422 GRAPH_CYCLE, 201 condition figée, 422 condition
    invalide) ; back complet 1533/1533, tsc 0, gates PASS (no-raw-fs, audit strict,
    audit:all), prettier OK. Scénarios QA manuels (DoD §8) :
    - `POST /api/workflows/:id/v2/edges` avec `condition: {"field":"status","op":"eq","value":"completed"}`
      → 201 (arête conditionnelle persistée) ; condition invalide → 400 ;
    - `POST /api/j10/workflows/:id/releases` sur graphe acyclique → **201** (snapshot fige
      la `condition` + `onFailure`/`maxRetries`) ; sur graphe cyclique (boucle insérée hors
      route) → **422 `GRAPH_CYCLE`** ; autre graphe invalide → 422 `RELEASE_GRAPH_INVALID` ;
      doublon/concurrence → 409 `RELEASE_VERSION_CONFLICT` ;
    - run sur release multi-nœuds (trigger cron/webhook US-J10-08 ou manuel) → `GET
      /api/j10/runs/:runId` **200** `completed` avec `step:started/completed` par nœud en
      ordre topologique ; `GET /api/j10/runs/:runId/artifacts` **200** liste
      `output/nodes/<nodeId>/result.json` (hash sha256) ;
    - branche conditionnelle fausse → nœud aval non exécuté (pas de `step:started`), run
      `completed` ; nœud en échec `fail-fast` → run **failed** + `errorClass` (job `failed`,
      worker indemne) ; `continue` → run `completed` avec `step:failed` ; `retry` borné →
      tentatives rejouées puis `completed`/`failed`.
  - **Handoff US-J10-16** : sémantique figée dans le contrat domaine
    (`workflowRelease.contract.ts`, additif) + `graphRunOrchestrator.ts` (pur) ; le worker
    J10 orchestre (pas le front — `V2AgentNode` inchangé, aucune logique runtime) ; chaînage
    = `ArtifactRef` relatives uniquement (jamais de chemin absolu), hash vérifié par
    `RunWorkspace.readArtifact` ; `maxConcurrentRuns` du déploiement borne le fan-out ;
    un nœud en échec isole SON run (`errorClass` précis), jamais la boucle worker ; boucle →
    `422 GRAPH_CYCLE` à la publication (dernier rempart après le rejet US-J10-15 à
    l'écriture). Insight : `../insight/insight-11-semantique-execution-graphe-us-j10-16.md`.
    **Pour US-J10-09 (UX)** : le canvas peut poser des `condition` sur les arêtes et un
    `onFailure` par nœud ; l'ordre d'exécution affiché = `planGraphExecution`.
- **US-J10-17 — Résilience/concurrence worker** : erreur de dispatch isolée par run (le
  worker ne s'arrête plus définitivement — `DurableRunWorker` passe à `stopped` au premier
  throw), concurrence bornée par `maxConcurrentRuns`, événements d'abord écrits à Mongo
  (`seq`) puis relais socket depuis le process API (`productionRunWorker` n'a aucun câblage
  socket aujourd'hui), contrainte « un seul epoch worker actif » de la gateway Docker
  documentée (transfert d'epoch explicite). Agents : `@16-runtime-engine-specialist` +
  `@15-architecte-bdd-j10`. ▶️ **prompt prêt : `backlog/prompts-vibe/us-j10-17.prompt.md`**
  (branche `feat/j10-17`, à lancer après #118 — scoping J10 : relais events socket depuis
  le process API via tailer `WorkflowRunEvent` par seq, isolation fan-out prouvée,
  single-epoch, métriques minimales).
  - **État d'avancement** : ✅ **livrée et mergée** — `feat/j10-17`, **PR #119**, **mergé `cee54a5`** (revue Vibe : branche basée sur main propre, 0 `new:`, CI 29/29 au head `715f1271`, 37/37 suites / 434 tests locaux) — (1) relais socket des events J10
    depuis le process API via `RunEventTailer` (poll `WorkflowRunEvent` par `_id` croissant,
    compatible standalone, borne `J10_EVENT_TAILER_POLL_MS` défaut 1 s, démarré/arrêté avec le
    serveur dans `server.ts`, **les deux modes** embedded/dedicated — en dedicated c'est l'API
    qui porte le relais ; n'émet rien si `wsManager` absent ; miroir idempotent côté front via
    `seq` dans le payload, mapping whitelisté sans chemin absolu ni secret, `workspaceId` =
    `workflowId` de la room socket) ; (2) isolation d'erreur par run prouvée en fan-out
    (try/catch par nœud dans le worker ET dans chaque item du batch de l'orchestrateur — test
    négatif 2 nœuds parallèles, un throw → l'autre termine, run `failed`/`completed` selon
    `onFailure`, worker vivant) ; (3) concurrence bornée vérifiée (`maxConcurrentRuns` :
    admission des runs `queued` sans job + fan-out intra-run, test cap=2 aucun `seq` dupliqué) ;
    (4) single-epoch documenté (runbook-j10-03 §7 : règle epoch + transfert explicite
    embedded→dedicated, relais socket toujours porté par l'API) et prouvé par test (deux workers,
    un seul claim — lease atomique, settle par non-détenteur refusé, reprise après expiration) ;
    (5) métriques minimales en mémoire + `GET /api/j10/admin/metrics` (rôle admin). Contrat
    runtime additif : `seq`/`nodeId` ajoutés à l'allowlist des clés payload (non sensibles,
    sans défaut zod). Tests : `j10-17-resilience.test.ts` 10/10 (tailer ordre/dédup/mapping/
    no-emitter/start-stop, isolation fan-out fail-fast+continue, admission bornée, single-epoch,
    métriques). Insight : `../insight/insight-12-resilience-concurrence-worker-us-j10-17.md`.
  - **Handoff US-J10-17** : le front reçoit désormais les events J10 en temps réel
    (`runtime:event`, dédup par `payload.runId`+`payload.seq`) — `step:*` arrivent en
    `run:progressed` avec `stage` = type d'origine et `nodeId` ; l'historique reste en polling
    HTTP (`GET /api/j10/runs/:runId`). En `J10_WORKER_MODE=dedicated`, ne JAMAIS lancer deux
    process workers sur la même queue (règle d'exploitation, runbook §7) — la reprise n'est
    sûre que via l'expiration de lease. Métriques par process : l'endpoint admin n'expose que
    le process servi (utile pour US-J10-11).
  - **QA manuels (DoD §8)** : run manuel → `GET /api/j10/runs/:runId` **200** events `seq`
    strictement monotone (1..N sans trou ni doublon) ; front connecté (socket `workspace:join`
    du workflow) reçoit `runtime:event` pour chaque `step:*` (sinon log `[J10 event tailer]`) ;
    2 workers lancés sur la même queue → 1 seul claim les jobs (test single-epoch + logs) ;
    kill du worker mid-run → lease expiré (30 s) → reprise sans ré-exécution (replay idempotent
    US-J10-03/05) ; `GET /api/j10/admin/metrics` **401** sans token, **403** non-admin,
    **200** admin avec les compteurs.
- **US-J9-25 — plafonds par instance depuis l'UI** : ✅ **fait directement sur main**
  (`325504c`) — threading `agentInstanceId` (useAgentChat `instanceId`, V2AgentNode
  `runInstanceId`) → `generateContentStream` → proxy ; garde ObjectId 24 hex ; 2 tests.
- **Règle de méthode ajoutée** : toute state machine/contrat J10 exige des **tests
  négatifs** systématiques + une **relecture adverse** (humain ou agent non-auteur) avant
  merge — intégré aux prompts Vibe.

## §10 — Revue (sera alimenté à chaque merge)

| Date | Élément | Décision |
|---|---|---|
| 2026-12-08 | RAPPORT-ARC-1 intégré comme cadrage J10 ; médias/voix → J11-MEDIAS ; mongoose 9 → infra séparée ; phases séquentielles, UX après 3 US ; worker embedded/dedicated confirmé ; rétention adoptée (releases explicites, events 30 j, webhooks effacés, médias TTL 24 h) | VALIDÉ |
| 2026-12-08 | Revue PR #104 (US-J10-00) : terminologie validée (5 concepts, release immuable+hash, déploiement `activeReleaseId` séparé de `isActive`), vues Atelier/Supervision + 3 cas, activation transactionnelle, `missedRuns: skip` défaut, rétention écrite, isolation J11 notée ; gate CI `guard-j10-terminology` + self-test + job `j10-terminology-gate` ; CI verte au head. `insight-00-terminologie-contrats.md` évalué : règle NOTÉE — un grep bloque la dérive `isActive`=déploiement mais ne prouve pas la sémantique (allowlist explicite + revue) | conforme | **VALIDÉ** — mergée #104. US-J10-01 prête (`us-j10-01.prompt.md`) |
| 2026-12-08 | Revue PR #105 (US-J10-01) : contrats purs `workflowRelease/workflowDeployment/workflowRun.contract.ts` + `releaseHash.ts` (SHA-256 en TS pur — vérifié contre golden e3b0c442/ba7816bf et node:crypto, PAS de node:crypto dans domain/), immuabilité vérifiée par superRefine (hash recalculé), `executionLocus` + règle ARC-1 #9 (local = browser-loopback uniquement, jamais publié en autonome), création run idempotente déterministe ; 460 lignes de tests contrat ; gate terminologie PASS ; CI verte au head. `insight-01-contrats-purs-release-run.md` évalué : NOTÉ — le hash pur doit rester testé contre des vecteurs externes (node:crypto) à chaque évolution, et l'immuabilité est vérifiée par le schéma (ne pas faire confiance au producteur) | conforme | **VALIDÉ** — mergée #105. US-J10-02 prête (`us-j10-02.prompt.md`) |
| 2026-12-08 | Revue PR #106 (US-J10-02, head `a2419b5`) — revue indépendante : (1) bug `svn` signalé en fin de session agent investigué : `git grep -i svn` sur tout l'arbre = aucune occurrence réelle (seulement sous-chaînes base64 des lockfiles + binaires PNG), historique propre, 1 seul commit, 13 fichiers (+2600/−2) → artefact de terminal, rien n'a fuité dans le repo ; (2) pureté vérifiée localement : miroir `backend/src/domain/agentTurn/` ↔ `types/agentTurn/` byte-à-byte identique (`cmp`), zéro import dans la state machine, seul import relatif `./agentTurnStateMachine` (type-only) dans les fixtures, aucun import croisé front↔back ; (3) gate `guard-agent-turn-isolation` rejoué localement : PASS exit 0, self-test exit 1 avec 5 dérives contrôlées (miroir/pureté/cross-import) ; `package.json` (+2 scripts) et job CI `j10-agent-turn-gate` sobres (aucune commande externe) ; (4) jest front 16/16 rejoués localement, back 30/30 verts en CI (Backend Tests With Mongo) ; (5) CI au head : 25/25 PASS (nightly skipping by design). `insight-02-agent-turn-state-machine.md` évalué : NOTÉ — la parité front/back repose sur un miroir byte-à-byte gardé par le gate (pas d'import partagé) : toute évolution du package doit être recopiée des DEUX côtés, le gate bloque sinon ; et côté replay (US-J10-03) ne jamais persister d'effet non exécuté sans idempotence (ARC-1 #13) | conforme | **VALIDÉ** — mergé #106 (`b4fb2eb`). US-J10-03 prête (`us-j10-03.prompt.md`) |
| 2026-12-08 | Incident `erreurs/erreurs-j10-02.md` : `npm ci` backend cassé EUSAGE sous **npm 10** (poste QA Node 22) — lockfileVersion 3 écrit par npm 11, entrées imbriquées manquantes (chaîne mongoose→google-auth-library@9→gaxios@5/gcp-metadata@5/https-proxy-agent@5) ; racine : picomatch lock 4.0.7 vs override 4.0.4. Reproduit localement (npm 10.9.9 fail / npm 11.21.3 ok) — la CI (npm 11) ne couvre pas npm 10. Correctif sur main : locks régénérés sous npm 10 (`--package-lock-only` ; backend +80 lignes additives, racine 16+/21−), `npm ci --dry-run` exit 0 sous **npm 10 ET npm 11** racine+backend, pins sécurité vérifiés (cross-spawn 7.1.2, ws 8.23.1, engine.io 6.6.13, picomatch 4.0.4), `npm audit --audit-level=high` exit 0 ; **gate CI `lockfile-dual-npm-ci`** (4 dry-runs dual-major root+backend) ajouté. Leçon NOTÉE : tout lockfile modifié exige une validation `ci --dry-run` dual-major avant merge (gate désormais obligatoire) | conforme | **RÉSOLU** — fix lockfiles + gate sur main |
| 2026-12-08 | Audit externe `insight/insight-audit externe-j1-02.md` trié point par point avec re-vérification indépendante (probe tsx state machine + lecture contrats + greps) → `insight/insight-audit-externe-j10-02-triage.md` : §1 state machine 6/6 CONFIRMÉS (reject exécuté quand même, dédup par args sans résultat, un-résultat-par-appel violé, block/unblock figé + incohérence table/dispatch, effets async non interceptés, transcript aplati) ; §2 contrats 7/7 CONFIRMÉS (pas de active→active, nœuds trigger inexistants, filtre sensible trop large/étroit, killSwitch effacé, arête sans nœud acceptée, cron+interactive accepté, worker_lost terminal = design avec replay trace) ; §3 : liens canvas non persistés en authentifié CONFIRMÉ (createEdge jette, aucune route V2 d'écriture), pas de boucle agentique serveur (0 while), US-J9-25 CONFIRMÉ, worker stop-définitif CONFIRMÉ, gateway single-epoch CONFIRMÉ, worker dédié sans relais socket CONFIRMÉ. Décisions intégrées en §11 : US-J10-13/14 bloquants avant US-J10-03, US-J10-15/16/17, réordonnancement US-J10-12 avant US-J10-08, règle tests négatifs + relecture adverse. US-J9-25 fait sur main (`325504c`). `us-j10-03.prompt.md` **mis en attente** jusqu'aux correctifs 13/14 (la persistance figerait les contrats) | conforme | **INTÉGRÉ** — §11 alimenté ; lancer US-J10-13 puis US-J10-14 avant US-J10-03 |
| 2026-12-08 | Revue PR #107 (US-J10-13, head `9b72489`) — revue indépendante : CI 26/26 PASS au head (nightly skipping by design) ; sonde tsx **rejouée par mes soins contre le nouveau code : 6/6 FIXED** (reject → 0 run_tool + message « refused by human » ; approve → run_tool ; même toolCallId → « deduplicated » + résultat renvoyé, nouvel id mêmes args → exécuté ; tour mixte → connu exécuté + inconnu en protocol error ; block depuis tool_call sans throw + unblock restaure `blockedFrom` avec réémission + énumération table↔dispatch = 0 branche « Unhandled » ; handler async rejeté → 1 événement `fail` protocol retourné, 0 unhandledRejection ; transcript structuré `toolCalls` + `thinking` signé) ; gate `guard-agent-turn-isolation` PASS + self-test exit 1 ; miroir byte-à-byte (`cmp`) ; jest front 23/23 rejoués localement, back 45/45 en CI Mongo. `insight-us-j10-13-correctif-state-machine.md` évalué — règles NOTÉES et **faisables** : (a) invariant « un résultat par tool call » à propager à US-J10-03 (persistance de la trace) ; (b) `executeAgentTurnEffects` renvoie `Promise<AgentTurnEvent[]>` (déviation assumée/documentée du `Promise<void>` du prompt — le package pur ne dispatche pas lui-même) → le runner US-J10-05 doit re-dispatcher les `fail` ; (c) test de cohérence table↔dispatch par énumération rendu standard pour toute state machine J10 ; relecture adverse non-auteur constatée (sonde indépendante 13/13) | conforme | **VALIDÉ** — mergé #107 (`bb2e9c3`) |
| 2026-12-08 | Revue PR #108 (US-J10-14, head `fcfcc88`) — revue indépendante : CI 26/26 PASS au head ; sonde tsx **rejouée par mes soins : 14/14 PASS** (tokensIn accepté / `Bearer sk-…` rejeté par scan des valeurs / texte long normal accepté sans faux positif entropie ; killSwitch préservé à l'activation + `clearKillSwitch` exige une raison et journalise raison/auteur/previous ; swap `active→active` journalisé from/to/auteur/date et activation sur actif refuse en pointant vers le swap ; arête vers nœud inexistant rejetée, nœud isolé = warning par défaut ; `origin cron + mode interactive` rejeté ; nœud `kind:'trigger'` sans prototype/llm accepté, `webhookSecretRef` non-`vault://` rejeté ; snapshot legacy sans `kind` → champ non injecté (hash inchangé) ; `planReplayFromTrace` saute les effets déjà persistés) ; gate `guard-j10-terminology` PASS + self-test ; contrats additifs, hash inchangé prouvé. `insight-03-correctifs-contrats-us-j10-14.md` évalué — règles NOTÉES et **faisables** : (a) ne jamais filtrer la sensibilité sur les clés seules → union discriminée + scan valeurs, à réutiliser pour tout futur payload libre ; (b) aucun flag de sécurité jamais réinitialisé implicitement (kill switch) ; (c) atomique ≠ désactiver-réactiver → fonction dédiée journalisée (`buildDeploymentReleaseSwap`, à utiliser par US-J10-07) ; (d) **tout nouveau champ de contrat J10 reste optionnel SANS défaut zod** pour préserver le `contentHash` des releases existantes → US-J10-03 consomme les contrats tels quels (union typée + clés d'idempotence des effets) ; US-J10-08 (Tim) peut représenter les nœuds trigger | conforme | **VALIDÉ** — mergé #108 (`71a4ebf`). **US-J10-03 débloqué** (`us-j10-03.prompt.md`) |
| 2026-12-08 | Revue PR #109 (US-J10-03, head `b520f7f`) — revue indépendante : CI 26/26 PASS au head (incl. `backend-tests-mongo`, `lockfile-dual-npm-ci`) ; **20/20 tests Mongo J10 rejoués localement** (mongodb-memory-server : double création idempotente → 1 run/1 job, run bout-en-bout `completed` seq monotone, échec → `failed`+`errorClass`, reprise crash par replay sans ré-exécution) + **87/87 tests contrats domaine** ; index unique `(workflowId, idempotencyKey)`, unique `(runId, seq)` + TTL 30 j events, claim atomique `findOneAndUpdate` (pending OU lease expiré), enqueue idempotent (11000), heartbeat/complete/fail exigent `lockedBy`, worker à erreurs isolées par job (boucle jamais arrêtée — corrige le défaut audité), replay `planReplayFromTrace` + clés `runEffectIdempotencyKey`, contrats Zod re-parsés à chaque `pre('save')` (hash re-vérifié à la persistance), worker embedded (tâche de fond, non bloquante) / dedicated (`worker:j10`, défaut prod), migration 010 idempotente + runbook. `insight-04-queue-durable-leases-worker-j10-03.md` évalué — règles NOTÉES et faisables : lease = contrat (claim filtre pending ou lease expiré ; complete/fail exigent le détenteur) ; Mongo ne conserve pas les objets vides d'un `Mixed` → snapshot re-parsé par le schéma Zod (hash stable) ; effet persisté qu'après exécution avec sa clé d'idempotence, fenêtre résiduelle crash→persistance **refermée en US-J10-05** par dédup externe côté adaptateurs réels. Note : les scénarios QA HTTP déclarés (double POST → 201/200 même runId, GET run 200 completed, activation 200/422/409) dépendent des endpoints trigger des phases 4/5 (US-J10-07/08) — à rejouer quand les routes existent. Par ailleurs, symptôme QA « catalogue modèles vide sans erreur » diagnostiqué : repli silencieux volontaire (#103) quand `isBackendDown()` — cause env = backend down après le wipe npm 10 de `erreurs-j10-02.md` (corrigé par `69bee5a`) ; doc `J9-LLM/erreurs/2026-12-08-catalogue-modeles-vide-si-backend-down.md` | conforme | **VALIDÉ** — mergé #109 (`e617110`). Suite : prompts `us-j10-04` (RunWorkspace) et `us-j10-15` (liens V2 + draftRevision, avant 07) prêts |
| 2026-12-08 | Revue PR #110 (US-J10-04, head `42fcacf`) — revue indépendante : résolveur UNIQUE `resolveRunArtifactPath` (path.resolve + préfixe résolu + `path.sep`, double forme `decodeURIComponent` anti `..%2f`, runId ObjectId 24 hex, symlinks rejetés par lstat composant par composant), erreur typée `PATH_ESCAPE` (400 API, jamais 500), métadonnées Mongo + sha256 vérifié à la lecture, rétention = suppression en cascade avec le run, routes J10 runs/artifacts + rate limit 60 req/min. **49 tests rejoués localement** (Mongo memory : 29 traversal/symlink + routes + worker), tsc 0, CI 25/26 PASS au head (Backend Audit OK). `insight-05-run-workspace-path-safety.md` évalué — règles NOTÉES et faisables : tout fs.* hors `RunWorkspace` dans les handlers d'effets = bug d'architecture (revue US-J10-05) ; re-hash sha256 à la lecture = intégrité ; toolCallId malveillant borné sans crash de run | conforme (CodeQL: 3 FP documentés, voir ligne suivante) | **VALIDÉ** — mergé #110 (`6cf1c7e`) |
| 2026-12-08 | Deux problèmes CI de la PR #110 traités sur main : (1) **Backend Audit** — 2 CRITICAL driver mongodb <7.8.0 (GHSA-qmhq-mh7j-xr7c SRV : non exploitable ici, URIs `mongodb://` uniquement ; GHSA-77w5-j825-v4qm timeout) via mongoose 8 (mongodb 6.20.0), aucun fix dans la ligne 8 → `scripts/ci/audit-gate.mjs` étendu avec `ACCEPTED_RISK_ADVISORIES` (ghsa + `expiresOn` 2026-12-31 + justification ; **le gate échoue si une entrée expire**, self-test couvre suppression + expiration) — gate backend+racine PASS localement et en CI (`5183927`) ; jalon infra **mongoose 9** tracé dans PLAN-FEATURES §4 (branche dependabot mongoose-9.9.3 prête, fix = mongoose 9.13.3). (2) **CodeQL 3 faux positifs js/path-injection** sur `runWorkspace.ts` (chemins confinés, 29 tests PASS) : `security.yml` fait désormais exécuter `codeql/javascript-queries:AlertSuppression.ql` via `packs:` (suite épinglée `code-scanning`, comportement inchangé) — les commentaires inline `// codeql[...]` ne sont pas honorés sans cette query (github/codeql#11427) ; commentaires placés sur leur propre ligne directement au-dessus des 9 sinks (forme requise par `AlertSuppression.qll`). Les 3 alertes persistent néanmoins au check PR (colonnes expression) → **dismissal manuel « false positive » dans l'onglet Security à faire côté responsable** (API code-scanning non accessible au token) — `0084bae` + `42fcacf`. Leçon NOTÉE : tout commentaire `// codeql[...]` doit être sur sa propre ligne, directement au-dessus de la ligne alertée | conforme | **RÉSOLU côté config ; 3 FP en attente de dismissal manuel** |
| 2026-12-09 | Revue PR #112 (US-J10-15, head `2b5b6c0`) — revue indépendante : routes V2 canoniques POST/PUT/DELETE nodes+edges + PUT draft (rate limit 60/min/user, zod ObjectId 24-hex, ownership 403), transaction Mongo avec **repli standalone validate-first** (`withGraphTransaction`), validation edges→nœuds à l'écriture via `validateReleaseSnapshotGraph` (contrat US-J10-14, domaine lecture seule) → 422 `INVALID_GRAPH_EDGE`, boucle rejetée, doublon → 409 via index unique partiel (legacy exclus), `draftRevision` optionnel sans défaut sur Workflow/WorkflowNodeV2 (hash inchangé), migration 011 idempotente, front appelle les routes V2 en authentifié (plus de throw « Deprecated V1 »), localStorage invité inchangé. **Tests rejoués localement** : 13/13 routes V2 graph, 7/7 front persistence, 38/38 j10 (Mongo memory) ; tsc 0 front+back ; CI **26/26 PASS** au head. CodeQL : la config AlertSuppression (`0084bae`) est **intacte** sur la branche et les commentaires line-above de runWorkspace préservés — le correctif CodeQL de l'agent (`554925d`) est un vrai fix code (zod ObjectId + rate limiter), pas une suppression. `insight-06` évalué — règles NOTÉES : standalone ≠ replica set → validate-first pour l'invariant « pas d'écriture partielle » ; index unique partiel = exclure les docs legacy (`partialFilterExpression`) ; sous-document Mongoose → `toObject()` avant JSON ; toute mutation graphe V2 = route canonique transactionnelle + ownership + validation contrat côté serveur | conforme | **VALIDÉ** — mergé #112 (`10f8d9a`). Note env : `ci:node25:runtime` échoue en sandbox Node 22 (environnemental) → `91f3c35` : SKIP hors CI avec ancres toujours vérifiées, strict en CI inchangé |
| 2026-12-09 | Revue US-J10-05 livrée en **push direct sur main** (`52b21ed`, contournement de la règle insight-19 « PR dès le 1er push » — l'agent a travaillé en local sur l'IDE) — CI à moitié verte : **Backend Tests With Mongo FAIL** + **Hygiene Gate FAIL** (check « J10 - 05 - Prompts »). Revue Vibe + correctifs sur main (`9d8b584`) : (1) **bug réel trouvé** : le worker créait la state machine avec `knownTools: ['stub_tool']` en dur → `web_fetch` vu comme outil inconnu, jamais exécuté (test « idempotence externe » échouait, run completed sans exécuter l'outil) → `knownTools`/`requireHumanForTools` viennent désormais du bundle d'effets (stub vs réel) ; (2) **tests routes 401** : le mock middleware ne remplaçait pas `requireAuth` (passport JWT interne au routeur) → auth réelle (User + `generateAccessToken` + `Authorization: Bearer`, pattern US-J10-04) + test 401 sans token ; (3) hygiene : import `runEffectIdempotencyKey` inutilisé retiré. Local : tsc 0, **83/83 tests backend PASS** (Mongo memory), hygiene-ratchet OK, eslint 0 warning. Contenu US-J10-05 sinon conforme : port `LlmCallerPort` injecté (zéro secret), 1 seul outil autorisé, SSRF validateUrl, artefacts RunWorkspace, dédup externe idempotencyKey, fail isolé par run, routes 201/200/403/404/422/400. `insight-07` évalué — règles NOTÉES et faisables : port LLM injecté jamais importé ; tranche verticale = 1 outil ; dédup externe ferme la fenêtre crash ; transcript J9 → UnifiedChatMessage avec thinking signé conservé ; fail isolé par run | conforme | **VALIDÉ** — correctifs `9d8b584`, CI re-vérifiée au head. Rappel process : toute US passe par branche + PR + attente CI (insight-19), même en local IDE |
| 2026-12-09 | Revue PR #113 (US-J10-06, head `c9d48f2`) — CI **26/26 PASS** au head ; **118/118 tests backend rejoués localement** (Mongo memory) ; spot-check `webFetchGuard.ts` (fail closed : allowlist vide/invalide → `WEB_FETCH_NOT_ALLOWED` avant tout réseau ; validateUrl https + IP littérale bloquée + contrôle IP privée/loopback ; redirects re-validés saut par saut ; résultat borné 512 KiB + content-type allowlisté + timeout, persisté en artefacts RunWorkspace) et routes cancel/replay (200/409 `RUN_ALREADY_TERMINAL`/403/404 ; replay 201/422/403/404, nouveau run depuis la trace sans ré-exécution). `insight-08` évalué — règles NOTÉES et faisables : (a) allowlist **au niveau run** (snapshot de release autoritaire, sinon payload de job) jamais globale et jamais via le contrat `WorkflowRun` (Mixed) — à propager à US-J10-07 (`snapshot.networkPolicy` autoritaire) ; (b) défense en profondeur SSRF en couches indépendantes ; (c) annulation = état terminal + checkpoint, trace conservée, worker ne reprend jamais un run annulé ; (d) replay = NOUVEAU run, effets persistés sautés | conforme | **VALIDÉ** — mergé #113 (`5c55b08`) |

## 12. Sweep complet des insights (2026-12-09, à la validation d'US-J10-06)

Tous les insights J10 (insight-00…08 + audit externe + triage + insight-us-j10-13) et les 18 insights J9 sont évalués au §10. Synthèse → **propositions d'US supplémentaires** :

| # | Proposition | Source | Priorité |
|---|---|---|---|
| **US-J10-18** | Gate CI `guard-j10-no-raw-fs` : aucun `fs.*` hors `runWorkspace.ts` dans `services/j10/` (handlers d'effets) + self-test — trivial, peut être livré directement | insight-05 | haute (sécurité) |
| **US-INFRA-01** | **Jalon Mongoose 9** : migration mongoose 9.13.3 (driver mongodb ≥ 7.8.0) + tests Mongo + runbook — ✅ **mergé #115 (`2d65d72`, 2026-12-09)** : 2 GHSA CRITICAL résolues, `ACCEPTED_RISK_ADVISORIES` vidée, images CI `mongo:8.0` ; reste : vérif prod Mongo ≥ 7.0 avant rollout (runbook INFRA-MONGOOSE-9) | audit-gate §10 + PLAN-FEATURES §4 + dossier INFRA-MONGOOSE-9 | ✅ fait |
| **US-J10-19** | Batterie E2E Playwright phase 3 (QA complète post-US-J10-06) : run manuel → web_fetch 422 sans allowlist → cancel 409 → replay sans ré-exécution → activation release 200/422/409 | ARC-1 §14 + QA | haute |
| **US-J10-20** | Rétention webhook payloads effacés après traitement + audit des activations/swap/kill-switch (décision 2026-12-08) — à embarquer dans US-J10-08 (Tim) | décision rétention + insight-03 (audit trail) | avec J10-08 |
| US-SEC-post-J9 | `POST /api/llm-configs` n'accepte plus `apiKey` (chemin canonique credentials) + clôture documentaliste J9 (prompt prêt) | tracé J9 | moyenne |
| US-SEC | CSP Report-Only → enforce (LOW) ; JWT localStorage → cookie HttpOnly (MEDIUM) | tracés SECURITE | planifié post-J10 |
| action manuelle | **Dismissal des 3 faux positifs CodeQL** js/path-injection (US-J10-04) dans l'onglet Security (false positive) — API inaccessible au token | §10 2026-12-08 | à faire côté responsable |
| **US-J10-21** | **Dernier US de J10 — runtime RÉEL en production** (6 critères de clôture du rapport archi/QA `erreurs/j10-archi-report-qa.md` §D, tous re-vérifiés par Vibe le 2026-12-11 — voir `Guides/TODO/J10-RUNTIME-archi-qa-todo.md`) : (1) vrais handlers câblés dans `server.ts:421` + `j10WorkerMain.ts` via `createRealAgentTurnEffectHandlers` (`realAgentTurnEffectHandlers.ts:111`) ET activation de déploiement refusée **422 `RUNTIME_NOT_WIRED`** tant que non câblé (+ bandeau UI) — le garde-fou fail-closed `85e8816` reste en backstop ; (2) **contexte par nœud** : prompt + entrées amont (ArtifactRef) + tools + `agentInstanceId` + contenu web_fetch renvoyés au modèle (provider/model/ownerUserId résolus depuis run + AgentInstance, `llmCaller` = proxy BFF zero-secret, `allowedHosts` = allowlist du snapshot du run) ; (3) **résultats d'effets persistés dans la trace** et reprise sans fabrication (`synthesizeResumeEvent` `GenericWorkflowWorker.ts:746-755` à supprimer) + **intention journalisée AVANT exécution** (intent-then-execute, un effet à bord jamais exécuté 2× après crash) ; (4) **snapshot de brouillon figé à la création du run** (même constructeur `releaseSnapshotBuilder` + hash que les releases, stocké sur le run ; le run ne relit JAMAIS le graphe vivant — `workflowRuntimeStore.ts:345` ne lit plus les collections live pour l'exécution) + révision calculée serveur avec `expectedRevision` → **409** conflit ; (5) **web_fetch : DNS résolu, IP validée (jamais privée/loopback) et ÉPINGLÉE** pour la connexion in-process (ou déplacé en sandbox — documenter le choix) ; le pare-feu noyau US-J10-12 ne couvre que docker0 ; (6) **E2E avec faux fournisseur LLM HTTP** (serveur HTTP de test) : tir CRON → appel d'outil → approbation humaine → crash mid-run → reprise SANS résultat inventé (assert aucun `[j10-stub]` dans la trace). Prompt prêt : `backlog/prompts-vibe/us-j10-21.prompt.md`, branche `feat/j10-21` | rapport archi/QA 2026-12-11 + revue Vibe (constats vérifiés : worker sans fabrique `server.ts:421`/`j10WorkerMain.ts`, fabrication `synthesizeResumeEvent`, pas de garde activation, web_fetch in-process, brouillon non figé) | ✅ **livré — mergé #128 (`e5a9e2d`, 2026-12-11)** : 6/6 critères validés (revue Vibe + CI 31/31 incl. E2E Real LLM, 229/229 tests locaux) ; insight-17 évalué §10 ; synthèse du reste à faire : `Guides/TODO/J10-RUNTIME-reste-a-faire.md` |
| **US-J10-22** | **Nettoyage UX en-tête Atelier/Supervision (rapport §B) + champs optionnels C1** — retirer les commandes V1 (`RunControls`/`Annuler`/`Relancer`/`Reset-relancer` hors gate `SHOW_RUN_CONTROLS`, `WorkflowToolbar.tsx:266-330`) de la barre au profit des seuls contrôles J10 ; sélecteur de mode visible (Atelier / En direct / Historique) + couleur + bandeau par mode ; vocabulaire unique « Tester / Reprendre depuis l'échec / Rejouer à l'identique » ; en Supervision seulement Pause/kill switch/Désactiver. + contrats optionnels sans défaut zod (hash stable) : `startNodeId`, `inputs: ArtifactRef[]`, `inputSource`, `enabled` (notions enabled/armed/breakpoint à ne pas confondre ; breakpoint exclu de la release et du hash). UI de nœud (activer/épingler/point d'arrêt, URL de test webhook, choix live/pinned/injected) → **renvoyée à J11** | rapport archi/QA §B/§C, vérifié (`WorkflowToolbar.tsx` : deux jeux de commandes coexistent) | ✅ **livré — mergé #130 (`a40c497`)** |

Règles transversales retenues du sweep (à propager) : contrat = optionnel sans défaut zod (hash stable) ; lease = contrat ; standalone ≠ replica set → validate-first ; un résultat par tool call ; fail re-dispatchés par le runner ; tout `fs.*` d'artefact passe par `resolveRunArtifactPath` ; `// codeql[...]` sur sa propre ligne au-dessus de la ligne alertée ; PR dès le 1er push, jamais de push direct sur main.
| 2026-12-11 | Garde-fou fail-closed posé sur main (revue #124) : **handlers d'effets STUB interdits pour les runs `mode: production`** quand aucune `effectHandlersFactory` n'est injectée — `GenericWorkflowWorker` logue un warn au boot, et au claim d'un run production en stub : event `run:failed` (errorClass `security`) + transition `failed` + job `failed`, AUCUN effet exécuté (aucune trace persistée). Test : run production sans fabrique → failed/security ; run interactif (dev) sans fabrique → stub OK (pas de blocage en dev). Suites j10 rejouées localement (mongod 8.0 memory) : **11/11 suites, 100/100 tests** ; tsc 0. Constat associé (US-J10-21 au §12) : `server.ts` + `j10WorkerMain.ts` n'injectent PAS de fabrique réelle aujourd'hui → en prod, les runs autonomes échoueraient désormais proprement au lieu d'exécuter des effets bouchonnés silencieusement. Le câblage des vrais handlers (contexte par nœud) suivra les analyses archi/QA en cours | conforme | **RÉSOLU (garde-fou) — câblage réel en US-J10-21** |
| 2026-12-09 | Revue PR #114 (US-J10-07, head `ec58193`) — CI **26/26 PASS** ; **86/86 tests rejoués localement** (Mongo memory : releases + déploiements + j10). Vérifié : publication release depuis le graphe V2 persisté (nodes+edges, agents résolus depuis AgentInstance provider/model/localLLMProfileId), hash sha256 + validation contrat à la publication, immuabilité ; activation transactionnelle avec codes propres (200 / 409 `DEPLOYMENT_ALREADY_ACTIVE` / 422 `LOCAL_MODEL_NOT_ALLOWED` `RELEASE_INVALID` `DEPLOYMENT_NOT_ACTIVE` / 403 / 404), swap `active→active` journalisé via `buildDeploymentReleaseSwap`, kill switch **préservé** à l'activation/swap + `clearKillSwitch` avec raison tracée (422 `KILL_SWITCH_REASON_REQUIRED`, 409 `KILL_SWITCH_ALREADY_OFF`), journal d'audit append-only (`WorkflowDeploymentAudit`), budgets par release appliqués à la création du run. `insight-09` évalué — règles NOTÉES : une seule action « Activer l'automatisation » ; rollback = nouvelle activation journalisée (jamais de mutation de release) ; audit append-only pour toute action de déploiement | conforme | **VALIDÉ** — mergé #114 (`b98e1f3`). US-J10-18 (gate no-raw-fs) livré directement sur main (`a41270f`, gate PASS + self-test + job CI) |
| 2026-12-09 | Revue PR #117 (US-J10-08, head `bd74860`) — revue indépendante : CI **27/27 PASS** au head ; **81/81 tests J10 rejoués localement** (Mongo memory) ; vérifié : scheduler 100% Mongo (aucun `setInterval`/`Map` d'état de planification), tick idempotent `cron:<triggerKey>:<fireTime>` + index unique `(workflowId, idempotencyKey)` → double tick = 1 run, `missedRuns: skip` par défaut, webhooks HMAC `timingSafeEqual` sur body raw (`express.raw` monté avant `express.json`) + anti-replay ±5 min + secret via `webhookSecretRef` `vault://…` résolu côté serveur seul + triggerKey inconnu → 401 (anti-énumération), **payload effacé après traitement** (scan de toutes les collections, seule l'empreinte sha256 persiste), enqueue idempotent, `maxConcurrentRuns` (run `queued` sans job au-delà), circuit breaker N=5 → `paused_error` + audit `circuit_breaker_open`, kill switch bloque les triggers (webhook 409 `TRIGGERS_DISABLED`, CRON skippé), migration 012 + audit append-only 4 actions. `insight-10-triggers-scheduler-webhooks-j10-08.md` évalué — règles NOTÉES et faisables : (a) état de planification jamais en mémoire (100% Mongo = multi-instance sûr ; le scheduler reste embedded même en `J10_WORKER_MODE=dedicated`) ; (b) HMAC vérifié en temps constant AVANT toute réponse métier, body raw monté avant le parser JSON global ; (c) secret webhook = référence `vault://` uniquement, jamais la valeur en clair ; (d) ordre fire-then-advance avec avance conditionnelle atomique (`findOneAndUpdate({nextRunAt: fireTime})`) → crash entre les deux = ni perte ni doublon ; (e) cron pur maison 5 champs UTC (dom/dow = OU si les deux restreints), zéro dépendance ajoutée ; (f) horloge injectée dans les tests (anti-replay ±5 min) | conforme | **VALIDÉ** — mergé #117 (`701f4e8`) |
| 2026-12-09 | Revue PR #116 (US-J10-19, head `16ab12c`) — CI **28/28 PASS** au head (run `48321850378`) incl. job `j10-e2e-playwright` **6/6 scénarios E2E en 27,8 s** contre backend buildé + Mongo 8.0 + worker embedded ; spec `*.e2e.spec.ts` disjoint du glob `*.semi-e2e.spec.ts` existant (aucun test existant impacté), webServer backend buildé `reuseExistingServer: false` + readiness en 2 temps (`/api/health` au démarrage, `/api/health/ready` en `beforeAll`), utilisateur frais par test (rate limit 60 req/min/user), scan anti-chemin-absolu par marqueurs (`/home/`, `/Users/`, `/workspace/`, `/tmp/`, lettre de lecteur). `insight-10-batterie-e2e-playwright-phase3.md` évalué — règles NOTÉES et faisables : (a) **un glob de test = un contrat de CI** (testMatch disjoint ou prérequis Mongo/build assumés) ; (b) webServer backend buildé → `reuseExistingServer: false` (hériter d'un serveur local sans Mongo = échecs non reproductibles) ; (c) readiness en 2 temps (port ouvert ≠ worker J10 tournant) ; (d) le stub d'effets borne aussi la couverture E2E — ne jamais semer Mongo depuis la spec front, la couverture 422 `WEB_FETCH_NOT_ALLOWED` reste niveau route ; (e) scan anti-fuite par marqueurs plutôt que valeur d'env `J10_STORAGE_ROOT` | conforme | **VALIDÉ** — mergé #116 (`12bfc6b`) |
| 2026-12-09 | Note de process : **US-J10-16 lancée avant la stabilisation de main post-mongoose-9** (warnings runtime `new:` déprécié, corrigés sur main + gate `mongoose-no-new-option-gate` — voir INFRA-MONGOOSE-9 §10). Revue de la PR j10-16 UNIQUEMENT après : rebase de `feat/j10-16` sur ce main propre, PR ouverte dès le 1er push, CI verte au head (`gh pr checks`), ≥1 insight déposé. US-J10-15/07/08/19/16 : ordre séquentiel respecté sinon | conforme | **EN ATTENTE** — PR j10-16 pas encore ouverte au moment de la note |
| 2026-12-09 | Revue PR #118 (US-J10-16, head rebasé `40a943a`) — revue indépendante : branche rebasée sur main propre `5b4ecce` (0 conflit, 0 `new:` ajouté, gate mongoose PASS) ; **CI verte au head : 29/29 pass / 1 skipping** (runs 48431338170 CI + 48431338038 Security success, dont Backend Tests With Mongo, E2E phase 3, Mongoose No New Option Gate) ; **rejoué localement** (mongod 8.0 memory, mongoose 9.13.3) : 25/25 suites, 276 tests passés/0 échoué (contrat graphe 13/13, worker 7/7, routes cycle 3/3, + suites runtime historiques) ; tsc 0. Vérifié : contrat additif optionnel sans défaut zod (hash inchangé testé), 422 `GRAPH_CYCLE` à la publication, orchestrateur pur à I/O injectées, chaînage `ArtifactRef` relatifs + sha256, fan-out borné par `maxConcurrentRuns`, join, stratégies d'échec par nœud, `V2AgentNode` sans logique runtime, tranche verticale historique inchangée (fallback). `insight-11-semantique-execution-graphe-us-j10-16.md` évalué — règles NOTÉES et faisables : (a) en fan-out, `seq` de trace + appends d'events partagés/sérialisés par run (chaîne de promesses par runId) sinon collision d'index unique `(runId, seq)` ; (b) retry = machine neuve, checkpoint terminal non restauré ; (c) réponse finale d'un nœud = dernier message `assistant` du transcript (alimente `data.answer` et les prédicats d'arêtes) ; (d) nœuds trigger/event jamais exécutés, ancrent le parcours topo ; (e) un nœud en échec isole SON run, jamais la boucle worker ; (f) ne pas graver de message d'erreur interne long (ObjectId → seuil d'entropie du scan sensitive-data) dans un event | conforme | **VALIDÉ** — mergé #118 (`a80f61c`). Suite : prompt `us-j10-17.prompt.md` prêt (résilience/concurrence worker, §11) |
| 2026-12-10 | Revue US-J10-17 (branche `feat/j10-17`) — **rejoué localement** (mongod 8.0 standalone, mongoose 9.13.3) : suite backend complète 1543 tests passés/0 échoué (6 suites skippées by design), dont `j10-17-resilience.test.ts` **10/10** (tailer ordre croissant/dédup runId+seq/mapping contrat/no-émission sans wsManager/start-stop propre ; isolation fan-out fail-fast + continue avec aucun `seq` dupliqué et worker vivant au run suivant ; admission bornée cap=2 ; single-epoch double worker lease atomique ; métriques) ; tsc 0. Vérifié : tailer poll par `_id` croissant compatible standalone (PAS de change stream), curseur initialisé au dernier event au start (miroir, historique en HTTP), relais dans le process API **les deux modes** (câblé dans `server.ts`, arrêté proprement avant fermeture du wsManager), n'émet rien si `wsManager` absent ; mapping whitelisté (`seq`/`nodeId` ajoutés additif à `RUNTIME_EVENT_ALLOWED_PAYLOAD_KEYS`, sans défaut zod) + re-validation `buildRuntimeEvent`/scan sensitive-data, aucun chemin absolu (test marqueurs), `workspaceId` = `workflowId` (room socket keyed par `Workflow._id`) ; isolation double barrière (worker `executeNode` + chaque item du batch orchestrateur) ; epoch documenté runbook-j10-03 §7 (transfert explicite embedded→dedicated, un seul process worker par queue) ; métriques en mémoire + `GET /api/j10/admin/metrics` (401/403/200 admin) ; `npm audit` inchangé. `insight-12-resilience-concurrence-worker-us-j10-17.md` déposé — règles NOTÉES et faisables : (a) tailer par `_id` suffit en standalone, dédup front sur `runId`+`seq` (pas l'id aléatoire de l'enveloppe) ; (b) isoler CHAQUE item d'un `Promise.all` de nœuds, pas seulement l'appel d'exécution ; (c) Mongoose perd un `{}` vide dans un `Mixed` → payload d'event toujours non vide ; (d) room socket d'un run = `workflowId`, aucune jointure nécessaire ; (e) métriques en mémoire = par process (à agréger côté supervision pour US-J10-11) | conforme | **VALIDÉ** — PR #119 (`feat/j10-17`, head `e70b77a`) ouverte dès le 1er push (ready for review) ; **CI verte constatée au head** (`gh pr checks 119` + API actions : run CI 48438776402 **15/15 success**, run Security 48438776483 **12 success + 1 skipping** nightly by design, 0 fail — dont Backend Tests With Mongo, Hygiene Gate + contract:check, J10 No Raw FS, Mongoose No New Option, Terminology, AgentTurn Isolation, J10 E2E Playwright, audit) ; correctif de branche `e70b77a` : resync du miroir front généré `types/runtimeEvent.generated.ts` (clés additives `seq`/`nodeId`) après échec Hygiene Gate contract:check au 1er head |
| 2026-12-10 | Revue Vibe PR #119 (head `715f1271`, branche basée sur main `d41469d`) — rebasée sans conflit, 0 `new:` (gate `mongoose-no-new-option` PASS), CI verte au head (**29 pass / 1 skipping** nightly, runs 48440462065/48440462006 success). Rejoué localement (mongod 8.0 memory, mongoose 9.13.3) : **37/37 suites, 434 tests passés/0 échoué** (j10 complet dont `j10-17-resilience` 10/10, domaine, admin metrics, + suites runtime historiques), tsc 0. `insight-12` déjà évalué dans la ligne ci-dessus — règles retenues : tailer par `_id` croissant suffit en standalone (dé-dup front sur `runId`+`seq`) ; isoler CHAQUE item d'un `Promise.all` de nœuds ; payload d'event toujours non vide (Mongoose perd les `{}` vides des Mixed) ; room socket = `workflowId` ; métriques mémoire = par process. Par ailleurs **erreur CI main repérée et corrigée** : workflow Runtime `runtime-scan` en échec (run 48463818329) — CVE-2026-136270 HIGH libc-bin (fixed 2.39-0ubuntu8.13) dans les images python car base ubuntu épinglée par digest + seulement des libs installées → correctif `d262c36` : `apt-get upgrade -y` après chaque `apt-get update` dans les 3 Dockerfiles runtime (gate Trivy reste strict, aucun allowlist) | conforme | **VALIDÉ — mergé #119 (`cee54a5`)**. Suite : prompts `us-j10-09/10` (UX Atelier/Supervision, lead `@18-canvas-supervision-ui`) à écrire |
| 2026-12-10 | Revue PR #120 (US-J10-09, branche `vibe/feat-j10-09-25b9f8` — NB : pas d'ancienne branche `feat/j10-09`, la PR est sur la branche vibe de l'agent, basée sur main `9525888`) — **validation point par point** : (1) aiguillage Atelier/Supervision en fonction pure `resolveCanvasViewMode` + store `useCanvasViewStore` (#16/#17/#18, tests hook dédiés) ; (2) `V2AgentNode` **inchangé** (diff vide vérifié) — wrapper `RuntimeWorkflowNodeRenderer` + `RuntimeNodeOverlay` séparé, 0 ligne runtime (#15/#27) ; (3) Supervision read-only par double barrière : props React Flow (`nodesDraggable/nodesConnectable=false`, `deleteKeyCode=null`) + handlers de mutation gelés + bannière (#19/#20) ; (4) client j10 unique `j10RuntimeService.ts` (apiClient JWT, `isBackendDown()`=0 requête, invité=0 requête, 401/403/404/409 mappés sans throw) ; (5) temps réel `runtime:event` + store overlay keyed `runId`+`nodeId` avec dé-dup `seq` strictement croissant + `hydrateRun` idempotent à la reconnexion via `GET /api/j10/runs/:runId` (#8) ; (6) badge « Automatisation active » vs « Sélectionné » (#22, kill switch/`paused_error` visibles) ; (7) historique = release portée par le run (#26 : backend renvoie `workflowId`+`releaseId`, `useRunReleaseSnapshot` + badge) ; (8) endpoint manquant ajouté : `GET /api/j10/workflows/:id/runs` (pagination cursor `(createdAt, runId)` stable, `lastEvent` whitelisté, 403/401/rate limit, tests 236 lignes). Revue Vibe locale : front 5/5 suites 23/23 tests + tsc front 0 ; backend (mongod 8.0 memory) 17/17 tests routes j10 + tsc back 0 ; 0 `new:` (gate PASS). `insight-13` évalué — règles NOTÉES : wrapper plutôt que modification de V2AgentNode ; dé-dup overlay par `seq` strictement croissant (idempotent à la reconnexion) ; pagination liste sur `(createdAt, _id)` et non `runId` seul (stabilité) ; `lastEvent` whitelisté côté serveur, jamais de payload brut d'event exposé ; historique = release du run via `releaseId`. **Rien d'oublié vs la mission**, conception conforme (pas de raccourci). | conforme | **VALIDÉ — mergé #120 (`4d7bed8`)**. Dépendabot même jour : #121 plugin-react 6.3.1 et #123 monaco 0.58 mergés (CI verte, lock dual-npm OK) ; #122 aws-sdk presigner 3.1186 bloqué par `lockfile-dual-npm-ci` (lock écrit par npm 11) → lock régénéré sous npm 10 sur la branche, 4 dry-runs OK, audit 0 high/critical. Règle : tout bump dependabot = CI verte au head + lock dual-npm + audit ; major = revue dédiée |
| 2026-12-11 | Revue PR #124 (US-J10-10, branche `feat/j10-10` basée sur main `b379f06`) — revue minutieuse point par point : (1) endpoint `POST /api/j10/runs/:runId/human-input` conforme — body = `AgentHumanInputSchema` du domaine (additif, miroir agentTurn byte-identique, gate isolation PASS), codes 422/401/403/404/409 `RUN_NOT_WAITING_HUMAN`/rate limit, **idempotence par `toolCallId` AVANT le check de statut** (200 `replayed:true`), event `run:human_input` persisté à payload whitelisté (decision+toolCallId, **jamais le texte libre `input`** — il ne transite que dans le job serveur), comparaison toolCallId en JS hors objet de requête (CodeQL js/sql-injection résolu proprement par l'agent `736b70b`, pas de dismissal) ; (2) re-dispatch propre : job de reprise à clés uniques (`followup:` + suffixe, jamais le `jobId` initial acquitté), worker re-valide `payload.humanInput` par le schéma et injecte l'event `human_input` à la reprise (tranche verticale ET nœud de graphe) ; tailer relaie `run:human_input`→`run:progressed` ; (3) front : badges néon par état + panneau Décider approve/reject (409/422 affichés) dans `RuntimeNodeOverlay`, **V2AgentNode inchangé** (diff vide vérifié), sanitize DOMPurify sur tout payload affiché (gate sanitized-render PASS), fallback REST poll gated `isBackendDown()`. Revue Vibe locale : back **13/13 suites, 117/117 tests** (mongod 8.0 memory : human-input 13 tests 200/409/422/403/401/404/idempotence/persistance whitelistée), front **5/5 suites, 29/29 tests**, tsc front+back 0, 0 `new:` (gate PASS). `insight-14` évalué — règles NOTÉES et faisables : (a) dédup toolCallId AVANT le check de statut (sinon un retry post-succès prend 409 au lieu du résultat rejoué) ; (b) ne JAMAIS ré-enqueuer avec le même `jobId` (index unique → doublon silencieux, worker ne reprendrait jamais) ; (c) texte libre `input` jamais dans un event persisté/relayé ; (d) comparaison de valeurs user en JS, hors objet de requête Mongo (barrière CodeQL). Point acté pour la suite : `createRun` existe dans le client j10 mais **aucun bouton Atelier ne l'appelle** (Play/Pause/Stop masqués depuis QA wave 6) → branché en tête de mission de **US-J10-11** (prompt prêt `us-j10-11.prompt.md`, ordre 10-avant-11 validé) | conforme | **VALIDÉ — mergé #124 (`eff0a1d`)** |
| 2026-12-11 | Revue de main au head `85e8816` (garde-fou fail-closed stub-prod) — **CI 15/15 success** (run `48729560542`) + **Security 13 success / 2 skipping** (run `48729560516`, CodeQL PASS) | conforme | **VERT** — rien à merger (dernier merge = #124 `eff0a1d` + garde-fou `85e8816`). Relevé QA 2026-12-11 trié : (1) « modèles LLM invisibles sans erreur » = déploiement trop rapide sans `npm ci` → backend down → repli silencieux volontaire #103 (doc `J9-LLM/erreurs/2026-12-11-qa-releve-main-modeles-modale-instance.md` + `2026-12-08-catalogue-modeles-vide-si-backend-down.md`) ; QA a confirmé la disparition après `npm ci` ; (2) boutons « accepter/corriger » no-op + (3) miroir capacités onglet Fonctions = **déjà corrigés** `fc55b4f` (US-J9-26/27, log J9 §10 2026-12-08, vérifié dans le code : `AgentConfigurationModal.tsx` scroll/focus + `LLMNativeFunctionsPanel.tsx` union descripteur) — QA à rejouer. Note environnementale : sandbox agent Node v22.23.5 → `ci:node25:runtime` KO localement y compris sur main non modifié → **rien à corriger dans le repo**, pin `v24.22.1` conservé, CI fait autorité (documenté dans `prompts-vibe/README.md`). Suite préparée : `us-j10-11.prompt.md` ⏭️ prêt (`feat/j10-11`, partie A Atelier « Lancer »→createRun + partie B worker dédié prod/métriques/alertes/charge) + **`us-j10-12.prompt.md` rédigé** (egress L3/L4, `feat/j10-12` après 11, bloquant runs autonomes prod avec US-J10-21). US-J10-03 : état ✅ + Handoff + QA HTTP (201/200 idempotent, GET 200 seq sans trou, activation 200/422/409) déjà en place (lignes US-J10-03). Insights J10 récoltés : 19 fichiers dans `insight/`, tous évalués §10 (00–14 + audit externe + triage + correctif 13) |
| 2026-12-11 | Revue PR #125 (US-J10-11, head `071e63f`, branche `vibe/j10-11-3cd94f` basée sur main `7f58f36`, PR ready dès le 1er push, mergeState CLEAN, 19 fichiers +1861/−13) — **CI + Security success au head** (runs `head_sha=071e63f` : 29 checks pass, 1 nightly skipping ; inclut `backend-tests-mongo` 3m58s, CodeQL PASS). Revue point par point : (1) partie A Atelier — `J10AtelierRunControls` branché dans `WorkflowToolbar`, boutons Lancer/Annuler/Rejouer rendus UNIQUEMENT hors Supervision (`{!readOnly && …}` via `isCanvasReadOnly(viewMode)`), historique reste dispo en lecture seule en Supervision (piège insight évité) ; clé d'idempotence `launchKeyRef` conservée tant que le lancement n'a pas abouti → retry = même clé → 200 même runId ; `listRunArtifacts` ajouté au client (chemins relatifs uniquement) ; sanitize DOMPurify sur tout texte affiché ; **V2AgentNode inchangé** (diff vide) ; (2) partie B — snapshot métriques 1 doc/workerId upsert + TTL 15 min (`j10_worker_metrics_snapshots`, index unique `workerId`), `GET /api/j10/admin/metrics` agrège process API + `workers[]` + `queue` (dont `oldestPendingAgeMs` lu dans Mongo) + `alerts.thresholds`, 401/403/500 propres ; alertes `j10Alerts.service.ts` = évaluation PURE `evaluateJ10Alerts` (seuils surjectables) + collecte séparée, log `alert:*` (pas d'audit sans deploymentId), anti-bruit échantillon ≥5 runs/5 min ; `j10WorkerMain.ts` : snapshot 10 s + alertes 30 s + SIGTERM gracieux (clearInterval + stop + exit 0) ; smoke CI grepe `snapshot persisté` — vérifié que la chaîne existe bien dans `snapshotWorkerMetrics` ; job `j10-worker-dedicated` (runtime.yml, mongo:8.0, tests 4 fichiers + smoke `worker:j10`) — **ne tourne que sur push main** (path-filtered), surveillé au head `b2365fa` ; deploy.yml commenté (topologie process dédié + healthcheck = fraîcheur snapshot < 15 min) ; runbook §7.1. Revue Vibe locale : tsc front+back **0** ; front **10/10** (`J10AtelierRunControls.test.tsx`) ; backend **25/25 suites, 217/217 tests** rejoués avec mongod 8.0 mémoire (les 4 suites j10-11 = 14 tests — alerte seuils, métriques multi-process, charge N=20/cap=2/0 seq dupliqué/20 terminaux, route admin 401/403/200 — **rejouées localement car non rejouables dans le sandbox agent sans mongod** ; CI `backend-tests-mongo` les avait déjà passées) ; gate `mongoose-no-new-option` PASS ; prettier PASS sur les 19 fichiers ; 0 `new:` dans le diff. `insight-15` évalué — règles NOTÉES et faisables : (a) snapshot = 1 doc Mongo par workerId + TTL (pas de snapshot fantôme d'un worker mort) ; (b) latence queue = `oldestPendingAgeMs` lu dans Mongo, jamais un compteur mémoire ; (c) alertes = fonction pure + collecte séparée, anti-bruit min 5 runs ; (d) alertes globales → log `alert:*`, audit append-only réservé aux alertes de déploiement ; (e) test de charge déterministe par PORTE sur `callLlm` (pas de `sleep` racy), invariants ≤ cap running, 0 seq dupliqué, N terminaux ; (f) transfert d'epoch embedded→dedicated = règle d'exploitation (runbook §7.1 + smoke CI), pas un garde-fou code ; (g) front : clé d'idempotence réutilisée tant que non abouti. Rien d'oublié vs la mission (parties A+B couvertes, QA manuels HTTP déclarés) | conforme | **VALIDÉ — mergé #125 (`b2365fa`)**. Prochaine US : **us-j10-12** (egress L3/L4, prompt prêt `us-j10-12.prompt.md`, branche `feat/j10-12`, lead `@02-securite` + `@04-cicd-installation`) |
| 2026-12-11 | Incident CI post-merge #125 : job `j10-worker-dedicated` (runtime.yml, run `48758924260` au head `b2365fac`) FAIL sur le smoke worker — exit **143** : `$!` = wrapper npx, SIGTERM non forwardé au process node (tsx spawne un enfant) → handler « arrêt demandé » jamais exécuté. Suites du job OK (14/14). Correctif sur main : `pkill -TERM -f 'j10WorkerMain\.ts'` + attente gracieuse ≤20 s + `wait || true` + assertions sur les logs (`arrêt demandé`, `snapshot persisté`) — doc `erreurs/2026-12-11-job-ci-j10-worker-dedicated-smoke-sigterm-143.md`. Runtime re-déclenché par le push (path `.github/workflows/runtime.yml`) | conforme | **CORRIGÉ** — à re-vérifier au prochain run Runtime sur main |
| 2026-12-11 | Revue PR #126 (US-J10-12, head `7dccf21`, branche `feat/j10-12` basée sur main `5554eed`, PR ready dès le 1er push, CLEAN, 12 fichiers +1601/−1) — **CI 30/30 pass + 1 nightly skipping au head** (incl. job `j10-egress-sandbox-it`, CodeQL PASS). Revue point par point : (1) **Option A retenue et justifiée** vs proxy (barrière noyau absolue vs contournement syscall, IPs figées anti-rebinding, drop par défaut ferme le trou bridge) — périmètre `DOCKER-USER` scopé `-i docker0` (le réseau compose Mongo `a-ir-dd2-network` intact) ; (2) module PUR `gatewayEgressFirewall.ts` (I/O injectée, pas de docker/fs) + host `gatewayEgressFirewallHost.ts` (ipset CLI + state dir `/var/lib/airdd2/gateway-egress/<conteneur>.json`, refcount entre runs, idempotent) ; (3) câblage `DockerGatewayServer` : provision **avant** exécution, **rétrogradation fail-closed en `--network=none`** si allowlist vide/illisible/firewall absent (log explicite `gateway egress L3 fail-closed`), release au kill/fin, sweep orphelins au boot, `dockerGatewayMain` installe le host ; (4) règles : drops plages privées v4/v6 (RFC1918, loopback, link-local, CGNAT, 169.254/16, multicast, ULA) → DNS épinglés 1.1.1.1/8.8.8.8 UDP+TCP 53 → TCP 80/443 vers `--match-set airdd2-egress-allowed dst` → LOG limité 10/min → **DROP**, **aucun ACCEPT** dans la chaîne ; plafond 64 IPs/run anti-DoS DNS ; (5) script hôte `gateway-egress-setup.sh` : install idempotent (`ipset create -exist`), modes `install/--check/--remove/--self-test`, `require_root` pour check/remove, jamais au boot conteneur ; (6) garde CI `guard-gateway-egress.mjs` : parité constantes shell↔TS, présence câblage/job/runbook/insight, self-test exit 1 — rejoué localement PASS/self-test OK, script `bash -n` + `--self-test` OK ; (7) runbook `runbook-j10-12-egress.md` : install staging → `--check` → restart gateway (sweep) → QA §7 → prod, rollback `--remove` idempotent (après rollback `restricted` → `none` fail-closed). Revue Vibe locale : **26/26 tests** unitaires rejoués (`gateway-egress-firewall` + `docker-gateway-egress`), tsc back 0, prettier PASS, 0 `new:`, V2AgentNode inchangé. `insight-16` évalué — règles NOTÉES et faisables : (a) fail-closed en chaîne : allowlist vide/illisible → downgrade `none`, jamais d'egress ; (b) IPs résolues et figées à la création du conteneur (anti-rebinding), privées filtrées, plafond 64 ; (c) ipset **partagé entre runs actifs** refcounté — risque résiduel accepté (allowlists = moteurs de recherche publics uniquement, jamais internes) ; isolation stricte par run = chaînes par IP source (protocole create/start) → piste US-J10-21+ ; (d) rollback = `--remove` idempotent et sûr (fail-closed sans barrière) ; (e) LOG kernel limité anti-flood. Reste côté opérateur (hors code, runbook §3/§4/§7) : install + `--check` sur l'hôte gateway **staging**, restart gateway, QA L3 §7, puis prod. Rien d'oublié vs la mission | conforme | **VALIDÉ — mergé #126 (`3243691`)**. Suite : US-J10-21 (vrais handlers prod + contexte par nœud — attend les analyses archi/QA en cours), puis J11-MEDIAS |
| 2026-12-11 | Revue PR #127 (hygiène deps avant US-J10-21, branche `vibe/deps-pre-j10-21-f45792`, head `5be21ff`) — constat opérateur local : `npm ci` warnings dépréciation + `npm audit` 17 moderate (root+backend). Cause racine : chaîne jest — `babel-plugin-istanbul@8` → `test-exclude@^7` → `glob@10.5.0` déprécié + 3 GHSA glob RÉELLES (range <=14.0.5 : GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g, GHSA-3g3m-2fjr-6pw4) + GHSA picomatch retirée (déjà dans WITHDRAWN_ADVISORIES). **Fix sans major par overrides** (racine+backend) : `test-exclude: ^8.0.0` (glob ^13/minimatch ^10), `glob: 14.0.9` (seuls consommateurs = @jest/reporters, jest-config, jest-runtime, test-exclude, tous ^13.0.6 ; glob 14 dual CJS/ESM, engines OK Node 24), `picomatch@^4.0.3 → 4.0.7`. Résultat : **`npm audit` = 0 vuln root ET backend**. Locks régénérés sous **npm 10** (lockfileVersion 3) ; gate lockfile-dual `npm ci --dry-run` ×4 (npm 10/11 × root/backend) PASS ; audit-gate root+backend PASS ; hygiene stable ; prettier OK ; **CI 30/30 pass + 1 skipping au head `5be21ff`**. Local : front 10/10 + run `--coverage` (exerce babel-plugin-istanbul→test-exclude 8→glob 14), backend **25/25 suites / 217/217 tests** (mongod 8.0 mémoire), tsc front+back 0. **Warnings dépréciés restants = majors à revue dédiée** (pas in-range) : `eslint@9.39.5` déprécié → eslint 10 (migration config flat), `node-domexception@1` / `whatwg-encoding@3.1.1` dépréciés par l'éditeur via jsdom 26 (fixé par jest-environment-jsdom 30 → jsdom ^26) — aucun fix in-range, purement informatifs. Warnings `install-scripts` (npm 11 bloque les scripts d'install par défaut : @parcel/watcher, bcrypt, esbuild, protobufjs, unrs-resolver, @google/genai) = fail-closed volontaire, binaires fournis par optionalDependencies platform, CI verte avec scripts bloqués → on laisse bloqué (doc opérateur `erreurs/2026-22-11-ciwarnings.md`) | conforme | **VALIDÉ — mergé #127 (`a728b19`)**. US-J10-21 peut être lancée |
| 2026-12-11 | **US-J10-21 livré (branche `feat/j10-21`)** — 6 critères : C1 fabrique réelle async câblée (`effectHandlersWiring.ts`, `J10_EFFECT_HANDLERS=wired`) + 422 `RUNTIME_NOT_WIRED` activate/swap + `trigger_blocked` audité + `runtimeWired` exposé + bandeau `automation-badge-not-wired` ; C2 contexte par nœud (systemPrompt + entrées amont + tools + agentInstanceId + contenu web_fetch renvoyé au modèle) ; C3 `synthesizeResumeEvent` supprimé, intention `intended` avant exécution puis `done` + `effectResults`, reprise par relecture (replay source inclus), 0 fabrication ; C4 `draftSnapshot`/`draftSnapshotHash` figés à la création du run + `expectedRevision` → 409 `REVISION_CONFLICT` ; C5 `resolvePinnedAddress` + `node:https` lookup épinglé anti-rebinding, redirects re-pinnés ; C6 spec `*.e2e.spec.ts` (4 scénarios faux LLM HTTP) + job CI `j10-e2e-real-llm`. Tests : j10 services 122/122, routes j10+V2 103/103, spec US-J10-21 10/10, E2E 4/4 (mongod mémoire local), tsc back 0. `insight-17` déposé. Revue adverse : tests négatifs (422/409/bloqué/fail-closed) + relecture contrats touchés | conforme | **EN REVUE (PR feat/j10-21)** |

| 2026-12-11 | Triage du **rapport archi/QA** `erreurs/j10-archi-report-qa.md` (poussé sur main `c4b3c04`, relecture main `777a8cb`) — chaque point re-vérifié indépendamment par Vibe (grep/lecture) et consigné dans **`Guides/TODO/J10-RUNTIME-archi-qa-todo.md`** (A1–A7, B1–B3, C1–C4, contrainte env D) : A1 aucune garde d'activation déploiement (routes/scheduler sans check runtime câblé ; worker sans fabrique `server.ts:421` + `j10WorkerMain.ts`) ✅ ; A2 fabrication reprise `synthesizeResumeEvent` `GenericWorkflowWorker.ts:746-755` (`[j10-stub] replayed final answer`, `{stub:true}`) ✅ ; A3 trace écrite après effet (~735-745) ✅ ; A4 web_fetch in-process, allowlist hostname sans épinglage IP, hors périmètre docker0 de US-J10-12 ✅ ; A5 brouillon non figé, relecture graphe vivant `workflowRuntimeStore.ts:341-381`, pas de 409 révision ✅ ; A6 `createRealAgentTurnEffectHandlers` existe (`realAgentTurnEffectHandlers.ts:111`, options runId/ownerUserId/provider/model/llmCaller/allowedHosts) mais non câblé en prod ✅ ; A7 E2E sur stubs ✅ ; B1 deux jeux de commandes `WorkflowToolbar.tsx` (`SHOW_RUN_CONTROLS=false` ne masque que `RunControls` ligne 266 ; `canCancel`/`canRelaunch`/`canResetAndRelaunch` lignes 296/313/323 toujours rendus à côté de `J10AtelierRunControls`) ✅ ; B2 pas d'indicateur de mode ✅. Décisions : §12 US-J10-21 = 6 critères de clôture §D (handlers réels + 422 activation + contexte par nœud + résultats persistés sans fabrication + intent-before-execute + snapshot brouillon figé + expectedRevision 409 + web_fetch IP épinglée + E2E faux LLM) ; **US-J10-22** créée (UX en-tête B + champs optionnels C1) ; UI nœud C2 → J11. Contrainte env actée : pas de prod/release → validation = CI (Node 24.22.1, mongo 8.0) + sandbox Vibe (memory Mongo) + poste local opérateur (QA L3 pare-feu en root, runbook §7). Prompt **`us-j10-21.prompt.md` rédigé** (branche `feat/j10-21`). Validations head `c4b3c04` : CI ✅ + Security ✅ (runs au head), local tsc front+back 0, gates PASS | conforme | **TODO documenté — prêt à lancer us-j10-21** |
| 2026-12-11 | Revue PR #128 (US-J10-21, head `601cbfa`, branche `feat/j10-21` basée sur main `256fee7`, PR ready dès le 1er push, CLEAN, 2 commits, 38 fichiers +1858/−202) — **CI 31/31 pass + 1 skipping au head** (run `48808218785`), dont le nouveau job **« J10 E2E Real LLM (faux provider HTTP, Mongo 8.0) » PASS 45 s** ; Security success (`48808218744`). Revue point par point des 6 critères §D du rapport archi/QA (tous vérifiés dans le diff) : **C1** wiring réel `server.ts:439` + `j10WorkerMain.ts:56` via `createRealEffectHandlersFactory` (flag module `J10_EFFECT_HANDLERS=wired`, fabrique async acceptée par le contrat worker) + **422 `RUNTIME_NOT_WIRED`** activate (ligne 363) et swap (456) + scheduler `trigger_blocked` audité + `GET .../deployments` expose `runtimeWired` → bandeau `automation-badge-not-wired` ; garde-fou fail-closed `85e8816` **conservé** en backstop ; **C2** `buildNodeInitialTranscript` : systemPrompt nœud + entrées amont lues via RunWorkspace (bornées 8000 cars, jamais de chemin absolu) + tools + `agentInstanceId` (résolu hors graphe figé, porté dans la requête BFF) + contenu web_fetch renvoyé au modèle dans `tool_result.output.content` ; **C3** `synthesizeResumeEvent` SUPPRIMÉ (grep `j10-stub` vide), trace 2 temps sur la même entrée (`effectStatus: 'intended'` à l'append → `finalizeTraceEntry` 'done' + `effectResults`), `resumeFromPersistedTrace` re-délivre les résultats persistés, entrée 'intended' ré-exécutée à la reprise (fenêtre résiduelle fermée par dédup externe), replay re-délivre les résultats du run source (`replayResults`) — 0 fabrication ; fix driveTurnLoop (reprise waiting_human) documenté ; **C4** `run.draftSnapshot` + `draftSnapshotHash` (optionnels sans défaut zod, hash stable) figés à `POST .../runs` via le même `buildReleaseSnapshotFromGraph` + `computeReleaseContentHash` que les releases, worker exécute UNIQUEMENT depuis le snapshot, replay recopie celui du run source ; révision serveur `computeDraftGraphRevision`, `PUT /:id/draft` avec `expectedRevision` faux → **409 `REVISION_CONFLICT`** (`workflow.controller.ts:1073-1079`) ; **C5** `resolvePinnedAddress` (dns.lookup all + `isBlockedIpAddress` fail-closed v4/v6 incl. IPv4-mappées) + `pinnedLookup` custom `node:https` (connexion vers l'IP épinglée, SNI/Host d'origine conservés, anti-rebinding), chaque redirect re-vérifiée et re-épinglée, ports injectables pour tests sans réseau ; **C6** spec `j10-21-real-llm.e2e.spec.ts` (glob `*.e2e.spec.ts` disjoint, config `jest.j10e2e.config.js`, job CI `j10-e2e-real-llm` mongo:8.0) : CRON→outil→completed avec vrai contenu, webhook, human-input 200→reprise, crash intention/exécution→reprise avec 1 seule exécution et 0 `[j10-stub]` (assert). Revue Vibe locale : tsc front+back **0** ; backend **26/26 suites, 229/229 tests** (mongod 8.0 mémoire, dont `j10-21-runtime-reel` + worker + webFetchGuard + scheduler = 38 tests sur 4 suites) ; front 10/10 ; **12 guards PASS** ; audit-gate **0 vuln** root+backend ; hygiene stable ; prettier PASS ; 0 `new:` ; `V2AgentNode` inchangé. `insight-17` évalué — règles NOTÉES et faisables : flag de câblage = état de module (pas d'env relue par requête), source unique routes+scheduler ; fabrique async (`Promise` acceptée) ; stubs de test doivent `record` comme les vrais handlers (sinon la machine bloque) ; reprise waiting_human : traiter `pending` même en attente + sortie propre au lieu de throw ; `toolCallId` humain = ObjectId 24-hex/UUID (contrat zod) ; `allowedHosts` propagé au job de reprise ; Mongo ne garde pas les `null` d'un Mixed (filtre robuste) ; seeds en `beforeEach` (afterEach global vide tout) ; messages d'erreur concis (scan entropie = faux positifs). **Synthèse du reste à faire rédigée : `Guides/TODO/J10-RUNTIME-reste-a-faire.md`** (ordre : US-J10-22 → ops staging/egress + Security → J11-MEDIAS UI nœud → durcissements différés : isolation egress par run, majors eslint/jest, US-SEC post-J9, clôture J9) | conforme | **VALIDÉ — mergé #128 (`e5a9e2d`)**. J10 code = terminé (US-J10-22 restant pour l'UX) ; suite : us-j10-22 puis J11-MEDIAS |
| 2026-12-11 | Fix QA `erreurs/j10-run-wf-errors.md` (ancien workflow, compte connecté) — PR #129 mergée (`c746646`, head `ad39eea`, CI 31/31 pass) — 2 causes racines vérifiées et corrigées : (1) **400 INVALID_PARAMS** sur `GET /api/j10/workflows/default-workflow/deployments` au chargement : `useCanvasViewResolution` appelait `getDeployment` avec la sentinelle `default-workflow` → fix front `isValidJ10WorkflowId` + `workflowIdGate` (zéro requête sur sentinelle) sur getDeployment/createRun/listWorkflowRuns/listReleases + hook saute ; (2) **422 INVALID_RUN_MODE** sur `POST .../runs` au clic « Lancer » : vieux workflows pré-US-J10-15 sans `draftRevision` persisté → fix back : révision **dérivée côté serveur** (`computeDraftGraphRevision`, hash sha256 stable) → 201 + boucle → 422 `GRAPH_CYCLE` (parité publication). Tests : front 21/21 (nouveau `j10RuntimeService.workflowIdGuard.test.ts` + hook sentinelle + J10AtelierRunControls), back 38/38 (3 suites routes dont 201 révision dérivée 64 hex persistée), tsc 0, guards PASS, hygiene stable, prettier OK. Doc `erreurs/2026-12-11-qa-j10-run-wf-errors-400-422.md`. Leçons notées : filtrer les sentinelles côté front avant toute requête (0 requête = 0 erreur console) ; ne jamais exiger du client une métadonnée dérivable serveur (données historiques pré-migration). Remarque QA « bouton Relancer » → c'est la commande V1 `canRelaunch` encore rendue dans `WorkflowToolbar` (doublon avec « Rejouer » J10) : **« Lancer » suffit** → US-J10-22. Prompt **`us-j10-22.prompt.md` rédigé** (branche `feat/j10-22`) : retrait commandes V1 de la barre + sélecteur de mode visible (Atelier/En direct/Historique, couleur+bandeau) + vocabulaire unique (Tester/Reprendre depuis l'échec/Rejouer à l'identique) + champs contrat optionnels C1 (`startNodeId`, `inputs: ArtifactRef[]`, `inputSource`, `enabled` — additif sans défaut zod, hash stable ; breakpoint réservé Atelier exclu du hash ; UI nœud renvoyée J11) | conforme | **VALIDÉ — mergé #129 (`c746646`)**. Lancer **us-j10-22** |
| 2026-12-11 | **Revue FINALE US-J10-22 — PR #130** (head `6fa38fd`, branche `vibe/j10-22-d0e968` basée sur main `a9fd305`, PR ready dès le 1er push, CLEAN, 2 commits, 18 fichiers +897/−780) — **CI 31/31 pass + 1 skipping au head**. Revue point par point : **B1** commandes V1 retirées du rendu de `WorkflowToolbar` (RunControls, Annuler/Relancer/Reset-relancer V1 + code mort `useRunCommandModals`/`WorkflowRunService`/`resolveRuntimeActionPolicy`/`handleExecute` nettoyés ; routes V1 conservées pour autres usages) → un seul jeu J10, anciennes suites V1 remplacées par `WorkflowToolbar.j10-22.test.tsx` ; **B2** `CanvasModeSelector` : Atelier (bleu) / En direct (vert, release active) / Historique (gris), couleurs+bandeau+testids, commutation sûre (#19), Supervision read-only conservée ; **B3** vocabulaire unique i18n 6 locales (« Tester », « Reprendre depuis l'échec », « Rejouer à l'identique » — même snapshot figé #128), testids inchangés (pas de console.warn i18n) ; **C1** contrat additif optionnel sans défaut zod (`enabled` nœud, `startNodeId` + superRefine nœud existant, `inputs: ArtifactRef[]`, `inputSource`) — **hash stable testé explicitement** ; orchestrateur : `truncateGraphToStartNode` (sous-graphe 1 nœud), `enabled:false` → passe-plat `skipped`, `START_NODE_NOT_FOUND` → run failed `protocol` sans throw. Revue Vibe locale : tsc front+back **0** ; front **24/24** (3 suites : toolbar j10-22 + contrôles Atelier + hook view) ; back **36/36** (contrat release + j10-22-startnode-enabled + graph-execution, mongod 8.0 mémoire) ; 6 guards PASS ; hygiene stable ; 0 `new:` ; `V2AgentNode` inchangé. `insight-18` évalué — règles NOTÉES : SHOW_RUN_CONTROLS ne masquait que RunControls (piège B1) ; `ArtifactRefSchema` remonté avant `ReleaseSnapshotSchema` (TDZ) ; testids stables pour ne pas casser les tests existants ; enabled≠armed≠breakpoint. **Ma proposition d'évolution déposée : `insight/insight-vibe-01-proposition-armed-triggers.md`** — modéliser `armed` par trigger au niveau du déploiement (rapport §C1, laissé de côté par #130) : contrat additif + arm/disarm audité + scheduler check + toggle Supervision, à mettre en tête de J11 avec l'URL de test webhook et l'isolation egress par run (insight-16) | conforme | **VALIDÉ — mergé #130 (`a40c497`)**. J10 = livré (00→22 + 13/14/15/16/17/19 + garde-fous) ; main prête |
| 2026-12-11 | Fix course cancel/worker — PR #131 (branche `vibe/fix-j10-cancel-race-f45792`, head `23eb740`, PR ready dès le 1er push) — **CI 31/31 pass + 1 skipping au head** (run `48840025962`, dont **J10 E2E Playwright Phase 3 PASS** — le scénario « run annulé jamais repris » qui avait flinké à `1f09531` avec un 500 passe) ; Security success (`48840025964`). Incident : au head `1f09531`, `POST /api/j10/runs/:runId/cancel` renvoyait **500 RUN_CANCEL_FAILED** (E2E phase 3, Expected 200 / Received 500) alors que le run était bien annulé. Cause racine vérifiée : le handler appendait `run:cancelled` au `seq: run.seq` **avant** `transitionRun` ; un event worker concurrent fait avancer le seq → append conditionnel en échec / index unique `(runId, seq)` → throw → 500. Fix : **la transition atomique (`findOneAndUpdate` conditionnel sur le statut) est désormais l'acte faisant autorité, exécutée d'abord** — si elle échoue, reload → 200 si déjà `cancelled`, 409 `RUN_ALREADY_TERMINAL` si autre statut terminal, sinon rethrow ; l'event `run:cancelled` est ensuite appendé best-effort avec 1 retry sur le seq rechargé (warn log si non persisté) → jamais de 500 pour une course perdue. Test régression dans `j10Runs-phase3.routes.test.ts` avec store « racy » (Proxy injectant un `run:progressed` pendant le 1er `appendRunEvent` de la route) — **prouvé dans les 2 sens** : sans fix → 500, avec fix → 200 + `run:cancelled` persisté + seq strictement croissants sans doublon. Local : batch routes + résilience 12/12 suites 118/118 tests, tsc 0, prettier OK, guard-j10-terminology PASS, hygiene stable. Doc `erreurs/2026-12-11-e2e-cancel-race-500.md`. Règle NOTÉE : **la transition d'état est l'acte atomique faisant autorité, exécutée AVANT tout append d'event ; les events sont best-effort** (s'applique à tout handler mutateur : cancel, fail, complete, human-input) | conforme | **VALIDÉ — mergé #131 (`51bf790`)**. main prête |
