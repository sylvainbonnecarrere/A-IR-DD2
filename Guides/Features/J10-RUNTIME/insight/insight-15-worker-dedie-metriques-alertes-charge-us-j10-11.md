# Insight 15 — Worker dédié prod, métriques multi-process, alertes à seuils, test de charge (US-J10-11)

## Règles NOTÉES et faisables

1. **Snapshot worker = un document Mongo PAR workerId (upsert), avec TTL** — et non une
   collection par snapshot : `j10_worker_metrics_snapshots` upsertée par `workerId`
   (index unique) toutes les 10 s par le process dédié, avec un index TTL sur
   `recordedAt` (15 min). Conséquence pratique : un worker mort cesse de réécrire son
   snapshot, le TTL le fait disparaître de l'agrégation — **aucun snapshot fantôme**
   côté `GET /api/j10/admin/metrics`, sans cron de nettoyage.
2. **Latence de queue = `oldestPendingAgeMs` lu dans Mongo**, pas un compteur en mémoire :
   `WorkflowQueueJob.findOne({status:'pending'}).sort({createdAt:1})` → âge du plus
   vieux job pending. Exposé dans `admin/metrics.queue` et consommé par l'alerte
   `queue_backlog`. Les jauges `runsQueued/runsRunning` viennent, elles, d'un
   `countDocuments` sur `WorkflowRun` (état métier = toujours Mongo, jamais une `Map`).
3. **Alertes = fonction PURE + collecte séparée** : `evaluateJ10Alerts(input, thresholds)`
   est déterministe et testée unitairement SANS Mongo (seuils surjectables en paramètre) ;
   `checkJ10AlertsOnce()` ne fait que collecter l'état Mongo puis logger `alert:*`.
   Règle de bruit : taux d'échec > 20 %/5 min déclenché UNIQUEMENT si ≥ 5 runs terminés
   dans la fenêtre (sinon 1 échec sur 2 runs = 50 % = fausse alerte).
4. **Alertes queue globales → log structuré `alert:*`** ; seules les alertes liées à un
   déploiement passent par l'audit append-only `WorkflowDeploymentAudit` (ex.
   `circuit_breaker_open` US-J10-08) — ne PAS forcer une entrée audit sans
   `deploymentId`/`authorUserId` valides.
5. **Test de charge déterministe sans wall-clock** : porte (`Promise`) sur le handler
   `callLlm` du worker de test — les 2 jobs claimés (cap=2) restent `running`
   simultanément tant que la porte est maintenue ; on échantillonne
   `WorkflowRun.countDocuments({status:'running'})` avant de libérer la porte.
   Invariants prouvés : `countActiveRuns ≤ maxConcurrentRuns` à chaque admission,
   ≤ 2 running observés, 0 `seq` dupliqué par run (`assertMonotoneRunEventSeq` +
   unicité), 20/20 runs terminaux, `jobsClaimed = N`.
6. **Transfert d'epoch embedded→dedicated = règle d'exploitation, pas un garde-fou
   code** : l'API en `dedicated` ne démarre pas l'embedded (`server.ts`) ; les leases
   expirés sont re-claimés par le dédié. Documenté runbook §7.1 + commentaire
   `deploy.yml` ; vérifié par le smoke CI (process `worker:j10`, SIGTERM → exit 0,
   snapshot persisté visible dans les logs).
7. **Front : idempotence createRun côté Atelier = réutiliser la clé tant que le
   lancement n'a pas abouti** — `launchKeyRef` regénérée après succès uniquement ;
   un retry réseau rejoue la même clé → 200 `replayed:true` même `runId` (test front :
   2e clic après échec = même `idempotencyKey` envoyée).

## Pièges évités

- Ne PAS sampler la concurrence avec un simple `sleep` fixe (racy en CI) → porte +
  boucle d'échantillonnage jusqu'à observer les 2 runs `running`.
- Ne PAS compter `staleLocked` avec `lockedUntil <= now` pour l'alerte (trop tôt) :
  seuil propre `staleLeaseMs` (60 s) via `collectStaleLockedCount`.
- Le panneau d'historique Atelier doit rester rendu en Supervision (lecture seule) :
  sinon le clic sur un run (qui bascule la vue en Supervision) démonterait le panneau
  et les artefacts du run ne seraient plus visibles.
