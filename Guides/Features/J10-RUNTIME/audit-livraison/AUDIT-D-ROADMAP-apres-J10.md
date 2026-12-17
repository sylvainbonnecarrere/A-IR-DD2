# Audit Architecture, UX & Roadmap Stratégique — A-IR-DD2 (Pré-J11)

**Projet :** `sylvainbonnecarrere/A-IR-DD2`  
**Contexte :** Transition J10 (Runtime, Sandboxes & Fondations) vers J11 (Médias & Écosystème)  
**Objectif :** Structurer la maturité produit, clarifier l'expérience utilisateur (cycle de vie des workflows), fiabiliser les fondations techniques et séquencer l'ouverture vers les connecteurs (MCP, Skills, APIs).

---

## 1. Synthèse de l'Audit Critique (Architecture, Runtime & UX)

### 1.1. Ce qui constitue un avantage compétitif majeur (À préserver)
* **Sécurité « Zero-Secret Browser » (J8-SEC) :** Architecture exemplaire. Le chiffrement AES-256-GCM au repos via `CredentialVaultService`, le proxy SSE et les *CI guards* anti-fuite placent A-IR-DD2 au-dessus de la majorité des orchestrateurs open-source actuels.
* **Isolation & Déterminisme du Runtime :** Le modèle `docker-gateway` via socket Unix, le *fencing* automatique (`auto_epoch_rotation`), les baux (*leases*) MongoDB et le journal d'exécution garantissent une résilience de niveau production.
* **Simplicité d'infrastructure :** Le choix de MongoDB comme source de vérité unique (file d'attente durable + journaux, sans Redis) évite la multiplication des briques critiques.

### 1.2. Points de vigilance & Dette identifiée (À traiter avant J11-MEDIA)
1. **Ambiguïté UX sur le cycle de vie des Workflows (Critique) :**
   * Confusion actuelle entre le **mode Atelier** (édition/test manuel), l'état **Prêt mais inactif** (validé techniquement mais sans écoute d'événements), et l'état **Autonome / Activé** (exécution déclenchée par Tim/webhooks/schedules).
   * Possibilité de sauvegarder des *runs* sur le canvas alors que la couche d'événements/triggers n'est pas encore câblée, créant une dissonance cognitive et fonctionnelle.
   * Absence d'un interrupteur clair (« Activer l'autonomie ») sur l'écran de gestion des workflows.
2. **Modèle de relations et typage des connecteurs entre Nodes :**
   * Avant d'ajouter de nouveaux types de nodes (MCP, Skills, Connecteurs tiers), le contrat d'interface entre les nœuds (schémas d'entrée/sortie, passage de contexte, gestion des erreurs et typage des arêtes sur React Flow) doit être verrouillé. Sinon, chaque nouveau connecteur créera une dette d'intégration spécifique.
3. **Fiabilité des fonctions natives en Sandbox (J10 Runtime) :**
   * Les fonctions de base (Python/TypeScript) exécutées dans les sandboxes manquent encore de couverture de tests de bout en bout (cas limites, timeouts, sérialisation des entrées/sorties, accès réseau contrôlé via `urlValidator.ts`).
4. **Risque de dispersion avant J11-MEDIA :**
   * Passer sur J11-MEDIA (qui implique des flux binaires lourds, du stockage S3/GCS et des prévisualisations) sur un moteur de workflow dont les états d'exécution et les relations inter-nodes ne sont pas stabilisés multipliera les bugs de bord.

---

## 2. Solutions d'Architecture Recommandées

### 2.1. Clarification UX : Machine à États des Workflows & Modes d'Exécution
Pour lever toute ambiguïté sur la carte du workflow et l'écran de gestion, introduire une **machine à états explicite à 3 niveaux** couplée à un **mode d'interaction dual** :

* **Les 3 États de cycle de vie (Statut du Workflow) :**
  1. `DRAFT` (**Brouillon / Atelier**) : Graphe incomplet ou non validé. Exécution autonome impossible. Testable uniquement nœud par nœud ou en simulation manuelle.
  2. `READY` (**Prêt — En pause**) : Graphe valide (au moins un trigger ou point d'entrée valide, configurations vérifiées), mais **autonomie désactivée**. L'utilisateur peut lancer un *Test Run* manuel en mode Atelier sans déclenchement externe.
  3. `ACTIVE` (**Autonome / En production**) : Le robot **Tim** écoute activement les déclencheurs (webhooks, crons, événements). Le graphe sur le canvas passe en **lecture seule sécurisée** (ou nécessite un basculement explicite en mode édition pour éviter de casser un flux actif).
* **Refonte visuelle sur le Canvas & la Gestion :**
  * **Header du Canvas :** Un badge d'état coloré (`Brouillon` / `Prêt` / `Autonome`) + un **Toggle Switch principal « Mode Autonome (ON/OFF) »** directement accessible et synchronisé avec la liste des workflows.
  * **Distinction « Test Run (Atelier) » vs « Production Run (Autonome) » :** Marquer explicitement les exécutions lancées depuis le canvas comme `source: "workshop_test"`. Désactiver la sauvegarde trompeuse des runs autonomes tant que le trigger associé n'est pas validé.

### 2.2. Architecture des Relations & Connecteurs Inter-Nodes (Le Contrat d'Arête)
Avant d'intégrer MCP ou des connecteurs externes, standardiser la circulation de la donnée sur React Flow :
* **Ports typés (Handles) :** Distinguer visuellement et structurellement les types de connexions sur chaque node :
  * `Data / Context` (Flux principal JSON/Texte entre agents et outils).
  * `Tool / Capability` (Attachement d'une fonction Phil, d'un serveur MCP ou d'un Skill à un agent Archi).
  * `Trigger / Control` (Signal d'activation depuis Tim).
* **Contrat de Payload Unifié (`NodeEnvelope`) :** Chaque sortie de node encapsule `{ status, data, artifacts, metadata, traceId }`. Cela préparera naturellement l'arrivée de **J11-MEDIA** via le champ `artifacts`.
* **Validation topologique avant exécution :** Détection de cycles infinis, vérification des champs requis en entrée et compatibilité des types lors du tracé d'une arête sur le canvas.

### 2.3. Stratégie Connecteurs, MCP & Skills (Éviter le code spécifique)
* **Protocole unique (MCP First) :** Faire du *Model Context Protocol* l'interface standard du robot **Com**. Les serveurs MCP (Notion, GitHub, Postgres, Slack) tournent dans vos **sandboxes Docker** existantes en mode éphémère, avec injection des secrets à la volée depuis `CredentialVaultService`.
* **Gestion OAuth2 déléguée :** Intégrer une instance auto-hébergée de **Nango** (open-source) dans le `docker-compose` pour gérer les flux OAuth2 complexes et le rafraîchissement des tokens tout en maintenant le navigateur *Zero-Secret*.
* **Webhooks & Messagerie (WhatsApp) :** Traiter WhatsApp Cloud API comme un connecteur événementiel pur relié au robot **Tim** (endpoint webhook entrant -> normalisation -> déclenchement du workflow `ACTIVE`).
* **Skills (Bundles réutilisables) :** Définir un *Skill* comme un package déclaratif versionné associant : `1 Prompt Système + N Outils (Fonctions/MCP) + 1 Schéma de sortie`, assignable en un clic à un agent.

---

## 3. Backlog Priorisé & Séquence d'Exécution (Roadmap)

L'ordre ci-dessous est conçu pour sécuriser les fondations avant d'empiler de nouvelles fonctionnalités.

### Phase 1 : Fondations Runtime & Fiabilisation (Clôture J10)
*Objectif : Garantir que l'exécution de base est 100 % déterministe et testée avant d'ouvrir l'écosystème.*

| ID | Tâche / Chantier | Robot | Priorité | Critères d'acceptation (DoD) |
| :--- | :--- | :--- | :--- | :--- |
| **J10-01** | **Audit & clôture de `J10-RUNTIME-reste-a-faire.md`** | Bos / Phil | P0 | Résolution des dettes bloquantes sur le worker MongoDB, les *leases* et le *fencing* gateway. |
| **J10-02** | **Suite de tests exhaustive des fonctions natives Sandbox** | Phil | P0 | Tests d'intégration automatisés (Python & TS) couvrant : entrées/sorties complexes, dépassement de timeout, erreurs syntaxiques, blocage SSRF (`urlValidator.ts`) et nettoyage des conteneurs. |
| **J10-03** | **Standardisation du `NodeEnvelope` & Validation d'arêtes** | Archi | P0 | Contrat JSON unique entre tous les nodes existants ; blocage visuel et backend des connexions incompatibles sur React Flow. |

### Phase 2 : Refonte UX du Cycle de Vie & Gestion des Workflows
*Objectif : Rendre l'interface limpide entre conception, test manuel et exécution autonome.*

| ID | Tâche / Chantier | Robot | Priorité | Critères d'acceptation (DoD) |
| :--- | :--- | :--- | :--- | :--- |
| **UX-01** | **Implémentation des 3 états (`DRAFT`, `READY`, `ACTIVE`)** | Bos / Archi | P0 | Modèle de données mis à jour ; calcul automatique de l'éligibilité au passage `READY` (validation du graphe). |
| **UX-02** | **Toggle « Autonomie ON/OFF » sur la liste des workflows et le Canvas** | Bos | P0 | L'utilisateur peut activer/désactiver un workflow depuis l'écran de gestion et depuis le header du canvas. Verrouillage des modifications structurelles si `ACTIVE`. |
| **UX-03** | **Séparation « Mode Atelier (Test) » vs « Runs Autonomes »** | Bos | P1 | Bouton « Tester le workflow » explicite sur le canvas (injectant un payload de test simulé) ; tagging `workshop_test` dans les journaux ; suppression des actions de sauvegarde trompeuses. |

### Phase 3 : Moteur d'Événements (Tim) & Relations Avancées
*Objectif : Donner vie au mode `ACTIVE` avec des déclencheurs réels.*

| ID | Tâche / Chantier | Robot | Priorité | Critères d'acceptation (DoD) |
| :--- | :--- | :--- | :--- | :--- |
| **EVT-01** | **Implémentation du moteur de Triggers de base (Tim)** | Tim | P1 | Support des webhooks entrants sécurisés (HMAC/Token) et des tâches planifiées (Cron) persistées dans MongoDB. |
| **EVT-02** | **Gestion des relations conditionnelles & branchements** | Archi | P1 | Support des conditions sur les arêtes (`if/else`, routage par sortie d'agent) et gestion des erreurs par branche (`onError`). |

### Phase 4 : Écosystème Extensible (MCP, Skills & Connecteurs)
*Objectif : Connecter A-IR-DD2 au monde extérieur sans explosion de la dette technique.*

| ID | Tâche / Chantier | Robot | Priorité | Critères d'acceptation (DoD) |
| :--- | :--- | :--- | :--- | :--- |
| **CON-01** | **Runner MCP sécurisé en Sandbox Docker** | Com / Phil | P1 | Exécution d'un serveur MCP standard dans une sandbox isolée avec injection des secrets depuis `CredentialVaultService` (zéro exposition client). |
| **CON-02** | **Architecture « Skills » réutilisables** | Archi / Phil | P2 | Création d'un format déclaratif de Skill (prompt + outils attachés) assignable à n'importe quel prototype d'agent. |
| **CON-03** | **Intégration OAuth2 (Nango self-hosted) & Connecteurs cibles** | Com | P2 | Déploiement Nango dans `docker-compose` ; premiers connecteurs validés : **Notion** (via MCP/OAuth2) et **WhatsApp Cloud API** (via Webhook Tim + Node d'envoi Com). |

### Phase 5 : J11-MEDIA (Étape suivante)
*Objectif : Déployer la gestion multimédia sur un socle stabilisé.*
* **Prérequis d'entrée en J11-MEDIA :** Phases 1, 2 et 3 validées en CI. Le champ `artifacts` du `NodeEnvelope` (Phase 1) servira de point d'ancrage direct pour le catalogue média (`MediaReference`) et le stockage S3/GCS.

---

## 4. Règle d'Or pour la Progression Solo
> **Ne pas ouvrir de nouveau chantier de connecteur (MCP, Notion, WhatsApp) tant que le cycle `DRAFT -> READY -> ACTIVE` et les tests de sandbox J10 ne sont pas verrouillés.** Une UX claire sur l'état du workflow et un contrat de données solide entre les nœuds diviseront par trois l'effort d'intégration de chaque futur connecteur.
