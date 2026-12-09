# Insight US-J10-08 (Phase 5 — Tim) — scheduler Mongo, webhooks HMAC, CRON, concurrence bornée, circuit breaker

**Date :** 2026-12-09 · **Branche :** `vibe/feat-j10-08-6480b8` · **QA-testable :** oui (codes HTTP documentés dans le backlog).

## 1. Ce qui a été livré

- **Scheduler 100% Mongo** (`workflow_triggers`) : aucun `setInterval`/`Map` ne porte l'état de planification. `TriggerScheduler.tick()` synchronise les nœuds `kind:'trigger'` du snapshot de la release active de chaque déploiement `active`, fire les CRON dus (UTC explicite), admet les runs en attente de capacité.
- **Tick idempotent** : clé d'idempotence `cron:<triggerKey>:<fireTimeISO>` + index unique `(workflowId, idempotencyKey)` sur `workflow_runs` → un double tick (ou deux schedulers concurrents) ne crée jamais deux runs pour le même `fireTime`. L'avance de `nextRunAt` est conditionnée atomiquement (`findOneAndUpdate({ nextRunAt: fireTime })`).
- **missedRuns** (terminologie.md §5) : `skip` (défaut) ignore les exécutions manquées quand le scheduler était down ; `runOnce` rattrape au plus un run. Testés tous les deux.
- **Webhooks HMAC** : `POST /api/j10/webhooks/:triggerKey`, body lu en **raw** (monté avant le parser JSON global), signature `x-j10-signature: sha256=<hmac-sha256 de "<ts>.<rawBody>">`, comparaison `timingSafeEqual`, timestamp anti-replay ±5 min. Codes : 202 / 401 / 400 / 409 (kill switch) / 429 (rate limit 30 req/min par triggerKey+IP).
- **Rétention (décision 2026-12-08, US-J10-20)** : le payload webhook n'est **jamais persisté** — seule son empreinte sha256 alimente la clé d'idempotence et le payload du job (`payloadSha256`). Test : scan JSON de **toutes** les collections Mongo après réception.
- **Concurrence bornée** : `maxConcurrentRuns` du déploiement ; au-delà, le run est créé `queued` **sans job** (`createRunAtomically({ deferJob: true })`) et admis par `admitAllWaitingRuns` quand une capacité se libère. Un run `queued` ne compte dans la capacité que s'il a un job pending/locked.
- **Kill switch** : `deploymentAcceptsNewTriggers` (status `active` + killSwitch off) bloque tout nouveau trigger (webhook → 409, CRON skippé + audit `trigger_throttled`).
- **Circuit breaker** : N=5 échecs consécutifs d'un trigger (hook `onRunSettled` du worker J10 → `TriggerScheduler.recordRunOutcome`) → transition `active → paused_error` (state machine §4.2) + `lastError` + audit `circuit_breaker_open` ; un succès reset le compteur.
- **Audit append-only** : 4 actions ajoutées à `WorkflowDeploymentAudit` (`trigger_received`, `trigger_fired`, `trigger_throttled`, `circuit_breaker_open`).

## 2. Décisions d'architecture notables

1. **Le secret webhook n'existe que comme référence `vault://…`** dans le snapshot de release (contrat US-J10-14) ; la valeur est résolue côté serveur par un port injectable `WebhookSecretResolver` (défaut : env `J10_WEBHOOK_SECRET_<REF_SANITISEE>`). Conséquence : la vérification HMAC a lieu **avant** toute réponse métier, et un triggerKey inconnu répond 401 (pas de 404) pour ne pas énumérer les triggers existants.
2. **Cron pur maison** (5 champs, `*`/`?`/`a`/`a-b`/`a-b/n`/listes, 0 et 7 = dimanche, UTC uniquement) dans le domaine — zéro dépendance ajoutée, déterministe, testé (prochaine occurrence, occurrences manquées). Règle standard dom/dow : si les deux champs jour sont restreints, match = OU ; sinon ET.
3. **Le scheduler reste embedded même en `J10_WORKER_MODE=dedicated`** : son état est 100% Mongo et son claim de fire est atomique, donc multi-instance sûr sans process dédié (le worker, lui, reste le seul consommateur de la queue de runs).
4. **Ordre fire-then-advance** : le run est d'abord créé (idempotent), puis `nextRunAt` est avancé conditionnellement au `fireTime` traité — un crash entre les deux ne perd ni ne duplique de fire (le run existe déjà, la clé d'idempotence bloque le doublon).

## 3. Pièges évités / points de vigilance

- Commentaire `*/n` dans un bloc `/** */` termine le commentaire (bug de parse attrapé par tsc) — éviter toute séquence `*/` dans les docblocks.
- `pre('save')` Zod sur le modèle trigger : `toTriggerContract` accepte doc Mongoose **et** plain object (le hook reçoit le document).
- Le test webhook fixe l'horloge (`now` injecté dans la route) : sans cela, le timestamp anti-replay (±5 min) rend les tests dépendants de l'heure réelle.
- `express.raw` doit être monté **avant** `express.json()` global pour `/api/j10/webhooks` — sinon le body est déjà parsé et la signature HMAC ne peut pas porter sur le brut.

## 4. Vérifications

- Tests : 23/23 nouveaux (contrat cron 8, scheduler Mongo 8, webhooks HTTP 7) ; 120/120 suites J10 existantes rejouées ; tsc 0 ; `guard-j10-no-raw-fs` PASS ; `guard-j10-terminology` PASS ; prettier OK sur les fichiers modifiés.
