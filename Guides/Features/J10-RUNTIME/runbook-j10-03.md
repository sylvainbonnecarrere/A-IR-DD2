# Runbook US-J10-03 — Phase 2 : persistance + queue durable Mongo + worker générique

## 1. Migration (idempotente)

```bash
cd backend
npm run migrate:j10-runtime        # = node --env-file=.env --import tsx src/migrations/010_j10_runtime_persistence.ts up
```

Crée/synchronise les index de `workflow_releases`, `workflow_deployments`, `workflow_runs`,
`workflow_run_events` (dont **TTL 30 j** `ttl_workflow_run_events_30d`), `workflow_queue_jobs`,
`agent_turn_traces`. Rejouable sans effet de bord (`syncIndexes` ; aucune donnée modifiée).
Vérification :

```bash
mongosh "$MONGODB_URI" --quiet --eval 'db.workflow_run_events.getIndexes().forEach(i => print(i.name, i.expireAfterSeconds ?? ""))'
# attendu : ttl_workflow_run_events_30d 2592000
mongosh "$MONGODB_URI" --quiet --eval 'db.workflow_runs.getIndexes().map(i => i.name)'
# attendu : uq_workflow_runs_workflow_idempotency, idx_workflow_runs_queue, ...
```

## 2. Worker

- **Dev (embedded)** : rien à lancer — le process API démarre le worker en tâche de fond
  (`J10_WORKER_MODE` absent + `NODE_ENV != production` → `embedded`). Ne bloque jamais Express ;
  erreurs isolées par job (log `[J10 worker]`).
- **Prod (dedicated)** : `J10_WORKER_MODE=dedicated npm run worker:j10` (process séparé,
  `backend/src/scripts/j10WorkerMain.ts`). En production sans `J10_WORKER_MODE`, le défaut est
  `dedicated` (le worker embedded n'y tourne pas).
- Env : `J10_WORKER_MODE=embedded|dedicated`, `J10_WORKER_ID` (dédié), lease par défaut 30 s
  (`MongoWorkflowQueue`).

## 3. Collections et rétention

| Collection | Rétention / index clé |
|---|---|
| `workflow_releases` | jusqu'à suppression explicite ; unique `(workflowId, version)` |
| `workflow_deployments` | unique `workflowId` |
| `workflow_runs` | unique `(workflowId, idempotencyKey)` ; index queue `(status, queuedAt)` |
| `workflow_run_events` | unique `(runId, seq)` + **TTL 30 j** sur `occurredAt` |
| `workflow_queue_jobs` | unique `idempotencyKey` ; index claim `(status, lockedUntil, createdAt)` |
| `agent_turn_traces` | unique `(runId, seq)` ; checkpoint machine + clés d'idempotence |

## 4. Reprise après crash (procédure)

1. Un worker crashé laisse son job `locked` avec `lockedUntil` figé — aucun acquittement.
2. À l'expiration du lease (30 s par défaut), le job redevient claimable par tout worker
   (`claim` filtre `pending` OU `locked && lockedUntil <= now`).
3. Le worker repreneur restaure la machine depuis le dernier checkpoint de
   `agent_turn_traces`, rejoue la trace via `planReplayFromTrace` et **saute les effets dont la
   clé `runId#seq#effectKey` est déjà persistée** (pas de ré-exécution).

## 5. QA manuels (DoD §8) — scénarios et codes HTTP attendus

> Les endpoints HTTP de trigger (webhook/CRON) arrivent en Phase 5 (US-J10-05 Tim) ; en Phase 2
> le comportement est observable via la queue Mongo + les logs worker (`[J10 worker]`).

1. **Idempotence double POST** (webhook rejoué / CRON rejoué) : deux créations de run avec la même
   `idempotencyKey` → un seul document `workflow_runs`, un seul job `workflow_queue_jobs`
   (index unique `(workflowId, idempotencyKey)` / `idempotencyKey`). Côté API attendu (Phase 5) :
   1er POST → `201 Created` (run créé), 2e POST identique → `200 OK` (run rejoué, même `runId`).
2. **Reprise après crash** : kill -9 du worker entre deux tours → au bout du lease (30 s) le job
   est re-claimé, le run passe `running` → `completed`, la trace garde un `seq` strictement
   monotone et les effets déjà persistés ne sont pas ré-exécutés (log « reprise par replay de la
   trace »). Côté API attendu (Phase 5) : `GET /api/j10/runs/:runId` → `200` avec
   `status: "completed"` et events `seq` 1..N sans trou.
3. **Activation de déploiement** : `buildDeploymentActivation` refuse une release invalide ou
   dépendant d'un modèle local (ARC-1 #9). Côté API attendu (Phase 4) : activation valide →
   `200` + `activeReleaseId` renseigné ; release invalide/locale → `422` ; déploiement déjà actif
   → `409` (utiliser le swap `active -> active`).

## 6. Tests

```bash
cd backend && MONGODB_URI=mongodb://localhost:27017/aitest npx jest src/services/j10
# 20 tests : round-trip modèles, hash re-vérifié, index unique, TTL 30 j, double enqueue,
# claim concurrent, heartbeat, crash/reprise, fail errorClass, replay sans ré-exécution
```

## 7. Epoch worker — règle « un seul worker actif par queue » (US-J10-17)

**Règle** : la gateway Docker fonctionne en **single-epoch** (un seul worker actif à la fois) ;
le même principe s'applique au worker J10 : **deux workers ne doivent jamais exécuter
concurrently la même queue** — ce n'est pas un bug de les lancer, c'est la reprise qui
est conçue pour : le lease atomique garantit qu'un job n'est claimé que par UN worker
(`claim` = `findOneAndUpdate` atomique, filtre `pending` OU `locked && lockedUntil <= now`).

- **Transfert d'epoch explicite embedded → dedicated** : au passage en
  `J10_WORKER_MODE=dedicated`, le process API **ne démarre plus** le worker embedded
  (voir `server.ts`) et le process dédié (`npm run worker:j10`) reprend les jobs :
  - les jobs `locked` dont le lease a expiré sont re-claimables (reprise après crash,
    §4) ;
  - les jobs `locked` encore valides restent chez leur détenteur jusqu'à expiration —
    **ne jamais démarrer deux workers actifs sur la même queue en parallèle** (aucun
    garde-fou ne l'empêche, c'est une règle d'exploitation : un seul process worker
    par déploiement) ;
  - le **relais socket des events J10 reste porté par le process API** dans les deux
    modes (US-J10-17 §1, `RunEventTailer`) : le worker dédié n'a aucun câblage socket.
- **Vérification** : deux workers lancés sur la même queue → un seul claim chaque job
  (test `j10-17-resilience.test.ts` « single-epoch ») ; log d'epoch côté gateway :
  `Docker gateway worker epoch`.
- **Métriques** : `GET /api/j10/admin/metrics` (rôle `admin`) expose les compteurs en
  mémoire du process (jobs claims/heartbeats/completes/fails, runs running/queued,
  events relayés/ignorés — totaux + par minute).

### 7.1 US-J10-11 — worker dédié PROD : topologie, healthcheck, métriques multi-process, alertes

**Topologie prod** (`J10_WORKER_MODE=dedicated`, défaut en production) :
- le process API sert Express + le relais socket (`RunEventTailer`) mais **ne démarre
  pas** le worker embedded (`server.ts`) ;
- un **process worker dédié** tourne à part : `npm run worker:j10` (backend,
  `src/scripts/j10WorkerMain.ts`) — un seul process worker par déploiement
  (règle d'exploitation §7) ;
- **transfert d'epoch explicite** : l'API n'arrête jamais brutalement l'embedded ;
  au passage en `dedicated`, les jobs `locked` encore valides restent chez leur
  détenteur jusqu'à expiration, puis sont re-claimés par le dédié (lease expiré) ;
- déploiement : voir le commentaire US-J10-11 dans `.github/workflows/deploy.yml`
  (section `deploy`) — le bundle déployé contient le backend, le process dédié est
  lancé à côté du process API avec le même fichier d'env.

**Healthcheck du worker dédié** : le worker persiste toutes les **10 s** un snapshot
de ses métriques en mémoire dans Mongo (`j10_worker_metrics_snapshots`, un document
par `workerId`, **TTL 15 min** — un worker mort disparaît de l'agrégation).
Healthcheck = fraîcheur du snapshot (`recordedAt` < 15 min), lisible via
`GET /api/j10/admin/metrics` → `workers[]` (rôle `admin`).

**Métriques agrégées multi-process** (`GET /api/j10/admin/metrics`, admin) :
- `metrics` : compteurs en mémoire du **process API** ;
- `workers[]` : derniers snapshots persistés par chaque **worker dédié** ;
- `queue` : métriques de la queue Mongo — jobs `pending/locked/failed/completed`,
  `staleLocked` (lease expiré non re-claimé), `oldestPendingAgeMs` (**latence de
  queue**), runs `queued/running` ;
- `alerts.thresholds` : seuils en vigueur.

**Alertes à seuils** (évaluées toutes les 30 s par le worker dédié,
`j10Alerts.service.ts` ; log structuré `alert:*`) :
- `queue_backlog` (critical) : job `pending` depuis > **10 min** ;
- `run_failure_rate` (critical) : taux d'échec des runs terminés > **20 %** sur une
  fenêtre glissante de **5 min** (échantillon minimal : 5 runs terminés) ;
- `lease_expired_unreclaimed` (warning) : job `locked` dont le lease est expiré depuis
  > **60 s** sans re-claim (worker perdu soupçonné).
Les alertes queue sont globales (non liées à un déploiement) → log `alert:*` ; les
alertes liées à un déploiement passent par l'audit append-only
`WorkflowDeploymentAudit` (ex. `circuit_breaker_open`).

**Tests de charge** : `j10-11-load.test.ts` — N=20 runs en rafale sur un déploiement
`maxConcurrentRuns: 2` → ≤ 2 `running` à tout instant, 0 `seq` dupliqué, 20 runs
terminaux, latence de queue mesurée. Job CI dédié `j10-worker-dedicated`
(`.github/workflows/runtime.yml`) + smoke du process `worker:j10`.
