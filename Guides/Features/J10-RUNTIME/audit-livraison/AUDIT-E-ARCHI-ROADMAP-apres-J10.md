# AUDIT-E — Vision architecturale après J10

**Statut :** proposition de décision centrale après revue des audits A, B, C et D  
**Base vérifiée :** dépôt local au 17 décembre 2026, après la clôture code de J10  
**Objet :** distinguer ce qui fonctionne, ce qui n'est que partiellement livré, et ce qu'il faut réellement construire ensuite  
**Décision proposée :** **Option B — repositionner/redimensionner J11-MEDIA**

---

## 1. Verdict exécutif

Le constat commun aux quatre audits est juste : **J10 possède maintenant un vrai moteur, mais pas encore un produit runtime complet et opérable de bout en bout.**

Il faut toutefois éviter un contre-sens important : le J10 n'est pas un simple prototype ni une collection de stubs. Le dépôt contient aujourd'hui :

- des contrats `WorkflowRelease`, `WorkflowDeployment`, `WorkflowRun`, `WorkflowRunEvent` ;
- une file MongoDB avec leases, transitions atomiques, idempotence et reprise ;
- un orchestrateur de graphe avec branches, conditions, retries et parallèle borné ;
- une machine à états de tour agentique pure et ses tests de parité ;
- des handlers LLM réels, un scheduler CRON, des webhooks et une entrée humaine ;
- des workspaces isolés par run, des artefacts hashés et une rétention ;
- une vue Atelier/Supervision, un overlay runtime et un replay d'événements par `seq` ;
- un worker dédié et des tests d'intégration/E2E avec un faux provider HTTP.

Le problème n'est donc pas l'absence de runtime. Le problème est que le système présente encore une **maturité inégale** :

| Couche | Réalité |
|---|---|
| Domaine runtime | substantiel, cohérent et testé |
| Persistance / worker / sécurité | avancé |
| Exécution réelle serveur | implémentée, mais opt-in et non prouvée avec les fournisseurs réels |
| Canvas et gestion utilisateur | partiels, avec des ruptures de parcours |
| Opérations | partiellement automatisées, encore dépendantes du poste/staging |
| Modèle de capacités / relations | présent par morceaux, sans architecture commune achevée |

### Décision recommandée

1. **Ne pas reprendre la construction d'un second moteur.**
2. **Considérer J10 livré côté code moteur, mais non clôturé côté produit/opérations.**
3. **Ouvrir une phase courte et mesurable de “vérité du parcours”**, précédée
   d'un Gate 0 léger de configuration standardisée, puis centrée sur :
   - créer/sauvegarder un graphe ;
   - le tester ;
   - publier et activer ;
   - recevoir un trigger ;
   - observer le run ;
   - le désactiver ou l'arrêter.
4. **Redimensionner J11-MEDIA** :
   - autoriser les travaux génériques d'artefacts et de contrats déjà utiles au runtime ;
   - différer les écrans médias, le stockage avancé et les interactions UI spécifiques ;
   - ne reprendre son objectif complet qu'après preuve du parcours J10.
5. **Reporter Nango, une adoption MCP généralisée, la migration React Flow et une refonte du composant agent** tant qu'ils ne sont pas démontrés comme prérequis.

---

## 2. Méthode d'évaluation

Les audits A à D ont été confrontés :

- aux contrats purs de `backend/src/domain/workflow/` et `backend/src/domain/agentTurn/` ;
- aux modèles MongoDB, routes J10, worker, scheduler, webhooks et workspace ;
- aux composants et stores frontend ;
- aux tests backend/front, à la configuration CI et aux variables d'environnement ;
- aux écarts entre ce qui est annoncé, exposé à l'utilisateur et effectivement opérationnel.

Échelle utilisée :

| Niveau | Signification |
|---:|---|
| 0 | absent |
| 1 | conçu / contrat |
| 2 | implémenté mais non intégré ou difficile à utiliser |
| 3 | intégré et testé en composants/intégration |
| 4 | parcours E2E reproductible en environnement technique |
| 5 | validé en environnement représentatif et exploitable |

Cette distinction évite de confondre :

- **code présent** ;
- **route existante** ;
- **parcours accessible dans l'interface** ;
- **test de composant** ;
- **validation E2E avec faux provider** ;
- **validation opérationnelle avec infrastructure et credentials réels**.

Le faux provider HTTP reste une preuve légitime de protocole. Il ne constitue
pas, seul, la preuve de sortie du Gate 1.

---

## 3. Points de consensus des audits

Les quatre audits convergent sur les points suivants.

### 3.1. Le cycle de vie utilisateur doit devenir intelligible

Le produit doit distinguer visiblement :

- le workflow sélectionné ;
- le brouillon en édition ;
- la release publiée ;
- le déploiement autonome ;
- le run exécuté.

Le vocabulaire `isActive` ne suffit pas. Une seule machine à trois états `DRAFT / READY / ACTIVE` serait trop réductrice, car elle écraserait :

- l'état du graphe ;
- la validité d'une release ;
- l'état du scheduler ;
- le kill switch ;
- le statut d'un run ;
- la vue actuellement affichée.

La bonne solution est donc :

- des états métier distincts ;
- une **projection UX simple** calculée pour l'utilisateur :
  - Manuel ;
  - À compléter ;
  - Prêt ;
  - Actif ;
  - En pause / erreur.

### 3.2. Le vrai parcours prime sur l'ajout de fonctionnalités

Le parcours de référence est commun à tous les audits :

```text
dessiner -> sauvegarder -> tester -> publier -> activer
         -> déclencher -> observer -> décider -> arrêter
```

Une clôture de jalon n'est crédible que si ce parcours est :

1. possible depuis l'interface ;
2. persistant après rechargement ;
3. exécuté contre un runtime réel ;
4. observable ;
5. interrompu proprement ;
6. rejoué par un test navigateur.

### 3.3. Le moteur et le graphe ont besoin d'un même contrat

Les audits demandent à juste titre :

- des entrées/sorties structurées ;
- des relations qui ont une signification exécutable ;
- une validation du graphe ;
- une séparation data flow / contrôle / trigger / capacité ;
- une extensibilité sans ajouter un cas particulier au runtime à chaque node.

Le dépôt possède déjà une base utile :

- `ReleaseSnapshotNode` ;
- `ReleaseSnapshotEdge` ;
- `ReleaseNodeOutput` ;
- `ArtifactRef` ;
- conditions d'arêtes ;
- stratégies `fail-fast`, `continue`, `retry`.

Il faut étendre et consolider ces contrats, pas introduire un deuxième `NodeEnvelope` concurrent sans preuve d'un besoin non couvert.

### 3.4. La validation opérationnelle manque

Les tests J10 sont nombreux, mais une partie essentielle utilise :

- des handlers stub ;
- un provider HTTP simulé ;
- des environnements Mongo de CI ;
- des commandes API directes.

Ce niveau prouve une intégration technique robuste. Il ne prouve pas encore :

- l'installation simple chez un utilisateur ;
- un fournisseur cloud réellement configuré ;
- le déclenchement depuis l'UI ;
- le déploiement du worker dédié ;
- le pare-feu egress staging ;
- le comportement après plusieurs heures et plusieurs workflows actifs.

### 3.5. J11 ne doit pas devenir une fuite en avant

Tous les audits s'accordent pour ne pas empiler médias, MCP, OAuth, connecteurs, skills et nouvelles familles de nodes sur un parcours encore incomplet.

Le bon arbitrage n'est pas un blocage général du projet. C'est un **gate de maturité** :

- J10 doit être utilisable et observable ;
- les contrats d'artefacts doivent être stables ;
- l'isolation filesystem doit être prouvée ;
- la sécurité du réseau doit être exploitée en staging.

---

## 4. Ce qui fonctionne réellement

### 4.1. Contrats de domaine — maturité 4/5

Le domaine J10 est le point le plus solide.

Fonctionnalités présentes :

- release immuable avec `contentHash` ;
- versionnement ;
- activation, swap et désactivation au niveau du contrat ;
- `maxConcurrentRuns`, kill switch et audit ;
- budgets par release/run ;
- machine à états des runs ;
- terminalité irréversible ;
- human input typé ;
- événement durable avec `seq` ;
- replay d'une trace.

Limites :

- certaines opérations existent dans le domaine mais pas dans une API ou une UX complète ;
- le frontend ne consomme pas encore tous les états comme source unique.

### 4.2. Queue, worker et reprise — maturité 4/5

Le dépôt possède :

- une queue MongoDB ;
- un worker embedded et un worker dédié ;
- des leases et heartbeats ;
- la reprise après crash par trace ;
- le refus fail-closed des handlers stub en production ;
- des métriques et alertes J10 ;
- le record `intended -> done` pour éviter de fabriquer des résultats.

Limites :

- la valeur par défaut de développement reste fragile si `J10_EFFECT_HANDLERS` n'est pas configurée ;
- le `worker:j10` est un process séparé à déployer, pas une preuve de déploiement actuel ;
- les tests E2E prouvent le mécanisme, pas l'exploitation continue.

### 4.3. Exécution de graphe — maturité 3–4/5

Le moteur gère :

- ordre topologique ;
- trigger/event comme points d'entrée ;
- conditions sur arêtes ;
- fan-out borné ;
- join implicite par attente des prédécesseurs ;
- retry par nœud ;
- persistance des outputs par artefact ;
- reprise d'un output existant.

Limites :

- le graphe dessiné dans React Flow n'est pas encore alimenté de façon fiable vers le runtime ;
- certaines notions de relation restent implicites dans `ReleaseSnapshotEdge` ;
- les erreurs et branches ne disposent pas encore d'une expérience visuelle complète.

### 4.4. LLM réel et outils — maturité 3/5

Le runtime peut :

- résoudre provider/modèle/système prompt depuis le snapshot du run ;
- utiliser le proxy BFF et le Credential Vault ;
- rattacher `runId` et `agentInstanceId` aux métriques LLM ;
- exécuter `web_fetch` avec allowlist, IP pinning et anti-rebinding ;
- injecter les entrées amont dans le prompt.

Limites :

- l'activation est refusée si `J10_EFFECT_HANDLERS` n'est pas explicitement `wired` ;
- cette variable n'est pas exposée dans `backend/.env.example` et insuffisamment visible dans le README ;
- la couverture E2E « real LLM » emploie un faux serveur HTTP, ce qui est correct pour le protocole mais pas une validation provider réelle.

### 4.5. Artefacts et isolation filesystem — maturité 4/5

Le `RunWorkspace` fournit :

- une racine par `runId` ;
- `input/`, `scratch/`, `output/`, `checkpoint/` ;
- rejet du path traversal, des encodages trompeurs et des symlinks ;
- hash SHA-256 et métadonnées ;
- confinement des lectures, écritures et suppressions.

Limite importante :

- le workspace workflow historique `source/build/output` et le workspace J10 par run ne forment pas encore une API de publication unifiée pour tous les outils et médias.

### 4.6. Canvas Atelier/Supervision — maturité 2–3/5

Le frontend possède :

- un store de vue ;
- un sélecteur Atelier / En direct / Historique ;
- des contrôles de test J10 ;
- une résolution automatique Atelier ou Supervision ;
- un wrapper de node runtime ;
- un overlay `waiting_human`, erreurs et statut.

Limites :

- les arêtes tracées restent dans l'état local `useEdgesState([])` sans être persistées ni reconnectées au store ;
- l'activation, le swap, la création de release et l'arrêt normal ne sont pas exposés par `j10RuntimeService` ;
- les modes sont visibles, mais « En direct » dépend d'une activation impossible depuis l'UI actuelle ;
- la page Tim ne crée pas encore les triggers J10 depuis un parcours complet ;
- l'historique lit la release exacte du run via un hook, mais ce rendu n'est pas branché au canvas principal ;
- la gestion des workflows affiche surtout « sélectionné/actif » au sens ouverture, avec un badge supplémentaire plutôt qu'un poste de pilotage cohérent.

### 4.7. Triggers — maturité 3/5

Scheduler, webhooks et admission de concurrence existent côté backend. La sécurité et l'idempotence sont raisonnablement avancées.

Limites :

- création et armement des triggers encore centrés sur l'API ;
- absence d'un parcours Tim complet et d'une URL de test guidée ;
- `armed` par trigger reste un besoin séparé de `enabled` et du déploiement ;
- la distinction trigger configuré / armé / prêt / bloqué n'est pas encore une expérience utilisateur complète.

### 4.8. Opérations — maturité 2–3/5

Le projet fournit :

- worker dédié ;
- health check et métriques ;
- script gateway egress ;
- scénarios CI J10 et scan runtime.

Limites :

- configuration staging/production et pare-feu egress encore à exécuter ;
- installation et secrets J10 non réunis dans un parcours local simple ;
- absence de preuve longue durée, charge soutenue et récupération d'incident sur environnement représentatif.

---

## 5. Les manques qui bloquent réellement la suite

### 5.1. Blocage critique — vérité graphe ↔ runtime

Le canvas ajoute des edges dans son état React Flow local. Le backend possède pourtant :

- `WorkflowEdgeService` ;
- `createEdge` ;
- les APIs V2 ;
- le snapshot de release construit depuis les edges persistés.

Conséquence :

> un lien visible et sauvegardé visuellement peut ne pas être le lien réellement exécuté par J10.

C'est le point le plus grave, car il casse la confiance entre :

- ce que l'utilisateur dessine ;
- ce que le snapshot publie ;
- ce que le worker exécute.

La correction doit faire de `useDesignStore` la source unique du graphe en édition, avec un seul service de persistance pour le canvas, le reload, l'autosave et la release.

### 5.2. Blocage critique — activation sans parcours utilisateur

Les routes permettent :

- créer une release ;
- l'activer ;
- permuter une release ;
- mettre le kill switch.

Le client frontal n'expose pas les méthodes correspondantes, et aucune route simple de désactivation normale n'est disponible dans le parcours.

Il faut distinguer :

- **désactivation normale** : fermer les nouveaux triggers, conserver les runs en cours ;
- **kill switch** : arrêt d'urgence/gouvernance.

Le kill switch n'est pas un substitut à un bouton « arrêter l'automatisation ».

### 5.3. Blocage critique — runtime réel configuré hors chemin standard

Le système échoue correctement lorsqu'il n'est pas câblé, mais l'utilisateur ne dispose pas encore du chemin standard pour le câbler.

Il faut ajouter à la configuration supportée :

- `J10_EFFECT_HANDLERS` ;
- `J10_WORKER_MODE` ;
- `J10_STORAGE_ROOT` ;
- les attentes Mongo/worker ;
- la commande de vérification et le scénario local.

Le projet doit expliquer clairement trois niveaux :

1. mode démonstration sans exécution réelle ;
2. mode local réel cloud + Vault ;
3. mode production worker dédié + egress.

Ces trois niveaux deviennent un **Gate 0 préalable** : il ne livre pas une
nouvelle fonctionnalité, mais empêche de prouver un Gate 1 avec un stub silencieux.

### 5.4. Blocage majeur — création et armement des triggers depuis l'UI

Un workflow ne devient autonome que si l'utilisateur peut :

- ajouter un trigger ;
- le configurer ;
- le tester ;
- le désarmer/activer indépendamment ;
- connaître sa prochaine exécution ;
- diagnostiquer un blocage.

Le runtime scheduler seul ne ferme pas ce parcours.

### 5.5. Blocage majeur — Supervision encore partielle

Le système affiche le statut, mais le canvas ne reconstruit pas encore complètement :

- la release du run historique ;
- les entrées/sorties par node ;
- les métriques cohérentes du run ;
- la différence `release active v3 / historique v2`.

L'overlay est une bonne architecture, mais un composant capable de rendre des badges n'est pas encore une expérience de supervision.

### 5.6. Blocage majeur — opérations et sécurité réseau non validées

J10 ne doit pas être déclaré prêt pour production avant :

- installation et contrôle du pare-feu egress staging ;
- vérification du worker dédié ;
- tests de reprise avec plusieurs processus ;
- healthcheck exploitable ;
- politique de rétention et sauvegarde ;
- journalisation sans secrets en conditions réelles.

---

## 6. Points qui ne bloquent pas le prochain lot

Les sujets suivants sont importants, mais ne doivent pas imposer une refonte avant le parcours J10.

### Migration React Flow 11 → `@xyflow/react` 12

Utile comme dette front, mais elle ne corrige aucun des quatre défauts prioritaires :

- edges non persistés ;
- activation absente ;
- wiring non standardisé ;
- trigger UI incomplet.

Arbitrage :

> migrer après stabilisation du contrat canvas, avec un lot dédié et des tests de rendu/interaction, pas comme prérequis au runtime.

### Refonte générale de `V2AgentNode`

Le wrapper `RuntimeWorkflowNodeRenderer` + `RuntimeNodeOverlay` est la bonne direction. Le composant monolithique existe, mais la supervision n'a pas besoin d'une réécriture générale pour être rendue fiable.

Arbitrage :

> conserver le zero-touch sur `V2AgentNode` jusqu'au parcours E2E. N'extraire des sous-composants que si les tests et l'architecture du node le justifient.

### Nango

L'intégration Nango répond à un besoin OAuth futur, pas à une dépendance démontrée du runtime actuel.

Arbitrage :

> définir d'abord le contrat Connection/Profile/Credential/Capability. Choisir Nango, une implémentation interne ou une autre solution seulement après un cas OAuth concret.

### MCP comme protocole universel

MCP est un mécanisme de capacité externe, pas un modèle obligatoire pour tout.

Arbitrage :

> créer un registre de capacités polymorphe. MCP, HTTP, fonction locale, skill, trigger et media provider deviennent des adaptateurs.

### Modèles locaux en autonome

Le blocage actuel est sain par défaut. Un navigateur ne peut pas être considéré comme un worker permanent.

Arbitrage :

- loopback navigateur : Atelier uniquement ;
- modèle local sur le serveur : futur profil explicite `executionLocus: server-local` ;
- autorisation via allowlist, URL validation, SSRF guard et preuve de disponibilité ;
- jamais d'activation automatique d'un profil loopback utilisateur.

---

## 7. Arbitrages centraux

### 7.1. Deux sources, trois vues

Le produit peut proposer trois libellés :

- Atelier ;
- En direct ;
- Historique.

Architecturalement, il reste deux sources :

| Vue | Source |
|---|---|
| Atelier | brouillon / run interactif |
| En direct | release active |
| Historique | release exacte du run sélectionné |

Cette précision évite de créer un troisième modèle de graphe.

### 7.2. Pas de machine unique `DRAFT -> READY -> ACTIVE`

`Workflow`, `WorkflowRelease`, `WorkflowDeployment`, `WorkflowRun` et `WorkflowCanvasView` ont des responsabilités différentes.

La page de gestion peut afficher une projection simple :

```text
Manuel | À compléter | Prêt | Actif | En pause/erreur
```

Cette projection ne doit pas devenir le contrat de stockage.

### 7.3. Arête visuelle ≠ relation métier complète

Une edge React Flow doit porter une référence à une relation de domaine, avec au minimum :

- `sourceNodeId` / `targetNodeId` ;
- type de relation ;
- mapping de données ;
- condition ;
- comportement d'erreur ;
- compatibilité de ports.

Le dessin peut rester simple au début, mais le snapshot doit être complètement explicite.

### 7.4. Le registre de capacités est le prochain domaine, pas le prochain produit

Une capacité doit distinguer :

- définition ;
- version ;
- instance configurée ;
- permission ;
- credential/connection ;
- point d'exécution.

Typologie minimale :

- `tool` natif ;
- fonction utilisateur ;
- skill/instructions ;
- outil MCP ;
- connecteur externe ;
- trigger ;
- media processor.

Ces catégories ne doivent pas masquer un même contrat d'entrée/sortie et d'effet.

### 7.5. La preuve du parcours est plus importante que la taille de la roadmap

Une phase est terminée quand un utilisateur peut :

1. dessiner un graphe ;
2. recharger et retrouver les edges ;
3. tester le graphe ;
4. créer la release ;
5. activer l'automatisation ;
6. observer le run déclenché ;
7. désactiver ou interrompre ;
8. retrouver les résultats.

Ce scénario vaut davantage qu'une accumulation d'US supplémentaires.

### 7.6. `ArtifactRef` est le contrat de passage runtime/médias

Les artefacts ne doivent pas être gouvernés par deux modèles de chemins.

Le contrat commun minimal doit porter :

- un chemin relatif confiné sous une racine autorisée ;
- un hash SHA-256 ;
- un type MIME et une taille ;
- le run ou la release de provenance ;
- une classification de publication : temporaire, workspace ou catalogue ;
- une politique de rétention.

Le premier objectif est de résoudre l'interopérabilité entre `RunWorkspace`
et l'ancien workspace `source/build/output`. Ce travail est infrastructurel ;
il ne lance pas encore les fonctionnalités UX de J11-MEDIA.

---

## 8. Roadmap de consolidation

Cette roadmap est volontairement courte. Elle définit des gates de maturité, pas un backlog exhaustif.

### Gate 0 — Configuration et vérité d'exécution

**Objectif :** rendre explicite le mode dans lequel tourne le runtime.

Contenu :

- `J10_EFFECT_HANDLERS`, `J10_WORKER_MODE`, `J10_STORAGE_ROOT` dans l'exemple
  d'environnement ;
- trois modes documentés : démonstration/simulation, local réel avec Vault et
  provider cloud, production avec worker dédié et egress contrôlé ;
- commande de diagnostic couvrant MongoDB, worker, handlers, stockage et readiness ;
- documentation de `runtime:check`, `runtime:scan` et des limites du mode stub.

Preuve de sortie :

```text
Un opérateur sait exactement quel runtime est actif et ne peut pas interpréter
une exécution simulée comme une preuve de production.
```

### Gate 1 — Vérité du graphe et parcours complet

**Objectif :** ce que le canvas montre est exactement ce que la release et le worker exécutent.

Contenu :

- edges contrôlés par le Design Store ;
- persistance + reload ;
- validation des relations ;
- snapshot/release créée par une action utilisateur ;
- activation/désactivation exposées ;
- trigger minimal CRON testable depuis l'UI ;
- `armed` par trigger, distinct de `enabled`, `active` et `breakpoint` ;
- URL de test pour les webhooks ;
- preuve exécutée avec `J10_EFFECT_HANDLERS=wired` et un credential Vault réel ;
- orchestration Playwright complète contre backend buildé câblé ;
- unification minimale des références d'artefacts ;
- configuration locale J10 documentée.

Preuve de sortie :

```text
À l'écran, relier deux nodes, recharger, tester, publier, activer,
attendre le trigger, voir le run et arrêter le workflow.
```

Le gate échoue si une étape exige un appel HTTP manuel ou une lecture directe de
MongoDB. Il échoue aussi si sa preuve de sortie repose uniquement sur des handlers
stub ou un faux provider présenté comme une validation réelle.

### Gate 2 — Supervision véridique

**Objectif :** comprendre ce qui s'est passé sans reconstruire mentalement le système.

Contenu :

- graphe de la release du run, pas du draft actuel ;
- statut, durée, coût/tokens, erreurs par node ;
- entrées/sorties consultables ;
- approbation `waiting_human` ;
- page Gestion synthétisant l'état des workflows ;
- replay identique depuis la Supervision ;
- diff lisible entre release active et release du run historique ;
- reprise après reconnexion.

Preuve de sortie :

```text
L'utilisateur identifie en moins d'une minute quel workflow, quelle release,
quel trigger, quel node et quelle erreur ont produit l'état affiché.
```

### Gate 3 — Exploitabilité représentative

**Objectif :** faire fonctionner J10 sur un environnement proche de la production.

Contenu :

- worker dédié ;
- egress staging installé et contrôlé ;
- run réel avec credential Vault ;
- crash/restart du worker ;
- concurrence bornée ;
- rétention et sauvegarde ;
- métriques et alertes consommables ;
- runbooks egress rejoués avec les commandes séparées
  `gateway-egress-setup.sh` puis `--check` ;
- fraîcheur du snapshot de santé inférieure à 15 minutes ;
- MongoDB version supportée, worker dédié et charge CI reproductible ;
- garde-fous sécurité avant exposition publique : cookie HttpOnly, CSP enforce
  et refus de la clé API sur les endpoints historiques.

Preuve de sortie :

```text
Un run CRON réel fonctionne sur staging, survit au redémarrage du worker,
est observable et respecte les restrictions réseau.
```

### Gate 4 — Contrat extensible de nodes et capacités

**Objectif :** ajouter un mécanisme sans modifier le cœur du runtime.

Contenu :

- registre de capacités ;
- ports typés ;
- relation data/control/trigger/capability ;
- contrat de version et permission ;
- adaptateurs tool/function/MCP/connector/skill.

Preuve de sortie :

```text
Un nouveau type de capacité est enregistré, validé, exécuté et supervisé
sans ajouter un branchement spécifique au coordinateur.
```

### Gate 5 — J11-MEDIA redimensionné

Autoriser d'abord :

- artefacts binaires ;
- références immuables ;
- stockage/TTL ;
- prévisualisation minimale ;
- publication dans le catalogue existant.

Différer jusqu'après les Gates 1 à 3 :

- nouveaux boutons multimédias sur les nodes ;
- parcours de montage riches ;
- stockage cloud avancé ;
- génération et transformation lourdes.

---

## 9. Matrice de maturité

| Domaine | Niveau | Appréciation |
|---|---:|---|
| Contrats release/deployment/run | 4/5 | solides et testés |
| Queue Mongo + leases + fencing | 4/5 | avancés, exploitation encore à démontrer |
| State machine agentique | 4/5 | pure, testée, handlers injectés |
| Graphe multi-nœuds | 3–4/5 | moteur solide, portail UI incomplet |
| Réel LLM + Vault | 3/5 | implémenté, opt-in, E2E faux provider |
| Workspace / artefacts | 4/5 | isolation robuste, publication globale à unifier |
| Canvas Atelier | 3/5 | interactions existantes, edges non fiables |
| Activation/désactivation UI | 1/5 | routes backend mais client absent |
| Tim/Triggers UX | 1–2/5 | backend avancé, configuration utilisateur absente |
| Supervision | 2–3/5 | overlay utile, reconstruction release incomplète |
| Page gestion/pilotage | 2/5 | cartes et badges, pas de vue opérationnelle |
| Opérations staging/prod | 2/5 | scripts et tests, exécution opérationnelle non prouvée |
| Modèle de capacités | 2/5 | catégories présentes, registre commun absent |

### Lecture centrale

J10 n'est ni à « zéro », ni « terminé » :

> **le socle runtime est mûr ; l'intégration produit est immature ; l'exploitation est encore non démontrée.**

---

## 10. Arbitrages reportés explicitement

Ces sujets ne doivent ni disparaître ni bloquer le passage des premiers gates.

| Sujet | Décision temporaire |
|---|---|
| `armed` par trigger | Gate 1 obligatoire, distinct de `enabled`, `active` et `breakpoint` |
| URL de test webhook | Gate 1 |
| Données pinned/injected/breakpoint | après fiabilisation du graphe persisté |
| Cycles de graphe | rester interdits dans J10 ; traiter les boucles futures comme mécanisme de runtime explicite |
| Connexions MCP | après capability registry et sandbox du serveur MCP |
| Skills | après distinction capacité exécutable / instructions |
| OAuth2/Nango | après premier cas connecteur et modèle Connection/Credential |
| Firecracker | hors route critique tant que Docker gateway répond aux contraintes |
| React Flow 12 | migration dédiée, après Gate 1 |
| Cookie HttpOnly / CSP enforce / refus `apiKey` legacy | Gate 3, avant exposition publique multi-tenant |
| Egress strict par run | Gate 3 ; l'ipset partagé reste une dette contrôlée jusque-là |
| Mongoose 9, Jest/ESLint majors | jalon infra séparé |

---

## 11. Adéquation de l'architecte principal

L'agent actuellement configuré dans :

`.vibe/agents/09-architecte-applicatif.agent.toml`

reste adapté au **rôle central**, mais sa définition est trop générale pour garantir à elle seule la maturité attendue après J10.

### Forces de la fiche actuelle

- position d'arbitrage transverse ;
- culture DDD, SOLID, runtime, sécurité, React/Node/Mongo ;
- mandat de préserver les invariants V2 ;
- utilisation prévue des agents spécialisés ;
- aucun biais vers une refonte totale ou un framework externe.

### Limites

1. **La fiche TOML est très courte.**  
   Le comportement réel dépend presque entièrement du prompt référencé.

2. **Le prompt est rédigé avant l'état actuel de J10.**  
   Il mentionne encore des responsabilités génériques 01 à 08 et ne donne pas assez de place aux agents 15 à 18 réellement créés pour J10.

3. **Il ne définit pas une échelle de maturité probante.**  
   Un bon architecte post-J10 doit séparer :
   - conçu ;
   - implémenté ;
   - testé ;
   - E2E ;
   - opérationnel.

4. **Il exige l'analyse d'impact, mais pas suffisamment la vérification adverse.**  
   Les audits ont montré l'importance de reproduire les parcours, repérer les composants non branchés et distinguer une route backend d'une capacité utilisateur.

5. **Il est trop inclusif sur certaines technologies futures.**  
   MCP, RAG, Firecracker, capacités locales et connecteurs doivent relever d'ADR et d'adaptateurs, pas d'une ambition uniforme.

6. **Il ne précise pas assez que le rôle central ne doit plus porter seul l'implémentation.**  
   Après J10, l'architecte doit être le gardien des contrats et des preuves, tandis que les spécialistes exécutent les lots.

### Conclusion sur la fiche

L'architecte 09 doit être **conservé**, pas remplacé. Son prompt et sa délégation doivent être enrichis.

Mandat recommandé :

| Agent | Responsabilité |
|---|---|
| **09 — Architecte central** | convergence des audits, arbitrages, ADR, preuves, dépendances, roadmap |
| 15 — Architecte BDD J10 | agrégats, schemas, migration, invariants de release/run |
| 16 — Runtime engine | worker, state machine, checkpoints, workspaces, budgets |
| 17 — Tim triggers | scheduler, webhooks, armement, events |
| 18 — Canvas supervision | wrapper, overlay, modes, release historique |
| 07 — Designer UX | états simples, pilotage, parcours débutant/expert |
| 02/10 — Sécurité | egress, credentials, SSRF, capabilities |
| 08 — E2E | preuve du parcours complet et opérationnel |

Règles à ajouter à la fiche 09 :

1. aucune fonctionnalité n'est déclarée opérationnelle sans preuve E2E ou procédure staging ;
2. un audit doit citer le code, le branchement UI/API et les tests ;
3. distinguer toujours domaine, exposition API, intégration UI et opération ;
4. vérifier les composants déclarés mais non consommés ;
5. ne pas proposer de backlog en remplacement d'une décision ;
6. tout arbitrage structurant doit produire un ADR court ;
7. le rôle 09 arbitre, mais délègue l'exécution aux agents spécialisés ;
8. le contrat commun de capacité prime sur MCP, Nango ou tout autre fournisseur ;
9. le DAG actuel est une réalité J10 ; les cycles/agents réentrants exigent une nouvelle sémantique, pas une exception ad hoc.
10. la preuve du Gate 1 utilise le runtime câblé ; le faux provider reste limité
    aux tests de protocole.

---

## 12. Recommandation au prochain architecte

Le prochain architecte ne doit pas commencer par « planifier J11 » ni par dessiner un nouveau backlog massif.

Son premier mandat doit être :

> faire en sorte qu'un workflow dessiné, sauvegardé, testé, activé et déclenché soit exactement le même workflow que celui exécuté, observé et arrêté.

Le premier rapport attendu ne devrait contenir que :

- les preuves du parcours actuel ;
- les points encore non branchés ;
- un plan de correction minimal ;
- les critères de passage au Gate 2 ;
- les risques à ne pas transférer vers J11.

### Décision finale à transmettre

```text
J10 est accepté comme fondation de moteur, mais pas comme clôture produit.

La priorité suivante est un Gate 0 de configuration explicite, puis le Gate 1
de vérité bout en bout : edges persistés, release/activation/désactivation
utilisables à l'écran, triggers configurables et armables, runtime réel câblé avec
Vault, preuve Playwright UI et supervision de la release.

J11-MEDIA est repositionné : le contrat ArtifactRef unifié peut avancer dès le
Gate 1, mais l'UX média, le stockage avancé et les capacités binaires sont
conditionnés aux Gates 1 à 3.

Pas de migration React Flow, Nango, MCP global ou refonte V2AgentNode
avant preuve que ces changements résolvent un blocage mesuré.
```

---

## 13. Conclusion

L'architecture de J10 est bien orientée. Les audits ne mettent pas en évidence une erreur de cap fondamentale, mais un écart classique entre :

- le moteur qui fonctionne ;
- le produit qui ne le rend pas encore pleinement accessible ;
- les opérations qui ne l'ont pas encore validé durablement.

La meilleure stratégie n'est donc ni une refonte, ni une poursuite aveugle de fonctionnalités.

C'est une **phase courte de convergence** :

1. rendre la configuration et le mode d'exécution vrais ;
2. rendre le graphe vrai ;
3. rendre l'activation réelle depuis l'interface ;
4. rendre la supervision fidèle à la release ;
5. prouver l'exploitation ;
6. seulement ensuite élargir aux médias et à l'écosystème.

Cette approche préserve les acquis les plus coûteux de J10 tout en transformant la livraison technique en capacité réellement utilisable.

