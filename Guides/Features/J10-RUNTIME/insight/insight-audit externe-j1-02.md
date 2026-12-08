Mon avis : l'orientation est bonne, mais je n'enchaînerais pas sur US-J10-03 (persistance) sans corriger les contrats déjà fusionnés. La persistance les figerait. Analyse faite sur main à b4fb2eb. La PR #106 (US-J10-02) a été fusionnée pendant ma revue, alors que je vous la disais non fusionnée.

Ce qui est bien tranché

Le rapport ARC-1 est solide :

isActive (sélection) est séparé du déploiement.
Les releases sont immuables, avec Mongo et des leases plutôt que Redis.
Socket.IO est conservé, avec relecture par seq.
Les modèles locaux sont réservés à l'interactif.
Les médias sortent vers J11.

Sur vos trois modes, la variante Atelier / Supervision est meilleure que votre spécification initiale : un workflow actif reste modifiable et testable en brouillon, sans toucher la production. Vérifiez simplement que c'est bien voulu.

1. Urgent : la machine à états (US-J10-02)

Elle n'est encore branchée nulle part, la correction coûte donc peu. J'ai reproduit ces comportements en l'exécutant :

Scénario	Résultat
L'humain répond reject à une approbation	L'outil est exécuté quand même
Même outil, mêmes arguments, rappelé plus tard (suivi d'un statut)	Pas exécuté, et aucun résultat renvoyé au modèle
Un outil connu et un inconnu dans le même tour	L'outil connu reste sans résultat
block puis unblock	État running sans aucune action à exécuter : le run reste figé
Effets asynchrones	Les promesses ne sont ni attendues ni interceptées

Le transcript est aussi réduit à du texte : identifiants d'appel et blocs de raisonnement signés disparaissent, alors que le contrat J9 (UnifiedChatMessage) les prévoit. Des fournisseurs rejetteront ces historiques.

Corrections proposées :

Une décision typée approve | reject par toolCallId, avec refus par défaut.
La règle « tout appel d'outil reçoit exactement un résultat », testée.
Une déduplication par toolCallId.
La réutilisation du format de messages J9.

La copie octet pour octet entre front et back (environ 975 lignes) prouve que les fichiers sont identiques, pas qu'ils sont justes. Je préférerais un dossier shared/ inclus dans les deux compilations.

2. Contrats release, déploiement et run (US-J10-01)

Également reproduit :

Mise à jour impossible : passer de la release v1 à v2 sur un déploiement actif lève active -> active.
Pas de nœud CRON ou webhook : chaque nœud de release exige un prototype et un LLM. La base prévoit pourtant les types trigger, event et action.
Métriques rejetées : un événement contenant tokensIn est refusé comme « donnée sensible », à cause du filtre sur token. À l'inverse, Bearer sk-… placé dans un champ message passe.
Kill switch effacé : l'activation le remet silencieusement à false.
Graphe non validé : une arête vers un nœud inexistant est acceptée.
Incohérence acceptée : un run cron en mode interactive.

Côté conception, worker_lost est terminal et un retry repart de zéro. La reprise au tour LLM annoncée n'est donc pas exprimable, et des effets externes risquent d'être rejoués.

3. Ce qui manque au backlog
Les liens du canvas ne sont pas enregistrés pour un utilisateur connecté. Ils restent dans l'état local de React Flow et je n'ai trouvé aucune écriture de WorkflowEdge côté serveur. Une release figerait un graphe sans liens.
Aucune US ne définit l'exécution du graphe : ordre de parcours, données transmises entre nœuds, branches, échecs. C'est le cœur d'un moteur de workflows.
draftRevision n'existe pas dans les modèles Workflow et nœud.
Les agents cloud n'ont pas de boucle agentique : un seul tour d'outils, puis une réponse de synthèse. US-J10-05 est une construction, pas une « migration ».
Les plafonds J9 par instance ne s'appliquent pas depuis l'interface, qui n'envoie jamais agentInstanceId au proxy. C'est à corriger sans attendre J10.
Le worker actuel traite un run à la fois et s'arrête définitivement sur une erreur de dispatch. S'il devient « générique », un run parent qui attend son outil enfant dans la même file se bloquera.
Un worker dédié perdrait les événements temps réel, car l'émetteur n'est branché que dans server.ts. Il faut écrire les événements dans Mongo et laisser l'API les relayer. La passerelle Docker n'admet par ailleurs qu'un worker actif.
4. Ordre et méthode
Inversion à corriger : le durcissement réseau de la sandbox (US-J10-12) arrive après les triggers autonomes (US-J10-08), alors que le plan le dit lui-même bloquant. Il doit passer avant.
Trop horizontal : je viserais tôt une tranche complète (un agent, un outil, un run manuel côté serveur, suivi en direct), puis deux agents reliés, puis le CRON.
CI verte insuffisante : les fixtures d'approbation que j'ai repérées ne testent que approve. Ajoutez des tests négatifs et une relecture adverse, par un humain ou un agent qui n'a pas écrit le code.
Prochaines actions
Un correctif US-J10-02, puis US-J10-01.
Le correctif des plafonds J9.
Trois US nouvelles : persistance des liens et révision du brouillon, sémantique d'exécution du graphe, concurrence et résilience du worker.
US-J10-12 avant US-J10-08, puis seulement la suite.

Limites de ma revue : je n'ai lancé ni l'application ni la suite de tests du projet. Les sections 1 et 2 viennent d'exécutions isolées des contrats, la section 3 de la lecture du code.

Je peux transformer ceci en backlog correctif (US, critères d'acceptation, tests négatifs) prêt à donner à vos agents.