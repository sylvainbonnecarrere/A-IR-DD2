# Insight US-J10-17 — Résilience / concurrence du worker J10 (relais events, isolation par run, epoch)

Date : 2026-12-10. Branche : `feat/j10-17`. Périmètre : relais socket des events J10 depuis le
process API, isolation d'erreur prouvée en fan-out, concurrence bornée, contrainte single-epoch,
métriques minimales.

## Ce qui a été livré

- **Relais socket des events J10** (`services/j10/runEventTailer.service.ts`) : tailer
  `WorkflowRunEvent` par `_id` croissant dans le **process API** (embedded OU dedicated — en
  `dedicated` le worker n'a aucun câblage socket), poll borné configurable
  (`J10_EVENT_TAILER_POLL_MS`, défaut 1 s), **compatible standalone** (pas de change stream).
  Le worker écrit d'abord dans Mongo (`seq` monotone) ; le relais n'est qu'un miroir, idempotent
  côté front grâce au `seq` porté dans le payload. Démarre/arrête proprement avec le serveur
  (`server.ts`, comme `TriggerScheduler.start()`) ; **n'émet rien si `wsManager` est absent**.
- **Mapping event J10 → `runtime:event`** : `workspaceId = workflowId` du run (la room socket est
  keyed par `Workflow._id` — `WebSocketManager.hasWorkspaceOwnership`), `step:*`/`tool:*`/`llm:turn`
  → `run:progressed` avec le type d'origine en `stage` ; payload whitelisté (`runId`, `workflowId`,
  `seq`, `nodeId`, `stage`, `status`, `message`, `errorCode`) — **additif** : `seq`/`nodeId`
  ajoutés à `RUNTIME_EVENT_ALLOWED_PAYLOAD_KEYS` (clés non sensibles, aucun défaut zod, hash
  inchangé). Aucun chemin absolu ni secret : re-validé par `buildRuntimeEvent` + scan
  « sensitive data » du contrat à chaque émission.
- **Isolation d'erreur par run prouvée en fan-out** : `executeNode` du worker ET chaque nœud du
  batch de l'orchestrateur sont entièrement enveloppés (try/catch) — un nœud qui throw en
  parallèle ne casse ni les autres nœuds du run, ni la boucle worker, ni les appends d'events
  des autres nœuds (test négatif : 2 nœuds, l'un throw → l'autre termine, run `failed`
  fail-fast / `completed` en `continue`, worker traite un run suivant).
- **Concurrence bornée vérifiée** : `maxConcurrentRuns` du déploiement borne l'admission des
  runs `queued` sans job (US-J10-08) ET le fan-out intra-run (US-J10-16) ; test : cap=2, 2 runs
  running → 0 admis, 1 terminé → 1 admis, aucun `seq` dupliqué.
- **Single-epoch documenté + prouvé** : runbook-j10-03 §7 (règle epoch gateway + transfert
  explicite embedded→dedicated, relais socket toujours porté par l'API) ; test : deux workers
  claim en parallèle → exactement un gagnant (lease atomique), settle par non-détenteur refusé,
  lease expiré → reprise par l'autre.
- **Métriques minimales** (`services/j10/workerMetrics.ts`) : compteurs en mémoire + par minute
  (jobs claims/heartbeats/completes/fails, runs running/queued, events relayés/ignorés), exposés
  via `GET /api/j10/admin/metrics` (rôle `admin`) et logs structurés. Aucune dépendance ajoutée.

## Règles NOTÉES (leçons)

1. **Un tailer par `_id` (ObjectId) croissant suffit en standalone** — pas besoin de change
   stream (replica set) : le curseur `_id` est horodaté à l'insert et strictement ordonné par
   `find().sort({_id:1})`. Le démarrage initialise le curseur au dernier event connu : seuls les
   nouveaux events sont relayés (l'historique TTL 30 j reste en polling HTTP). Le relais est un
   miroir : la dédup front s'appuie sur `runId`+`seq`, pas sur l'`id` aléatoire de l'enveloppe.
2. **Un `Promise.all` de nœuds parallèles doit isoler CHAQUE item**, pas seulement l'appel
   d'exécution : un throw sur la persistance de l'output d'un nœud (`writeNodeOutput`) aurait
   rejeté tout le batch sinon. Le worker isole de son côté aussi (double barrière).
3. **Mongoose ne conserve pas un objet vide dans un `Mixed`** : un payload `{}` d'event
   redevient `undefined` à la relecture et fait échouer le `pre('save')` Zod — toujours persister
   un payload non vide (ex. `{ message }`).
4. **La room socket d'un run J10 est keyed par `workflowId`** (le « workspaceId » du handshake
   est le `_id` du `Workflow`) : le tailer n'a donc besoin d'aucune jointure pour router
   `emitRuntimeEvent`.
5. **Métriques en mémoire = par process** : en `dedicated`, les compteurs du worker vivent dans
   le process worker, ceux du relais dans le process API — l'endpoint admin n'expose que le
   process qui sert la requête (utile pour US-J10-11, à agréger côté supervision si besoin).
