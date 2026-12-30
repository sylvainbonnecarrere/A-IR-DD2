# Rapport ARC-2 — Audit de l'orientation J10-RUNTIME
# Feuille de route après J10 — A-IR-DD2 (v2, 15 décembre 2026)

Base : `main` au commit `749e7ae`. Constats issus d'une **lecture du code**, application non exécutée : à reproduire avant correction.

## Décision proposée

**Geler J11-MEDIAS** (2 US, notées non commencées) et ouvrir un jalon **« parcours utilisateur »**. J11-02 ajoute des boutons au bloc agent, que les nouvelles vues vont redessiner. J11 peut reprendre après le lot 3.

## Parcours de référence

dessiner → lier → sauvegarder → tester → activer → déclencher → observer → arrêter

## Règles

1. Un seul lot **produit** à la fois. Une piste **vitrine** (documentation, installation) peut avancer en parallèle tant qu'elle ne touche pas au code applicatif.
2. Un lot est fini quand vous réussissez son scénario **dans l'interface**, rejoué par un test navigateur.
3. Toute nouvelle idée va dans `IDEES.md`, relu entre deux lots.

## Constats

| Constat | Où |
|---|---|
| Liens tracés ni sauvegardés ni rechargés | `WorkflowCanvas.tsx` (`useEdgesState([])`) ; `useWorkflowData.ts` non importé |
| Tests simulés sans `J10_EFFECT_HANDLERS=wired`, variable absente de `.env.example` et du README | `server.ts`, `stubAgentTurnEffectHandlers.ts` |
| Aucun appel d'activation dans l'interface ; aucune route d'arrêt simple | `j10RuntimeService.ts`, `j10WorkflowDeployments.routes.ts` |
| Déclencheur non créable à l'écran (palette non montée, page Tim provisoire) | `NodePalette.tsx`, `TimEventsPage.tsx` |
| « En direct » exige une release active, que l'interface ne permet pas de créer | `CanvasModeSelector.tsx` |
| En supervision, même bloc agent qu'en atelier, plus un badge | `RuntimeWorkflowNodeRenderer.tsx` |
| « Workflow actif » désigne le workflow ouvert | `i18n/fr.ts`, `workflow_card_active` |
| Modèles locaux refusés en autonome (`LOCAL_MODEL_NOT_ALLOWED`) | `workflowRelease.contract.ts` |

## Tester l'automatisation chez soi

Aucun serveur de production n'est requis d'après le code. Conditions :

- MongoDB démarré ;
- `J10_EFFECT_HANDLERS=wired` dans `backend/.env` ;
- un modèle **cloud**, clé enregistrée dans le coffre ;
- un déclencheur CRON, à créer aujourd'hui par l'API (`/v2/nodes`), puis release et activation par l'API ;
- pour un webhook venant d'Internet, un tunnel vers la machine.

**Premier livrable :** un script `scripts/local-activation` qui fait cet enchaînement et affiche le run obtenu.

**Décision à prendre :** autoriser les modèles locaux en autonome quand le serveur peut les joindre (option explicite, liste d'adresses autorisées).

## Carte du workflow : trois vues

| Vue | Couleur et repère | Contenu d'un node | Actions |
|---|---|---|---|
| Atelier | bleu, « brouillon » | configuration, chat, dernier résultat et erreur de test | éditer, tester |
| En direct | vert, « autonome » | état, action en cours, durée, tokens, erreurs, accès aux logs | lecture seule, décider, arrêter |
| Historique | gris, date du run | entrées, sorties, coût de la version exécutée | consulter, rejouer |

Surcouches : rouge pour erreur ou arrêt d'urgence, orange pour attente humaine. Toujours couleur **et** texte ou icône.

- Deux rendus de node (conception et observation) dans un même cadre : revoir la règle « `V2AgentNode` inchangé ».
- Ouvrir un workflow actif mène à « En direct ». Passer en Atelier affiche « la version active continue de tourner ».
- En tête de vue : prochain déclenchement, runs du jour, erreurs.
- Migrer d'abord `reactflow` 11 vers `@xyflow/react` 12.
- Tokens : `LlmUsageMetric` a déjà `agentInstanceId` et `runId` ; vérifier que les runs J10 les renseignent.

## Page Gestion des workflows : un poste de pilotage

- Bandeau global : workflows actifs, nouveaux runs depuis la dernière visite, erreurs, validations en attente, tokens (24 h, 7 j), fichiers produits.
- Par workflow : état, interrupteur « Autonome », bouton « Ouvrir » (distincts), nombre d'agents, dernier run, taux de succès, prochain déclenchement.
- Tri : ce qui demande une action en premier.
- Serveur : `GET /api/j10/overview`, agrégé, filtré par utilisateur.

États : Manuel, À compléter, Prêt, Actif, En erreur, Arrêt d'urgence, plus le marqueur « Modifications non publiées ».

## Lots produit

| Lot | Contenu | Scénario de fin |
|---|---|---|
| 0 Socle vrai | arêtes persistées, bandeau « SIMULATION », script d'activation locale, SSRF `lmstudio` / `local-llm`, libellé « Ouvert » | deux agents liés survivent au rechargement ; un run CRON réel tourne chez vous |
| 1 Activer | état d'automatisation, route d'arrêt, node CRON, interrupteur | activer et arrêter sans toucher à l'API |
| 2 Carte | migration React Flow, trois vues | comprendre l'état en un coup d'œil, lire l'erreur d'un node |
| 3 Pilotage | page Gestion | repérer le workflow en échec depuis une seule page |
| 4 Relations | liens de flux et liens de capacité (décision écrite d'abord), conditions, jonctions | branchement et jonction rejoués |
| 5 Outils et nodes | tests des fonctions natives, registre multi-outils, registre de types de nodes | ajouter un node sans modifier le canvas |
| 6 Connecteurs | sécurité (cookie HttpOnly, CSP), MCP, Telegram vers Notion, WhatsApp, skills | un message entrant produit une écriture validée |

Avant toute exposition en production : pare-feu egress installé en staging et checklist du TODO.

## Piste vitrine

### V1 — README honnête (tout de suite)

En anglais, court :

1. Une phrase de présentation et l'état du projet.
2. Démarrage rapide.
3. Ce qui fonctionne aujourd'hui, et ce qui est prévu. Retirer les captures d'écrans simulés.
4. Choix d'ingénierie : coffre et proxy, file durable, sandbox, anti DNS rebinding, CI.
5. Schéma d'architecture.
6. Mon rôle : pilotage d'une équipe d'agents, arbitrages, revues, ce que j'ai appris.
7. Liens vers `docs/documentation.md`.

Ajouter `LICENSE`.

### V2 — Installation en une commande

`docker compose up` : MongoDB, backend, frontend, secrets générés au premier lancement, ports liés à `127.0.0.1`.

- Profil « démo » sans monter le socket Docker (il donne un accès root à l'hôte) : fonctions utilisateur désactivées.
- Profil « complet » documenté à part.
- Ensuite, un devcontainer pour essayer dans GitHub Codespaces.

### V3 — Démonstration (après le lot 2)

GIF ou vidéo courte du parcours de référence en tête de README.

### Documentation

```
README.md                 vitrine
docs/documentation.md     référence détaillée
docs/install.md
docs/architecture.md
docs/decisions/           décisions durables, une par fichier
docs/roadmap.md           ce fichier
docs/archive/             historique de Guides/
```

- Une seule source par sujet ; les journaux de revue ne sont pas de la documentation.
- Attention : `scripts/ci/guard-gateway-egress.mjs` et `scripts/audit-workflow-architecture.ts` lisent des chemins sous `Guides/`. Les adapter dans la même PR que le déplacement.

## Message à transmettre à l'architecte

```
J10 est livré côté moteur, mais la recette utilisateur n'est pas passée.

Constats (à reproduire avant de corriger) : liens du canvas non persistés ;
aucune activation possible depuis l'interface ; tests simulés par défaut ;
vue « En direct » inatteignable ; README muet sur J10_EFFECT_HANDLERS.

Je veux tester l'automatisation sur mon serveur local. Si quelque chose
l'empêche, cite le code qui le bloque et propose la correction.

J11 est gelé. Prépare le lot 0 uniquement : plan, scénario utilisateur,
hors périmètre, preuve attendue. Aucun code avant mon accord.

Définition de fini : je réussis le scénario à l'écran.
```

## Tri de `Guides/60-suivi` (ex-`Guides/TODO`)

| Élément | Lot |
|---|---|
| E2E 422 `WEB_FETCH_NOT_ALLOWED` | 0 |
| `armed` par trigger, URL de test webhook | 1 |
| Données épinglées, point d'arrêt, live/injected | après 4 |
| E2E `web_fetch` allowlisté | 5 |
| `apiKey` sur `llm-configs`, CSP, cookie HttpOnly | avant 6 |
| Pare-feu egress staging, checklist prod | avant production |
| CodeQL, Dependabot, clôture doc J9 | au fil de l'eau |
| J11-MEDIAS | après 3 |
| egress par run, majors eslint/jest, Firecracker | en attente |

|---|---|---|---|
| Workflow manuel, sans trigger | **Atelier** | Édition, chat, tests de nœuds et run complet | Non configurée |
| Triggers préparés, workflow non déployé | **Atelier** | Identique au manuel, avec prévisualisation des triggers | Configurée, inactive |
| Workflow déployé | **Supervision** | Observation de la release ; édition du brouillon dans un mode séparé | Active |

Un workflow déployé ne doit jamais interdire de modifier ou tester son brouillon. À
l'inverse, une interaction dans le brouillon ne doit jamais envoyer d'ordre arbitraire
à un run de production. Le seul cas d'interaction autorisée avec un run autonome est
une étape explicitement définie comme attente humaine (`waiting_human`).

## 2. État factuel du projet

### 2.1. Ce qui est déjà solide

#### Persistance et reprise

Le projet possède déjà :

- une queue MongoDB durable pour les exécutions d'outils ;
- un claim atomique avec lease ;
- le renouvellement et la perte de lease ;
- la quarantaine de reconstruction ;
- le fencing et le verrouillage de workspace ;
- l'idempotence des commandes de run ;
- le retry par nouveau `executionId` ;
- des tests de reprise, duplication, abandon et perte de worker.

Ces briques doivent être réutilisées comme infrastructure, mais pas comme modèle métier d'un workflow complet.

#### Sécurité

Le socle J8/J9 apporte des prérequis indispensables :

- Credential Vault write-only ;
- proxy LLM serveur ;
- absence de clé API dans le navigateur ;
- validation Zod des contrats ;
- budgets LLM par instance ;
- normalisation des requêtes providers ;
- WebSocket authentifié avec vérification d'ownership du workspace.

J10 ne doit contourner aucun de ces contrôles.

#### Observabilité

Le dépôt contient déjà :

- un contrat `runtime:event` versionné ;
- une diffusion Socket.IO vers une room vérifiée ;
- un store Zustand d'observation runtime ;
- une synchronisation REST autoritaire ;
- un mécanisme de replay visuel indirect par relecture des runs.

Il serait contre-productif d'ajouter immédiatement une architecture SSE parallèle.

### 2.2. Les limites qui bloquent un runtime agentique

#### La queue existante est spécialisée

`UserToolRun` représente l'exécution d'une fonction Python/TypeScript. Elle contient :

- un `toolId` ;
- un hash de code ;
- un runtime d'exécution ;
- une politique sandbox ;
- des artifacts ;
- un état terminal.

Ce n'est pas le bon agrégat racine pour :

- un graphe multi-nœuds ;
- une boucle agentique ;
- une conversation multi-tour ;
- un checkpoint entre tours ;
- un webhook ou un cron ;
- une attente humaine ;
- plusieurs outils exécutés séquentiellement ou en parallèle.

`UserToolRun` doit devenir un sous-agrégat ou une activité enfant d'un futur `WorkflowRun`, pas absorber toute la responsabilité du workflow.

#### La boucle agentique est encore front

`runAgentLoop` est appelé par `V2AgentNode` et `useAgentChat`. Les conséquences sont directes :

- fermer l'onglet interrompt l'interaction ;
- un cron ou webhook ne peut pas lancer l'agent ;
- la reprise après crash navigateur n'est pas possible ;
- le comportement du live et du background diverge.

Le fait que certains runs d'outils soient persistés ne change pas cette limite.

#### `isActive` est déjà pris

`isActive` est utilisé pour :

- sélectionner le workflow courant ;
- désactiver les autres workflows lors de la sélection ;
- choisir le dernier espace de travail ;
- réparer l'état de l'utilisateur ;
- exposer un « workflow actif » dans l'interface.

Le backend exige donc aujourd'hui implicitement un seul `isActive=true` par utilisateur, alors que plusieurs workflows autonomes devraient pouvoir être activés simultanément.

Réinterpréter ce champ comme « déployé en production » serait une régression grave.

#### Le verrou workspace est trop large

Le verrou actuel évite deux exécutions concurrentes qui modifient le même workspace de fonction. J10 doit permettre :

- plusieurs workflows actifs ;
- plusieurs runs du même workflow ;
- plusieurs tentatives indépendantes.

Le verrou global « un run par workspace » ne doit pas devenir le verrou global « un run par workflow ». Les verrous J10 doivent être placés au niveau de la ressource réellement en mutation :

- run ;
- step ;
- agent instance ;
- workspace de build ;
- fichier/artifact ;
- opération externe idempotente.

## 3. Analyse critique du document `BEFORE-BEGINNING.md`

### 3.1. Recommandations validées

| Recommandation | Avis |
|---|---|
| `Draft` + `WorkflowRelease` immuable | **Validée, critique** |
| Un moteur de comportement partagé live/background | **Validée** |
| Blocage du localhost client en background | **Validé** |
| File MongoDB et leases plutôt que Redis | **Validé** |
| Budgets et garde-fous | **Validés, mais à renforcer** |
| Séparation API/worker | **Validée comme mode de déploiement, non comme urgence de performance prouvée** |
| Store Zustand spécialisé par nœud | **Validé** |

### 3.2. Recommandations à corriger

#### « Ajouter un booléen isActive »

**Rejeté.**

Il faut migrer la sémantique :

- `isSelected` ou `currentWorkflowId` : sélection de l'UI ;
- `deployment.status` : état opérationnel autonome ;
- `activeReleaseId` : version réellement publiée ;
- `WorkflowRun.status` : état d'une exécution.

Ces quatre concepts ne doivent pas partager un booléen.

#### « Journal dans `agent_journals`, puis observation »

**Partiellement rejeté.**

`agent_journals` est adapté aux messages, résultats et médias liés à un agent. Il n'est pas le bon journal de contrôle distribué d'un run.

Il faut un journal de domaine spécifique :

- `WorkflowRun` : état et progression ;
- `WorkflowRunEvent` : événements ordonnés par `seq` ;
- `WorkflowRunStep` : checkpoint de l'activité ;
- `AgentJournal` : contenu conversationnel et médias liés à l'instance.

#### « SSE pour l'observation »

**À remplacer par extension du canal existant.**

Le SSE reste utile pour streamer la réponse d'un appel LLM. Pour observer le graphe complet, le Socket.IO actuel est plus cohérent car le frontend possède déjà :

- authentification JWT ;
- room par workspace ;
- filtrage ownership ;
- reconnexion ;
- événements runtime typés ;
- relecture REST autoritative.

Contrat recommandé :

1. lecture REST du snapshot du run ;
2. abonnement Socket.IO à la room du workflow ;
3. événements durables numérotés avec `seq` ;
4. endpoint REST `events?afterSeq=...` pour replay après reconnexion ;
5. WS utilisé comme notification immédiate, jamais comme seule source de vérité.

#### « Un seul AgentLoopEngine 100 % backend »

**Trop absolu.**

Il faut un seul modèle d'exécution et une seule machine à états, mais pas nécessairement un seul processus d'inférence :

- providers cloud : appel backend via BFF et Vault ;
- sandbox tools : exécution backend dans le runner ;
- modèle local serveur : exécution backend si le host est joignable par le backend ;
- modèle loopback du poste utilisateur : exécution interactive temporaire dans le navigateur.

Le workflow de production doit refuser une release contenant un `executionLocus: 'browser'`.

#### « CPU saturé car API + worker dans le même processus »

Le risque existe, mais la preuve est insuffisante pour imposer un worker externe immédiat. Les appels LLM, Docker et Mongo sont principalement asynchrones. Le vrai risque apparaît avec :

- transformations CPU ;
- sérialisation de gros payloads ;
- graphes volumineux ;
- concurrence élevée ;
- traitement de nombreux triggers.

La bonne réponse est une séparation déployable dès le code :

- point d'entrée `server` ;
- point d'entrée `worker` ;
- démarrage `embedded` uniquement en développement ou petit déploiement ;
- mode `dedicated` en production et tests de charge.

### 3.3. Retours de l'architecte collaborateur — validation qualifiée

La seconde revue est alignée avec le rapport ARC-1. Les cinq rectifications
acceptées par l'auditeur confirment le cadrage :

1. WebSocket + REST `afterSeq` comme canal d'observation résilient ;
2. journal de contrôle runtime séparé de `agent_journals` ;
3. exception `executionLocus: 'browser'` uniquement en Atelier ;
4. terminologie Atelier / Supervision ;
5. médias, voix et migration Mongoose 9 hors du cœur J10-RUNTIME.

Les trois garde-fous proposés sont également retenus, avec les qualifications
ci-dessous pour les rendre compatibles avec la séparation actuelle du frontend et
du backend.

#### A. Une seule machine de décision pour les tours agentiques

L'objectif n'est pas de dupliquer une boucle front et une boucle backend. Il faut
extraire une fonction ou une machine de transition pure couvrant les décisions
communes :

- réponse finale ou nouvel appel d'outil ;
- validation des tool calls ;
- déduplication ;
- construction du prochain transcript ;
- limite de tours ;
- distinction erreur provider / erreur protocole / erreur outil ;
- classification terminale ou continuation.

Cette logique doit être un **module partagé réellement compilable des deux côtés**,
sans import de DOM, Express, Mongoose, fetch, filesystem ou secret.

Contrainte de packaging : les `tsconfig` front excluent aujourd'hui `backend/` et le
backend compile uniquement sous sa propre racine. Il ne suffit donc pas de placer un
fichier dans `backend/src/domain/` puis de l'importer depuis le front. La solution
doit être :

- un package/workspace TypeScript partagé, ou ;
- une cible de code source commune explicitement incluse dans les deux builds.

Le packaging retenu devra exposer uniquement des contrats et fonctions pures. Les
effets restent des ports injectés :

```text
AgentLoopReducer / AgentTurnStateMachine
  -> ServerAgentStepRunner : proxy LLM + tool queue + checkpoint Mongo
  -> BrowserLocalModelRunner : localhost + proxy tool backend + run interactif
```

Les outils Python/TypeScript, API, bases de données et médias ne sont jamais exécutés
directement dans le navigateur. Le runner navigateur appelle la route canonique de
run de l'application avec ownership, validation, budget et sandbox.

La logique partagée doit être testée indépendamment :

- frontend et backend consomment les mêmes fixtures de transitions ;
- un provider donné ne change pas la séquence de machine à états ;
- les divergences sont limitées aux adaptateurs LLM et aux ports d'effets.

#### B. Isolation filesystem par run et publication explicite

`maxConcurrentRuns > 1` ne peut pas partager un `outputRoot` mutable. Il faut toutefois
éviter une copie complète et coûteuse de tout le workspace.

Disposition recommandée :

```text
workspace/<workflowId>/
  source/                 # immutable ou versionné ; jamais écrit par le run
  build/tools/<hash>/     # cache partagé par hash de contenu
  runs/<runId>/
    input/                # snapshot strictement nécessaire, si applicable
    scratch/              # espace temporaire du run
    output/               # artefacts produits par ce run
    checkpoint/           # métadonnées reconstruction non secrètes
```

Règles :

- `source/` est lu en lecture seule par un run ;
- le cache `build/` est adressé par hash de contenu et reste partagé ;
- deux runs ne partagent jamais un `scratch/` ou un `output/` mutable ;
- les chemins d'artefact stockés dans `UserToolRun` sont relatifs à
  `runs/<runId>/output/` ;
- une collision de publication globale est impossible : la publication vers le
  catalogue ou le workspace média est une phase séparée et atomique ;
- les endpoints de lecture/téléchargement n'acceptent qu'un artefact appartenant au
  `runId` autorisé ;
- la suppression/rétention respecte la racine du run sans pouvoir supprimer les
  assets partagés.

Le changement ne doit pas être approximé par un simple préfixe dans l'UI : les services
de provisioning, exécution, listing, download, publication et retention doivent tous
résoudre le même `RunWorkspace` canonique.

#### C. Overlay runtime séparé de `V2AgentNode`

Le bloc d'affichage runtime doit être un composant wrapper externe, branché sur des
sélecteurs Zustand par `nodeId`.

Architecture recommandée :

```text
RuntimeWorkflowNodeRenderer
  -> V2AgentNode
  -> RuntimeNodeOverlay
       -> status / coût / erreur
       -> waiting_human action
       -> run / step metadata
```

Le `nodeTypes` React Flow pointe vers le wrapper, mais le composant historique n'est
pas enrichi avec une nouvelle responsabilité métier. `RuntimeNodeOverlay` reste
présentationnel :

- il sélectionne l'état d'un nœud ;
- il affiche badges, erreurs et commandes ;
- il transmet une intention à un hook/service de commande.

L'overlay ne décide jamais une transition de run et n'appelle pas directement le
repository. Les commandes d'approbation, arrêt, retry ou reset passent par le
contrat serveur.

L'overlay doit être testable sans monter `V2AgentNode` en profondeur, notamment pour :

- édition dans l'Atelier ;
- Supervision d'un run courant ;
- historique d'un run terminé ;
- `waiting_human` ;
- erreur ou quarantaine.

## 4. Modèle architectural recommandé

### 4.1. Trois axes distincts

### Axe A — édition

| Objet | Responsabilité |
|---|---|
| `WorkflowDraft` | graphe mutable édité dans le canvas |
| `currentWorkflowId` | workflow actuellement sélectionné par l'utilisateur |
| `draftRevision` | révision optimiste du brouillon |

### Axe B — publication et déploiement

| Objet | Responsabilité |
|---|---|
| `WorkflowRelease` | snapshot immuable exécutable |
| `WorkflowDeployment` | active, inactive ou en erreur |
| `activeReleaseId` | release utilisée par les nouveaux triggers |

### Axe C — exécution

| Objet | Responsabilité |
|---|---|
| `WorkflowRun` | occurrence d'exécution du workflow |
| `WorkflowRunStep` | état d'un nœud ou d'un tour agentique |
| `WorkflowRunEvent` | événements ordonnés et rejouables |
| `UserToolRun` | exécution sandbox d'une fonction enfant |
| `AgentTurnStateMachine` | transitions pures du tour agentique partagées |
| `RunWorkspace` | entrée figée, scratch et sorties isolés d'un run |

### 4.2. Machine à états du déploiement

```text
not_configured ──prepare automation──> inactive
       │                                  │
       │                                  └─activate(vX)──> active
       │                                                   │
       │                                                   ├─deactivate──> inactive
       │                                                   │
       │                                                   └─failure────> paused_error
       │                                                                 │
       └─ no autonomous trigger: manual runs remain allowed ──────────────┘
                            rollback/fix -> inactive
```

États recommandés :

```ts
type WorkflowDeploymentStatus =
  | 'not_configured'
  | 'inactive'
  | 'active'
  | 'paused_error';
```

Règles :

- `not_configured` : aucun trigger ni tâche autonome ; les runs manuels restent disponibles ;
- `inactive` : aucun nouveau trigger accepté ;
- `active` : nouveaux triggers autorisés pour `activeReleaseId` ;
- `paused_error` : le système a suspendu automatiquement les nouveaux runs ;
- la désactivation laisse par défaut les runs en cours finir proprement ;
- une désactivation forcée crée une demande d'annulation sur chaque run ;
- changer de brouillon n'arrête jamais une release active.

### 4.3. Machine à états d'un run

```ts
type WorkflowRunStatus =
  | 'queued'
  | 'running'
  | 'waiting_human'
  | 'blocked'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timed_out'
  | 'worker_lost'
  | 'quarantined';
```

Chaque transition doit :

- être explicitement autorisée ;
- porter une cause ;
- être vérifiée en écriture avec une condition MongoDB ;
- être accompagnée d'un événement durable.

Un retry crée un nouveau `runId`. Il ne remet jamais un run terminal en `queued`.

### 4.4. Contenu du snapshot immuable

`WorkflowRelease` doit figer :

- les nœuds et edges ;
- la configuration résolue des instances ;
- les versions de prototypes utilisées ;
- les versions ou hashes des outils ;
- les capabilities autorisées ;
- le provider, le modèle et le descripteur de modèle ;
- les garde-fous web_fetch ;
- le locus d'exécution ;
- les budgets ;
- les timeouts ;
- la politique réseau ;
- les références de secrets, jamais les secrets eux-mêmes.

Les références de code et d'assets doivent être reconstructibles sans lire une
version mutable du brouillon. Pour cela, la release pointe vers :

- un hash/version d'outil ;
- un artefact de build content-addressed ;
- un snapshot d'asset partagé, lorsque cet asset n'est pas intrinsèquement immuable.

Le chemin `workflow/source/` ne suffit pas comme preuve de version si l'utilisateur
continue de modifier le draft pendant que la release s'exécute.

La release doit avoir :

- un `version` monotone par workflow ;
- un `contentHash` stable ;
- une date de création ;
- l'auteur ;
- le résultat de validation ;
- un `compatibilitySchemaVersion`.

### 4.5. Lancement des runs

Sources d'entrée :

```ts
type WorkflowRunOrigin =
  | 'manual'
  | 'interactive_test'
  | 'cron'
  | 'webhook'
  | 'event'
  | 'agent_delegation';
```

Chaque run porte :

- `workflowId` ;
- `releaseId` pour les runs autonomes ;
- `draftRevision` pour les tests interactifs ;
- `ownerUserId` ;
- `origin` ;
- `triggerKey` ;
- `idempotencyKey` ;
- `mode: 'production' | 'interactive'` ;
- les politiques et budgets figés.

`triggerKey` est obligatoire pour cron, webhook et événements. Il doit être unique avec une contrainte MongoDB.

### 4.6. Checkpoints

La reprise doit avoir une granularité utile, idéalement au tour LLM :

1. entrée du run persistée ;
2. step courant persisté ;
3. appel LLM effectué ;
4. réponse structurée persistée ;
5. `tool_call` persisté avant exécution ;
6. résultat du tool persisté ;
7. prochaine transition calculée ;
8. événement publié.

Pour une opération externe, l'idempotence doit être déléguée au service externe lorsqu'il le permet. Une clé locale `(runId, toolCallId)` ne prouve pas que l'effet externe n'a pas été appliqué.

Si le résultat externe est incertain, le run doit passer en `quarantined`, pas être silencieusement relancé.

## 5. Modèle d'usage, fenêtres et comportement du canvas

### 5.1. Deux vues stables, et non trois produits

L'application doit conserver un seul canvas technique avec deux vues explicites :

```ts
type WorkflowCanvasView = 'atelier' | 'supervision';
```

Ces deux vues partagent :

- le composant React Flow ;
- le rendu des nœuds ;
- les journaux ;
- le système de notifications ;
- la charte graphique.

Elles ne partagent pas la même source de vérité affichée :

| Vue | Source affichée | Édition | Interaction | Durabilité |
|---|---|---:|---|---|
| **Atelier** | `WorkflowDraft` | Oui | Oui, run manuel/test | Tant que le backend persiste le run ; le loopback dépend du navigateur |
| **Supervision** | `WorkflowRelease` active | Non | Observation + approbations définies | Indépendante du navigateur |

La terminologie « live » doit disparaître comme catégorie globale : elle désigne
aujourd'hui à la fois l'interaction, le temps réel et l'exécution autonome. Dans
l'interface, utiliser uniquement :

- **Atelier** : « modifier et tester » ;
- **Supervision** : « voir les automatisations en cours » ;
- **Activer l'automatisation** : publier puis écouter les triggers ;
- **Arrêter l'automatisation** : cesser de produire de nouveaux runs.

### 5.2. Variables d'état canonique

```ts
interface WorkflowViewContext {
  selectedWorkflowId: string;
  canvasView: 'atelier' | 'supervision';
  automationStatus: 'not_configured' | 'inactive' | 'active' | 'paused_error';
  draftRevision: number;
  activeReleaseId?: string;
  observedRunId?: string;
}
```

`canvasView` est une préférence de navigation, pas un état métier. Elle ne doit jamais
être stockée dans `WorkflowRelease`. Elle peut être mémorisée par workflow dans le
store d'UI pour préserver le dernier choix de l'utilisateur.

Exception importante : si le statut passe de `active` à `inactive` ou
`not_configured`, une vue `supervision` reste temporairement accessible pour les
runs historiques, mais la destination principale redevient `atelier`.

### 5.3. Cas 1 — workflow manuel sans automatisation

C'est le cas testé aujourd'hui et il doit rester le chemin principal.

Comportement :

- la carte s'ouvre en **Atelier** ;
- le graphe courant est le brouillon ;
- les nœuds, agents et edges sont éditables ;
- l'utilisateur peut :
  - converser avec un agent ;
  - lancer un nœud isolé ;
  - injecter des données de test ;
  - lancer un run manuel complet ;
  - arrêter ou relancer son run ;
- l'absence de trigger n'est pas présentée comme une configuration incomplète ;
- aucun bouton d'activation ne doit être proéminent tant qu'aucun mécanisme autonome
  n'existe.

Libellé recommandé :

> **Mode actuel : Atelier — utilisez et testez votre workflow à la main.**

Une action secondaire « Ajouter une automatisation » conduit vers Tim. Cela conserve
la simplicité du parcours débutant.

### 5.4. Cas 2 — automatisation préparée mais inactive

C'est le même workflow, avec un ou plusieurs triggers configurés.

Comportement :

- la carte continue de s'ouvrir en **Atelier** ;
- les déclencheurs sont affichés dans le graphe ou dans un bandeau compact ;
- chaque trigger porte explicitement `Inactif` ;
- aucun cron, webhook ou event externe ne produit un run ;
- les tests manuels restent disponibles et n'activent pas les triggers ;
- un bouton principal propose **Activer l'automatisation** ;
- avant activation, un panneau de validation résume :
  - les triggers concernés ;
  - les agents/providers ;
  - les budgets ;
  - les modèles non autonomes ;
  - les permissions ou guardrails manquants.

Libellé recommandé :

> **Automatisation prête — elle ne démarrera qu'après votre activation.**

Si un run manuel est en cours, l'activation doit soit :

- l'interdire temporairement pour éviter un budget ou un état ambigu ;
- soit l'autoriser sans interaction sur l'état du run manuel.

Recommandation : interdire l'activation tant qu'un run manuel modifiant les mêmes
ressources est actif. C'est la règle la plus compréhensible pour tous les niveaux.

### 5.5. Cas 3 — automatisation active

L'ouverture normale depuis la page de gestion doit présenter la **Supervision**.

Le canvas affiche :

- la release actuellement active, pas le brouillon ;
- l'identifiant lisible de version, par exemple `v3` ;
- le prochain trigger prévu, s'il existe ;
- le dernier run ;
- un run courant sélectionné ;
- les nœuds illuminés ou marqués selon l'état ;
- une mention claire `Version active — lecture seule`.

Cette règle s'applique au run courant. Si l'utilisateur sélectionne un run historique
lié à une ancienne release, le graphe affiché doit provenir de la `releaseId` du run
observé. L'interface indique alors explicitement :

> **Historique v2 — l'automatisation actuelle utilise v3.**

Le run historique ne doit jamais être superposé visuellement à un graphe de release
différent.

Les actions autorisées :

- choisir un run en cours ou historique ;
- arrêter un run, si la politique l'autorise ;
- relancer un run terminal selon les règles métier ;
- approuver ou compléter une étape `waiting_human` ;
- consulter les entrées, sorties, coûts et erreurs autorisées ;
- ouvrir la documentation ou le détail d'un trigger.

Les actions interdites :

- déplacer ou supprimer un nœud de la release ;
- modifier un prompt de release en place ;
- connecter ou déconnecter des edges ;
- envoyer un message libre à un agent de production ;
- démarrer arbitrairement un run de test sur la release.

### 5.6. Modifier et tester pendant qu'une automatisation est active

La transition doit être une action explicite, visible en permanence :

> **Modifier & tester le brouillon**

Elle bascule le canvas vers l'**Atelier**, avec :

- le draft courant ;
- un badge indiquant si la version diverge de la release active ;
- le statut de la production dans un bandeau non intrusif ;
- un run interactif distinct ;
- aucun impact sur les triggers en cours.

Les modifications du draft ne modifient jamais la release active. Pour les déployer,
l'utilisateur doit repasser par :

1. validation ;
2. création d'une nouvelle release ;
3. activation atomique ;
4. remplacement de `activeReleaseId`.

Pour un expert, un changement compatible peut proposer une bascule immédiate. Pour
un débutant, la formulation reste :

> **Mettre à jour l'automatisation avec ces modifications**

Le système doit expliquer que la version active continue jusqu'à cette validation.

### 5.7. Interaction avec une exécution active

Il faut distinguer trois types d'interaction afin d'éviter les confusions :

| Interaction | Vue | Effet |
|---|---|---|
| Discussion/test avec un agent | Atelier | Crée un run interactif indépendant |
| Approbation ou saisie attendue | Supervision | Répond à un run autonome existant |
| Annulation / relance / reset | Supervision | Commande un run explicitement identifié |

Une approbation humaine n'est pas un contournement du mode lecture seule : le nœud
doit déclarer son contrat d'entrée. Une réponse utilisateur n'est acceptée que si le
run est réellement `waiting_human` avec le `stepId` correspondant.

### 5.8. Que montrer lorsqu'aucun run autonome n'est en cours ?

Le mode Supervision ne doit pas afficher un écran vide.

Affichage recommandé :

- graphe de la release active, au repos ;
- état global `Actif — en attente d'un déclencheur` ;
- heure du prochain cron connu ;
- dernier événement de webhook ou trigger ;
- lien vers le dernier run ;
- commandes `Modifier & tester` et `Arrêter`.

Le canevas ne doit simuler aucune exécution pendant cette attente.

### 5.9. Modèle simple pour débutants, détails progressifs pour experts

Le même modèle doit servir tous les profils.

#### Vue débutant

Un encart unique dans la toolbar :

```text
[ Atelier | Supervision ]     Automatisation : Inactive/Active     [ action principale ]
```

Seulement les actions utiles sont visibles :

- `Utiliser maintenant` ;
- `Activer l'automatisation` ;
- `Modifier & tester` ;
- `Voir l'activité`.

Les termes `release`, `lease`, `seq`, `fencing` et `snapshot` restent dans les détails
techniques et ne doivent pas être requis pour comprendre l'écran.

#### Vue expert

Un panneau repliable ajoute :

- release active et hash ;
- choix du run observé ;
- origine du trigger ;
- révision du draft ;
- budgets consommés ;
- événements ordonnés ;
- leases et état worker ;
- diagnostics de quarantaine.

La complexité est donc progressive, sans créer deux systèmes ni deux identités
visuelles.

### 5.10. Page de gestion des workflows

La page de gestion doit afficher chaque workflow avec deux badges indépendants :

1. le badge `Sélectionné` pour le workflow courant ;
2. le badge d'automatisation :
   - `Manuel` ;
   - `Automatisation inactive` ;
   - `Automatisation active` ;
   - `En pause après erreur`.

Le bouton doit devenir `Ouvrir`, pas `Actif`.

Le clic `Ouvrir` choisit la vue par règle :

| État | Destination |
|---|---|
| `not_configured` | Atelier |
| `inactive` | Atelier |
| `active` | Supervision |
| `paused_error` | Supervision avec panneau d'erreur |

Le fait de sélectionner un workflow ne doit jamais activer son automatisation.

### 5.11. Règles d'activation et de désactivation

Une activation utilisateur correspond à une transaction de haut niveau :

1. validation du brouillon ;
2. création du snapshot immuable ;
3. activation atomique sur cette nouvelle release.

La publication interne reste un détail d'architecture. Aucun écran débutant ne doit
obliger à comprendre la différence entre « publier » puis « activer ».

La désactivation normale :

- ferme immédiatement l'arrivée de nouveaux triggers ;
- laisse les runs déjà créés se terminer ;
- affiche leur nombre restant ;
- propose une action distincte `Arrêter les runs en cours`.

La désactivation d'urgence :

- envoie une demande d'annulation ;
- attend la preuve d'arrêt ;
- ne prétend jamais que le système est arrêté avant confirmation.

### 5.12. Modèles locaux

Un modèle loopback reste utilisable en Atelier :

- tant que le navigateur est ouvert ;
- avec une mention `Exécution sur cet appareil` ;
- sans promesse de reprise durable.

Avant activation d'une automatisation, le validateur affiche une erreur ou bloque si
une release dépend d'un loopback inaccessible au serveur. Une exception n'est admise
que si une passerelle serveur est explicitement configurée.

## 6. Runners et séparation des processus

Le terme « runner » ne doit pas désigner un seul objet tout-puissant.

Architecture recommandée :

```text
WorkflowCoordinator
  -> AgentStepRunner
       -> LLM Provider Adapter
       -> ToolRunner
            -> UserToolRun queue
            -> Docker / Native / future Firecracker
  -> TriggerDispatcher
       -> Cron scheduler
       -> Webhook handler
       -> Event handler
```

Principes :

- le coordinateur ne connaît pas Docker ;
- le provider LLM ne connaît pas Express ;
- la persistance passe par des repositories ;
- les effets externes déclarent leur politique d'idempotence ;
- les runners exposent capacité, readiness, cancellation et quarantine.

En production :

- `server` sert HTTP, SSE LLM et Socket.IO ;
- `worker` consomme les jobs durables ;
- `scheduler` évalue les échéances ou un worker spécialisé tient le leadership.

En développement :

- les trois peuvent être embarqués dans le même processus pour simplifier l'installation ;
- une variable de mode explicite détermine le comportement.

## 7. Triggers

### 7.1. Webhooks

Contrat minimal :

- endpoint stable par hook ;
- validation HMAC/signature ;
- version de payload ;
- limite de taille ;
- rate limiting ;
- stockage minimal du payload ;
- clé d'idempotence de livraison ;
- réponse rapide `202 Accepted` ;
- création atomique d'un `WorkflowRun`.

Le worker ne doit pas dépendre d'une requête HTTP ouverte.

### 7.2. CRON

Chaque schedule doit stocker :

- expression ;
- timezone ;
- `nextRunAt` ;
- `lastRunAt` ;
- policy de retard : `skip | runOnce` ;
- clé `(scheduleId, fireTime)`.

Le scheduler utilise un claim MongoDB atomique. Une seule instance crée le run attendu, même avec plusieurs workers.

### 7.3. Circuit breaker

La suspension automatique doit être prudente :

- `paused_error` pour des erreurs de configuration persistantes ou un budget épuisé ;
- backoff avec `Retry-After` pour les erreurs 429/5xx ;
- aucune pause automatique après quelques erreurs transitoires sans classification.

Le système doit distinguer :

- erreur de configuration ;
- erreur provider temporaire ;
- erreur utilisateur ;
- erreur outil déterministe ;
- résultat externe incertain ;
- perte worker ;
- timeout.

## 8. Budgets et gouvernance

Le contrôle actuel par coût d'instance est utile, mais insuffisant pour une exécution concurrente.

J10 doit ajouter :

- `maxStepsPerRun` ;
- `maxLlmTurnsPerRun` ;
- `maxToolCallsPerRun` ;
- `maxWallTimeMs` ;
- `maxTokensIn`, `maxTokensOut` ;
- `maxCostUsdPerRun` et éventuellement par fenêtre ;
- `maxConcurrentRuns` ;
- profondeur maximale de délégation ;
- kill switch utilisateur/admin.

Le budget doit être contrôlé :

1. avant le lancement ;
2. avant chaque tour LLM ;
3. avant chaque tool call à coût ou effet externe ;
4. à chaque chunk d'usage connu.

Pour les budgets concurrents, une estimation n'est pas suffisante. Le système doit réserver une enveloppe de budget ou employer une mise à jour atomique.

Si le pricing est inconnu :

- le coût en USD ne doit pas être inventé ;
- les limites de tokens, tours, durée et appels restent actives.

## 9. Observabilité et replay

### Contrat événementiel

Chaque événement de run doit porter :

```ts
interface WorkflowRunEvent {
  runId: string;
  workflowId: string;
  seq: number;
  type: string;
  stepId?: string;
  nodeId?: string;
  occurredAt: Date;
  payload: unknown;
}
```

`seq` est monotone par run.

Le frontend :

1. charge l'état actuel depuis REST ;
2. demande les événements après le dernier `seq` ;
3. applique les événements reçus ;
4. utilise le WebSocket comme signal de nouveauté ;
5. rehydrate depuis REST si un trou de séquence est détecté.

Les chunks de tokens ne doivent pas être publiés vers tout le graphe s'ils génèrent un volume excessif. Ils peuvent être coalescés côté client ou transportés par le canal LLM SSE du run interactif.

## 10. Gestion des workflows existants

Migration recommandée :

1. conserver `isActive` en lecture uniquement pendant une version de transition ;
2. introduire `currentWorkflowId`/`selectedWorkflowId` côté utilisateur ;
3. dupliquer la valeur `isActive` vers cette nouvelle sélection si nécessaire ;
4. initialiser les workflows existants à `deployment.status = not_configured`, sauf présence avérée d'une configuration Tim exécutable ;
5. ne jamais convertir automatiquement `isActive=true` en production active ;
6. au premier lancement autonome, créer une release depuis le draft validé ;
7. supprimer ensuite l'usage de `Workflow.isActive` dans les routes métier.

Cette stratégie évite qu'un workflow simplement ouvert devienne soudainement un scheduler production après migration.

## 11. Plan de livraison proposé

### Phase 0 — clarification et contrats

- renommer les concepts dans la terminologie produit ;
- appliquer `Atelier` / `Supervision` comme deux vues d'un même canvas ;
- utiliser une activation utilisateur transactionnelle ;
- appliquer l'arrêt gracieux des nouveaux triggers, avec arrêt forcé explicite ;
- définir les politiques de `missedRuns` ;
- isoler le chantier multimédia/voix du chantier runtime.

### Phase 1 — domaine pur

- contrats `WorkflowRelease` ;
- `WorkflowDeployment` ;
- `WorkflowRun` ;
- package partagé `AgentTurnStateMachine` sans dépendance DOM/Node ;
- transitions de state machine ;
- snapshot et hash ;
- événements `seq`.

### Phase 2 — persistance et queue

- modèles Mongo ;
- indexes et contraintes idempotentes ;
- création atomique d'un run ;
- child relation `WorkflowRun -> UserToolRun` ;
- contrat `RunWorkspace` et layout isolé par `runId` ;
- migration atomique des références d'artefacts et services de retention ;
- stockage des events/checkpoints ;
- leases et worker générique.

### Phase 3 — moteur serveur interactif

- migration progressive de l'agent loop cloud ;
- endpoints de run interactif ;
- replay et relecture ;
- annulation ;
- adaptateurs serveur et navigateur sur la même state machine ;
- exécution des outils navigateur uniquement via la commande sandbox backend ;
- pas de logique métier ajoutée dans `V2AgentNode`.

### Phase 4 — activation et releases

- validation stricte à la publication ;
- snapshot des capabilities et outils ;
- rollback et sélection d'une release ;
- blocage des modèles `browser` en production ;
- contrôle des budgets.

### Phase 5 — Tim

- scheduler Mongo ;
- webhooks HMAC ;
- events internes ;
- concurrence multi-runs ;
- circuit breaker classifié.

### Phase 6 — UX canvas

- vue `Supervision` ;
- vue `Atelier` ;
- vue par défaut dérivée du statut d'automatisation ;
- `RuntimeWorkflowNodeRenderer` + `RuntimeNodeOverlay` découplés ;
- séparation claire des boutons ;
- badges par run/nœud ;
- sélection explicite de la release du run observé ;
- replay après reconnexion ;
- gestion `waiting_human` et `blocked`.

### Phase 7 — durcissement exploitation

- worker dédié ;
- métriques de queue, latence et throughput ;
- alertes worker perdu et quarantines ;
- tests de charge ;
- egress sandbox durci.

## 12. Analyse du backlog J10 actuel

Le dossier J10 actuel décrit principalement :

- les médias cloud proxied ;
- la voix ;
- les capabilities ;
- des correctifs provider ;
- l'egress sandbox ;
- Mongoose 9 ;
- les leases.

Le plan général du projet décrit pourtant J10 comme le runtime serveur, les releases, le replay, les budgets et Tim.

Ces portées ne doivent pas être confondues.

Recommandation :

1. faire de ce nouveau rapport le cadrage de **J10-RUNTIME** ;
2. conserver les travaux médias/voix comme sous-chantiers liés à J9/J10, ou les déplacer vers un jalon dédié ;
3. maintenir P6 « egress sandbox » comme prérequis bloquant des runs autonomes ;
4. ne pas mélanger Mongoose 9, une migration majeure, avec la refonte du runtime.

## 13. Risques majeurs

| Risque | Gravité | Réponse |
|---|---:|---|
| `isActive` réinterprété comme déploiement | Critique | migration vers sélection + deployment |
| duplication d'effet externe après replay | Critique | checkpoints, idempotence externe, quarantine |
| run actif utilisant un brouillon modifié | Critique | release immuable |
| coût illimité ou concurrence contournant le budget | Critique | budgets atomiques + kill switch |
| loop local serveur inaccessible | Élevée | `executionLocus` + validation publication |
| événement WS perdu pris pour vérité | Élevée | persistence + REST replay `afterSeq` |
| worker global dans le processus API | Élevée | mode dedicated + embedded dev |
| verrou workspace qui empêche tout parallélisme | Élevée | locks par ressource |
| logique runtime ajoutée dans `V2AgentNode` | Élevée | hooks/services/domain runtime séparés |
| activation d'un workflow guest | Critique | background réservé aux comptes authentifiés |
| migration automatique active en production | Critique | toute migration initialise `not_configured` ou `inactive`, jamais `active` |
| confusion entre sélection du workflow et automatisation active | Critique | badge `Sélectionné` séparé du statut d'automatisation |
| envoi involontaire d'un message au run de production | Critique | interaction libre réservée au brouillon ; production limitée au contrat `waiting_human` |
| écran supervision vide quand aucun trigger ne tourne | Moyenne | graphe de release au repos + prochain trigger + dernier run |
| divergence des reducers front/backend | Critique | machine pure partagée + fixtures de transitions communes |
| collision de fichiers entre runs concurrents | Critique | `RunWorkspace` isolé + publication atomique |
| migration filesystem incomplète | Critique | provisioning, exécution, listing, download, publication et retention changés ensemble |
| historique animé sur la mauvaise release | Élevée | graph source = `observedRun.releaseId` |
| nouvel état runtime ajouté dans `V2AgentNode` | Élevée | wrapper React Flow + overlay présentationnel |

## 14. Critères d'acceptation architecturaux

J10 n'est prêt que si les scénarios suivants sont démontrés :

1. un workflow actif continue après fermeture complète du navigateur ;
2. éditer le draft n'altère aucun run actif ni la release publiée ;
3. plusieurs workflows peuvent être actifs pour le même utilisateur ;
4. plusieurs runs du même workflow sont possibles selon la politique de concurrence ;
5. un webhook dupliqué ne crée qu'un run ;
6. le même `fireTime` cron ne crée qu'un run ;
7. redémarrer le worker permet de reprendre ou de réconcilier tous les runs ;
8. une déconnexion WebSocket suivie d'une reconnexion reconstitue l'état par `seq` ;
9. un modèle loopback est testable en interactif mais ne peut pas être publié en autonome ;
10. un run épuisant son budget est arrêté de façon déterministe ;
11. un effet externe au résultat incertain passe en quarantaine ;
12. aucun secret ou contenu sensible n'est exposé dans les runtime events ;
13. la désactivation empêche les nouveaux triggers sans corrompre les runs en cours ;
14. une ancienne release reste rejouable ou restaurable selon la politique retenue ;
15. aucun code de moteur workflow n'est ajouté au composant monolithique `V2AgentNode` ;
16. un workflow sans trigger s'ouvre en Atelier et reste pleinement utilisable manuellement ;
17. un workflow avec triggers inactifs s'ouvre en Atelier sans déclencher aucun comportement autonome ;
18. un workflow déployé s'ouvre sur la release active en Supervision ;
19. passer en Atelier ne modifie ni n'arrête la release active ;
20. une interaction libre sur la release active est impossible ;
21. une étape `waiting_human` accepte uniquement la réponse au contrat de step attendu ;
22. la page de gestion distingue visuellement `Sélectionné` et `Automatisation active` ;
23. les runners serveur et navigateur passent les mêmes fixtures sur la state machine
    partagée ;
24. deux runs concurrents ne partagent ni `scratch/` ni `output/` ;
25. tous les chemins d'artefact sont résolus relativement au run et refusent
    l'échappement ou l'appartenance à un autre run ;
26. l'observation d'un historique utilise exactement la release portée par ce run ;
27. les badges, erreurs et actions `waiting_human` sont rendus hors de
    `V2AgentNode`.

## 15. Arbitrages retenus avant codage

1. **Publication/activation** : une seule action utilisateur `Activer l'automatisation`.
   Le backend crée la release puis bascule atomiquement `activeReleaseId`.
   La sélection et la restauration de versions restent disponibles dans les détails
   experts.
2. **Désactivation** : fin gracieuse des nouveaux triggers par défaut, puis terminaison
   des runs en cours. L'arrêt immédiat est une commande explicite distincte.
3. **Runs simultanés** : valeur par défaut `1` pour rester compréhensible. Une politique
   `N` est disponible aux utilisateurs avancés, toujours bornée par les budgets.
   Aucun mode « illimité ».
4. **Tests de nœuds isolés** : les données de test sont envoyées au moteur serveur et
   exécutées dans le même pipeline. Une bibliothèque optionnelle de datasets peut être
   persistée, mais le mock purement navigateur n'est pas la source d'exécution.
5. **Modèles locaux** : uniquement dans l'Atelier lorsqu'ils sont résolus sur le
   loopback du poste utilisateur. Une passerelle locale serveur est une intégration
   future distincte.
6. **Rétention** : valeurs configurables et visibles. Point de départ recommandé :
   releases conservées jusqu'à une suppression explicite, events courts-term, transcripts
   selon la politique existante, payloads webhook minimisés ou effacés après traitement.
7. **Découpage du jalon** : médias/voix et runtimes providers restent un chantier séparé.
   P6 egress sandbox est un prérequis sécurité du runtime autonome.
8. **Moteur agentique partagé** : la décision des tours est commune au serveur et au
   navigateur ; les effets restent des adaptateurs injectés. Aucun import croisé
   direct `frontend -> backend/src` ou `backend -> composant React`.
9. **Workspaces concurrents** : les sources restent immuables/versionnées, les builds
   sont content-addressed, les sorties mutables sont strictement isolées par `runId`.
10. **Overlay canvas** : `V2AgentNode` reste hors de la logique de Supervision. Le
    wrapper React Flow compose le renderer historique avec un overlay présentationnel.

## 16. Conclusion

L'audit de départ est utile et sa direction générale est compatible avec les ambitions du projet. Le défaut principal n'est pas technique mais conceptuel : il parle encore d'**un workflow actif** alors que le dépôt a besoin de séparer :

- le workflow sélectionné ;
- le brouillon édité ;
- la release publiée ;
- le déploiement automatique ;
- le run exécuté.

Le point UX est désormais tranché sans rendre le produit complexe :

- workflow manuel ou automatisation inactive : **Atelier** ;
- workflow automatisé actif : **Supervision** ;
- modification ou test d'un draft pendant la production : retour explicite vers
  **Atelier**, sans arrêt de la release ;
- interaction avec la production : uniquement au moment où le graphe demande une
  approbation humaine.

L'utilisateur novice voit seulement un workflow `Manuel`, `Prêt` ou `Actif` avec une
action claire. L'utilisateur avancé peut ouvrir les versions, les runs, les budgets
et les diagnostics.

La meilleure trajectoire n'est pas une plateforme de jobs générique montée à côté d'A-IR-DD2, ni un Temporal-like prématuré. C'est une extension disciplinée du modèle Mongo/leases déjà présent, avec des contrats d'orchestration purs, un journal durable et un modèle release/run clairement séparé.

