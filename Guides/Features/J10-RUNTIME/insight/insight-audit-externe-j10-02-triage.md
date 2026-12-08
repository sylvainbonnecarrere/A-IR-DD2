# Triage de l'audit externe (`insight-audit externe-j1-02.md`) — revue indépendante Vibe, 2026-12-08

**Méthode de vérification** : lecture du code + exécution isolée des contrats purs (`npx tsx`
sur `backend/src/domain/agentTurn/agentTurnStateMachine.ts`) + greps ciblés. L'auditeur
avoue ne pas avoir lancé l'app ni la suite ; chaque point reproductible a été re-vérifié ici.
Deux biais corrigés au passage : (1) la CI verte ne couvre que npm 11 — l'incident `npm ci`
npm 10 est traité à part (`erreurs/erreurs-j10-02.md`, fix `69bee5a` + gate
`lockfile-dual-npm-ci`) ; (2) la parité byte-à-byte prouve l'identité des copies, pas leur
justesse — retenu.

## §1 — State machine US-J10-02 : tous les points CONFIRMÉS (reproduits en local)

| # | Point auditeur | Vérification Vibe | Verdict |
|---|---|---|---|
| 1 | `human_input="reject"` exécute quand même l'outil | probe tsx : état `tool_call` + effet `run_tool` émis malgré `reject` — aucune décision `approve\|reject` typée par `toolCallId`, deny-by-default absent (`expectedShape` est documentaire) | **CONFIRMÉ** |
| 2 | même outil+args rappelé plus tard → non exécuté, aucun résultat renvoyé au modèle | probe : dédup par `agentToolCallKey` (nom+args) persistée à vie ; rappel avec nouvel id `tc-2` → passage direct à `call_llm` sans message `tool` pour `tc-2` | **CONFIRMÉ** (dédup doit être par `toolCallId`, et tout appel doit recevoir exactement un résultat, p.ex. `deduplicated`) |
| 3 | outil connu + inconnu dans le même tour → le connu n'a aucun résultat | probe : seul l'inconnu reçoit un message `protocol error` ; le connu est lâché (pending vide, aucun `run_tool`) | **CONFIRMÉ** (règle « un résultat par appel » violée) |
| 4 | `block` puis `unblock` → run figé | probe : `block` depuis `tool_call` est dans la table `AGENT_TURN_ALLOWED_TRANSITIONS` mais **absent de la chaîne `dispatchAgentTurn`** → `throw Unhandled AgentTurn transition` (bug table/dispatch) ; depuis `running`, `unblock` → `running` avec **zéro effet** (rien à exécuter) | **CONFIRMÉ + aggravé** (incohérence table/dispatch) ; `unblock` doit restaurer l'état d'avant (`running` OU `tool_call` avec ses pending) |
| 5 | effets async ni attendus ni interceptés | code : `executeAgentTurnEffects` est `void`/synchrone, handlers → `unknown` ; une promesse rejetée = `unhandledRejection`, jamais routée vers `fail` | **CONFIRMÉ** (executor doit être `async`, `await` chaque effet, try/catch → événement `fail` `errorClass: 'protocol'`) |
| 6 | transcript réduit au texte (toolCallId, blocs signés perdus) | code : `AgentTranscriptMessage.content: string` ; les tool calls sont aplatis en `"tool_calls: name(...)"` ; pas de champ `reasoning`/signature (contrat J9 `UnifiedChatMessage` plus riche) | **CONFIRMÉ** (transcript doit reprendre le format J9 : toolCalls structurés + reasoning signé) |
| 7 | miroir byte-à-byte prouve l'identité, pas la justesse ; préférer `shared/` | retenu comme principe ; dans ce repo (2 tsconfig disjoints, zéro workspace) le miroir + gate reste la solution praticable — **conservé**, avec règle : toute évolution recopiée des 2 côtés (déjà dans insight-02) | **PARTIEL — conservé avec règle** |

## §2 — Contrats US-J10-01 : CONFIRMÉS en lecture de code

| # | Point | Preuve | Verdict |
|---|---|---|---|
| 1 | v1→v2 sur déploiement actif : `active->active` impossible | `WORKFLOW_DEPLOYMENT_ALLOWED_TRANSITIONS.active = ['inactive','paused_error']` → `buildDeploymentActivation` jette si déjà active ; il faut désactiver d'abord (interruption des triggers) | **CONFIRMÉ** — ajouter une transition explicite `active→active` « swap de release » (atomique, journalisée) |
| 2 | nœuds CRON/webhook : chaque nœud de release exige `prototypeId`+`llm` | `ReleaseSnapshotNodeSchema` : `prototypeId`/`prototypeVersion`/`llm` requis, aucun discriminateur `kind` (trigger/event/action inexistants) | **CONFIRMÉ** |
| 3 | `tokensIn` rejeté « donnée sensible » (filtre `includes('token')` sur les clés) ; `Bearer sk-…` dans `message` accepté (valeurs jamais scannées) | `workflowRun.contract.ts:286-321` : blacklist de clés en sous-chaîne + récursion sur clés seules, aucune regex sur les valeurs | **CONFIRMÉ les deux sens** — remplacer par : schéma de payload typé par type d'événement + allowlist des clés métriques (`tokensIn/tokensOut/…`) + détection de patterns secrets dans les valeurs (`sk-`, `Bearer `, haute entropie) |
| 4 | kill switch effacé à l'activation | `buildDeploymentActivation` hardcode `killSwitch: false` | **CONFIRMÉ** — préserver le kill switch ou exiger un acquittement explicite tracé |
| 5 | arête vers nœud inexistant acceptée | `ReleaseSnapshotSchema` n'a aucun `superRefine` référentiel (seul le hash de release est vérifié) | **CONFIRMÉ** — ajouter validation edges→nodes (+ nœuds isolés selon politique) |
| 6 | run cron en mode `interactive` accepté | seules règles : `interactive ⇒ draftRevision`, `cron/webhook/event ⇒ triggerKey` ; rien n'interdit `origin=cron + mode=interactive` | **CONFIRMÉ** — règle : origines autonomes ⇒ `mode: 'production'` |
| 7 | `worker_lost` terminal, retry = nouveau run depuis zéro | table des transitions (`worker_lost: []`), `resolveRunCreation` retry = nouveau `runId` | **CONFIRMÉ tel quel** — c'est un choix de design ; la mitigation prévue est le **replay depuis la trace `seq`** (journal J10-03) avec idempotence des effets (insight-02 §4). À rendre explicite dans le contrat + testé |

## §3 — Trous de backlog : CONFIRMÉS (le plus grave en premier)

| # | Point | Preuve | Verdict |
|---|---|---|---|
| 1 | **Liens du canvas non persistés pour un utilisateur connecté** | front `services/workflowService.ts` : `createEdge/deleteEdge` **jettent** « Deprecated V1… use canonical V2 graph APIs » en authentifié ; backend : seules écritures `WorkflowEdge` = `deleteMany` (suppression) ; seule route V2 = `GET /:id/v2/graph` (lecture). Les liens restent dans l'état React Flow local | **CONFIRMÉ — critique pour J10** (une release figerait un graphe sans liens) → US-J10-15 |
| 2 | aucune US ne définit la sémantique d'exécution du graphe (parcours, données inter-nœuds, branches, échecs) | backlog J10-05 couvre le moteur agentique, pas la traversée du graphe de workflow | **CONFIRMÉ** → US-J10-16 (cœur du moteur, à faire avant les releases) |
| 3 | `draftRevision` absent des modèles Workflow/Node | présent uniquement dans le contrat run J10 + tests | **CONFIRMÉ** → US-J10-15 |
| 4 | pas de boucle agentique serveur (1 tour d'outils puis synthèse) | `llmOrchestrationProxy.ts` : 0 boucle `while` ; les tool calls sont rendus à l'appelant | **CONFIRMÉ** — c'est exactement ce que US-J10-05 construit (la state machine J10-02 en est le cœur) ; garder, mais livrer d'abord une tranche verticale complète (1 agent, 1 outil, 1 run manuel serveur, suivi live) |
| 5 | plafonds J9 par instance non appliqués depuis l'UI (front n'envoyait jamais `agentInstanceId`) | `llmProxyClient` acceptait déjà le champ ; `useAgentChat`/`V2AgentNode` ne le passaient pas | **CONFIRMÉ — CORRIGÉ sur main** (`325504c`, US-J9-25 : threading + garde ObjectId 24 hex + 2 tests ; tsc 0, 174 tests verts) |
| 6 | worker : arrêt définitif sur erreur de dispatch ; un run à la fois | `DurableRunWorker.ts` : `catch → state='stopped'`, « Worker stopped after an error » ; claim unique par poll | **CONFIRMÉ** → US-J10-17 (erreur isolée par run, le worker continue ; concurrence bornée par `maxConcurrentRuns`) |
| 7 | worker dédié perd les événements temps réel (émetteur câblé dans server.ts) | `productionRunWorker.ts` n'importe ni `runVisibility` ni `WebSocketManager` ; `MongoRunVisibilityService` câblé dans `server.ts:350-368` | **CONFIRMÉ** — règle J10 : les événements vont **d'abord à Mongo** (`seq`), le process API fait le relais socket |
| 8 | passerelle Docker n'admet qu'un seul worker actif | `DockerGatewayAdmission.ts:106` : « already has an active worker epoch » | **CONFIRMÉ** — à documenter dans le split embedded/dedicated (J10-11) : un seul epoch actif par gateway, transfert d'epoch explicite |

## §4 — Ordre & méthode

| Point | Verdict |
|---|---|
| Inversion US-J10-12 (egress sandbox L3/L4, « prérequis bloquant runs autonomes ») placé phase 7 APRÈS US-J10-08 (Tim, triggers autonomes, phase 5) | **CONFIRMÉ** — réordonné : US-J10-12 avant US-J10-08 dans le backlog |
| Approche verticale d'abord (1 agent/1 outil/1 run manuel serveur + suivi live, puis 2 agents reliés, puis CRON) | **RETENU** — US-J10-05 livrera d'abord cette tranche verticale complète |
| CI verte insuffisante : fixtures d'approbation ne testent que `approve` ; ajouter tests négatifs + relecture adverse par non-auteur | **RETENU** — règle intégrée : toute state machine/contrat J10 exige des tests négatifs (reject, tool inconnu, transition interdite, hash muté…) + relecture adverse (humain ou agent non-auteur) avant merge |

## Décisions intégrées au backlog J10 (`j10-backlog.md` §11)

- **US-J10-13** (correctif US-J10-02, **bloquant avant US-J10-03**) : approve/reject typé par `toolCallId` (deny par défaut) ; dédup par `toolCallId` + résultat `deduplicated` pour chaque appel ; un résultat exact par tool call (y compris connus quand d'autres inconnus) ; cohérence table/dispatch + `unblock` restaure l'état d'avant ; `executeAgentTurnEffects` async avec routage `fail` ; transcript au format J9 (toolCalls structurés + reasoning signé) ; fixtures approve **et** reject + tests négatifs.
- **US-J10-14** (correctif US-J10-01, **bloquant avant US-J10-03**) : payload événement typé + allowlist métriques + scan valeurs secrets ; kill switch préservé/acquitté ; transition `active→active` swap de release explicite ; validation référentielle edges→nodes ; origines autonomes ⇒ `mode production` ; discriminateur `kind` de nœud (trigger/event/action sans prototype/llm) ; contrat : replay depuis trace `seq` documenté + testé.
- **US-J10-15** : persistance V2 des liens pour utilisateurs connectés + `draftRevision` sur Workflow/Node (avant US-J10-07 releases).
- **US-J10-16** : sémantique d'exécution du graphe (ordre, données, branches, échecs) — cœur moteur, avant releases.
- **US-J10-17** : résilience/concurrence du worker (erreur isolée par run, `maxConcurrentRuns`, events d'abord Mongo puis relais socket, contrainte single-epoch gateway documentée).
- **Réordonnancement** : US-J10-12 (egress) avant US-J10-08 (Tim).
- **US-J9-25** : fait directement sur main (`325504c`).
- **Méthode** : tests négatifs + relecture adverse non-auteur systématiques sur contrats/state machines J10 (ajouté aux règles des prompts).

## Écarté / non pertinent

- « Préférer un dossier `shared/` inclus dans les deux compilations » : infaisable ici (2 tsconfig disjoints, zéro workspace, gate anti-import-croisé) — le miroir byte-à-byte + gate reste la solution ; la règle de double copie est notée (insight-02).
- « worker_lost terminal » comme défaut à corriger maintenant : c'est un choix ; la reprise se fait par replay de trace (US-J10-03/14), pas par réouverture de `worker_lost`.
