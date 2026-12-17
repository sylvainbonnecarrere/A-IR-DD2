# NOTE DE CADRAGE ARCHITECTURAL
## Phase de consolidation des fondations de la plateforme A-IR-DD2
**Préalable à la poursuite du projet J11-MEDIA**

**Destinataire :** Architecte IA / Responsable de l'architecture A-IR-DD2  
**Nature de la mission :** Audit transversal, clarification fonctionnelle et consolidation architecturale  
**Statut :** Proposition de cadrage  
**Périmètre :** Architecture, workflow, runtime, nodes, relations, fonctions natives, sandbox et extensibilité

---

# 1. Contexte et justification

Le développement d'A-IR-DD2 a permis de mettre en place une première architecture de gestion et d'orchestration d'agents IA, avec notamment un éditeur de workflows, un moteur d'exécution, des nodes, des mécanismes de persistance et plusieurs pistes d'extension.

Plusieurs évolutions fonctionnelles sont envisagées ou déjà inscrites dans la roadmap, notamment J11-MEDIA, les connecteurs externes, MCP et les skills.

Cependant, l'évolution du projet fait apparaître plusieurs interrogations sur la maturité et la cohérence de ses fondations :

- L'utilisateur ne dispose pas toujours d'une lecture suffisamment claire de l'état réel d'un workflow.
- La distinction entre conception, test, exécution manuelle et automatisation doit être clarifiée.
- Certaines possibilités d'exécution semblent encore dépendre de mécanismes événementiels ou de webhooks non finalisés.
- La gestion des runs, des déclencheurs et de leur traçabilité doit être consolidée.
- La création des nodes et la gestion de leurs relations nécessitent un modèle suffisamment robuste pour supporter les évolutions futures.
- Les fonctions natives, leur sandbox et les mécanismes d'extension doivent être évalués avant d'élargir les capacités de la plateforme.

Le risque est de continuer à ajouter des fonctionnalités sans disposer d'un socle fonctionnel et architectural suffisamment stabilisé.

Il est donc proposé de réaliser une phase préalable de recentrage et de consolidation.

Cette phase ne constitue pas une remise à plat systématique de l'existant. Elle doit au contraire identifier les acquis à préserver, les insuffisances à corriger et les évolutions réellement nécessaires.

# 2. Objectif général de la mission

L'objectif est de rendre A-IR-DD2 suffisamment cohérent, fiable et extensible pour permettre le développement de nouvelles fonctionnalités sans fragiliser l'existant.

La mission s'articule autour de trois fondations prioritaires.

## Fondation 1 — Un workflow compréhensible et maîtrisable par l'utilisateur

L'utilisateur doit comprendre à tout moment :

- Ce que représente son workflow.
- Dans quel état il se trouve.
- Ce qu'il est autorisé à faire.
- Comment le tester.
- Comment l'activer pour une exécution autonome.
- Comment consulter, comprendre et contrôler ses exécutions.

## Fondation 2 — Un moteur d'exécution fiable et prévisible

Le moteur doit garantir un comportement cohérent et traçable, aussi bien lors des tests manuels que lors des exécutions automatisées.

Il doit notamment gérer correctement les événements, les déclencheurs, les erreurs, les interruptions et les résultats des exécutions.

## Fondation 3 — Un modèle de capacités et de relations extensible

La plateforme doit disposer d'un modèle commun permettant de définir, connecter, valider, exécuter et faire évoluer ses nodes et ses capacités.

Ce modèle doit pouvoir accueillir progressivement les fonctions natives, les fonctions utilisateur, les skills, MCP et les connecteurs externes.

# 3. Périmètre de l'audit : six points à examiner

Les six points suivants constituent le périmètre obligatoire du diagnostic.

## POINT 1 — Cycle de vie du workflow et maîtrise utilisateur

### Problématique

L'interface du canvas et l'écran de gestion des workflows doivent présenter une vision cohérente de leur état.

Il faut notamment lever les ambiguïtés entre :

- Un workflow en cours de conception.
- Un workflow prêt à être testé.
- Un workflow testable manuellement.
- Un workflow prêt à être automatisé.
- Un workflow effectivement activé.
- Un workflow suspendu ou en erreur.

La possibilité de sauvegarder des exécutions sur une carte de workflow ne doit pas laisser penser que les mécanismes d'automatisation sont opérationnels lorsqu'ils ne le sont pas encore.

### Travaux demandés

1. Auditer les états actuellement implémentés dans le frontend et le backend.
2. Identifier les éventuelles divergences entre le canvas et l'écran de gestion des workflows.
3. Clarifier la différence entre état de conception, état de validation et état d'automatisation.
4. Examiner le mécanisme d'activation et de désactivation d'un workflow.
5. Vérifier les conséquences d'une modification d'un workflow déjà activé.
6. Définir les informations nécessaires à la compréhension d'un workflow et de ses dernières exécutions.

### Questions architecturales

- L'activation est-elle une propriété du workflow ou d'une version publiée de celui-ci ?
- Peut-on modifier un workflow pendant qu'une version est activée ?
- Comment gérer les différences entre la version éditée et la version exécutée ?
- Quelles conditions doivent être satisfaites avant activation ?
- Comment empêcher l'activation d'un workflow invalide ou incomplet ?

### Livrables attendus

- Cartographie des états actuels.
- Proposition d'un cycle de vie cible.
- Modèle de transition entre les états.
- Proposition de cohérence entre canvas et écran de gestion.
- Description du mécanisme d'activation et de désactivation.
- Liste des corrections nécessaires, avec priorité.

### Critères d'acceptation

Un utilisateur doit pouvoir identifier sans ambiguïté si son workflow est en conception, testable, prêt à être automatisé, activé, suspendu ou en erreur.

L'activation doit être explicite, contrôlée et vérifiable côté backend.

---

## POINT 2 — Runtime, exécutions et gestion des événements

### Problématique

Le runtime est une fondation essentielle de la plateforme.

Il doit garantir que les workflows peuvent être exécutés de manière reproductible et prévisible, indépendamment de leur mode d'utilisation.

Les mécanismes de test manuel, d'exécution autonome, de déclenchement événementiel et de gestion des résultats doivent être cohérents.

### Travaux demandés

1. Auditer l'architecture actuelle du runtime, notamment J10.
2. Cartographier le cycle de vie complet d'un run.
3. Identifier les mécanismes d'exécution réellement opérationnels.
4. Examiner les mécanismes de déclenchement : manuel, événementiel, webhook, planification et autres mécanismes existants.
5. Vérifier la gestion des exécutions simultanées.
6. Examiner la persistance des résultats et leur association aux workflows et à leurs versions.
7. Vérifier la gestion des erreurs, des interruptions, des délais et des tentatives de reprise.
8. Examiner les mécanismes de logs, de traçabilité et de diagnostic.

### Questions architecturales

- Le runtime exécute-t-il toujours une version identifiable et immuable du workflow ?
- Comment un événement déclenche-t-il une exécution ?
- Comment éviter les doubles déclenchements ?
- Comment gérer une exécution bloquée ou interrompue ?
- Comment reprendre une exécution après une erreur ?
- Comment distinguer une exécution de test d'une exécution automatisée ?
- Les résultats d'un run sont-ils suffisamment détaillés pour comprendre le comportement de chaque node ?

### Livrables attendus

- Schéma de l'architecture actuelle du runtime.
- Diagramme du cycle de vie d'un run.
- Inventaire des mécanismes de déclenchement existants.
- Matrice des fonctionnalités opérationnelles, partielles ou non implémentées.
- Proposition du modèle cible d'exécution.
- Liste des risques et des améliorations prioritaires.

### Critères d'acceptation

Une exécution doit être identifiable, traçable et associée à une version précise du workflow.

Les états d'exécution doivent être explicites : en attente, en cours, bloquée, terminée, échouée, annulée ou expirée, selon les besoins confirmés de l'architecture.

Les erreurs doivent être exploitables pour le diagnostic et ne pas laisser l'utilisateur dans un état ambigu.

---

## POINT 3 — Clôture opérationnelle de J10 et fiabilité du runtime

### Problématique

La clôture du développement d'une fonctionnalité ne signifie pas nécessairement que celle-ci est validée dans des conditions opérationnelles.

J10 doit être évalué au-delà de son état d'implémentation dans le code.

Il faut distinguer :
- La clôture du développement.
- La validation unitaire.
- La validation d'intégration.
- La validation de bout en bout.
- La validation opérationnelle dans un environnement représentatif.

### Travaux demandés

1. Reprendre le périmètre et les éléments de clôture de J10.
2. Vérifier les conditions de déploiement et de fonctionnement du runtime.
3. Examiner les workers, les files d'attente et les mécanismes de traitement.
4. Vérifier la configuration MongoDB et les mécanismes de persistance.
5. Examiner les règles réseau, notamment les restrictions d'accès sortant.
6. Vérifier les mécanismes de sécurité et d'isolation.
7. Identifier les tests réellement exécutés et les preuves de validation disponibles.
8. Distinguer les éléments validés des éléments simplement documentés ou déclarés terminés.

### Points de contrôle à examiner

- Configuration et disponibilité des workers.
- Gestion des files d'attente.
- Persistance et cohérence des données.
- Gestion des timeouts.
- Gestion des erreurs et des reprises.
- Isolation des exécutions.
- Contrôle des accès réseau.
- Observabilité et diagnostic.
- Comportement en cas de redémarrage ou de défaillance.

### Livrables attendus

- Bilan de clôture J10.
- Checklist de validation opérationnelle.
- Liste des tests existants et de leurs résultats.
- Liste des éléments non validés.
- Identification des risques de mise en production.
- Plan d'action pour obtenir une validation opérationnelle.

### Critères d'acceptation

Aucune fonctionnalité ne doit être déclarée opérationnellement validée sans preuve correspondante.

L'architecte doit pouvoir préciser ce qui fonctionne, dans quelles conditions, et ce qui reste à sécuriser.

---

## POINT 4 — Modèle des nodes, des relations et structure du workflow

### Problématique

La structure du workflow constitue le socle de l'orchestration.

La relation entre les nodes ne doit pas être réduite à une simple connexion graphique dans le canvas.

Elle doit représenter une relation métier et technique définie, typée et interprétable par le runtime.

Cette fondation est particulièrement importante pour permettre l'évolution future des capacités d'orchestration et des agents.

### Travaux demandés

1. Auditer le modèle actuel des nodes et des connexions.
2. Examiner les contrats d'entrée et de sortie des nodes.
3. Identifier les types de relations actuellement supportés.
4. Vérifier la cohérence entre représentation graphique et comportement du runtime.
5. Examiner les possibilités de branchement, de parallélisme et de convergence.
6. Analyser la gestion des dépendances et des conditions d'exécution.
7. Étudier la gestion des erreurs et des chemins alternatifs.
8. Proposer un modèle extensible de relations.

### Relations à étudier

- Data flow : transmission de données.
- Dependency : dépendance entre nodes.
- Control flow : contrôle de l'ordre d'exécution.
- Conditional : branchement conditionnel.
- Error flow : propagation ou traitement des erreurs.
- Trigger : déclenchement d'une exécution ou d'une séquence.

Ces catégories constituent une base d'étude et ne doivent pas être considérées comme une décision d'architecture déjà validée.

### Questions architecturales

- Un node possède-t-il des ports d'entrée et de sortie typés ?
- Comment valider la compatibilité entre deux ports ?
- Comment définir le mapping des données ?
- Comment représenter une dépendance sans nécessairement transmettre de données ?
- Comment gérer les branches conditionnelles et les convergences ?
- Comment le runtime interprète-t-il les différentes relations ?
- Comment faire évoluer les types de relations sans casser les workflows existants ?

### Livrables attendus

- Cartographie du modèle actuel.
- Proposition du modèle Node / Port / Edge / Relation.
- Définition des types de relations et de leurs comportements.
- Contrats de données et règles de validation.
- Schémas de quelques scénarios représentatifs.
- Identification des adaptations nécessaires dans le canvas et le runtime.

### Critères d'acceptation

La représentation graphique, le modèle persistant et le comportement du runtime doivent reposer sur les mêmes règles métier.

Une relation doit avoir une signification définie, des contraintes et un comportement vérifiable.

---

## POINT 5 — Fonctions natives, création de nodes et sandbox

### Problématique

La plateforme doit pouvoir proposer des capacités natives tout en permettant une extension contrôlée.

La sandbox constitue un élément critique : elle ne doit pas être considérée comme sécurisée simplement parce qu'une fonction peut être exécutée dans un environnement isolé en apparence.

Il faut déterminer les capacités réellement disponibles, leurs limites et leur niveau de sécurité.

### Travaux demandés

1. Inventorier les fonctions natives actuellement disponibles.
2. Identifier les fonctions utilisateur et les mécanismes de création de nouveaux nodes.
3. Examiner le processus de définition, de validation et d'enregistrement d'un node.
4. Auditer les mécanismes d'exécution en sandbox.
5. Examiner les permissions accordées aux fonctions.
6. Vérifier les limites de ressources et les mécanismes d'arrêt.
7. Étudier l'isolation des fichiers, processus et accès réseau.
8. Vérifier les entrées, sorties et erreurs des fonctions exécutées.
9. Définir les conditions nécessaires à l'ajout de nouvelles capacités.

### Points de contrôle de la sandbox

- Isolation des processus.
- Isolation du système de fichiers.
- Restrictions réseau et contrôle des accès sortants.
- Limitation CPU et mémoire.
- Timeouts et arrêt forcé.
- Gestion des dépendances.
- Validation des entrées et sorties.
- Gestion des erreurs et des crashes.
- Isolation entre utilisateurs et tenants.
- Résistance aux tentatives de contournement de l'environnement d'exécution.

### Questions architecturales

- Une fonction native et une fonction utilisateur suivent-elles le même contrat ?
- Comment déclarer les permissions nécessaires à un node ?
- Comment contrôler les ressources consommées ?
- Comment versionner les fonctions ?
- Comment tester un nouveau node avant de le rendre disponible ?
- Comment éviter qu'une fonction compromette le runtime ou les données d'un autre utilisateur ?

### Livrables attendus

- Inventaire des fonctions et nodes existants.
- Cartographie de leur architecture d'exécution.
- Évaluation des mécanismes de sandbox.
- Matrice des tests de sécurité et de fiabilité.
- Proposition d'un contrat commun pour les nodes et fonctions.
- Processus cible de création, validation, versionnement et publication d'un node.

### Critères d'acceptation

Les capacités doivent disposer de contrats explicites.

Les fonctions exécutées doivent être soumises à des limites et permissions définies.

La sécurité de la sandbox doit être démontrée par des tests adaptés, et non déduite de sa seule existence.

---

## POINT 6 — Modèle des capacités, registry, MCP, skills et connecteurs

### Problématique

A-IR-DD2 doit pouvoir intégrer progressivement de nouvelles capacités sans développer un mécanisme spécifique pour chaque technologie ou service.

Il faut donc clarifier le modèle de gestion des capacités et leur intégration dans les workflows et les agents.

Les concepts de node, fonction, skill, MCP et connecteur ne doivent pas être confondus : ils peuvent avoir des rôles et des cycles de vie différents.

### Travaux demandés

1. Auditer les mécanismes actuels de déclaration et d'enregistrement des capacités.
2. Identifier les éventuels registres ou catalogues existants.
3. Définir les différences entre :
   - Node.
   - Fonction native.
   - Fonction utilisateur.
   - Skill.
   - Outil MCP.
   - Connecteur externe.
   - Trigger.
4. Étudier la possibilité d'un registre centralisé des capacités.
5. Définir les contrats et schémas nécessaires à leur découverte et à leur utilisation.
6. Examiner les mécanismes de versionnement et de compatibilité.
7. Étudier la gestion des permissions et des secrets.
8. Évaluer les mécanismes d'intégration avec les agents et les workflows.
9. Proposer une architecture d'intégration progressive des services externes.

### Questions architecturales

- Comment un agent découvre-t-il les capacités auxquelles il a accès ?
- Comment un workflow référence-t-il une capacité ?
- Comment distinguer la définition d'une capacité de son instance configurée ?
- Comment gérer les credentials et les connexions externes ?
- Comment contrôler les permissions par utilisateur, agent et workflow ?
- Comment gérer les évolutions de schémas et de versions ?
- Comment garantir qu'une intégration externe ne fragilise pas le runtime ?

### Capacités à prendre en compte

**Fonctions natives et utilisateur :** capacités exécutables directement par la plateforme.

**Skills :** instructions, méthodes et connaissances spécialisées pouvant guider un agent. Une skill n'est pas nécessairement un outil exécutable.

**MCP :** mécanisme standardisé d'accès à des outils et ressources externes.

**Connecteurs :** intégrations avec des services tiers, avec gestion des authentifications, des permissions, des événements et des échanges de données.

**Triggers :** mécanismes permettant de déclencher un workflow à partir d'un événement, d'une action ou d'une condition.

### Livrables attendus

- Cartographie des capacités existantes.
- Proposition d'une classification fonctionnelle.
- Proposition d'un registre centralisé des capacités.
- Définition des contrats et des métadonnées.
- Modèle de permissions et de gestion des credentials.
- Architecture cible d'intégration des skills, MCP et connecteurs.
- Proposition d'une stratégie de déploiement progressif.

### Critères d'acceptation

L'ajout d'une nouvelle capacité ne doit pas nécessiter de modifier systématiquement le cœur du runtime.

Les capacités doivent être découvrables, versionnées, validables et soumises à des permissions explicites.

L'architecture doit permettre d'intégrer progressivement des services sans créer de dépendances excessives entre les composants.

---

# 4. Synthèse : articulation des six points avec les trois fondations

| Fondations prioritaires | Points de l'audit associés |
|---|---|
| 1. Workflow compréhensible et maîtrisable | Point 1 : cycle de vie et maîtrise utilisateur |
| 2. Moteur fiable et prévisible | Point 2 : runtime, runs et événements ; Point 3 : clôture opérationnelle J10 |
| 3. Modèle de capacités et de relations extensible | Point 4 : nodes et relations ; Point 5 : fonctions et sandbox ; Point 6 : registry, MCP, skills et connecteurs |

Les six points sont complémentaires. Ils ne doivent pas être traités comme six projets indépendants.

L'architecte devra notamment identifier les dépendances entre eux et proposer un ordre de réalisation cohérent.

# 5. Méthode de travail demandée

La mission doit commencer par un diagnostic de l'existant.

**Aucune nouvelle fonctionnalité ne doit être développée pendant la phase initiale d'audit, sauf nécessité expressément justifiée et validée.**

## Étape 1 — Inventaire et diagnostic

Examiner les éléments réellement présents dans le dépôt :

- Code frontend et backend.
- Modèles de données.
- Routes API.
- Services et composants.
- Runtime et mécanismes d'exécution.
- Documentation et guides.
- TODO et backlog.
- Tests unitaires, d'intégration et E2E.
- Historique des décisions architecturales, lorsqu'il est disponible.

Pour chaque fonctionnalité, indiquer son état réel.

Utiliser systématiquement la classification suivante :

| Niveau | Signification |
|---|---|
| Non commencé | Aucun élément concret identifié |
| Conçu | Architecture ou spécification disponible |
| Implémenté | Présent dans le code |
| Testé unitairement | Tests unitaires exécutés et concluants |
| Testé en intégration | Interactions entre composants validées |
| Validé E2E | Parcours fonctionnel complet validé |
| Validé opérationnellement | Fonctionnement vérifié dans un environnement représentatif |

Ne pas assimiler une fonctionnalité documentée à une fonctionnalité opérationnelle.

## Étape 2 — Analyse des écarts

Pour chaque point de l'audit :

- Décrire la situation actuelle.
- Identifier les écarts avec le besoin cible.
- Identifier les incohérences entre code, documentation et tests.
- Évaluer les conséquences fonctionnelles et techniques.
- Identifier les dépendances avec les autres points.
- Évaluer la criticité et le niveau de risque.

## Étape 3 — Architecture cible

Proposer une architecture cible cohérente, en privilégiant la consolidation de l'existant.

Le modèle conceptuel devra notamment étudier les objets suivants :

- Workflow.
- Node.
- Port.
- Edge / Relation.
- Release ou version publiée.
- Deployment / Activation.
- Trigger.
- Run.
- Capability / Registry.
- Credentials et permissions.

Ce modèle est une base de réflexion. Il ne constitue pas une obligation de créer tous ces objets sous forme de nouvelles entités techniques si l'existant répond déjà correctement aux besoins.

Les propositions devront expliciter les responsabilités de chaque composant et leurs interactions.

## Étape 4 — Plan de consolidation

Construire un plan de travail priorisé.

Pour chaque évolution proposée, préciser :

- Le problème à résoudre.
- Le bénéfice attendu.
- Les composants concernés.
- Les dépendances.
- Le niveau de risque.
- Les impacts sur l'existant.
- Les tests nécessaires.
- Les critères d'acceptation.
- L'estimation de complexité.
- La nécessité éventuelle d'une migration de données.

Distinguer les corrections indispensables des améliorations souhaitables et des évolutions futures.

## Étape 5 — Validation avant développement

Présenter les conclusions et les choix d'architecture avant toute mise en œuvre.

Les décisions structurantes devront être documentées sous forme d'ADR lorsque cela est pertinent.

Aucune modification importante du modèle de données, du runtime ou des contrats entre composants ne devra être engagée sans validation préalable.

# 6. Livrables obligatoires de la mission

La mission doit aboutir à six livrables concrets.

### Livrable 1 — Cartographie de l'architecture existante

Document décrivant :
- Les composants frontend et backend.
- Les principaux services.
- Les modèles de données.
- Les interactions entre composants.
- Le runtime et les mécanismes d'exécution.
- Les dépendances techniques.
- Les points de fragilité identifiés.

La cartographie doit refléter le code réellement présent, et non uniquement l'architecture théorique.

### Livrable 2 — Matrice de maturité fonctionnelle

Tableau de l'ensemble des fonctionnalités examinées, avec :
- Leur état réel.
- Leur niveau de validation.
- Les preuves disponibles.
- Les anomalies ou limites identifiées.
- Leur criticité.
- Les actions nécessaires.

### Livrable 3 — Modèle métier et architectural cible

Proposition structurée des modèles Workflow, Node, Port, Edge, Release, Deployment, Trigger et Run, ainsi que du modèle de capacités.

Inclure les principaux diagrammes de données et de séquences nécessaires à la compréhension.

### Livrable 4 — Audit du runtime et de la sandbox

Document spécifique sur :
- La fiabilité des exécutions.
- Les événements et déclencheurs.
- La gestion des runs.
- La clôture opérationnelle de J10.
- Les fonctions natives.
- La sécurité et l'isolation de la sandbox.

Inclure une matrice des tests à réaliser et des preuves attendues.

### Livrable 5 — Architecture d'extensibilité

Proposition concernant :
- La création et le versionnement des nodes.
- Les relations typées.
- Le registre des capacités.
- Les skills.
- MCP.
- Les connecteurs.
- Les permissions et les credentials.

Préciser les mécanismes communs à privilégier et les éléments qui doivent rester indépendants.

### Livrable 6 — Roadmap de consolidation et recommandation

Roadmap ordonnée avec :
- Les chantiers prioritaires.
- Les dépendances.
- Les risques.
- Les critères d'acceptation.
- Les tests de validation.
- Les éléments à reporter.

Conclure par une recommandation argumentée sur la suite du projet.

# 7. Principes directeurs et contraintes

Les principes suivants doivent guider les propositions.

**1. Préserver les acquis**

Ne pas reconstruire un composant qui fonctionne correctement sans justification technique solide.

**2. Éviter la complexité prématurée**

Ne pas introduire de nouvelles couches d'abstraction si elles ne répondent pas à un besoin identifié.

**3. Privilégier les contrats communs**

Les nodes, fonctions et capacités doivent s'appuyer sur des interfaces explicites et cohérentes.

**4. Séparer les responsabilités**

L'interface graphique, le modèle métier, le runtime et les mécanismes d'intégration ne doivent pas être excessivement couplés.

**5. Prioriser la fiabilité**

La capacité à exécuter correctement un workflow existant est prioritaire sur l'ajout de nouvelles fonctionnalités.

**6. Démontrer la maturité**

Une fonctionnalité ne peut être considérée comme fiable sans tests et preuves adaptés à son niveau de criticité.

**7. Documenter les décisions**

Les évolutions structurantes doivent être accompagnées de décisions architecturales explicites.

# 8. Périmètre exclu de cette phase

Afin d'éviter une dispersion supplémentaire, les éléments suivants ne constituent pas des objectifs de développement immédiats :

- Développement fonctionnel de J11-MEDIA.
- Ajout massif de nouveaux connecteurs.
- Multiplication des intégrations MCP.
- Ajout de nouvelles familles de nodes sans validation du modèle.
- Extension des fonctions natives sans validation de la sandbox.
- Refonte graphique générale du SaaS sans lien direct avec les problèmes de maîtrise des workflows.

Ces sujets peuvent être étudiés dans le cadre de l'architecture cible, mais leur développement doit rester conditionné aux conclusions de la mission.

# 9. Décision à prendre à l'issue de la phase

Cette phase doit aboutir à une décision stratégique sur la suite du développement.

Trois orientations sont possibles :

**Option A — Poursuite de J11-MEDIA**

Les fondations sont jugées suffisamment solides. Les éventuelles dépendances restantes sont maîtrisées et J11-MEDIA peut être engagé.

**Option B — Repositionnement de J11-MEDIA**

Certaines parties peuvent être développées, mais le périmètre ou l'ordre de réalisation doit être adapté pour tenir compte des dépendances architecturales.

**Option C — Report de J11-MEDIA**

Les fondations présentent des insuffisances suffisamment importantes pour justifier une phase de consolidation préalable sur les workflows, le runtime ou le modèle de capacités.

L'architecte doit justifier sa recommandation à partir des constats, des risques et des preuves recueillies.

# 10. Résultat final attendu

À la fin de cette mission, nous devons disposer d'une vision claire et partagée :

- De ce qui fonctionne réellement dans A-IR-DD2.
- De ce qui est seulement partiellement implémenté.
- Des points qui fragilisent actuellement la plateforme.
- Des fondations qui doivent être consolidées.
- De l'architecture cible à privilégier.
- De l'ordre logique des prochains développements.
- Des conditions nécessaires pour reprendre J11-MEDIA ou engager d'autres priorités.

**L'objectif n'est pas de ralentir le développement d'A-IR-DD2, mais de réduire le risque de construire de nouvelles fonctionnalités sur des fondations encore insuffisamment maîtrisées.**

La priorité est de disposer d'une plateforme dont les workflows sont compréhensibles, dont le moteur est fiable et dont les capacités peuvent évoluer sans remettre en cause l'architecture existante.

La phase doit donc se conclure par un diagnostic documenté, une proposition architecturale argumentée et une roadmap soumise à validation avant reprise du développement.