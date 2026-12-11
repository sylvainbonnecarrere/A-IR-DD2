# insight-17 — Runtime RÉEL en production (US-J10-21, 6 critères de clôture)

Règles NOTÉES + pièges rencontrés en livrant les 6 critères (branche `feat/j10-21`).

## C1 — Vrais handlers câblés + garde d'activation

- Le flag de câblage est un **état de module** (`effectHandlersWiring.ts` :
  `setJ10EffectHandlersWired` au boot quand `J10_EFFECT_HANDLERS=wired`), pas une
  variable d'env relue à chaque requête : les routes (activate/swap → 422
  `RUNTIME_NOT_WIRED`) et le scheduler (`trigger_blocked` audité, option
  `isRuntimeWired` injectable en test) lisent la même source. Piège : les tests
  existants du scheduler construisaient `new TriggerScheduler({...})` sans le
  flag → tous les tirs étaient bloqués ; ils déclarent désormais
  `isRuntimeWired: () => true` explicitement.
- La fabrique réelle est **async** (résolution Mongo du run/nœud) : le contrat
  `effectHandlersFactory` du worker accepte désormais
  `EffectHandlersBundle | Promise<EffectHandlersBundle>` (`await` aux appels).
- Le garde-fou fail-closed `85e8816` (prod + stub → `failed`/`security`) est
  conservé en backstop, non retiré.
- `GET .../deployments` expose `runtimeWired` (même sans déploiement) → bandeau
  front `automation-badge-not-wired`.

## C2 — Contexte par nœud

- Le transcript initial d'un nœud est construit dans le worker
  (`buildNodeInitialTranscript`) : `systemPrompt` du nœud + entrées amont lues
  via `RunWorkspace` (contenu borné 8 000 cars, **jamais de chemin absolu**) +
  liste des tools + `agentInstanceId` (résolu depuis `WorkflowNodeV2.instanceId`,
  métadonnée hors graphe figé).
- `agentInstanceId` est porté dans la requête BFF `complete` (plafonds d'usage).
- Le **contenu** web_fetch (aperçu borné 8 000 cars) est renvoyé au modèle dans
  le `tool_result.output.content` ; les artefacts restent des références relatives.

## C3 — Intention avant exécution + résultats persistés, plus de fabrication

- `synthesizeResumeEvent` supprimé. Trace en deux temps sur la MÊME entrée
  (`runId, seq` unique) : `effectStatus: 'intended'` + clés d'idempotence à
  l'append, puis `finalizeTraceEntry` (conditionnel `effectStatus: 'intended'` →
  `'done'` + `effectResults`) après exécution. Une entrée 'done' n'est jamais
  réécrite → 0 double exécution côté worker.
- Reprise : `resumeFromPersistedTrace` re-délivre les `effectResults` d'une
  entrée 'done' (filtre robuste contre les `null` après round-trip Mongo Mixed) ;
  une entrée 'intended' (crash entre intention et exécution) est exécutée à la
  reprise (fenêtre résiduelle fermée côté adaptateurs réels par
  `runEffectIdempotencyKey`).
- Piège : les stubs de test qui surchargent `callLlm` sans déposer d'événement
  dans `bundle.events` bloquaient la machine (l'ancien code fabriquait le
  résultat) — les handlers de test doivent `record` comme les vrais.
- Replay (`replayOf`) : les effets sautés re-délivrent les **résultats persistés
  du run source** (`replayResults` map effectKey → event), jamais fabriqués.
- Piège `driveTurnLoop` : la boucle ignorait les événements en attente depuis
  `waiting_human` (la reprise human-input ne repartait jamais) — condition
  corrigée : on traite `pending` même en `waiting_human`/`blocked`, et un
  événement non dispatchable depuis l'état d'attente (ex. `human_required`
  redondant) fait sortir proprement au lieu de throw.

## C4 — Snapshot de brouillon figé + révision serveur

- `run.draftSnapshot` + `run.draftSnapshotHash` (champs **optionnels sans défaut
  zod** sur le contrat, hash stable) figés à `POST .../runs` via le même
  `buildReleaseSnapshotFromGraph` + `computeReleaseContentHash` que les releases ;
  le worker exécute UNIQUEMENT depuis ce snapshot (repli : graphe vivant seulement
  si aucun snapshot). Le replay recopie le snapshot du run source.
- Révision calculée serveur : `computeDraftGraphRevision(workflowId)` (sha256
  stable du graphe V2 courant) ; `PUT /:id/draft` avec `expectedRevision` faux
  → **409 `REVISION_CONFLICT`** ; la réponse renvoie `revision`.

## C5 — web_fetch DNS résolu + IP épinglée

- `resolvePinnedAddress` : `dns.lookup(host, { all: true })`, chaque IP validée
  par `isBlockedIpAddress` (loopback/privée/link-local/CGNAT/0.0.0.0/multicast
  v4 + ::1, ::, fc00::/7, fe80::/10, ff00::/8, IPv4-mappées `::ffff:` — fail
  closed sur forme illisible), connexion via `node:https` avec `lookup` custom
  vers l'IP épinglée (`servername` + `Host` d'origine conservés, anti-rebinding).
  Chaque redirection est re-vérifiée ET re-résolue/re-épinglée.
- Piège : `isBlockedIpAddress` renvoie `true` pour toute chaîne non-IP — ne
  l'appeler que sur des IP littérales (hostname = passer par la résolution DNS).
- Ports injectables (`resolveAddress`, `httpGet`) pour les tests sans réseau.

## C6 — E2E faux fournisseur LLM HTTP

- Spec dédiée `backend/src/__tests__/j10-21-real-llm.e2e.spec.ts` (glob
  `*.e2e.spec.ts`, exclu de la suite par défaut via `testPathIgnorePatterns`,
  lancée par `jest.j10e2e.config.js` + job CI `j10-e2e-real-llm`, mongo:8.0).
- Faux LLM = serveur HTTP local implémentant le contrat `complete` du proxy
  BFF ; `llmCaller` réel par HTTP. 4 scénarios : (a) CRON → tool_call web_fetch →
  completed avec VRAI contenu, trace seq sans trou ; (b) webhook → run ;
  (c) human-input 200 → reprise → completed ; (d) crash entre intention et
  exécution → reprise → completed, 1 seule exécution de l'effet, 0 `[j10-stub]`.
- Pièges : le job de reprise human-input doit conserver `allowedHosts` (la
  route propage désormais l'allowlist du job source) ; `toolCallId` de la
  décision humaine doit être un ObjectId 24-hex ou UUID (contrat zod).

## Pièges transverses

- `afterEach` global des tests backend vide toutes les collections sauf `users`
  → seed du workflow en `beforeEach`, pas en `beforeAll`.
- Le scan « sensitive data » des payloads d'events (haute entropie) peut
  flaguer un faux positif sur un message long mixte casse+chiffre (ex. message
  d'échec de nœud contenant `a1`) — rester concis dans les messages d'erreur de run.
