# J10-EZIM — Consolidation après J10

**Statut :** backlog de convergence post-J10  
**Date :** 17 décembre 2026  
**Décision source :** `../audit-livraison/AUDIT-E-ARCHI-ROADMAP-apres-J10.md`  
**Décideur :** Agent 09 — Architecte applicatif central  
**Exécution :** agents spécialisés 15, 16, 17, 18, 07, 02/10, 08, 03 et 06

## 1. Mission

Transformer la livraison technique J10 en parcours produit fiable :

```text
dessiner -> persister -> tester -> publier -> activer
         -> déclencher -> observer -> décider -> arrêter
```

Ce backlog ne :

- reconstruit pas le moteur ;
- n'ouvre pas une plateforme N8N/Temporal parallèle ;
- ne lance pas J11-MEDIA ;
- n'impose ni Nango, ni MCP global, ni migration React Flow.

## 2. Règles de décision

1. L'Agent 09 tranche les dépendances, contrats inter-couches, ADR et gates.
2. Les agents 15–18 produisent les contrats et corrections de leur domaine.
3. Les agents 03/06 implémentent uniquement après validation du design du lot.
4. L'agent 08 bloque la clôture si le scénario navigateur n'est pas reproductible.
5. Aucun lot N+1 n'est détaillé en US tant que le gate N n'est pas prouvé.
6. Une route backend existante ne vaut pas clôture fonctionnelle.
7. Un test avec faux provider ne vaut pas validation provider réelle.
8. Une fonctionnalité simulée doit être marquée explicitement dans l'UI.

## 3. Gates

| Gate | Résultat attendu | État |
|---|---|---|
| G0 | Configuration et vérité d'exécution | **Validé — preuve staging reportée au G3** |
| G1 | Vérité du graphe et parcours complet | **Lancement autorisé** |
| G2 | Supervision véridique | Bloqué par G1 |
| G3 | Exploitabilité représentative | Bloqué par G1 + G2 |
| G4 | Capacités extensibles | Bloqué par G1–G3 |
| G5 | J11-MEDIA redimensionné | Bloqué par G1–G3 |

---

## GATE 0 — Configuration et vérité d'exécution

### Objectif

Rendre explicite le mode dans lequel tourne le runtime, sans introduire de
nouvelle fonctionnalité.

### EZIM-G0-01 — Standardiser les trois modes runtime

**Owner principal :** 16  
**Avec :** 04-CI/CD + 10-Sécurité + 08  
**Priorité :** P0 bloquante

#### Livraison

- ajouter à `backend/.env.example` :
  - `J10_EFFECT_HANDLERS` ;
  - `J10_WORKER_MODE` ;
  - `J10_STORAGE_ROOT` ;
- documenter :
  1. démonstration/simulation ;
  2. local réel cloud + Credential Vault ;
  3. production worker dédié + egress contrôlé ;
- fournir une commande de diagnostic qui distingue :
  - runtime stub ;
  - runtime prêt ;
  - runtime non prêt ;
- documenter `runtime:check`, `runtime:scan` et leurs limites ;
- ne jamais présenter un run simulé comme preuve de production.

#### DoD

- une installation suit les trois modes sans lire le code ;
- aucun secret dans les commandes ou logs ;
- l'échec est explicite si les handlers réels ne sont pas câblés ;
- la preuve du Gate 1 peut vérifier le mode avant de commencer.

### Preuve de sortie Gate 0

Un opérateur identifie immédiatement le mode actif et peut refuser de lancer la
preuve Gate 1 si les handlers ou le Vault ne sont pas réellement câblés.

---

## GATE 1 — Vérité du graphe et parcours complet

### Objectif

Garantir que le graphe affiché, persisté, publié et exécuté est identique.

### Scénario de preuve obligatoire

Depuis l'interface :

1. créer ou ouvrir un workflow ;
2. ajouter deux nœuds et une relation ;
3. recharger la page ;
4. retrouver exactement les nœuds et la relation ;
5. lancer un test Atelier ;
6. publier une release ;
7. activer l'automatisation ;
8. créer ou utiliser un trigger CRON minimal ;
9. observer le run déclenché ;
10. désactiver l'automatisation et constater qu'aucun nouveau run n'est créé.

Aucun appel HTTP manuel ni écriture MongoDB directe n'est admis dans la preuve.

### EZIM-G1-01 — Unifier le graphe canvas et la persistance V2

**Owner principal :** 18  
**Avec :** 06 + 15 + 08  
**Priorité :** P0 bloquante

#### Problème prouvé

`WorkflowCanvas` conserve actuellement les edges dans `useEdgesState([])` alors que les API V2 de persistance existent. Une relation visible peut donc ne pas être la relation reconstruite dans la release.

#### Décision architecturale

- `useDesignStore` = source unique du graphe édité ;
- React Flow devient une projection contrôlée du store ;
- `WorkflowEdgeService` = frontière de persistance ;
- aucun edge temporaire n'est considéré sauvegardé avant acquittement serveur en mode authentifié ;
- le mode guest reste compatible avec son stockage local.

#### Livraison

- ajouter une arête dans le store ;
- persister l'arête ;
- réconcilier l'identifiant temporaire avec l'identifiant serveur ;
- supprimer l'arête dans les mêmes sources ;
- hydrater les arêtes au changement/rechargement de workflow ;
- test composant + test intégration + test navigateur reload.

#### DoD

- une edge créée dans l'UI survit au rechargement ;
- une edge supprimée ne revient pas ;
- deux workflows ne partagent pas les edges ;
- aucune écriture des champs legacy `Workflow.nodes/edges`.

### EZIM-G1-02 — Exposer le cycle release → activation → désactivation

**Owner principal :** 15  
**Avec :** 18 + 03 + 06 + 07  
**Priorité :** P0 bloquante

#### Problème prouvé

Les routes de création/activation/swap existent côté backend. Le client frontal n'expose pas le cycle complet ; l'activation ne peut donc pas être accomplie comme un parcours produit.

#### Décision architecturale

Le frontend appelle un use case unique d'activation :

1. validation ;
2. création de release ;
3. activation atomique ;
4. retour du déploiement et de l'identifiant de release.

La désactivation normale est distincte du kill switch.

#### Livraison

- compléter `j10RuntimeService` :
  - création de release ;
  - activation ;
  - swap ;
  - désactivation ;
- ajouter le contrat backend de désactivation si absent ;
- ajouter une action UI `Activer l'automatisation` ;
- ajouter `Arrêter l'automatisation` sans confondre avec kill switch ;
- afficher les états :
  - Manuel ;
  - À compléter ;
  - Prêt ;
  - Actif ;
  - En pause / erreur.

La preuve Gate 1 utilise une configuration Gate 0 en mode local réel :
`J10_EFFECT_HANDLERS=wired` et un provider/credential Vault réellement résolu.
Le faux provider HTTP reste réservé aux tests de protocole.

#### DoD

- activation et désactivation réalisables à l'écran ;
- une désactivation ferme les nouveaux triggers et laisse les runs en cours suivre la politique définie ;
- le kill switch reste une action urgente distincte ;
- les erreurs de validation sont affichées comme erreurs métier, pas comme 500 ;
- sélection d'un workflow ≠ activation.

### EZIM-G1-03 — Rendre le trigger CRON configurable par l'utilisateur

**Owner principal :** 17  
**Avec :** 18 + 07 + 15 + 03/06  
**Priorité :** P0 bloquante

#### Problème prouvé

Le scheduler CRON est implémenté, mais le parcours de configuration depuis Tim reste provisoire.

#### Livraison

- définir le minimum CRON : expression, timezone, policy `missedRuns`, nom ;
- ajouter le trigger à la palette et au graphe V2 ;
- persister sa configuration ;
- afficher son statut :
  - configuré ;
  - armé ;
  - désarmé ;
  - bloqué ;
- afficher le prochain lancement attendu ;
- offrir une action de test explicite ;
- distinguer `enabled`, `armed`, `deployed` et `breakpoint` ;
- exposer une URL de test webhook pour les triggers webhook ;
- conserver pinned/injected/breakpoint hors du Gate 1.

#### DoD

- un trigger CRON est créé depuis l'UI ;
- le trigger désarmé ne crée aucun run ;
- le trigger armé dans un déploiement actif crée un run idempotent ;
- doublons `(scheduleId, fireTime)` impossibles ;
- l'état du trigger est visible dans Atelier et dans la page Gestion.

### EZIM-G1-04 — Rendre le runtime réel explicitement installable

**Owner principal :** 16  
**Avec :** 04-CI/CD + 10-Sécurité + 08  
**Priorité :** P0 bloquante

#### Problème prouvé

Le runtime réel exige une configuration implicite `J10_EFFECT_HANDLERS=wired` et un mode worker. Cette configuration n'est pas exposée dans le parcours local standard.

#### Livraison

- vérifier la sortie du Gate 0 ;
- ajouter un contrôle de préparation runtime lisible dans le parcours ;
- refuser la preuve E2E si le process est en mode stub ;
- rattacher le diagnostic UI au statut réel du backend ;
- conserver le fail-closed actuel en cas de stub production.

#### DoD

- impossible d'interpréter un runtime stub comme un runtime réel ;
- l'écran affiche `Simulation`, `Runtime prêt` ou `Runtime bloqué` ;
- une installation locale documentée atteint l'étape activation sans inspection du code ;
- aucun secret dans l'UI ou les logs.

### EZIM-G1-05 — Tester le parcours E2E de vérité

**Owner principal :** 08  
**Avec :** 18 + 17 + 16  
**Priorité :** P0 bloquante

#### Preuve

Créer un job CI de parcours UI Playwright reprenant le scénario Gate 1 contre le
backend réel buildé et les handlers câblés :

```text
edge persistée -> release -> activation -> trigger -> run -> observation -> désactivation
```

Le test de parcours peut utiliser une credential de test ou un provider de test
géré comme dépendance d'intégration, mais il ne doit pas traverser le handler
stub. Le faux provider HTTP reste utilisé dans les suites de protocole et doit
être nommé comme tel dans leur rapport.

#### DoD

- aucun seed de développement non explicite ;
- aucune activation via API hors test setup ;
- le parcours utilisateur critique est exécuté ;
- captures ou traces d'échec conservées ;
- test stable dans le job CI ;
- preuve que la release créée contient l'edge dessinée.

### EZIM-G1-06 — Stabiliser le contrat d'artefacts commun

**Owner principal :** 15  
**Avec :** 16 + 11-codeur-fonctions  
**Priorité :** P0 de fondation

#### Livraison

- définir `ArtifactRef` comme contrat relatif, hashé, typé et confiné ;
- relier `RunWorkspace` et le workspace historique `source/build/output` par
  des résolveurs explicites ;
- ne jamais exposer de chemin absolu ;
- distinguer artefact temporaire, publication workspace et catalogue ;
- utiliser ce contrat dans les runs, la supervision et les futurs médias.

#### DoD

- les chemins restent relatifs et protégés contre traversal/symlink ;
- les artefacts sont vérifiables par SHA-256 ;
- les services de listing/download utilisent le même résolveur ;
- aucune fonctionnalité UX média n'est ajoutée dans ce lot.

### Preuve de sortie du Gate 1

Le Gate 1 est validé seulement si l'utilisateur réussit, dans la même session produit :

```text
dessiner -> sauvegarder -> recharger -> tester -> publier -> activer
-> attendre le trigger -> observer -> désactiver
```

et si chaque étape est reliée à une preuve code/test.

---

## GATE 2 — Supervision véridique

**Détail interdit tant que G1 n'est pas validé.**

Responsables prévus : 18 + 15 + 16 + 07 + 08.

Objectifs contraints :

- rendre réellement la release exacte du run sélectionné ;
- afficher entrées, sorties, artefacts, coût/tokens, durée et erreur ;
- distinguer release active et release historique ;
- rejouer à l'identique depuis la Supervision ;
- rendre `waiting_human` utilisable selon `stepId` ;
- transformer la page Gestion en vue pilotage, sans confondre sélection et activation.

Preuve future :

```text
Identifier en moins d'une minute le workflow, la release, le trigger,
le node et l'erreur d'un run historique.
```

---

## GATE 3 — Exploitabilité représentative

**Détail interdit tant que G2 n'est pas validé.**

Responsables prévus : 16 + 17 + 04 + 02/10 + 08.

Objectifs contraints :

- worker dédié ;
- egress staging installé et contrôlé ;
- credential Vault réel ;
- crash/restart du worker ;
- concurrence et recovery ;
- métriques/alertes ;
- rétention et sauvegarde.
- exécuter `gateway-egress-setup.sh` puis `--check` comme commandes séparées ;
- freshness du snapshot santé < 15 minutes ;
- MongoDB version supportée, worker dédié et test de charge reproductible ;
- cookie HttpOnly, CSP enforce et refus `apiKey` legacy avant exposition publique.

Preuve future :

```text
Un run CRON réel sur staging survit au redémarrage du worker,
respecte l'egress et reste observable.
```

---

## GATE 4 — Capacités extensibles

**Détail interdit tant que G3 n'est pas validé.**

Responsables prévus : 09 + 15 + 16 + 01 + 02.

Objectifs contraints :

- registre Capability ;
- définition/version/instance/permission/credential ;
- ports typés ;
- relation data/control/trigger/capability ;
- adaptateurs tool, function, MCP, connector, trigger et media processor.

Une nouvelle capacité doit être ajoutée sans branche spécifique dans le coordinateur.

---

## GATE 5 — J11-MEDIA redimensionné

**Détail interdit tant que les Gates 1 à 3 ne sont pas validés.**

Travaux autorisables en parallèle si ils ne modifient pas le parcours :

- contrats d'artefacts ;
- hashes, TTL et références immuables ;
- publication minimale dans le catalogue ;
- stockage isolé.

Différés :

- boutons médias sur les nœuds ;
- montage/preview riche ;
- transformations binaires lourdes ;
- stockage cloud avancé.

---

## 4. Décisions déjà tranchées

Ces sujets ne doivent pas être réouverts dans les premiers lots :

- MongoDB reste la source de vérité ;
- WebSocket + REST replay sont le canal d'observation ;
- le draft n'est jamais exécuté par un run autonome ;
- un historique utilise sa propre release ;
- un modèle loopback reste Atelier uniquement ;
- `agent_journals` et `WorkflowRunEvent` restent séparés ;
- `V2AgentNode` ne reçoit pas de logique métier runtime ;
- `UserToolRun` reste un sous-run/activité outil ;
- Nango, MCP global et React Flow 12 ne sont pas des prérequis G1.
- `armed` et l'URL de test webhook sont dans G1 ;
- les faux providers sont réservés aux tests de protocole ;
- egress strict par run reste au Gate 3 ;
- les corrections de sécurité multi-tenant doivent être clôturées avant Gate 5.

## 5. Format de chaque ADR / lot

Chaque lot doit produire :

1. problème prouvé ;
2. décision ;
3. alternatives rejetées ;
4. composants impactés ;
5. risques ;
6. preuve attendue ;
7. résultat de la preuve ;
8. décision de passage au lot suivant.

## 6. Clôture du backlog

`j10-backlog-ezim-consolidation.md` est clos lorsque :

- Gate 0, Gate 1, Gate 2 et Gate 3 sont validés ;
- la matrice de maturité est mise à jour ;
- les décisions restantes sont consignées en ADR ;
- J11 reçoit un rapport d'entrée comprenant les prérequis satisfaits et les risques résiduels.

Tant que ces conditions ne sont pas réunies, J10 reste une fondation livrée mais une expérience produit en consolidation.

