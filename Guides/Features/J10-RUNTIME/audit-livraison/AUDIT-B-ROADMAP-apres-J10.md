# NOTE DE CADRAGE ARCHITECTURALE
## Phase de consolidation des fondations de la plateforme A-IR-DD2
### Évaluation de maturité et préparation de la décision concernant J11-MEDIA

**Destinataire :** Architecte IA du projet A-IR-DD2  
**Nature de la mission :** Audit transversal, analyse de maturité et proposition de consolidation  
**Périmètre :** Architecture, workflow, runtime, nodes, relations, capacités et intégrations  
**Statut :** Proposition de cadrage à valider

---

# 1. CONTEXTE ET JUSTIFICATION

A-IR-DD2 évolue vers une plateforme SaaS de conception, d'orchestration et d'administration de systèmes multi-agents.

Le projet dispose déjà de plusieurs briques fonctionnelles et architecturales : éditeur de workflows, nodes, relations, moteur d'exécution, fonctions natives, sandbox, gestion des runs et premières réflexions autour des capacités externes (MCP, skills et connecteurs).

Cependant, plusieurs interrogations apparaissent concernant la cohérence et le niveau de maturité de ces différentes briques.

Les constats à examiner notamment :

- Le cycle de vie d'un workflow n'est pas encore suffisamment lisible entre conception, test, préparation à l'automatisation et activation effective.
- Les possibilités de test et d'exécution ne semblent pas toujours correspondre aux capacités réellement disponibles du moteur.
- La gestion des événements, des déclencheurs et des webhooks doit être clarifiée.
- La sauvegarde et l'exploitation des résultats des runs doivent être évaluées.
- Les fonctions natives exécutées en sandbox nécessitent une validation plus approfondie.
- La création de nouveaux nodes et la gestion des relations entre nodes doivent reposer sur un modèle suffisamment générique.
- L'intégration future de MCP, des skills et des connecteurs nécessite une architecture de capacités cohérente.

Ces sujets sont interdépendants.

Ajouter de nouvelles fonctionnalités sans clarifier ces fondations risque de multiplier les comportements spécifiques, les incohérences fonctionnelles et la dette technique.

Il est donc proposé de réaliser une phase de consolidation avant d'engager le développement de J11-MEDIA.

# 2. OBJECTIF GÉNÉRAL DE LA MISSION

L'objectif est de déterminer si les fondations actuelles de la plateforme permettent de poursuivre sereinement son évolution ou si certaines doivent être consolidées, corrigées ou repensées.

Cette mission s'organise autour de trois fondations structurantes.

## Fondation 1 — Un workflow compréhensible et maîtrisable par l'utilisateur

L'utilisateur doit comprendre à tout moment :

- Ce que représente son workflow.
- Dans quel état il se trouve.
- Ce qu'il est autorisé à faire.
- Comment le tester.
- Comment l'activer.
- Ce qui provoque son exécution.
- Comment suivre et contrôler son fonctionnement.

## Fondation 2 — Un moteur d'exécution fiable et prévisible

Le moteur doit garantir :

- Des règles d'exécution explicites.
- Une gestion cohérente des runs.
- Un comportement prévisible des nodes.
- Une gestion fiable des erreurs et des interruptions.
- Une exécution maîtrisée des fonctions natives et des traitements en sandbox.
- Une capacité à fonctionner en mode manuel comme en mode autonome.

## Fondation 3 — Un modèle de capacités et de relations extensible

La plateforme doit pouvoir intégrer de nouvelles capacités sans multiplier les mécanismes spécifiques.

Elle doit notamment disposer :

- D'un modèle générique de nodes.
- D'un modèle typé de relations entre nodes.
- De contrats d'entrées et de sorties.
- D'un registre des capacités.
- D'une gestion cohérente des fonctions natives, fonctions utilisateur, skills, outils MCP et connecteurs externes.

**Résultat global attendu :** disposer d'une vision vérifiable de la maturité de ces trois fondations et d'une feuille de route permettant de décider objectivement des prochains développements.

# 3. PÉRIMÈTRE DE L'AUDIT : SIX AXES D'ANALYSE

Les six axes suivants doivent être étudiés transversalement dans le code, la documentation, les tests et les interfaces existantes.

## AXE 1 — Cycle de vie du workflow et maîtrise utilisateur

### Objectif

Vérifier que le workflow dispose d'un cycle de vie explicite, cohérent et compréhensible, aussi bien dans le canvas que dans l'écran de gestion des workflows.

### Points à examiner

1. États du workflow :
   - Brouillon.
   - Invalide ou incomplet.
   - Prêt à tester.
   - Prêt à automatiser.
   - Activé.
   - Suspendu.
   - En erreur.
   - Modifié après publication.

   Ces états sont des hypothèses de travail à confronter à l'implémentation actuelle.

2. Cohérence entre les états affichés dans le canvas et ceux affichés dans la gestion des workflows.

3. Distinction entre :
   - Conception du workflow.
   - Test manuel.
   - Exécution en atelier.
   - Préparation à l'automatisation.
   - Activation effective.
   - Exécution autonome.

4. Gestion de l'activation et de la désactivation d'un workflow.

5. Conditions nécessaires pour autoriser l'activation.

6. Comportement après modification d'un workflow déjà activé.

7. Gestion des versions et des éventuels snapshots immuables.

8. Possibilité de consulter l'état réel d'un workflow sans ambiguïté.

### Questions auxquelles répondre

- Existe-t-il une distinction réelle entre un workflow prêt à automatiser et un workflow activé ?
- L'activation est-elle effectivement contrôlée côté backend ?
- Peut-on activer ou suspendre chaque workflow indépendamment ?
- Que se passe-t-il lorsqu'un workflow activé est modifié ?
- Quelle version est réellement exécutée ?
- L'utilisateur peut-il comprendre immédiatement pourquoi un workflow ne peut pas être activé ?

### Livrable attendu

Une cartographie du cycle de vie actuel, suivie d'une proposition de cycle de vie cible et des écarts à corriger.

---

## AXE 2 — Runtime, runs et mécanismes de déclenchement

### Objectif

Évaluer la fiabilité et la prévisibilité du moteur d'exécution, notamment dans le cadre d'une utilisation autonome.

### Points à examiner

1. Architecture réelle du runtime.
2. Cycle de vie complet d'un run :
   - Création.
   - Mise en file d'attente.
   - Exécution.
   - Attente ou blocage.
   - Réussite.
   - Échec.
   - Annulation.
   - Expiration.
3. Gestion des résultats et de leur persistance.
4. Traçabilité des exécutions.
5. Gestion des erreurs au niveau des nodes et du workflow.
6. Reprises, retries et timeouts.
7. Gestion des interruptions et des exécutions concurrentes.
8. Déclencheurs :
   - Manuels.
   - Événementiels.
   - Planifiés.
   - Webhooks.
9. Gestion des événements entrants et de leur rattachement au workflow.
10. Séparation entre exécution en atelier et exécution autonome.
11. Cohérence entre le runtime, les versions du workflow et les résultats des runs.

### Questions auxquelles répondre

- Le moteur est-il réellement capable d'exécuter un workflow de bout en bout ?
- Les résultats des runs sont-ils persistés et consultables de manière fiable ?
- Les événements et webhooks sont-ils opérationnels ou seulement prévus ?
- Peut-on tester un workflow sans disposer de tous les déclencheurs d'automatisation ?
- Le runtime garantit-il l'exécution de la bonne version du workflow ?
- Les erreurs sont-elles correctement remontées et exploitables ?
- Le fonctionnement autonome est-il suffisamment robuste pour une utilisation réelle ?

### Point particulier : clôture de J10-RUNTIME

Il est nécessaire de distinguer :

- Les fonctionnalités déclarées terminées.
- Les fonctionnalités réellement implémentées.
- Les fonctionnalités testées.
- Les fonctionnalités validées en intégration.
- Les fonctionnalités validées de bout en bout.
- Les fonctionnalités validées en conditions opérationnelles.

La clôture d'un développement ne doit pas être considérée comme une validation opérationnelle.

### Livrable attendu

Une cartographie du runtime, une matrice de maturité des mécanismes d'exécution et une analyse des éventuels travaux restant nécessaires à la validation de J10.

---

## AXE 3 — Modèle des nodes, relations et architecture du graphe

### Objectif

Vérifier que le modèle structurel du workflow permet de construire des graphes d'agents et de traitements évolutifs, sans dépendre de règles particulières codées pour chaque node.

### Points à examiner

1. Modèle de données actuel des nodes.
2. Structure des entrées et sorties.
3. Gestion des ports.
4. Modèle des relations entre nodes.
5. Différence entre relation visuelle et relation fonctionnelle.
6. Typage et validation des relations.
7. Gestion des dépendances.
8. Gestion des conditions et des branchements.
9. Exécution parallèle et convergence des branches.
10. Gestion des retours de résultats vers un agent ou un node précédent.
11. Gestion des erreurs et des flux alternatifs.
12. Création et évolution de nouveaux types de nodes.
13. Versionnement et compatibilité des nodes.

### Typologie de relations à étudier

- Data flow : transmission de données.
- Control flow : contrôle de l'enchaînement.
- Dependency : dépendance entre traitements.
- Conditional flow : branchement conditionnel.
- Error flow : propagation ou traitement des erreurs.
- Trigger flow : déclenchement par événement.

Cette typologie est une proposition à confronter aux besoins et à l'architecture existante.

### Questions auxquelles répondre

- Une relation représente-t-elle réellement un contrat d'exécution ?
- Les entrées et sorties des nodes sont-elles typées et validées ?
- Le moteur interprète-t-il les relations ou se contente-t-il de les afficher ?
- Est-il possible d'ajouter un node sans modifier de nombreux composants transversaux ?
- Les graphes peuvent-ils gérer des branches, des convergences et des retours ?
- Le modèle permet-il de représenter les interactions entre agents sans imposer une hiérarchie fixe ?

### Livrable attendu

Une proposition de modèle cible Workflow / Node / Port / Edge / Relation, accompagnée de schémas, de règles de validation et d'une analyse des impacts sur l'existant.

---

## AXE 4 — Fonctions natives, sandbox et sécurité d'exécution

### Objectif

Vérifier que les capacités exécutables par la plateforme disposent d'un environnement d'exécution fiable, isolé et contrôlable.

### Points à examiner

1. Architecture de la sandbox.
2. Exécution JavaScript et Python, selon les capacités réellement présentes.
3. Gestion des dépendances.
4. Isolation des processus.
5. Isolation du système de fichiers.
6. Contrôle des accès réseau.
7. Limites CPU, mémoire et durée d'exécution.
8. Gestion des entrées et sorties.
9. Gestion des fichiers produits.
10. Gestion des erreurs, crashs et timeouts.
11. Gestion des permissions.
12. Isolation entre utilisateurs et tenants.
13. Journalisation des exécutions.
14. Protection contre les comportements dangereux ou non autorisés.

### Classification à clarifier

Il convient notamment de distinguer :

- Native functions : fonctions fournies par la plateforme.
- User functions : fonctions développées ou configurées par les utilisateurs.
- External tools : outils exécutés par des services externes.
- Agent capabilities : capacités mobilisables par les agents.

Ces catégories ne doivent pas être confondues.

### Questions auxquelles répondre

- Quelles fonctions natives sont réellement opérationnelles ?
- La sandbox assure-t-elle une isolation suffisante ?
- Les ressources d'exécution sont-elles limitées ?
- Les accès réseau et fichiers sont-ils contrôlés ?
- Les exécutions peuvent-elles être interrompues proprement ?
- Les erreurs sont-elles correctement remontées au runtime ?
- Le modèle est-il compatible avec une montée en charge SaaS et une isolation multi-tenant ?

### Livrable attendu

Une matrice des fonctions natives et de leur niveau de validation, une analyse de la sandbox et un plan de tests techniques et de sécurité.

---

## AXE 5 — Modèle des capacités : nodes, skills, MCP et connecteurs

### Objectif

Définir un modèle extensible permettant à la plateforme de découvrir, enregistrer, configurer et utiliser de nouvelles capacités.

### Points à examiner

1. Registre central des capacités.
2. Identification et versionnement des capacités.
3. Contrats d'entrée et de sortie.
4. Schémas de validation.
5. Gestion des paramètres.
6. Gestion des permissions.
7. Gestion des dépendances.
8. Compatibilité avec les nodes et le runtime.
9. Gestion des capacités internes et externes.
10. Gestion des credentials et des connexions.
11. Gestion des erreurs et des indisponibilités des services externes.

### Catégories à distinguer

- Nodes : unités structurelles et fonctionnelles d'un workflow.
- Native tools : outils fournis par la plateforme.
- User functions : fonctions personnalisées.
- Skills : instructions et savoir-faire mobilisables par les agents.
- MCP tools : outils exposés via le protocole MCP.
- Connectors : intégrations avec des services externes.
- Triggers : mécanismes de déclenchement.

Il est essentiel de ne pas assimiler une skill à un outil exécutable ou un connecteur à un node.

### Questions auxquelles répondre

- Existe-t-il déjà un registre des capacités ?
- Comment une capacité est-elle déclarée et rendue disponible ?
- Comment le runtime connaît-il son contrat et ses permissions ?
- Comment gérer les différentes versions d'une capacité ?
- Comment distinguer les capacités disponibles de celles autorisées ?
- Comment intégrer MCP sans créer un mécanisme parallèle au système existant ?
- Comment intégrer les connecteurs sans coupler directement chaque service externe au runtime ?

### Livrable attendu

Une architecture cible du registre de capacités, un modèle de données et un contrat technique commun, accompagnés d'une stratégie d'intégration progressive de MCP, des skills et des connecteurs.

---

## AXE 6 — Cohérence transversale, documentation, tests et maturité opérationnelle

### Objectif

Vérifier que les différentes briques de la plateforme forment un ensemble cohérent, maintenable et suffisamment validé pour supporter les évolutions futures.

### Points à examiner

1. Cohérence entre architecture documentée et architecture réellement implémentée.
2. Cohérence entre guides, TODO, backlog et code.
3. Identification des fonctionnalités annoncées mais non opérationnelles.
4. Identification des fonctionnalités implémentées mais non testées.
5. Couverture des tests unitaires.
6. Couverture des tests d'intégration.
7. Tests end-to-end.
8. Validation des principaux parcours utilisateurs.
9. Validation des scénarios d'exécution.
10. Gestion des régressions.
11. Gestion des dépendances entre modules et projets.
12. Identification de la dette technique.
13. Qualité de la séparation des responsabilités.
14. Capacité à faire évoluer la plateforme sans régression majeure.

### Questions auxquelles répondre

- Existe-t-il des divergences entre les guides et le code ?
- Certaines fonctionnalités sont-elles considérées comme terminées alors qu'elles ne sont pas réellement validées ?
- Les tests couvrent-ils les parcours critiques ?
- Les modules sont-ils suffisamment découplés ?
- Les responsabilités entre canvas, backend, runtime et services sont-elles claires ?
- Quels sont les principaux risques techniques pour les prochains développements ?

### Livrable attendu

Une matrice globale de maturité, une cartographie des dépendances, un registre des risques et une proposition de priorisation des corrections.

# 4. LIVRABLES OBLIGATOIRES DE LA MISSION

L'audit ne doit pas se limiter à des recommandations générales. Les livrables suivants sont attendus.

## LIVRABLE 1 — Cartographie de l'architecture existante

Document décrivant l'architecture réellement présente dans le code.

Contenu minimal :

- Modules frontend.
- Modules backend.
- Modèle de données.
- Canvas et gestion des workflows.
- Nodes et relations.
- Runtime.
- Runs et persistance.
- Sandbox.
- Fonctions natives.
- Gestion des capacités.
- Services externes.
- Flux de données et dépendances entre composants.

Les schémas doivent représenter l'architecture réelle, et non uniquement l'architecture souhaitée.

## LIVRABLE 2 — Matrice de maturité fonctionnelle et technique

Pour chaque fonctionnalité identifiée, renseigner :

| Statut | Signification |
|---|---|
| Non commencé | Aucun développement identifié |
| Conçu | Modèle ou spécification disponible |
| Implémenté | Présent dans le code |
| Testé unitairement | Tests unitaires exécutés et concluants |
| Testé en intégration | Interaction entre composants validée |
| Validé E2E | Parcours complet testé |
| Validé opérationnellement | Fonctionnement confirmé dans un environnement représentatif |

Chaque statut doit être justifié par une preuve : fichier, composant, test, résultat d'exécution ou procédure de validation.

Une fonctionnalité documentée ne doit pas être considérée comme implémentée.

Une fonctionnalité implémentée ne doit pas être considérée comme validée.

## LIVRABLE 3 — Modèle fonctionnel et architectural cible

Proposer une architecture cohérente pour les trois fondations.

Le modèle devra notamment clarifier les responsabilités respectives de :

- Workflow.
- Node.
- Port.
- Edge / Relation.
- Release / Version.
- Deployment / Activation.
- Trigger.
- Run.
- Capability.
- Permission.
- Credential / Connection.

L'objectif est d'éviter les responsabilités ambiguës, les doubles mécanismes et les couplages inutiles.

Le modèle doit être suffisamment générique pour accompagner l'évolution de la plateforme sans imposer une reconstruction globale.

## LIVRABLE 4 — Analyse des écarts et des risques

Identifier :

- Les incohérences fonctionnelles.
- Les incohérences architecturales.
- Les fonctionnalités incomplètes.
- Les dépendances non maîtrisées.
- Les risques de sécurité.
- Les risques de régression.
- Les problèmes de maintenabilité.
- Les décisions architecturales qui doivent être clarifiées.

Chaque problème devra être accompagné de son impact, de sa criticité et d'une recommandation.

## LIVRABLE 5 — Plan de consolidation priorisé

Proposer un plan de travail organisé en lots cohérents.

Pour chaque lot :

- Objectif.
- Périmètre.
- Fonctionnalités concernées.
- Dépendances.
- Modifications nécessaires.
- Risques.
- Tests attendus.
- Critères d'acceptation.
- Conditions de clôture.

La priorisation devra privilégier les fondations nécessaires aux autres développements.

## LIVRABLE 6 — Recommandation sur la suite du projet

À l'issue de l'audit, formuler une recommandation argumentée concernant J11-MEDIA :

**Option A — Continuer J11-MEDIA**

Les fondations sont suffisamment solides. Les dépendances sont identifiées et maîtrisées.

**Option B — Modifier ou redimensionner J11-MEDIA**

Certaines fondations nécessitent une consolidation préalable ou une adaptation du périmètre.

**Option C — Reporter J11-MEDIA**

D'autres travaux structurants sont prioritaires pour garantir la cohérence et la fiabilité de la plateforme.

La recommandation devra être justifiée par des constats et des preuves, et non par une préférence de développement.

# 5. ORIENTATION DE LA ROADMAP

La roadmap proposée devra respecter la logique suivante, sans préjuger de l'ordre exact des développements avant la fin de l'audit.

### P0 — Cohérence du workflow et cycle de vie

- Clarification des états.
- Cohérence canvas / gestion des workflows.
- Gestion explicite de l'activation et de la suspension.
- Distinction entre atelier, test et automatisation.
- Cohérence entre version publiée et version exécutée.

### P1 — Fiabilisation du runtime

- Validation du cycle de vie des runs.
- Persistance et consultation des résultats.
- Gestion des événements et des déclencheurs.
- Gestion des erreurs et interruptions.
- Validation opérationnelle de J10.
- Fiabilisation des fonctions natives et de la sandbox.

### P2 — Modèle de nodes et de relations

- Clarification du modèle de données.
- Contrats d'entrées et sorties.
- Typage des relations.
- Gestion des branchements et dépendances.
- Création et versionnement des nodes.
- Validation de l'exécution des graphes.

### P3 — Registre des capacités et extensibilité

- Registre central.
- Contrats de capacités.
- Gestion des permissions.
- Versionnement.
- Intégration progressive des skills, MCP et connecteurs.

### P4 — Repositionnement de J11-MEDIA

Une fois les fondations validées, réévaluer le périmètre, les dépendances et la priorité de J11-MEDIA.

Cette roadmap est une hypothèse de structuration, pas une décision de découpage définitive. L'architecte doit pouvoir proposer une organisation différente si les dépendances techniques le justifient.

# 6. MÉTHODE DE TRAVAIL ET GARDE-FOUS

Cette mission doit commencer par une phase d'analyse, et non par une phase de développement.

### Étape 1 — Analyse de l'existant

Examiner les guides, README, TODO, backlog, code, modèles de données et tests.

Identifier les fonctionnalités réellement présentes.

### Étape 2 — Vérification des comportements

Lorsque l'environnement le permet, exécuter les tests et vérifier les parcours critiques.

Ne pas conclure à un fonctionnement opérationnel sur la seule base de l'existence de code.

Distinguer les éléments vérifiés statiquement des éléments effectivement testés.

### Étape 3 — Diagnostic

Comparer l'architecture réelle, les objectifs fonctionnels et les besoins futurs.

Identifier les incohérences et les dépendances.

### Étape 4 — Proposition de cible

Définir les modèles fonctionnels et architecturaux nécessaires.

Éviter de proposer une refonte globale si une consolidation progressive est possible.

### Étape 5 — Validation des décisions

Présenter les conclusions et les arbitrages nécessaires avant toute modification structurante.

Les décisions architecturales importantes devront être documentées sous forme d'ADR (Architecture Decision Records).

### Garde-fous

Pendant cette phase :

- Ne pas engager de développement fonctionnel lié à J11-MEDIA.
- Ne pas créer de nouvelles fonctionnalités simplement pour enrichir le backlog.
- Ne pas remplacer une architecture existante sans justification démontrée.
- Ne pas modifier silencieusement les contrats ou les modèles de données.
- Ne pas considérer un module comme terminé sans critères de validation.
- Ne pas introduire de nouvelles dépendances sans évaluer leur utilité et leur impact.
- Préserver les acquis architecturaux déjà validés.
- Signaler explicitement les éléments impossibles à vérifier.

Les éventuelles corrections urgentes de sécurité ou de fiabilité devront être signalées et soumises à validation avant intervention.

# 7. CRITÈRES DE RÉUSSITE DE LA PHASE

La phase de consolidation sera considérée comme suffisamment aboutie lorsque les conditions suivantes seront réunies.

### Workflow

- Le cycle de vie est défini et cohérent.
- L'utilisateur comprend les possibilités d'action.
- L'activation est explicite et contrôlée.
- Les versions exécutées sont identifiables.

### Runtime

- Le cycle de vie des runs est maîtrisé.
- Les résultats sont traçables.
- Les déclencheurs disponibles sont clairement identifiés.
- Les erreurs et interruptions sont gérées.
- Les principaux parcours d'exécution sont validés.

### Capacités et relations

- Les responsabilités des nodes et des relations sont définies.
- Les contrats d'entrées et sorties sont identifiés.
- Les mécanismes de validation sont explicites.
- Les capacités internes et externes sont distinguées.
- Le modèle permet des extensions sans multiplier les mécanismes spécifiques.

### Qualité globale

- Les écarts entre documentation et code sont identifiés.
- Les principaux risques sont connus.
- Les tests nécessaires sont définis.
- Les dépendances entre les chantiers sont établies.
- Une roadmap réaliste est proposée.

# 8. DÉCISION ATTENDUE À L'ISSUE DE LA MISSION

L'architecte devra présenter une synthèse permettant de répondre à quatre questions :

1. Quel est le niveau de maturité réel des trois fondations ?
2. Quels sont les problèmes qui empêchent actuellement une évolution fiable de la plateforme ?
3. Quels travaux doivent être réalisés en priorité et dans quel ordre ?
4. Dans quelles conditions J11-MEDIA peut-il être engagé ?

La décision finale pourra être :

- Validation du démarrage de J11-MEDIA.
- Validation après réalisation de prérequis.
- Repositionnement de J11-MEDIA.
- Report au profit d'autres priorités.

Cette décision devra être documentée et accompagnée de critères de passage.

---

# 9. MESSAGE FINAL À L'ARCHITECTE

La priorité actuelle n'est pas d'ajouter de nouvelles fonctionnalités à A-IR-DD2, mais de consolider les fondations qui permettront à la plateforme de les accueillir durablement.

Nous devons disposer d'un workflow compréhensible et maîtrisable, d'un moteur d'exécution fiable et prévisible, ainsi que d'un modèle de capacités et de relations réellement extensible.

Il ne s'agit pas de remettre en cause les développements réalisés ni de lancer une refonte générale. Il s'agit de vérifier objectivement ce qui fonctionne, ce qui est incomplet, ce qui reste à valider et ce qui doit évoluer.

J'attends donc une analyse critique, argumentée et fondée sur le dépôt réel, la documentation et les tests.

**La mission ne consiste pas à confirmer la roadmap existante, mais à déterminer quelle est la meilleure trajectoire technique pour faire mûrir A-IR-DD2.**

J11-MEDIA reste un objectif possible, mais son démarrage doit être une conséquence de la maturité de la plateforme, et non une priorité imposée indépendamment de celle-ci.