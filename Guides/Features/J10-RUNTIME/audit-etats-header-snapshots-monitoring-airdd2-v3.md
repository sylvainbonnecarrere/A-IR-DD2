# Document d'Audit Consolidé (v3) — Refonte des États, du Header, des Toasts, des Snapshots et du Monitoring Live (`A-IR-DD2`)

**Destinataire :** Architecte technique `A-IR-DD2`  
**Statut :** Réponse critique et intégration des arbitrages sur la section 9 (revue UX/QA `2026-12-21`)  
**Périmètre :** Charte globale (header + toasts), *Carte des Workflows*, *Gérer ses workflows*, page *Scheduling* (Robot **TIM**), persistance/snapshots et vue *Monitoring Live* (Robot **BOS**)  
**Date :** 29 décembre 2026  

---

## 1. Synthèse exécutive et diagnostic de l'existant

L'analyse de la *Carte des Workflows* (`WF2`) et des pages transverses met en évidence quatre frictions majeures côté utilisateur [cite: 1] :

1. **Fragmentation et redondance dans la barre d'outils :** Le cycle de vie du workflow est éclaté entre le groupe central (`Atelier`, `En direct`, `Historique`) et la grappe de droite (`Tester`, `Publier`, `À compléter`, `Activer l'automatisation`, `Arrêt d'urgence actif — lever…`, ainsi que les icônes d'export et de réglages) [cite: 1].
2. **Pollution technique dans le bandeau principal et notifications non unifiées :** Des diagnostics d'infrastructure (`Runtime bloqué — Mongo < 7.0 (6.0.27)`, `Préparer le runtime`) et des statuts ambigus (`Terminé`, `À compléter`) s'affichent dans le header alors qu'ils doivent passer par des **toasts** sous le header et être détaillés dans **BOS → Monitoring Live** [cite: 1]. Par ailleurs, le toast existant (ex. ajout d'une connexion API sur la page *Connexions API*) est placé trop haut et doit être ancré en haut à droite **sous le header** [cite: 1].
3. **Incohérence de sélection du workflow courant entre les pages :** La *Carte des Workflows* affiche `Workflow Actuel : <Nom>`, mais la page *Scheduling* de **TIM** expose un menu déroulant permettant de basculer entre plusieurs workflows [cite: 1]. Le changement de workflow actif doit rester exclusivement centralisé dans *Gérer ses workflows* [cite: 1].
4. **Dette de sauvegarde et confusion sur les snapshots :** En bas à droite (au-dessus des contrôles de zoom et de la minimap React Flow), le bouton flottant circulaire rouge `S` gère l'enregistrement manuel alors que l'auto-save (1 à 5 s) n'est pas encore branché [cite: 1]. Les snapshots sont aujourd'hui créés à chaque lancement de run, ce qui encombre l'onglet `Historique` [cite: 1].

---

## 2. Règles transverses de charte graphique et d'ergonomie

### 2.1 Affichage systématique du « Workflow Actuel » (et suppression du sélecteur dans TIM)
* **Règle globale :** Toutes les pages de l'application (hors *Gérer ses workflows* qui liste l'ensemble des workflows) affichent dans leur header le bandeau fixe **`Workflow Actuel : <Nom>`** en lecture seule [cite: 1].
* **Source unique de changement :** Aucune page métier ne propose de menu déroulant pour changer de workflow [cite: 1]. Pour changer de workflow courant, l'utilisateur passe obligatoirement par **Gérer ses workflows** et sélectionne le workflow par défaut [cite: 1].
* **Correction ciblée — Robot TIM (`Scheduling`) :** Supprimer le menu déroulant listant les workflows de l'utilisateur sur la page *Scheduling* et le remplacer par l'affichage standard en lecture seule `Workflow Actuel : <Nom>`, synchronisé avec le workflow courant du store [cite: 1].
* **Presets CRON dans TIM (`P1` / `P1b`, arbitrés) :**
  * Afficher dans le libellé ou l'aide du preset « toutes les XXX secondes » la contrainte **« multiple de 60 — précision à la minute »** (en amont de l'erreur inline `secondes_precision_not_supported` de `utils/j10CronPresets.ts:87-90`) [cite: 1].
  * Pour le preset « Date/heure fixe » (`j10CronPresets.ts:107-117`), **expliciter « répétée chaque année »** tant qu'il génère un CRON annuel ; ne pas introduire d'exécution *one-shot* dans ce lot afin de ne pas créer d'état de cycle de vie supplémentaire (désactivation automatique après tir).

### 2.2 Système unifié de notifications « Toast » (position et code couleur)
Le composant Toast déjà présent sur la page *Connexions API* (ex. confirmation verte *« Nœud ajouté… »*) devient le canal standard de communication contextuelle sur toutes les pages, avec repositionnement obligatoire [cite: 1] :

* **Ancrage géométrique :** en haut à droite, **immédiatement sous le header** (`top: calc(var(--header-height) + 12px)`, `right: 16px`), afin de ne jamais masquer le header ni les boutons d'action (`Atelier`, publication, `Historique`) [cite: 1].
* **Code couleur standardisé (vert / orange / rouge) :**

| Couleur | Sémantique | Exemples sur la *Carte des Workflows* | Comportement & lien |
| :--- | :--- | :--- | :--- |
| **Vert** | Succès / état nominal | Enregistrement manuel ou automatique réussi ; ajout d'un nœud API ; publication passée `En ligne` [cite: 1] | Fermeture automatique courte (sans empilement excessif en auto-save : mise à jour/remplacement du toast de sauvegarde précédent) [cite: 1] |
| **Orange** | Avertissement / opération en cours ou partielle | Enregistrement automatique en cours ; publication partielle (`Publié (à vérifier)`) ; nœud incomplet lors d'une tentative de publication [cite: 1] | Lien direct optionnel vers **BOS → Monitoring Live** (onglet concerné) [cite: 1] |
| **Rouge** | Erreur / blocage runtime ou sauvegarde | Problème runtime détecté à l'arrivée sur la page (ex. MongoDB incompatible) ; échec d'enregistrement (auto ou manuel) ; échec de publication [cite: 1] | Persistant jusqu'à fermeture manuelle ; pour un problème runtime, inclut un **lien direct vers `BOS → Monitoring Live`** pré-filtré sur le workflow courant [cite: 1] |

---

## 3. Cycle de vie cible : les 6 états du workflow

Le terme « Brouillon » est écarté : dans `A-IR-DD2`, **Atelier** est un mode d'utilisation interactif à part entière (discussion en direct avec les agents LLM, tests manuels), même sans intention de publication automatique [cite: 1].

| État technique (`WorkflowLifecycleState`) | Libellé UI | Surface d'édition | Diode & libellé sur `Atelier` | 2e bouton (ex-`En direct`) & menu | Règle déclencheurs auto |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `workshop` | **Atelier** | Modifiable & interactif [cite: 1] | Diode **verte** · `Atelier` [cite: 1] | `Publier` (action directe) [cite: 1] | Inactifs *(sauf `Error Trigger`, actif sans publication)* [cite: 1] |
| `publishing` | **Publication…** | Verrouillé (temporaire) [cite: 1] | Diode grise · `Atelier` (désactivé) [cite: 1] | `Publication…` (spinner, désactivé) [cite: 1] | Application en cours côté serveur (survit au refresh) [cite: 1] |
| `published` | **En ligne** | Lecture seule observable [cite: 1] | Diode grise · `Atelier` *(infobulle : « Désactiver la publication pour activer l'atelier »)* [cite: 1] | Diode **verte** · `En ligne ▾` → `Désactiver` [cite: 1] | Tous actifs en production [cite: 1] |
| `published_partial` | **Publié (à vérifier)** | Lecture seule observable [cite: 1] | Diode grise · `Atelier` *(infobulle : « Désactiver pour modifier »)* [cite: 1] | Diode **orange** · `Publié (à vérifier) ▾` → `Voir dans Monitoring Live`, `Désactiver` [cite: 1] | Déclencheurs valides actifs ; déclencheurs en erreur isolés [cite: 1] |
| `publish_failed` | **Échec** | Modifiable & interactif [cite: 1] | Diode **verte** · `Atelier` [cite: 1] | Diode **rouge** · `Échec ▾` → `Réessayer`, `Voir le détail` [cite: 1] | Aucun nouveau déclencheur activé ; l'ancienne version publiée reste active [cite: 1] |
| `disabled` | **Désactivé** | Inactif (géré dans *Gérer ses workflows*) [cite: 1] | Diode grise (ou rouge si arrêt explicite) · `Atelier` *(infobulle : « Activer l'atelier »)* [cite: 1] | `Publier` (action directe) [cite: 1] | Tous inactifs [cite: 1] |

### Transitions et affichage dans la page « Gérer ses workflows » (`P6` / `P6b` intégrés)
Depuis une carte au statut **Désactivé**, deux actions explicites sont proposées :
* **`Activer l'atelier`** : sélectionne le workflow comme workflow courant par défaut en mode `workshop` et ouvre le canevas interactif [cite: 1].
* **`Publier`** : déclenche directement `publishing` côté serveur sans obliger à ouvrir l'éditeur [cite: 1].
* **Repère de version (`P6`) :** afficher la **version publiée active `vN`** (en remplaçant le hash tronqué à 8 caractères dans la vue principale, le hash restant consultable dans le détail technique) ainsi qu'un **lien direct vers `BOS → Monitoring Live`** du workflow [cite: 1].
* **Mode invité (`P6b`) :** lorsque les boutons de pilotage sont masqués faute de session authentifiée, afficher une ligne explicite (*« Connectez-vous pour publier ou piloter ce workflow »*) au lieu de laisser un vide silencieux [cite: 1].

---

## 4. Nettoyage du header et comportement du bouton flottant `S`

### 4.1 Structure simplifiée du header de la Carte des Workflows
* **À gauche :** `Workflow Actuel : <Nom>` (sans les badges `Terminé`, `Runtime bloqué…`, `Préparer le runtime`, `À compléter`) [cite: 1].
* **À droite / centre :** uniquement le triplet **`Atelier` | menu de publication | `Historique`** [cite: 1].
* **Éléments retirés du bandeau :** `Tester` (les essais se font directement dans les cartes d'agents en mode `Atelier`), `Publier` isolé, `Activer l'automatisation`, et `Arrêt d'urgence actif — lever…` (déplacé dans **BOS → Monitoring Live**) [cite: 1].

### 4.2 Règle exacte pour le bouton flottant `S` (bas à droite) et couplage aux toasts
Le bouton circulaire flottant `S` **est conservé en mode d'enregistrement manuel** lorsque le workflow est éditable (`workshop` ou `publish_failed`) [cite: 1]. Il est remplacé à ce même emplacement dans les deux autres cas, et chaque transition d'état de sauvegarde émet le toast correspondant sous le header (avec déduplication sur une clé fixe `workflow-save` pour éviter d'empiler les notifications en auto-save) [cite: 1] :

| Mode de sauvegarde / État | Rendu à l'emplacement du bouton flottant `S` | Code couleur & toast associé (sous le header) |
| :--- | :--- | :--- |
| **Enregistrement manuel** + état modifiable (`workshop`, `publish_failed`) [cite: 1] | Bouton cliquable `S` (comportement conservé) [cite: 1] | **Rouge** si `isDirty === true` (*« Modifications non enregistrées — cliquer pour sauvegarder »*) ; au clic : toast **vert** (*« Workflow enregistré »*) ou **rouge** en cas d'échec [cite: 1] |
| **Enregistrement automatique (1–5 s)** + état modifiable (`workshop`, `publish_failed`) [cite: 1] | **Loader / pastille discrète non cliquable** (remplace `S`) [cite: 1] | **Orange** (anneau animé) + toast **orange** (*« Enregistrement automatique… »*) pendant le debounce/requête · **Vert** + toast **vert** (*« Modifications enregistrées automatiquement »*) une fois sauvegardé · **Rouge** + toast **rouge** en cas d'erreur (`isDirty === true` maintenu, clic proposé pour relancer) [cite: 1] |
| **Workflow désactivé (`disabled`)** ou **lecture seule** (`published`, `published_partial`, `publishing`) [cite: 1] | Bouton `S` masqué / remplacé par une pastille neutre verrouillée [cite: 1] | **Gris** (*« Modification désactivée dans cet état »*) ; aucun toast de sauvegarde [cite: 1] |

### 4.3 Barrière de cohérence avant publication (`flushBeforePublish`)
Tout clic sur `Publier` ou `Réessayer` annule le timer de debounce d'auto-save en attente, exécute immédiatement la sauvegarde si `isDirty === true`, bloque la publication avec un toast rouge en cas d'erreur de sauvegarde, puis fait basculer l'état serveur à `publishing` [cite: 1].

---

## 5. Unification des snapshots (`Historique`)

1. **Masquage des snapshots techniques de runs :** Les snapshots créés au lancement d'une exécution restent persistés côté MongoDB pour la reproductibilité et le contrôle d'intégrité (`RUN_RETRY_TARGET_CHANGED`), mais reçoivent `origin: 'run'` et `hiddenFromHistory: true` [cite: 1].
2. **Trois origines visibles dans le panneau `Historique` :**
   * `published` : créé automatiquement à chaque transition réussie vers `published` ou `published_partial` (jamais sur `publish_failed`) [cite: 1].
   * `manual` : créé à la demande depuis le panneau `Historique` via **`Marquer une version`** (libellé court optionnel), séparé de l'enregistrement courant `S` [cite: 1].
   * `pre_restore` : créé automatiquement juste avant d'écraser l'`Atelier` lors d'une restauration afin de rendre l'action réversible [cite: 1].
3. **Intégration dans le flux (`P10` validé) :** Conformément à la règle A2 (`J10AuditPanel.tsx:20-27`), le panneau `Historique` est rendu **dans le flux** (colonne latérale flex à droite du canevas qui réduit la largeur utile de React Flow à l'ouverture), en supprimant le positionnement `absolute right-4 top-12` de `J10AtelierRunControls.tsx:467` afin de ne jamais recouvrir le bouton flottant `S`, la minimap ni les toasts sous le header [cite: 1].
4. **Stockage, numérotation et suppression :**
   * Le snapshot stocke uniquement la topologie du graphe (nœuds, liens, prompts, identifiants de profils/fonctions et empreintes), sans dupliquer les binaires de `MediaReference` [cite: 1].
   * Les numéros de version (`v1`, `v2`, `v3`) sont immuables (aucune renumérotation après suppression) [cite: 1].
   * La suppression directe est interdite sur la version actuellement `published` ou `published_partial` [cite: 1].
   * Si un snapshot est référencé par un run actif ou en quarantaine (`queued`, `running`, `worker_lost`, `quarantined`), la suppression UI applique uniquement `hiddenFromHistory: true` ; la purge physique est différée après clôture du run [cite: 1].
   * Rétention glissante (ex. 10 entrées) sur `pre_restore` et `run` ; conservation sans limite sur `published` et `manual` jusqu'à suppression explicite [cite: 1].

---

## 6. Spécification de la page `Monitoring Live` (Robot BOS)

Tous les badges techniques retirés du header de la carte atterrissent dans le menu **Monitoring Live** de **BOS**, qui affiche également `Workflow Actuel : <Nom>` dans son header et s'organise en **deux onglets** (directement accessibles depuis les liens des toasts rouges/orange) [cite: 1].

### 6.1 Onglet 1 — Indicateurs généraux et historique d'erreurs/logs du workflow
* **Bandeau d'état & exploitation :** état courant du cycle de vie (`Atelier`, `Publication…`, `En ligne`, `Publié (à vérifier)`, `Échec`, `Désactivé`), version publiée active (`vN`), date de dernière publication [cite: 1].
* **Distinction visible sans survol entre arrêt normal et arrêt d'urgence (`P7` recadré) :**
  * **`Désactiver`** (arrêt normal, déclencheurs coupés, runs en cours autorisés à finir) : bouton secondaire neutre avec icône pause, présent dans le menu de publication de la carte et sur les cartes de *Gérer ses workflows* [cite: 1].
  * **`Arrêt d'urgence`** (blocage immédiat de tout nouveau run, réservé à **BOS → Monitoring Live**) : bouton destructif rouge séparé visuellement avec icône octogone stop et sous-titre permanent *« Bloque immédiatement tout nouveau run »*. Il n'est **pas** dupliqué sur les cartes de *Gérer ses workflows* afin d'éviter toute confusion avec `Désactiver` [cite: 1].
* **Santé runtime & prérequis (ex-badges du header) :**
  * Compatibilité infrastructure (ex. version MongoDB détectée vs requise, action `Préparer le runtime` déplacée ici) [cite: 1].
  * État de complétude du graphe (ex-badge `À compléter` : liste des nœuds sans identifiants ou champs requis manquants) [cite: 1].
  * État des déclencheurs (Cron, Webhooks de production, événements applicatifs, détection d'`Error Trigger`) [cite: 1].
* **Historique des erreurs et logs du workflow :** journal chronologique filtrable des incidents runtime, échecs de publication et événements de cycle de vie du workflow courant, avec attribution d'auteur lisible (`displayName` ou identifiant court stable plutôt que les 8 derniers caractères bruts de l'id dans `J10AuditPanel.tsx:128-150`, cf. `P8b`) [cite: 1].
* **Indicateurs agrégés du workflow (fenêtre sélectionnable : 1 h / 24 h / 7 j) :**
  * Nombre total d'exécutions (réussies, en cours, échouées, en quarantaine / `worker_lost`) [cite: 1].
  * Taux de succès et latence médiane / p95 de bout en bout [cite: 1].
  * Total des appels d'inférence LLM, volume de tokens (entrée / sortie) et coût estimé [cite: 1].

### 6.2 Onglet 2 — Détails par node (logs, erreurs et statistiques)
Tableau filtrable (par type de node et par statut : *OK*, *À vérifier*, *En erreur*) avec panneau latéral de détail au clic sur une ligne [cite: 1] :

| Colonne / Métrique par node | Contenu affiché | Utilité opérationnelle |
| :--- | :--- | :--- |
| **Node & rôle** | Nom, type (Agent LLM, Fonction Python/TS, API, Base de données, Trigger) et modèle/runtime associé [cite: 1] | Identifier immédiatement le maillon concerné [cite: 1] |
| **État de configuration** | Valide / Incomplet (ex-`À compléter`) / Identifiants invalides (cause de `published_partial`) [cite: 1] | Expliquer sans jargon pourquoi une publication est partielle ou en échec [cite: 1] |
| **Exécutions & inférences** | Nombre total d'exécutions, nombre d'appels d'inférence LLM, retries effectués [cite: 1] | Repérer les boucles coûteuses ou les agents sur-sollicités [cite: 1] |
| **Tokens & coût** | Tokens prompt / complétion et coût estimé par node [cite: 1] | Maîtriser le budget par agent [cite: 1] |
| **Latence** | Temps moyen et p95 (inférence LLM ou exécution sandbox Docker) [cite: 1] | Isoler les goulots d'étranglement [cite: 1] |
| **Erreurs** | Compteur d'erreurs, dernier message normalisé, code de sortie sandbox / statut HTTP [cite: 1] | Diagnostiquer sans polluer la carte du workflow [cite: 1] |
| **Logs structurés & aperçu JSON I/O (`P8` cadré)** | Journal chronologique filtrable et aperçu JSON des entrées/sorties **masqué et tronqué côté serveur** (plafond de taille, caviardage des clés sensibles avant envoi HTTP, lien vers `runId`) | Audit fin conforme à la garantie *zero-secret* sans exposer de payload brut côté navigateur |

---

## 7. Contrats TypeScript de référence (store, toasts & API)

```ts
export type WorkflowLifecycleState =
  | 'workshop'
  | 'publishing'
  | 'published'
  | 'published_partial'
  | 'publish_failed'
  | 'disabled';

export type SaveMode = 'manual' | 'auto';
export type AutoSaveIndicator = 'saved' | 'saving' | 'error' | 'locked';
export type SnapshotOrigin = 'published' | 'manual' | 'pre_restore' | 'run';
export type ToastTone = 'green' | 'orange' | 'red';

export interface AppToast {
  id: string; // ex. 'workflow-save' pour dédupliquer les notifications de sauvegarde
  tone: ToastTone;
  message: string;
  link?: {
    label: string;
    to: string; // ex. '/bos/monitoring-live?tab=overview' ou '?tab=nodes'
  };
}

export interface WorkflowSnapshot {
  id: string;
  workflowId: string;
  versionNumber: number; // immuable, jamais renuméroté
  origin: SnapshotOrigin;
  label?: string;
  hiddenFromHistory: boolean;
  isActivePublished: boolean;
  referencedByActiveRun: boolean;
  createdAt: string;
}
```

---

## 8. Plan de tests E2E Playwright

Fichier cible recommandé : `tests/e2e/workflow-lifecycle-and-monitoring.spec.ts` [cite: 1].

| ID | Scénario | Préconditions | Actions | Résultats attendus |
| :--- | :--- | :--- | :--- | :--- |
| `WF-01` | Header épuré sans badges techniques | Workflow ouvert sur la *Carte des Workflows* [cite: 1] | Inspecter la barre d'outils [cite: 1] | `Workflow Actuel : <Nom>` est affiché à gauche ; seuls `Atelier`, le bouton de publication et `Historique` sont présents à droite ; `Runtime bloqué`, `Préparer le runtime`, `À compléter`, `Terminé` et `Arrêt d'urgence` sont absents du header [cite: 1]. |
| `WF-02` | Mode manuel : bouton flottant `S` et toast vert | `saveMode = 'manual'`, état `workshop` [cite: 1] | Modifier le prompt d'un agent puis cliquer sur `S` [cite: 1] | Le bouton `S` passe au rouge (`isDirty`), puis repasse au vert après réponse HTTP 200 avec un toast vert positionné en haut à droite sous le header [cite: 1]. |
| `WF-03` | Mode auto-save : loader discret et toasts (orange → vert) | `saveMode = 'auto'` (délai 1 s), état `workshop` [cite: 1] | Modifier un node sans cliquer [cite: 1] | Le bouton `S` est remplacé par le loader discret orange accompagné d'un toast orange sous le header, puis passe au vert avec toast vert dédupliqué une fois sauvegardé [cite: 1]. |
| `WF-04` | Mode auto-save : gestion d'erreur (`isDirty`) | `saveMode = 'auto'`, route de sauvegarde mockée en HTTP 500 [cite: 1] | Modifier un node puis attendre le debounce [cite: 1] | Le loader et le toast passent au rouge (`data-state="error"`), `isDirty` reste vrai et une relance après rétablissement repasse l'indicateur et le toast au vert [cite: 1]. |
| `WF-05` | Workflow désactivé : masquage de `S` et réactivation | Workflow en état `disabled` dans *Gérer ses workflows* [cite: 1] | Vérifier la carte puis cliquer sur `Activer l'atelier` [cite: 1] | Dans l'état `disabled`, le bouton `S` n'est pas actif (pastille grise) ; après activation, le workflow devient le workflow courant en `workshop` avec diode verte sur `Atelier` [cite: 1]. |
| `WF-06` | Continuité de `publishing` après rafraîchissement | Publication mockée lente (2 s) [cite: 1] | Cliquer sur `Publier` (avec changement non sauvé en attente) puis exécuter `page.reload()` [cite: 1] | La sauvegarde est envoyée avant la publication (`flushBeforePublish`) ; après `reload()`, l'UI affiche toujours `Publication…` jusqu'à résolution vers `En ligne` [cite: 1]. |
| `WF-07` | Publication partielle : lecture seule jusqu'à désactivation | Un déclencheur renvoie une erreur d'identifiant, l'autre réussit [cite: 1] | Publier, tenter d'éditer un node, puis ouvrir le menu `Publié (à vérifier) ▾` et cliquer sur `Désactiver` [cite: 1] | Diode orange sur `Publié (à vérifier)`, toast orange sous le header, canevas en lecture seule, bouton `S` verrouillé ; après désactivation, l'édition redevient possible [cite: 1]. |
| `WF-08` | Échec de publication : conservation de l'ancienne version | Version `v1` déjà publiée, nouvelle tentative en échec total [cite: 1] | Cliquer sur `Publier` [cite: 1] | Diode rouge sur `Échec ▾` avec action `Réessayer`, toast rouge sous le header, `Atelier` modifiable (diode verte sur `Atelier`), et `v1` reste marquée active dans `Historique` [cite: 1]. |
| `WF-09` | Exception `Error Trigger` | Workflow `workshop` contenant un node `Error Trigger` [cite: 1] | Vérifier l'infobulle et l'état sans publier [cite: 1] | Le workflow reste en `workshop` (diode verte sur `Atelier`) avec mention d'activation automatique sur erreur [cite: 1]. |
| `WF-10` | Snapshots : filtrage des runs, pré-restauration, flux et suppression | 1 snapshot `run`, 1 `published` (`v1`), 1 `manual` (`v2`) [cite: 1] | Ouvrir `Historique`, vérifier le layout dans le flux, restaurer `v1`, tenter de supprimer `v1` | Le panneau `Historique` n'est pas en `position: absolute` ; le snapshot `run` est masqué ; la restauration crée un snapshot `pre_restore` ; la suppression de `v1` est désactivée ; supprimer `v2` ne renumérote pas les versions restantes. |
| `WF-11` | `Monitoring Live` (BOS) : 2 onglets et détails par node | Workflow avec au moins 2 nodes et 1 erreur simulée [cite: 1] | Ouvrir **BOS → Monitoring Live**, consulter l'onglet général puis l'onglet par node [cite: 1] | L'onglet 1 affiche les indicateurs globaux, la santé runtime, l'historique des erreurs/logs (auteur lisible) et l'arrêt d'urgence distinct ; l'onglet 2 liste par node les erreurs, logs, aperçu JSON I/O caviardé, inférences, tokens et latence. |
| `WF-12` | Toast d'erreur runtime à l'ouverture et placement sous le header | Problème runtime simulé sur le workflow courant [cite: 1] | Ouvrir la *Carte des Workflows* et cliquer sur le lien du toast rouge [cite: 1] | Un toast rouge apparaît en haut à droite avec `boundingBox.y >= headerBox.y + headerBox.height` ; son lien ouvre **BOS → Monitoring Live** sur le workflow courant [cite: 1]. |
| `WF-13` | Cohérence `Workflow Actuel` et page `Scheduling` (TIM) | Utilisateur possédant au moins 2 workflows [cite: 1] | Ouvrir **TIM → Scheduling** puis les autres pages métier [cite: 1] | Le header affiche uniquement `Workflow Actuel : <Nom>` en lecture seule, aucun menu déroulant de sélection de workflow n'est présent, et les contraintes CRON (`multiple de 60`, `répétée chaque année`) sont visibles avant soumission. |

---

## 9. Décisions d'arbitrage sur l'annexe UX/QA (`2026-12-21`)

| Réf. | Décision | Argumentation technique & produit | Intégration |
| :--- | :--- | :--- | :--- |
| **P1** | **Acceptée** | Afficher *« multiple de 60 — précision à la minute »* avant la saisie supprime une erreur prévisible (`secondes_precision_not_supported`, `utils/j10CronPresets.ts:87-90`) sans alourdir le modèle d'état [cite: 1]. | §2.1 & `WF-13` |
| **P1b** | **Acceptée (Option A : libellé explicite)** | Mentionner *« répétée chaque année »* corrige immédiatement le piège d'UX (`j10CronPresets.ts:107-117`) [cite: 1]. L'Option B (*one-shot*) est **rejetée pour ce lot** : un tir unique imposerait une transition automatique `published → disabled` après exécution, à spécifier avec le scheduler. | §2.1 & `WF-13` |
| **P4** | **Acceptée (retrait plutôt que badge « à venir »)** | **Retirer** du menu latéral les entrées sans page dédiée (ou dont la route retombe sur une vue générique) jusqu'à leur spécification. Des liens morts badgés « à venir » dégradent la lisibilité autant que les badges techniques retirés du header. | Hors code carte (ticket navigation) |
| **P6** | **Acceptée (ajustée)** | Afficher `vN` et le lien vers **BOS → Monitoring Live** sur les cartes de *Gérer ses workflows* aligne la liste avec le monitoring [cite: 1]. Le hash 8 caractères reste consultable en détail technique pour le débogage. | §3 |
| **P6b** | **Acceptée** | Une phrase d'explication en mode invité évite l'effet « boutons disparus » sans modifier les permissions [cite: 1]. | §3 |
| **P7** | **Acceptée avec garde-fou** | La distinction sans survol entre `Désactiver` (arrêt doux) et `Arrêt d'urgence` (blocage immédiat) est indispensable [cite: 1]. En revanche, **l'Arrêt d'urgence reste confiné à `BOS → Monitoring Live`** : le dupliquer sur chaque carte de *Gérer ses workflows* réintroduirait la confusion visuelle qu'on vient d'éliminer. | §6.1 & `WF-11` |
| **P8** | **Acceptée sous contrainte serveur** | L'aperçu JSON I/O par nœud est précieux en onglet 2 [cite: 1], mais la troncature et le caviardage des champs sensibles doivent être appliqués **côté backend avant sérialisation** (jamais dans le navigateur) pour préserver la garantie *zero-secret*. | §6.2 & `WF-11` |
| **P8b** | **Acceptée** | Remplacer le suffixe brut d'id (`J10AuditPanel.tsx:128-150`) par le nom d'affichage (ou identifiant court stable en repli) rend le journal d'audit exploitable [cite: 1]. | §6.1 & `WF-11` |
| **P9** | **Reportée (lot TIM dédié)** | Pertinente sur le fond (charte rouge vs jaune dans `TimEventsPage.tsx:200` et double bouton de création V1 vs scheduler persisté) [cite: 1], mais hors périmètre de la refonte du cycle de vie de la carte. À traiter avec `P11`. | Second audit TIM |
| **P10** | **Acceptée** | Passer `Historique` dans le flux (au lieu de `absolute right-4 top-12` dans `J10AtelierRunControls.tsx:467`) élimine tout chevauchement avec le bouton `S`, la minimap et les toasts ancrés sous le header [cite: 1]. | §5 & `WF-10` |
| **P11** | **Reportée (second audit scheduler)** | La clarification du bouton « Tester » sur le node CRON (`J10TriggerNode.tsx`) et la déduplication des templates dans `NodePalette.tsx:124-146` relèvent du second audit dédié au scheduler [cite: 1]. | Second audit TIM |
