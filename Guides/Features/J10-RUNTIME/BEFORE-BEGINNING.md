L'architecture actuelle est d'une maturité remarquable sur la sécurité et l'isolation, mais basculer vers J10-RUNTIME exige de résoudre immédiatement la séparation entre l'exécution "Live Interactive" et le "Background Runtime" distribué.
Voici un audit critique de l'architecture d'A-IR-DD2 face à vos spécifications pour le jalon J10, suivi de propositions concrètes inspirées des standards de l'industrie (n8n, Temporal, Orca, Trigger.dev).

1. Audit critique de la stack et de l'existant


Les forces majeures (Un socle solide pour J10)

• Sécurité et Zero-Secret (J8-SEC) : L'architecture CredentialVaultService (AES-256-GCM, write-only, audit d'accès) est exactement ce qu'il faut pour des runs en arrière-plan sans session utilisateur. Contrairement à beaucoup de projets open-source qui stockent les clés dans le localStorage ou les passent dans le payload du workflow, votre backend peut déjà chiffrer/déchiffrer à la volée pour un userId donné. [1] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main#:~:text=Zero%2Dsecret%20browser%20(J8%2DSEC)%20%E2%80%94%20the,AES%2D256%2DGCM%20at%20rest%20(MongoDB);%20CredentialVaultService)
• Sémantique LLM unifiée (J9-LLM) : Le contrat ModelDescriptor et normalizeRequest() éliminent le risque principal des workflows asynchrones : le crash silencieux (HTTP 400) dû à des paramètres obsolètes ou incompatibles sur un workflow laissé actif pendant des mois. [1] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main/Guides/Features/J9-LLM#:~:text=Contrat%20pivot%20ModelDescriptor%20d%C3%A9claratif%20(capabilities%2C,dans%20chaque%20adapter%20avant%20l'appel)
• Isolation Docker & Fencing (J7) : Votre Docker Gateway via socket Unix avec gestion d'epochs, fencing et verrouillage de workspace est digne d'une architecture de production critique. [1] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main#:~:text=Production%20Docker%20boundary:%20on%20the,through%20the%20airdd2%2Ddocker%2Dgateway%20Unix%20socket.), [2] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main#:~:text=On%20gateway%20restart%2C%20an%20operation,is%20fenced%20automatically%20(%20auto_epoch_rotation)

Les faiblesses et angles morts pour J10

• Le monolithe API + Worker : Actuellement, le worker Mongo-backed tourne dans le même processus Node.js que l'API Express. Si un workflow actif déclenche des boucles agentiques lourdes, le CPU/Event Loop de l'API va saturer, dégradant l'UI et le streaming SSE des autres utilisateurs. [1] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main#:~:text=After%20MongoDB%20and%20database%20initialization,worker%20in%20the%20API%20process.)
• Le modèle hybride Local vs Cloud : Vos modèles locaux (LMStudio/Ollama) sont appelés directement par le navigateur via loopback. Problème majeur pour J10 : Un workflow "Actif" (headless/background) ne peut pas appeler le localhost du navigateur de l'utilisateur s'il a fermé son onglet. Il faut trancher cette règle dès la spec J10. [1] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main#:~:text=Local%20models%20(LMStudio%20/%20Ollama)%20%20Direct%20browser%20call%20without%20any)
• Dette technique UI (V2AgentNode) : Le README J9 mentionne un composant V2AgentNode de 2 215 lignes. Injecter la logique d'observabilité temps réel (état des runs actifs) et d'édition interactive dans ce composant tel quel va créer un goulot d'étranglement ingérable. [1] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main/Guides/Features/J9-LLM#:~:text=aucune%20ligne%20ajout%C3%A9e%20dans%20V2AgentNode%20(2%20215%20lignes)%20ni%20App.tsx)

2. Critique de votre spécification des 3 modes

Votre découpage en 3 états fonctionnels est très proche de l'architecture de n8n (qui sépare strictement Production/Active Executions et Manual/Editor Executions), mais présente une ambiguïté critique sur le versioning :
« Le workflow est alors soit activé et uniquement observable (...), soit inactif et dans ce cas l'utilisateur peut tester en direct et interagir avec les nodes. »
Le piège à éviter : Si un utilisateur a un workflow Actif en production (ex: un webhook qui tourne toutes les 5 minutes) et qu'il veut modifier un prompt ou tester un node, doit-il couper la production (passer le workflow en Inactif) pour pouvoir éditer et tester ?
Si la réponse est oui, votre plateforme n'est pas utilisable en production continue.

3. Solutions techniques argumentées pour J10-RUNTIME

Voici l'architecture que je recommande d'implémenter pour répondre à vos contraintes sans casser votre socle J7/J8/J9.

A. Le pattern "Draft vs Published Snapshot" (Résolution du conflit Actif/Test)

Au lieu d'un simple booléen isActive sur le document Workflow, séparez le graphe en deux concepts (comme le font Temporal, Retool ou n8n avancé) :
1. WorkflowDraft (Brouillon mutable) : Toujours éditable et testable en mode interactif (Live Canvas) par l'utilisateur, même si une version est active en arrière-plan.
2. WorkflowRelease (Version publiée, immuable) : Lorsqu'un utilisateur clique sur "Activer", le système compile et fige un snapshot immuable (version: v1, hash, nodes, edges, modelConfigs).
3. Comportement sur la Carte (Canvas) :
	• Mode "Production / Observe" : Affiche le graphe de la WorkflowRelease active en lecture seule (verrouillé). Les nodes s'illuminent en temps réel selon les événements du journal.
	• Mode "Sandbox / Edit & Test" : Bascule sur le WorkflowDraft. L'utilisateur peut chatter avec un agent, tester un node isolément et modifier les paramètres sans perturber les runs CRON/Webhooks en cours sur la release.

B. Architecture des Runners : Unifier le moteur d'exécution

Ne codez pas deux moteurs d'exécution (un côté front pour le test, un côté back pour le mode actif). C'est l'erreur classique qui crée des divergences de comportement ("ça marche en test sur le canvas mais ça plante en CRON").
• Un seul AgentLoopEngine côté Backend :
	• En mode Actif (Background) : Déclenché par un Trigger (CRON, Webhook, Event interne). Le worker consomme la file MongoDB, exécute la boucle agentique complète via le CredentialVaultService (en utilisant l'ownerId du workflow), et écrit chaque étape dans agent_journals.
	• En mode Inactif (Interactive Test) : Le frontend n'exécute plus la boucle agentique lui-même. Quand l'utilisateur interagit avec un node LLM ou lance un test sur le canvas, le front appelle POST /api/runs/interactive avec l'état courant du Draft. Le backend exécute le même AgentLoopEngine en mode éphémère (sans enregistrer de triggers) et streame l'exécution via SSE (Server-Sent Events) directement au canvas.
• Règle stricte sur les modèles locaux (Ollama/LMStudio) : Interdire l'activation (status: active) d'un workflow contenant un modèle loopback (localhost), sauf si une passerelle serveur locale est explicitement configurée dans l'environnement. Affichez un badge bloquant dans l'UI avant l'activation.

C. Observabilité temps réel sur le Canvas (Le mode "Uniquement Observable")

Pour que l'utilisateur voie en direct un workflow actif tourner sur la carte sans surcharger MongoDB :
1. Event Bus interne (MongoDB Change Streams ou Redis Pub/Sub léger) :
Lorsque le Worker exécute un node d'une WorkflowRelease active, il émet des événements structurés (node_started, token_chunk, tool_calling, node_completed, run_failed) avec le runId et le nodeId.
2. Stream SSE dédié à l'observation (GET /api/workflows/:id/observe) :
Quand l'utilisateur ouvre la carte d'un workflow en mode Actif, le frontend ouvre une connexion SSE filtrée sur ce workflowId.
3. État UI découplé (Zustand Store) :
Ne passez pas ces mises à jour via les props de React Flow (ce qui provoquerait un re-render de tout le graphe à chaque token). Créez un store Zustand dédié useLiveRunStore indexé par nodeId. Chaque composant node s'abonne uniquement à sa propre clé (useLiveRunStore(s => s.nodeStates[id])).

D. Architecture des Triggers (Robot Tim)

Pour gérer les CRON, Webhooks et Events de manière résiliente (sans double exécution si vous scalez le backend) :
• Webhooks : Endpoint générique POST /api/hooks/:webhookId qui valide le payload, vérifie que la WorkflowRelease est active, insère un job dans la collection run_queue de MongoDB et répond 202 Accepted immédiatement.
• CRON / Scheduler : Utilisez le mécanisme de lease MongoDB que vous avez déjà bâti en J7. Un seul processus détient le bail scheduler_leader pour évaluer les expressions CRON (via cron-parser) et pousser les jobs dans run_queue. [1] (https://github.com/sylvainbonnecarrere/A-IR-DD2/tree/main#:~:text=Current%20worker%20defaults%20are%20a,a%201%2Dsecond%20queue%20poll%20interval.)
• Quotas et Garde-fous (Critique pour l'IA agentique) : Un workflow actif avec une boucle agentique peut vider un compte OpenAI/Anthropic en 10 minutes en cas de boucle infinie. Imposez dans le contrat de WorkflowRelease :
	• Un maxStepsPerRun (ex: 15 itérations d'outils max).
	• Un maxBudgetUsdPerDay ou maxTokensPerHour vérifié avant chaque appel proxy LLM.
	• Un Circuit Breaker : si 3 runs consécutifs d'un workflow actif échouent (HTTP 429, 500, timeout), le workflow passe automatiquement en état paused_error avec notification utilisateur.

4. Synthèse de l'orientation recommandée pour J10


Dimension	Décision recommandée	Justification
Cycle de vie	Draft (Mutable) + Release (Immuable)	Permet de tester/éditer sur le canvas sans couper un workflow actif en production.
Moteur d'exécution	100% Backend (Unifié)	Élimine la divergence entre test interactif et run CRON/Webhook ; prépare le multi-agent complexe.
Transport Temps Réel	SSE (Server-Sent Events)	Déjà maîtrisé dans J8-SEC pour le proxy LLM ; bidirectionnel inutile pour le mode observable.
Isolation Processus	Séparer api et worker	Deux entrypoints Node distincts (server.js vs worker.js) partageant le même code métier, évitant que les runs longs ne bloquent l'UI.
Modèles Locaux	Bloqués en mode Actif	Impossible d'atteindre le localhost du client depuis un runner serveur headless.

Pour affiner l'architecture technique et rédiger les spécifications du backlog J10, peux-tu me préciser :
• La granularité de l'interaction en mode Inactif : L'utilisateur doit-il pouvoir lancer un seul node isolément (en lui injectant un mock JSON) ou uniquement déclencher le graphe complet depuis un point d'entrée ?
• Le déploiement cible : Le backend tournera-t-il sur une seule machine Linux dédiée (avec systemd comme en J7) ou prévois-tu un déploiement multi-instances (plusieurs conteneurs/serveurs en parallèle) ?
