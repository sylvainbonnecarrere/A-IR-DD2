# Refonte V1 → V2 — README de synthèse (architecture & fonctionnement)

**État :** jalons J0–J7 **clos**, verdict J6 final **GO** signé le 2026-11-19 (rejeu J6 US-J7-15, 18/18 scénarios PASS). Feature close côté backlog.
**Détail des US :** `backlog/v1-v2-refonte-backlog.md` · **Revue de code (US-RC) :** `backlog/v1-v2-revue-code.md` · **Réserves & pistes :** `insight/` · **Incidents CI et résolutions :** `erreurs/`

> Ce dossier ne contient plus que `README.md`, `backlog/`, `erreurs/` et `insight/`. Les rapports de suivi
> d'implémentation (`feature/suivi/`), les plans de conception amont (`feature/architecture-v1-v2-migration-plan.md`,
> `feature/workflow-server.md`) et les icônes temporaires (`feature/temp-icon/`, copiées depuis dans `public/icons/`)
> ont été supprimés après intégration dans ce README des informations encore pertinentes (sections 1, 3 et 4).
> Ne citer que des descriptions de commits, jamais des SHAs (historique réécrit lors de la revue US-RC-09).

## 1. Architecture V2 (état final)

- **Source de vérité unique** : MongoDB + collections V2 canoniques (`workflow_nodes_v2`, `workflow_edges`, `user_tool_runs`, …). V1 est en lecture-compatibilité contrôlée uniquement ; toute écriture legacy est refusée (HTTP 410/400) et surveillée par `npm run audit:workflow-architecture:strict`.
- **Source de vérité par donnée** : métadonnées workflow → `workflows` ; nœuds → `workflow_nodes_v2` ; relations → `workflow_edges` ; configuration réutilisable d'agent → `agent_prototypes` ; configuration d'agent dans un workflow → `agent_instances` ; historique agent → `agent_journals` ; exécutions → `user_tool_runs` ; fichiers produits → `artifacts` ; paramètres d'exécution → `workspaces`.
- **Règles de modélisation** : DTO HTTP ≠ entité métier ≠ modèle MongoDB ; les types frontend ne sont pas les contrats backend. Flux imposé : `HTTP/WebSocket → controller → use case → domaine (state machine) → repository → MongoDB`. Aucun contrôleur n'accède directement à MongoDB hors repository.
- **Séparation des domaines** : Design (prototypes, graphe, ownership) vs Runtime (runs, tasks, journaux, médias). Le frontend lit le graphe dans `useDesignStore` (source unique) et l'état runtime dans `useRuntimeStore` (REST autoritaire + événements WebSocket versionnés) — aucune reconstruction V1 côté client.
- **Sécurité** : JWT (HTTP + WebSocket, deny-by-default, aucun identifiant temporaire), ownership strict HTTP/socket, validation Zod, AES-256-GCM au repos, helmet/sanitize/rate-limit. Le canal temps réel filtre strictement par `workspaceId` et la whitelist de payload exclut tout secret.
- **Cycle de vie workflow** : un `draft` ne peut pas être activé ; un IR invalide ne peut pas être publié ; une version publiée est immuable ; l'activation d'une version désactive l'ancienne version active ; la désactivation bloque les nouveaux runs mais laisse les runs existants poursuivre selon leur policy.

### 1.1 Classification V1/V2 et garde-fous anti-dérive (J0)

- Classes : `V1_READ` · `V1_WRITE` · `V2_READ` · `V2_WRITE` · `COMPATIBILITY` (pont transitoire, jamais autorité métier) · `MIGRATION` (bootstrap/schema/conversion) · `TEST_ONLY`.
- Routes legacy V1 instrumentées puis refusées (écritures sur champs embarqués) : `PATCH /api/workflows/:id/nodes/:nodeId/position` (écrit `Workflow.nodes[]`), `POST /api/workflows/:id/edges` (`$push` sur `Workflow.edges[]`), `DELETE /api/workflows/:id/edges/:edgeId` (`$pull` sur `Workflow.edges[]`), `PATCH /api/workflows/:id/patch` (refuse les clés `nodes`/`edges`, 400).
- Autres surfaces classées : autorité d'hydratation `GET /api/user/workspace` + `buildWorkspaceSnapshot` (V2_READ) ; `workspaceSnapshot.ts`, `App.tsx` + orchestrateur d'hydratation, `types.ts` (COMPATIBILITY) ; `agent-instances.routes.ts` (V2_READ + V2_WRITE) ; `runs.routes.ts` (V2_READ) ; `databaseInit.ts` (MIGRATION, schéma permissif acceptant encore `nodes`/`edges` = dette) ; `WorkflowCanvas.tsx` (V2_WRITE via `canvasState`) ; `workspacePersistenceService.ts` `saveEdges()` = V1_WRITE (dette reportée, §7).
- Garde-fous posés : script `scripts/audit-workflow-architecture.ts`, commandes `npm run audit:workflow-architecture` et `npm run audit:workflow-architecture:strict` (le mode strict échoue sur toute nouvelle référence V1 et ne tolère aucun `UNKNOWN`) traquant les patterns `Workflow.nodes`, `Workflow.edges`, `$push`, `$pull`, `canvasState`, `saveWorkflow`, `hydrateWorkspace`, `persistWorkflow`, `agentInstances`, `workflowNodes`, `workflowEdges` ; routes V1 annotées `@deprecated` + log/métrique par appel ; règle de revue documentée (`.github/CONTRIBUTING.md`) : aucune nouvelle feature ne dépend de `Workflow.nodes`/`Workflow.edges`.

### 1.2 Contrat d'erreurs, concurrence et idempotence

- **Codes d'erreur métier stables** (indépendants d'Express) : `WORKFLOW_NOT_FOUND`, `WORKFLOW_FORBIDDEN`, `WORKFLOW_ARCHIVED`, `REVISION_CONFLICT`, `NODE_NOT_FOUND`, `EDGE_NOT_FOUND`, `CROSS_WORKFLOW_REFERENCE`, `INVALID_RUN_TRANSITION`, `DUPLICATE_IDEMPOTENCY_KEY`, `LEGACY_API_DISABLED`, plus côté runtime/quarantaine `RUN_NOT_QUARANTINED`, `WORKSPACE_LOCKED_BY_OTHER_RUN`, `FENCING_TIMEOUT_ESCALATED`, `IDEMPOTENCY_KEY_REUSED`, `SOCKET_AUTH_REQUIRED` / `SOCKET_AUTH_INVALID`.
- **Formes exactes** : écriture legacy V1 → **410** `{"code":"WORKFLOW_V1_ENDPOINT_DEPRECATED","migration":"USE_WORKFLOW_V2_API"}` ; `PATCH /:id/patch` sur `nodes`/`edges` → **400** ; conflit de révision → **409** `{"code":"REVISION_CONFLICT","resource":…,"resourceId":…,"expectedRevision":…,"actualRevision":…}`.
- **Concurrence optimiste** : `revision` sur chaque ressource, `expectedRevision` transmis par la commande, 409 si la révision réelle diffère. `Idempotency-Key` (uuid) obligatoire sur les commandes mutantes sensibles (création workflow/instance/run/outil/artefact, retry de run, `fence-and-retry`) : même clé + même payload = même résultat ; même clé + payload différent = rejet ; une clé expirée n'est plus réutilisable.
- **Règles client (canal temps réel)** : le WebSocket n'est jamais source de vérité (REST autoritaire, resynchronisation après reconnexion) ; ignorer les événements déjà traités, détecter les trous de révision et resynchroniser, ne jamais écraser une modification locale plus récente, afficher les conflits, tolérer le désordre.

### 1.3 Migration V1→V2 (procédure opérationnelle)

- Runner : `backend/src/migrations/008_workflow_v1_to_v2_migration.ts`, commande `npm run migrate:workflow-v1-v2` ; test `backend/src/__tests__/workflow-v1-v2-migration.test.ts`.
- Mapping : nœud legacy → `WorkflowNodeV2 { workflowId, ownerId, nodeType, instanceId, position, uiConfig, metadata.legacyNodeId }` ; edge legacy → `WorkflowEdge { sourceInstanceId, targetInstanceId }` ; checkpoint `workflow_migrations { sourceVersion: 'v1', targetVersion: 'v2' }` relisible comme preuve d'exécution.
- Invariants : idempotent et rejouable sans doublon (une migration complète ne ré-émet pas `nodesCreated`/`edgesCreated`) ; reprise sur échec via checkpoints ; un edge ne relie jamais des instances hors du workflow ; jamais de double source de vérité. Post-cutover, les projections GET et le snapshot unifié sont **V2-only** (les champs legacy `nodes`/`edges` ne sont plus renvoyés).

## 2. Runtime J7 : worker durable, gateway Docker, quarantaine (fonctionnement)

- **Worker durable** : démarre avec le backend après init Mongo ; claim atomique des runs `queued` par lease Mongo (60 s, renouvellement 10 s, CAS + writeConcern majority) ; poll 1 s. `/api/health/ready` = 200 seulement si Mongo + epoch gateway + worker OK.
- **Gateway Docker exclusif** (production) : socket Unix 0660, commandes allowlistées, autorité d'epoch persistée dans Mongo (`docker_gateway_state`), une seule opération en attente, tokens hashés. Le backend n'a **jamais** accès direct à Docker en production (`DOCKER_GATEWAY_REQUIRED=true`).
- **Fencing label/ID** : chaque `run` admis porte le label `airdd2.gateway.op=<operationId>` injecté par le serveur. À la rotation d'epoch, l'opération `unknown` de l'ancienne epoch est passée en `fenced` (`auto_epoch_rotation`) avec réservation de nom inerte (`airdd2.fence.op=<id>`) et **l'admission rouvre immédiatement** — plus aucun blocage global. `verifyFenced` (fail-closed, borne 30 s) prouve la quiescence par label/ID + réservation, jamais par simple inspection. Control plane : `POST /v1/operations/:id/fence|verify`.
- **Statuts de run** : `queued`, `running`, `completed`, `failed`, `stopped`, `timed_out`, plus terminaux réconciliables **`worker_lost`** (preuve de quiescence présente, verrou libéré si `owner === runId`) et **`quarantined`** (preuve absente, verrou tenu). Terminaux irréversibles ; retry = nouveau `executionId` (`retryOfExecutionId`, `recoveryAttemptCount`), parent immutable.
- **Sortie de quarantaine** : `POST /api/workspaces/:workspaceId/runs/:runId/fence-and-retry` (JWT + ownership + `Idempotency-Key` obligatoire) → 202 `{ fencedRunId, newExecutionId, status:'queued', recoveryAttemptCount }` / 409 `RUN_NOT_QUARANTINED` ou `WORKSPACE_LOCKED_BY_OTHER_RUN` / 504 `FENCING_TIMEOUT_ESCALATED` (+ alerte critique persistée, verrou tenu). Audit append-only dans `gateway_fence_audit` ; journaux jamais effacés. `recoveryPolicy: { autoFenceAndRetry, maxAttempts }` par agent (défaut off) pour l'auto-recovery `AGENT_AUTO_RECOVERY`.
- **Événements runtime versionnés** : `run:queued/started/progressed/completed/failed/stopped` + `run:quarantined`, `run:fenced`, `run:recovery_relaunched` (whitelist de payload, version 1).
- **UI (J7-13)** : `WorkflowToolbar` montée en flux layout sur `bosDashboard`/`bosSupervision` uniquement (Lancer / Annuler avec modale de confirmation / Relancer ; pas de Pause), `RunStatusBadge` fidèle dans les 3 représentations du nœud (minimisée, normale, fenêtre agrandie), nom du workflow dans la toolbar, toasts `NotificationDisplay`, états `loading/empty/error/offline/partial`, bouton **Reset & Relance** sur run `worker_lost`/`quarantined` consommant `fence-and-retry`, i18n 8 langues, non-régression positions canvas/minimap/controls (Playwright).

## 3. Fonctionnement opérationnel

- **Dev** : Node 24.22.1 (`>=24.22.1 <25`), `cd backend && npm run dev`, racine `npm run dev` (Vite 4000), Mongo via `backend/docker`.
- **Production Linux** : unités systemd `backend/deploy/systemd/` (`airdd2-docker-gateway.service` + `airdd2-backend.service`, env files root-owned 0640), entrées `dist/src/server.js` et `dist/src/services/runtime/dockerGatewayMain.js`.
- **Déploiement tracé** : `deploy.yml` (workflow_dispatch, staging/production, preflight + gates + `confirm_production`) ; rapports CI par push via `npm run ci:report`, consignés dans ce README (section 3.3).

### 3.1 Validation (commandes exactes, dans l'ordre — baseline gate GO du 2026-11-19)

```bash
npm run audit:workflow-architecture:strict   # garde-fou anti-dérive V1/V2 → doit finir "Audit result: OK"
npm run ci:node25:runtime                     # tranche runtime, Node 24.22.1 exigé (>=24.22.1 <25 ; nom historique)
npm run audit:all                             # npm audit root + backend au seuil high (via scripts/ci/audit-gate.mjs)
npm run test:j6:backend                       # 10 suites / 126 tests (ownership, legacy, migration, runs, worker, sandbox)
npm test -- --runInBand                       # racine : 93 suites / 585 tests PASS (2026-11-19)
cd backend && npm test -- --runInBand         # backend : 121 suites passées / 5 skippées, 821 tests PASS (2026-11-19)
npm run test:j6:semi-e2e                      # Playwright semi-E2E, serveur 4173 froid (--strictPort), 11/11 PASS
```

Tests d'intégration Docker réels / replica Mongo (opt-in, environnements isolés uniquement) :

```bash
AIRDD2_TEST_DOCKER_RESERVATION=1 npm --prefix backend test -- --runInBand \
  src/__tests__/docker-gateway-recovery.integration.test.ts \
  src/__tests__/docker-inflight-reservation.integration.test.ts \
  src/__tests__/docker-name-reservation.integration.test.ts \
  src/__tests__/docker-gateway-fencing.integration.test.ts \
  src/__tests__/docker-gateway-fencing.test.ts \
  src/__tests__/docker-gateway-daemon.test.ts \
  src/__tests__/docker-gateway-transport.test.ts \
  src/__tests__/docker-gateway-admission.test.ts \
  src/__tests__/mongo-docker-gateway-admission.test.ts        # 9 suites / 88 tests PASS (2026-11-19)
AIRDD2_TEST_MONGO_REPLICA=1 npm --prefix backend test -- --runInBand \
  src/__tests__/mongo-docker-journal-replica.integration.test.ts   # 1/1 PASS (2026-11-19) ; aussi CI runtime.yml input run_replica_tests=true
```

*Les chiffres de tests sont toujours à citer avec leur date : gate GO 2026-11-19 = root 93/585, backend 121/821 ; post-revue de code 2026-11-27 (`backlog/v1-v2-revue-code.md`) = root 96/595, backend 123/830.*

### 3.2 Environnements de test (isolation obligatoire)

| Environnement | Comment | Usage |
|---|---|---|
| Unitaire/Jest | Mongo de test par suite (base temporaire unique, supprimée après) | par défaut |
| Live isolé | Mongo éphémère (port 27018) + backend dédié (port 3101) + frontend froid | smoke live `playwright.live.config.ts` |
| Docker réel gateway | `AIRDD2_TEST_DOCKER_RESERVATION=1 …` (voir 3.1) | fencing/réservation/quarantaine réels, conteneurs labelisés et nettoyés |
| Replica set Mongo (opt-in) | `AIRDD2_TEST_MONGO_REPLICA=1 …` ou CI `runtime.yml` input `run_replica_tests=true` | élection/quorum |
| Labo systemd Linux isolé | commandes ci-dessous | preuve opérationnelle de déploiement |
| CI GitHub | push de release + `npm run ci:report -- --branch main --sha <sha> --require-green` (par le responsable) | preuve de déploiement tracée |

Labo Linux isolé (procédure exacte, 5/5 PASS les 2026-11-18/19) :

```bash
docker compose -p airdd2-j7-validation -f backend/deploy/recovery-validation/compose.yaml up -d --build --wait --wait-timeout 600
docker compose -p airdd2-j7-validation -f backend/deploy/recovery-validation/compose.yaml exec -T linux docker pull ubuntu:noble
docker compose -p airdd2-j7-validation -f backend/deploy/recovery-validation/compose.yaml exec -T -e AIRDD2_RECOVERY_VALIDATION=1 linux node deploy/recovery-validation/validate-systemd.cjs
docker compose -p airdd2-j7-validation -f backend/deploy/recovery-validation/compose.yaml down -v
```

Scénarios validés 5/5 : (1) SIGKILL backend → run `quarantined`, verrou tenu, conteneur intact ; (2) restart gateway avec opération incertaine → fencing auto `auto_epoch_rotation`, epoch+1, socket rouvert, réservation de nom, quiescence prouvée, kill par ID ; (3) restart backend → `worker_lost`, verrou libéré (`owner === runId`) ; (4) `fence-and-retry` réel (JWT + `Idempotency-Key`) → 202 + run fils `queued` + audit `gateway_fence_audit` + rejoue 200 sans effet ; (5) cas négatif → 504 `FENCING_TIMEOUT_ESCALATED` + alerte `critical` persistée + verrou tenu.

**Interdit :** aucun smoke destructif sur une base partagée/dev ; aucune donnée réelle ; le labo `recovery-validation` est privileged et local uniquement ; `npm run test:smoke:live` reste non exécuté hors base de test disposable.

### 3.3 Preuves du gate (2026-11-19, verdict GO signé `08-testeur-e2e`)

- Matrice J6-01 : **18/18 scénarios PASS** en environnement isolé ; J6-02 revalidée **sans aucune fixture affaiblie** ; labo systemd/gateway **5/5 PASS** ; replica Mongo opt-in **1/1 PASS** ; live Docker gateway **9 suites / 88 tests PASS** ; suites racine/backend/audit/runtime 100 % vertes.
- Fichiers de preuve J7 : `durable-worker-restart.integration.test.ts` (worker durable/reprise) ; `docker-gateway-fencing(.integration).test.ts` (fencing label/ID, réservation de nom, kill par ID uniquement) ; `workspace-runs.fence-and-retry.routes.test.ts` (202/409/504 + idempotence) ; `websocket-auth.test.ts` (16/16, deny-by-default, aucun `userId` temporaire).
- Anomalies classées (non bloquantes) :

| ID | Description | Classement |
|---|---|---|
| A1 | 1 échec isolé dans `test:j6:backend` (1ʳᵉ exécution), non reproduit sur 3 relances ni dans la suite complète | flake à surveiller, aucune assertion modifiée |
| A2 | skip déclaratif « artefact runtime sandbox » en live isolé (sandbox Python non prêt) | justifié, provisioning validé par ailleurs |
| A3 | relevé `ci:report` du push de release effectué par le responsable (`gh`) | clos pour le push du 2026-11-19 ; **reste dû à chaque push de release** |
| A4 | campagne live flaky à froid sur backend dev **partagé** (port 3001, overlay d'hydratation > 60 s) ; 7/7 verts en stack isolée | artefact du dev partagé, non reproductible en isolé |
| A5 | warnings React Flow `nodeTypes/edgeTypes` dans les traces Playwright | cosmétique |

### 3.4 Preuve de déploiement — 3 niveaux à ne pas confondre

| Niveau | Preuve | Où |
|---|---|---|
| Labo Linux isolé (systemd + dind) | preuve **opérationnelle locale** (US-J7-10, 5/5 PASS, commandes en 3.2) | `backend/deploy/recovery-validation/` |
| CI GitHub (branche de release) | preuve de **déploiement tracée** : runs `ci.yml`/`runtime.yml`/`security.yml`, artefacts `ci-report-<sha>.json` | relevé par le responsable : `npm run ci:report -- --branch main --sha <sha> --out ci-report-<sha>.md --require-green` (ne jamais sourcer un fichier de collecte partielle) |
| Production | `deploy.yml` (workflow_dispatch, env staging/production, preflight + gates, input **`confirm_production=DEPLOY_PRODUCTION`** obligatoire en production), artefact `deploy-report-<sha>.json`, bundle `deploy-bundle-<sha>.tgz` + sha256 | environnements GitHub |

Push de release du 2026-11-19 consigné (détail dans `insight/insight-04-cicd-installation.md` et backlog US-J7-14) : CI 7/7, Runtime 4/4, Security 4/4, `deploy.yml` non exécuté → **aucun déploiement production revendiqué à ce jour**. Le relevé `ci:report` reste dû à chaque push de release.

## 4. Gouvernance, sécurité et observabilité (contrats transverses)

- **Gouvernance (interdictions absolues)** : ne jamais modifier silencieusement un contrat partagé ; ne jamais supprimer un chemin legacy sans migration ; aucune dépendance sans justification ; ne jamais désactiver/assouplir un test pour passer la CI ; le backend ne dépend pas du canvas ; l'exécution ne dépend pas de Socket.IO ; aucun état métier hors de MongoDB (aucun transport non autoritaire comme Redis ne fait autorité — Redis n'est pas une dépendance requise) ; aucune machine à états locale non documentée.
- **Threat model runtime (menaces couvertes)** : exécution de code utilisateur, traversal `../`, accès réseau non autorisé, fuite de secrets, injection de prompts, tool poisoning, délégation infinie, boucle de workflow, dépassement de coût, double exécution d'effet externe, accès inter-workspace, worker compromis, artefact malveillant.
- **Exigences sandbox** : utilisateur non privilégié, filesystem minimal, réseau désactivé par défaut, chemins normalisés, timeout obligatoire, limites mémoire/CPU, suppression garantie du conteneur, aucun secret dans `stdout`/`stderr`/logs.
- **Observabilité** : tout log porte `requestId`, `correlationId`, `userId`, `workflowId`, `nodeId`, `edgeId`, `agentInstanceId`, `runId`, `apiVersion`, `schemaVersion`, `revision`, `migrationVersion`. Alerte si : écriture V1 post-gel, objets orphelins en hausse, migration en échec, conflits de révision au-delà du seuil, événements temps réel rejetés, run bloqué en `running` (complété en J7 par l'alerte `critical` persistée sur `FENCING_TIMEOUT_ESCALATED`).
- **CI — échec obligatoire si** : nouvelle référence V1 introduite ; test de migration en échec ; type canonique contourné ; route modifiant directement MongoDB hors repository ; événement temps réel non versionné ; transition de run interdite ; migration non rejouable.

## 5. Arborescence

```
Guides/Features/REFONTE/
├── README.md                        ← ce fichier (synthèse architecture, fonctionnement, validation)
├── backlog/
│   ├── v1-v2-refonte-backlog.md     ← US détaillées J0–J7, ordre imposé, DoD, gate de cutover
│   └── v1-v2-revue-code.md          ← campagne de revue de code US-RC (post-clôture)
├── erreurs/                         ← incidents CI et leur résolution (resolution-audit-gate.md, …)
└── insight/                         ← rapport-feature.md (réserves R1–R6), recommandations-architecte.md, insights agents
```

## 6. Règles non négociables (rappel)

MongoDB + `UserToolRun` = source de vérité ; statuts terminaux irréversibles ; retry = nouveau run, jamais de `resume` ; **journal jamais effacé, verrou jamais libéré sur simple inspection** (preuve label/ID + `owner === runId`) ; backend prod sans accès Docker direct ; tests live uniquement sur base de test isolée et disposable.

## 7. Dette reportée

`saveEdges` (mode invité, `services/workspacePersistenceService.ts`) → prochaine feature « liens entre nodes » (tracé dans `insight/recommandations-architecte.md`).
