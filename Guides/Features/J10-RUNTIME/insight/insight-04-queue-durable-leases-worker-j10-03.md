# insight-04 — US-J10-03 : queue durable Mongo à leases + replay de trace sans ré-exécution (2026-12-08)

## §1 — Symptôme / risque adressé

RAPPORT-ARC-1 §11 phase 2, critères #5/#6/#7 : la file d'attente doit être **durable (Mongo, jamais
de `Map` en mémoire)**, l'enqueue idempotent (webhook/CRON rejoués), et le worker doit reprendre
après un crash sans ré-exécuter les effets externes déjà faits (ARC-1 #13, insight-02 §4). Le
risque classique d'une file « maison » en mémoire : perte totale au crash + double exécution au
replay.

## §2 — Ce qui a été livré

- **Queue 100 % Mongo** (`workflow_queue_jobs`) : enqueue atomique idempotent par index unique
  `idempotencyKey` (le perdant d'une course reçoit 11000 et relit le job gagnant) ; **claim atomique**
  par `findOneAndUpdate` posant le lease (`lockedBy`, `lockedUntil`) en UNE opération ; heartbeat
  réservé au détenteur ; **reprise après crash** = re-claim des leases expirés ; index de claim
  `(status, lockedUntil, createdAt)` FIFO.
- **Modèles des contrats US-J10-01** (`workflow_releases`, `workflow_deployments`, `workflow_runs`,
  `workflow_run_events`) : contrats Zod **re-parsés à chaque sauvegarde** — hash de release
  re-vérifié à la persistance, scan des valeurs sensibles des events, index unique
  `(workflowId, idempotencyKey)` sur les runs, index unique `(runId, seq)` + **TTL 30 j** sur les
  events (rétention adoptée 2026-12-08).
- **Worker générique** (`GenericWorkflowWorker`) : boucle claim → exécute → persiste les
  `AgentTurnTraceEntry` (`seq` monotone, clés `runEffectIdempotencyKey` + checkpoint machine) →
  ack/complete/fail avec `errorClass`. Reprise d'un run interrompu par **replay de la trace** :
  `planReplayFromTrace` saute tout effet dont la clé est déjà persistée. Mode
  `J10_WORKER_MODE=embedded|dedicated` (défaut embedded hors prod) ; en embedded la boucle est une
  tâche async de fond, chaque job isolé (try/catch) — jamais bloquant pour Express.
- Migration `010_j10_runtime_persistence.ts` idempotente (`syncIndexes`, rejouée 2× sans effet de
  bord en local).

## §3 — Leçons / règles pour les prochaines US

- **Lease = contrat, pas convention** : `claim` ne filtre que `pending` OU `locked && lockedUntil
  <= now` — un worker crashé ne « rend » rien, son lease expire et le job redevient claimable ;
  `complete`/`fail` exigent `lockedBy` (pas de vol de job entre workers vivants).
- **Mongo ne conserve pas les objets vides d'un champ `Mixed`** (`config: {}` disparaît à
  l'aller-retour) : le snapshot est **re-parsé par le schéma Zod à la lecture/écriture** (defaults
  ré-appliqués) pour que le `contentHash` re-vérifié reste identique — ne jamais comparer un
  snapshot relu tel quel au hash.
- **Un effet n'est persisté qu'après exécution et porte sa clé d'idempotence**
  (`runId#seq#effectKey`) : la trace persistée EST le journal d'idempotence du replay. Fenêtre
  résiduelle documentée : crash entre l'exécution d'un effet et la persistance de son entrée de
  trace → l'effet serait rejoué ; refermée en US-J10-05 par la déduplication externe sur la clé
  d'idempotence côté adaptateurs réels (le stub US-J10-03 est pur et déterministe).
- **Le stub d'effets reste borné et documenté** (`stubAgentTurnEffectHandlers.ts`) : aucun
  réseau/LLM/sandbox ; les adaptateurs réels arrivent en US-J10-05.
- Vérifié localement : tsc 0, 20 tests Mongo J10 verts (round-trip, index unique, TTL 30 j,
  double enqueue, claim concurrent, heartbeat, crash/reprise, fail avec `errorClass`, replay sans
  ré-exécution), migration 010 rejouée 2×, suite backend complète verte (1 test websocket flaky hors
  scope, vert en isolation sur main aussi).
