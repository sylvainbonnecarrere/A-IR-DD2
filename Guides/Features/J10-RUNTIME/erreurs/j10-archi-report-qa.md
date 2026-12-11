Mon avis : la tranche « socle de données » est solide, mais on ne devrait pas clore J10 tant que le runtime n'exécute rien de réel en production. L'architecte a bien posé le garde-fou « stub interdit en production », mais il n'y a toujours ni handlers réels câblés ni contexte par nœud : US-J10-21 est ouverte et c'est le vrai chemin critique. Votre proposition de déclencheurs par nœud est la bonne direction. J'ai relu main à 777a8cba.

A. Solidité du socle (à transmettre)
Garde-fou stub (85e8816) : bien, mais incomplet. Un run de production échoue proprement. En revanche, rien n'empêche d'activer un déploiement dans cet état (je n'ai trouvé aucune garde dans les routes de déploiement ni dans le scheduler). Le CRON tire, échoue, puis le circuit breaker passe le déploiement en paused_error. Il faut refuser l'activation en 422 tant que le runtime réel n'est pas câblé, avec un bandeau clair côté UI.
Reprise après crash : toujours fabriquée. synthesizeResumeEvent (lignes ~746-755 du worker) invente toujours un résultat LLM [j10-stub] replayed final answer ou un résultat d'outil {stub:true}. Il faut persister les résultats d'effets dans la trace et reprendre depuis eux. Cela relève d'US-J10-21, ce n'est pas optionnel.
Ordre trace/effet. La trace est écrite après l'exécution de l'effet, donc un outil à effet de bord peut s'exécuter deux fois après un crash. Il faut journaliser l'intention avant l'exécution.
web_fetch n'est pas couvert par US-J10-12. Le pare-feu noyau (Option A, scopé sur docker0, IP figées, fail-closed) est un bon choix. Mais web_fetch tourne dans le process API/worker, avec une allowlist de noms d'hôte et sans résolution DNS ni épinglage d'IP. Soit on le déplace dans la sandbox, soit on résout, valide et épingle l'IP dans le process.
US-J10-15 : le brouillon n'est pas figé. draftRevision est une chaîne opaque fournie par le client, sans comparaison à l'écriture (pas de 409 si deux onglets sauvegardent). Surtout, un run interactif relit les nœuds et arêtes vivants au moment de l'exécution, dans workflowRuntimeStore. Modifier le canvas pendant un run change le graphe sous ses pieds, et « rejouer » rejoue un autre graphe. Il faut figer un snapshot de brouillon à la création du run, avec le même constructeur et le même hash que les releases, le stocker sur le run, et calculer la révision côté serveur avec expectedRevision pour détecter les conflits.
Contexte par nœud. Aucun prompt, aucune entrée amont, aucun tools, aucun agentInstanceId n'atteint le LLM, et le contenu de web_fetch n'est pas renvoyé au modèle. C'est le cœur d'US-J10-21 et la clé de votre proposition, voir C.
Tests. L'E2E tourne sur des stubs, donc « completed » ne prouve rien. Il faut un faux fournisseur LLM HTTP et des scénarios réels : tir CRON, webhook, approbation humaine, crash en cours de run.

Ce qui est bon : les corrections de la state machine et des contrats (rejouées lors de ma revue précédente), US-J10-10 (idempotence par toolCallId, texte libre jamais persisté dans les événements) et la décision d'egress au niveau noyau. Je n'ai pas exécuté le pare-feu, qui demande iptables en root.

B. Ce que remonte votre QA (UX)
Cause : deux jeux de commandes coexistent dans WorkflowToolbar. Le jeu historique « Annuler / Relancer / Reset-relancer » (runtime V1, executeWorkflow et /retry) reste actif à côté du nouveau « Lancer / Annuler / Rejouer » J10. Résultat : deux « Annuler », et « Relancer » (retry du runtime historique) face à « Rejouer » (replay J10).
Le mode n'est jamais nommé. Le mode Atelier ou Supervision existe dans le store, mais la barre d'outils n'affiche aucun indicateur de mode.
Recommandations :
Un sélecteur de mode visible (Atelier / En direct / Historique) avec une couleur et un bandeau par mode.
En Supervision, seulement Pause, kill switch et Désactiver.
Un seul vocabulaire : « Tester » (nouveau run avec des données choisies), « Reprendre depuis l'échec », « Rejouer à l'identique » (même snapshot et mêmes entrées).
Retirer les commandes V1 de cette barre.
C. Votre proposition : déclencheurs et points d'arrêt par nœud

Je valide, c'est supérieur au bouton global. Les points d'attention :

Trois notions à ne pas confondre.
enabled : nœud désactivé, donc passe-plat. C'est de la conception, présent dans la release.
armed : un trigger est à l'écoute. C'est de l'exécution, au niveau du déploiement, par trigger.
breakpoint : réservé à l'Atelier, retiré à la publication et exclu du hash. Un run de production ne doit jamais s'arrêter sur un point d'arrêt.
Données de test.
Trois sources : live (la dernière sortie réelle), pinned (épinglée sur le nœud du brouillon) et injected (JSON ou prompt ponctuel).
Les données épinglées sont exclues de la release et de son hash, plafonnées en taille, scannées pour les secrets et stockées comme artefacts.
Pour les webhooks, il faut une URL de test distincte, comme n8n, pour ne pas mélanger HMAC et idempotence de test et de production.
Un run avec données injectées n'est jamais production, et la source est visible en Supervision.
Ce que l'architecture permet déjà. L'orchestrateur prend déjà des entrées sous forme d'ArtifactRef, et le blocked / unblock / human-input existe : un point d'arrêt peut réutiliser ce mécanisme. « Exécuter ce nœud » revient à planifier un sous-graphe d'un seul nœud, et « jusqu'ici » à tronquer le plan.
À préparer dans J10, à moindre coût. Ajouter des champs contractuels optionnels et sans défaut zod (votre règle de hash stable) : startNodeId, inputs: ArtifactRef[], inputSource, enabled. Surtout, rendre les entrées amont réellement injectées dans le prompt du nœud (point A6).
À renvoyer à J11 explicitement : l'UI de nœud (activer, épingler, point d'arrêt), les URL de test de webhook et le choix live/épinglé/injecté.
D. Pour clore J10

US-J10-21 est acceptable comme dernière US à condition d'inclure ces six critères :

Vrais handlers câblés dans server.ts et j10WorkerMain.ts, avec activation refusée sinon.
Contexte par nœud : prompt, entrées amont, tools, agentInstanceId et contenu de web_fetch renvoyé au modèle.
Résultats d'effets persistés et reprise sans fabrication, avec intention journalisée avant exécution.
Snapshot de brouillon figé à la création du run, avec contrôle de révision.
web_fetch avec DNS résolu et épinglé, ou déplacé en sandbox.
Un E2E avec faux fournisseur LLM : tir CRON puis appel d'outil, crash puis reprise sans résultat inventé.

Le nettoyage de l'en-tête (B) et les champs optionnels (C4) sont de petite taille et peuvent entrer dans la même US ou dans une US-J10-22.

Limites : je n'ai ni lancé l'application ni exécuté la suite de tests. Mes affirmations viennent de la lecture du code et de greps ; je n'ai pas vérifié visuellement le rendu de l'en-tête. Je peux transformer ces points en US-J10-21 détaillée, avec critères d'acceptation et tests négatifs, prête à transmettre.