# Document d'Audit — Refonte des États, du Header, des Toasts, des Snapshots et du Monitoring Live (`A-IR-DD2`)

**Destinataire :** Architecte technique `A-IR-DD2`  
**Périmètre :** Charte globale (header + toasts), *Carte des Workflows*, *Gérer ses workflows*, page *Scheduling* (Robot **TIM**), persistance/snapshots et vue *Monitoring Live* (Robot **BOS**)  
**Date :** 29 décembre 2026  

---

## 1. Synthèse exécutive et diagnostic de l'existant

L'analyse de la *Carte des Workflows* (`WF2`) et des pages transverses met en évidence quatre frictions majeures côté utilisateur :

1. **Fragmentation et redondance dans la barre d'outils :** Le cycle de vie du workflow est éclaté entre le groupe central (`Atelier`, `En direct`, `Historique`) et la grappe de droite (`Tester`, `Publier`, `À compléter`, `Activer l'automatisation`, `Arrêt d'urgence actif — lever…`, ainsi que les icônes d'export et de réglages).
2. **Pollution technique dans le bandeau principal et notifications non unifiées :** Des diagnostics d'infrastructure (`Runtime bloqué — Mongo < 7.0 (6.0.27)`, `Préparer le runtime`) et des statuts ambigus (`Terminé`, `À compléter`) s'affichent dans le header alors qu'ils doivent passer par des **toasts** sous le header et être détaillés dans **BOS → Monitoring Live**. Par ailleurs, le toast existant (ex. ajout d'une connexion API sur la page *Connexions API*) est placé trop haut et doit être ancré en haut à droite **sous le header**.
3. **Incohérence de sélection du workflow courant entre les pages :** La *Carte des Workflows* affiche `Workflow Actuel : <Nom>`, mais la page *Scheduling* de **TIM** expose un menu déroulant permettant de basculer entre plusieurs workflows. Le changement de workflow actif doit rester exclusivement centralisé dans *Gérer ses workflows*.
4. **Dette de sauvegarde et confusion sur les snapshots :** En bas à droite (au-dessus des contrôles de zoom et de la minimap React Flow), le bouton flottant circulaire rouge `S` gère l'enregistrement manuel alors que l'auto-save (1 à 5 s) n'est pas encore branché. Les snapshots sont aujourd'hui créés à chaque lancement de run, ce qui encombre l'onglet `Historique`.

---

## 2. Règles transverses de charte graphique et d'ergonomie

### 2.1 Affichage systématique du « Workflow Actuel » (et suppression du sélecteur dans TIM)
* **Règle globale :** Toutes les pages de l'application (hors *Gérer ses workflows* qui liste l'ensemble des workflows) affichent dans leur header le bandeau fixe **`Workflow Actuel : <Nom>`** en lecture seule.
* **Source unique de changement :** Aucune page métier ne propose de menu déroulant pour changer de workflow. Pour changer de workflow courant, l'utilisateur passe obligatoirement par **Gérer ses workflows** et sélectionne le workflow par défaut.
* **Correction ciblée — Robot TIM (`Scheduling`) :** Supprimer le menu déroulant listant les workflows de l'utilisateur sur la page *Scheduling* et le remplacer par l'affichage standard en lecture seule `Workflow Actuel : <Nom>`, synchronisé avec le workflow courant du store.

### 2.2 Système unifié de notifications « Toast » (position et code couleur)
Le composant Toast déjà présent sur la page *Connexions API* (ex. confirmation verte *« Nœud ajouté… »*) devient le canal standard de communication contextuelle sur toutes les pages, avec repositionnement obligatoire :

* **Ancrage géométrique :** en haut à droite, **immédiatement sous le header** (`top: calc(var(--header-height) + 12px)`, `right: 16px`), afin de ne jamais masquer le header ni les boutons d'action (`Atelier`, publication, `Historique`).
* **Code couleur standardisé (vert / orange / rouge) :**

| Couleur | Sémantique | Exemples sur la *Carte des Workflows* | Comportement & lien |
| :--- | :--- | :--- | :--- |
| **Vert** | Succès / état nominal | Enregistrement manuel ou automatique réussi ; ajout d'un nœud API ; publication passée `En ligne` | Fermeture automatique courte (sans empilement excessif en auto-save : mise à jour/remplacement du toast de sauvegarde précédent) |
| **Orange** | Avertissement / opération en cours ou partielle | Enregistrement automatique en cours ; publication partielle (`Publié (à vérifier)`) ; nœud incomplet lors d'une tentative de publication | Lien direct optionnel vers **BOS → Monitoring Live** (onglet concerné) |
| **Rouge** | Erreur / blocage runtime ou sauvegarde | Problème runtime détecté à l'arrivée sur la page (ex. MongoDB incompatible) ; échec d'enregistrement (auto ou manuel) ; échec de publication | Persistant jusqu'à fermeture manuelle ; pour un problème runtime, inclut un **lien direct vers `BOS → Monitoring Live`** pré-filtré sur le workflow courant |

---

## 3. Cycle de vie cible : les 6 états du workflow

Le terme « Brouillon » est écarté : dans `A-IR-DD2`, **Atelier** est un mode d'utilisation interactif à part entière (discussion en direct avec les agents LLM, tests manuels), même sans intention de publication automatique.

| État technique (`WorkflowLifecycleState`) | Libellé UI | Surface d'édition | Diode & libellé sur `Atelier` | 2e bouton (ex-`En direct`) & menu | Règle déclencheurs auto |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `workshop` | **Atelier** | Modifiable & interactif | Diode **verte** · `Atelier` | `Publier` (action directe) | Inactifs *(sauf `Error Trigger`, actif sans publication)* |
| `publishing` | **Publication…** | Verrouillé (temporaire) | Diode grise · `Atelier` (désactivé) | `Publication…` (spinner, désactivé) | Application en cours côté serveur (survit au refresh) |
| `published` | **En ligne** | Lecture seule observable | Diode grise · `Atelier` *(infobulle : « Désactiver la publication pour activer l'atelier »)* | Diode **verte** · `En ligne ▾` → `Désactiver` | Tous actifs en production |
| `published_partial` | **Publié (à vérifier)** | Lecture seule observable | Diode grise · `Atelier` *(infobulle : « Désactiver pour modifier »)* | Diode **orange** · `Publié (à vérifier) ▾` → `Voir dans Monitoring Live`, `Désactiver` | Déclencheurs valides actifs ; déclencheurs en erreur isolés |
| `publish_failed` | **Échec** | Modifiable & interactif | Diode **verte** · `Atelier` | Diode **rouge** · `Échec ▾` → `Réessayer`, `Voir le détail` | Aucun nouveau déclencheur activé ; l'ancienne version publiée reste active |
| `disabled` | **Désactivé** | Inactif (géré dans *Gérer ses workflows*) | Diode grise (ou rouge si arrêt explicite) · `Atelier` *(infobulle : « Activer l'atelier »)* | `Publier` (action directe) | Tous inactifs |

### Transitions dans la page « Gérer ses workflows »
Depuis une carte au statut **Désactivé**, deux actions explicites sont proposées :
* **`Activer l'atelier`** : sélectionne le workflow comme workflow courant par défaut en mode `workshop` et ouvre le canevas interactif.
* **`Publier`** : déclenche directement `publishing` côté serveur sans obliger à ouvrir l'éditeur.

---

## 4. Nettoyage du header et comportement du bouton flottant `S`

### 4.1 Structure simplifiée du header de la Carte des Workflows
* **À gauche :** `Workflow Actuel : <Nom>` (sans les badges `Terminé`, `Runtime bloqué…`, `Préparer le runtime`, `À compléter`).
* **À droite / centre :** uniquement le triplet **`Atelier` | menu de publication | `Historique`**.
* **Éléments retirés du bandeau :** `Tester` (les essais se font directement dans les cartes d'agents en mode `Atelier`), `Publier` isolé, `Activer l'automatisation`, et `Arrêt d'urgence actif — lever…` (déplacé dans **BOS → Monitoring Live**).

### 4.2 Règle exacte pour le bouton flottant `S` (bas à droite) et couplage aux toasts
Le bouton circulaire flottant `S` **est conservé en mode d'enregistrement manuel** lorsque le workflow est éditable (`workshop` ou `publish_failed`). Il est remplacé à ce même emplacement dans les deux autres cas, et chaque transition d'état de sauvegarde émet le toast correspondant sous le header (avec déduplication sur une clé fixe `workflow-save` pour éviter d'empiler les notifications en auto-save) :

| Mode de sauvegarde / État | Rendu à l'emplacement du bouton flottant `S` | Code couleur & toast associé (sous le header) |
| :--- | :--- | :--- |
| **Enregistrement manuel** + état modifiable (`workshop`, `publish_failed`) | Bouton cliquable `S` (comportement conservé) | **Rouge** si `isDirty === true` (*« Modifications non enregistrées — cliquer pour sauvegarder »*) ; au clic : toast **vert** (*« Workflow enregistré »*) ou **rouge** en cas d'échec |
| **Enregistrement automatique (1–5 s)** + état modifiable (`workshop`, `publish_failed`) | **Loader / pastille discrète non cliquable** (remplace `S`) | **Orange** (anneau animé) + toast **orange** (*« Enregistrement automatique… »*) pendant le debounce/requête · **Vert** + toast **vert** (*« Modifications enregistrées automatiquement »*) une fois sauvegardé · **Rouge** + toast **rouge** en cas d'erreur (`isDirty === true` maintenu, clic proposé pour relancer) |
| **Workflow désactivé (`disabled`)** ou **lecture seule** (`published`, `published_partial`, `publishing`) | Bouton `S` masqué / remplacé par une pastille neutre verrouillée | **Gris** (*« Modification désactivée dans cet état »*) ; aucun toast de sauvegarde |

### 4.3 Barrière de cohérence avant publication (`flushBeforePublish`)
Tout clic sur `Publier` ou `Réessayer` annule le timer de debounce d'auto-save en attente, exécute immédiatement la sauvegarde si `isDirty === true`, bloque la publication avec un toast rouge en cas d'erreur de sauvegarde, puis fait basculer l'état serveur à `publishing`.

---

## 5. Unification des snapshots (`Historique`)

1. **Masquage des snapshots techniques de runs :** Les snapshots créés au lancement d'une exécution restent persistés côté MongoDB pour la reproductibilité et le contrôle d'intégrité (`RUN_RETRY_TARGET_CHANGED`), mais reçoivent `origin: 'run'` et `hiddenFromHistory: true`.
2. **Trois origines visibles dans le tiroir `Historique` :**
   * `published` : créé automatiquement à chaque transition réussie vers `published` ou `published_partial` (jamais sur `publish_failed`).
   * `manual` : créé à la demande depuis le tiroir `Historique` via **`Marquer une version`** (libellé court optionnel), séparé de l'enregistrement courant `S`.
   * `pre_restore` : créé automatiquement juste avant d'écraser l'`Atelier` lors d'une restauration afin de rendre l'action réversible.
3. **Stockage, numérotation et suppression :**
   * Le snapshot stocke uniquement la topologie du graphe (nœuds, liens, prompts, identifiants de profils/fonctions et empreintes), sans dupliquer les binaires de `MediaReference`.
   * Les numéros de version (`v1`, `v2`, `v3`) sont immuables (aucune renumérotation après suppression).
   * La suppression directe est interdite sur la version actuellement `published` ou `published_partial`.
   * Si un snapshot est référencé par un run actif ou en quarantaine (`queued`, `running`, `worker_lost`, `quarantined`), la suppression UI applique uniquement `hiddenFromHistory: true` ; la purge physique est différée après clôture du run.
   * Rétention glissante (ex. 10 entrées) sur `pre_restore` et `run` ; conservation sans limite sur `published` et `manual` jusqu'à suppression explicite.

---

## 6. Spécification de la page `Monitoring Live` (Robot BOS)

Tous les badges techniques retirés du header de la carte atterrissent dans le menu **Monitoring Live** de **BOS**, qui affiche également `Workflow Actuel : <Nom>` dans son header et s'organise en **deux onglets** (directement accessibles depuis les liens des toasts rouges/orange).

### 6.1 Onglet 1 — Indicateurs généraux et historique d'erreurs/logs du workflow
* **Bandeau d'état & exploitation :** état courant du cycle de vie (`Atelier`, `Publication…`, `En ligne`, `Publié (à vérifier)`, `Échec`, `Désactivé`), version publiée active (`vN`), date de dernière publication, et commande **Arrêt d'urgence** (déplacée depuis le header de la carte).
* **Santé runtime & prérequis (ex-badges du header) :**
  * Compatibilité infrastructure (ex. version MongoDB détectée vs requise, action `Préparer le runtime` déplacée ici).
  * État de complétude du graphe (ex-badge `À compléter` : liste des nœuds sans identifiants ou champs requis manquants).
  * État des déclencheurs (Cron, Webhooks de production, événements applicatifs, détection d'`Error Trigger`).
* **Historique des erreurs et logs du workflow :** journal chronologique filtrable des incidents runtime, échecs de publication et événements de cycle de vie du workflow courant.
* **Indicateurs agrégés du workflow (fenêtre sélectionnable : 1 h / 24 h / 7 j) :**
  * Nombre total d'exécutions (réussies, en cours, échouées, en quarantaine / `worker_lost`).
  * Taux de succès et latence médiane / p95 de bout en bout.
  * Total des appels d'inférence LLM, volume de tokens (entrée / sortie) et coût estimé.

### 6.2 Onglet 2 — Détails par node (logs, erreurs et statistiques)
Tableau filtrable (par type de node et par statut : *OK*, *À vérifier*, *En erreur*) avec panneau latéral de détail au clic sur une ligne :

| Colonne / Métrique par node | Contenu affiché | Utilité opérationnelle |
| :--- | :--- | :--- |
| **Node & rôle** | Nom, type (Agent LLM, Fonction Python/TS, API, Base de données, Trigger) et modèle/runtime associé | Identifier immédiatement le maillon concerné |
| **État de configuration** | Valide / Incomplet (ex-`À compléter`) / Identifiants invalides (cause de `published_partial`) | Expliquer sans jargon pourquoi une publication est partielle ou en échec |
| **Exécutions & inférences** | Nombre total d'exécutions, nombre d'appels d'inférence LLM, retries effectués | Repérer les boucles coûteuses ou les agents sur-sollicités |
| **Tokens & coût** | Tokens prompt / complétion et coût estimé par node | Maîtriser le budget par agent |
| **Latence** | Temps moyen et p95 (inférence LLM ou exécution sandbox Docker) | Isoler les goulots d'étranglement |
| **Erreurs** | Compteur d'erreurs, dernier message normalisé, code de sortie sandbox / statut HTTP | Diagnostiquer sans polluer la carte du workflow |
| **Logs structurés (panneau latéral)** | Journal chronologique filtrable (entrée/sortie tronquées et expurgées de tout secret, appels d'outils, traces d'erreur, lien vers le `runId`) | Audit fin conforme au modèle *zero-secret* |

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

Fichier cible recommandé : `tests/e2e/workflow-lifecycle-and-monitoring.spec.ts`.

| ID | Scénario | Préconditions | Actions | Résultats attendus |
| :--- | :--- | :--- | :--- | :--- |
| `WF-01` | Header épuré sans badges techniques | Workflow ouvert sur la *Carte des Workflows* | Inspecter la barre d'outils | `Workflow Actuel : <Nom>` est affiché à gauche ; seuls `Atelier`, le bouton de publication et `Historique` sont présents à droite ; `Runtime bloqué`, `Préparer le runtime`, `À compléter`, `Terminé` et `Arrêt d'urgence` sont absents du header. |
| `WF-02` | Mode manuel : bouton flottant `S` et toast vert | `saveMode = 'manual'`, état `workshop` | Modifier le prompt d'un agent puis cliquer sur `S` | Le bouton `S` passe au rouge (`isDirty`), puis repasse au vert après réponse HTTP 200 avec un toast vert positionné en haut à droite sous le header. |
| `WF-03` | Mode auto-save : loader discret et toasts (orange → vert) | `saveMode = 'auto'` (délai 1 s), état `workshop` | Modifier un node sans cliquer | Le bouton `S` est remplacé par le loader discret orange accompagné d'un toast orange sous le header, puis passe au vert avec toast vert dédupliqué une fois sauvegardé. |
| `WF-04` | Mode auto-save : gestion d'erreur (`isDirty`) | `saveMode = 'auto'`, route de sauvegarde mockée en HTTP 500 | Modifier un node puis attendre le debounce | Le loader et le toast passent au rouge (`data-state="error"`), `isDirty` reste vrai et une relance après rétablissement repasse l'indicateur et le toast au vert. |
| `WF-05` | Workflow désactivé : masquage de `S` et réactivation | Workflow en état `disabled` dans *Gérer ses workflows* | Vérifier la carte puis cliquer sur `Activer l'atelier` | Dans l'état `disabled`, le bouton `S` n'est pas actif (pastille grise) ; après activation, le workflow devient le workflow courant en `workshop` avec diode verte sur `Atelier`. |
| `WF-06` | Continuité de `publishing` après rafraîchissement | Publication mockée lente (2 s) | Cliquer sur `Publier` (avec changement non sauvé en attente) puis exécuter `page.reload()` | La sauvegarde est envoyée avant la publication (`flushBeforePublish`) ; après `reload()`, l'UI affiche toujours `Publication…` jusqu'à résolution vers `En ligne`. |
| `WF-07` | Publication partielle : lecture seule jusqu'à désactivation | Un déclencheur renvoie une erreur d'identifiant, l'autre réussit | Publier, tenter d'éditer un node, puis ouvrir le menu `Publié (à vérifier) ▾` et cliquer sur `Désactiver` | Diode orange sur `Publié (à vérifier)`, toast orange sous le header, canevas en lecture seule, bouton `S` verrouillé ; après désactivation, l'édition redevient possible. |
| `WF-08` | Échec de publication : conservation de l'ancienne version | Version `v1` déjà publiée, nouvelle tentative en échec total | Cliquer sur `Publier` | Diode rouge sur `Échec ▾` avec action `Réessayer`, toast rouge sous le header, `Atelier` modifiable (diode verte sur `Atelier`), et `v1` reste marquée active dans `Historique`. |
| `WF-09` | Exception `Error Trigger` | Workflow `workshop` contenant un node `Error Trigger` | Vérifier l'infobulle et l'état sans publier | Le workflow reste en `workshop` (diode verte sur `Atelier`) avec mention d'activation automatique sur erreur. |
| `WF-10` | Snapshots : filtrage des runs, pré-restauration et suppression protégée | 1 snapshot `run`, 1 `published` (`v1`), 1 `manual` (`v2`) | Ouvrir `Historique`, restaurer `v1`, tenter de supprimer `v1` | Le snapshot `run` est masqué ; la restauration crée un snapshot `pre_restore` ; la suppression de `v1` (active) est désactivée ; la suppression de `v2` ne renumérote pas les versions restantes. |
| `WF-11` | `Monitoring Live` (BOS) : 2 onglets et détails par node | Workflow avec au moins 2 nodes et 1 erreur simulée | Ouvrir **BOS → Monitoring Live**, consulter l'onglet général puis l'onglet par node | L'onglet 1 affiche les indicateurs globaux, la santé runtime, l'historique des erreurs/logs du workflow et l'arrêt d'urgence ; l'onglet 2 liste par node les erreurs, logs, nombres d'exécutions d'inférence, tokens et latence. |
| `WF-12` | Toast d'erreur runtime à l'ouverture et placement sous le header | Problème runtime simulé sur le workflow courant | Ouvrir la *Carte des Workflows* et cliquer sur le lien du toast rouge | Un toast rouge apparaît en haut à droite avec `boundingBox.y >= headerBox.y + headerBox.height` ; son lien ouvre **BOS → Monitoring Live** sur le workflow courant. |
| `WF-13` | Cohérence `Workflow Actuel` et page `Scheduling` (TIM) | Utilisateur possédant au moins 2 workflows | Ouvrir **TIM → Scheduling** puis les autres pages métier | Le header affiche uniquement `Workflow Actuel : <Nom>` en lecture seule et aucun menu déroulant de sélection de workflow n'est présent sur *Scheduling*. |

---

## 9. Annexe — Propositions UX/QA complémentaires (revue page par page, 2026-12-21)

> **Statut de cette annexe :** propositions issues de la revue UX/QA page par page (`Guides/40-ux/revue-qa-page-par-page-2026-12-21.md`, interview @09). Elles **complètent** le présent audit sans en modifier le modèle cible : les 6 états du cycle de vie (§3) et leurs libellés (`Atelier`, `Publication…`, `En ligne`, `Publié (à vérifier)`, `Échec`, `Désactivé`) restent la référence. Chaque proposition est **à accepter ou rejeter** par l'architecte central ; aucune n'est actée en l'état.

### 9.1 TIM `Scheduling` — presets CRON (complète §2.1)

- **Proposition P1 (à arbitrer)** : afficher dans le label ou un hint du preset « toutes les XXX secondes » la contrainte **« multiple de 60 — précision à la minute »**, au lieu de la découvrir uniquement via l'erreur inline `secondes_precision_not_supported` (`utils/j10CronPresets.ts:87-90`).
- **Proposition P1b (à arbitrer)** : le preset « Date/heure fixe » génère une récurrence **annuelle** (l'année saisie est ignorée, `j10CronPresets.ts:107-117`) sans que l'UI le dise. Deux options : expliciter « répétée chaque année » dans le libellé lisible, **ou** proposer un lancement one-shot. À trancher.

### 9.2 États et actions — distinction visible sans survol (complète §3, §4.1, §6.1)

- **Proposition P7 (à arbitrer)** : une fois l'**Arrêt d'urgence** déplacé vers **BOS → Monitoring Live** (§4.1, §6.1), la distinction entre « Arrêter l'automatisation » (arrêt normal, runs en cours continuent) et « Arrêt d'urgence » (blocage immédiat de tout nouveau run) doit être **visible sans survol** (libellé ou icône différenciée), pas seulement dans l'infobulle. Idem sur les cartes de *Gérer ses workflows*.

### 9.3 Gérer ses workflows — informations de publication (complète §3 et §6.1)

- **Proposition P6 (à arbitrer)** : en complément du `vN` affiché dans Monitoring Live (§6.1), afficher la **version publiée active `vN`** (et pas seulement le hash 8 caractères) sur la carte du workflow dans *Gérer ses workflows*, avec un **lien direct vers BOS → Monitoring Live** du workflow courant.
- **Proposition P6b (mineure, à arbitrer)** : en mode invité, les boutons de pilotage disparaissent de *Gérer ses workflows* sans explication ; prévoir une note expliquant que le pilotage nécessite une connexion.

### 9.4 Menu latéral — entrées sans page dédiée (complète §6)

- **Proposition P4 (à arbitrer)** : « Monitoring en direct » est couvert par la spécification **Monitoring Live** (§6). Les autres entrées de sous-menu n'ont pas de spécification (« Analytics & coûts », « Gouvernance utilisateurs », « Playground public », et les équivalents COM/PHIL/TIM dont les routes retombent sur une page générique) : soit les **marquer « à venir »**, soit les **retirer du menu** jusqu'à spécification.

### 9.5 Monitoring Live — détails par node (complète §6.2)

- **Proposition P8 (concordante, à confirmer)** : l'aperçu du **contenu JSON des I/O par nœud** (en plus des métadonnées tokens/coût/erreur) entre dans le périmètre des **logs structurés** du §6.2 (entrée/sortie tronquées et expurgées de tout secret, règle *zero-secret*). À confirmer explicitement dans la spec de l'onglet 2.
- **Proposition P8b (mineure, à arbitrer)** : dans le panneau d'audit du run, l'auteur est tronqué aux 8 derniers caractères de l'id (`J10AuditPanel.tsx:128-150`) — proposer une attribution non ambiguë (identifiant court stable ou nom).

### 9.6 Tiroir `Historique` — règle « dans le flux » (complète §5)

- **Proposition P10 (à arbitrer)** : lors de la refonte des snapshots (§5), le tiroir `Historique` doit respecter la règle **« dans le flux »** (pas d'overlay en `absolute`), en cohérence avec la règle A2 notée dans le code (`J10AuditPanel.tsx:20-27`). Le panneau historique actuel est en `absolute right-4 top-12` (`J10AtelierRunControls.tsx:467`).

### 9.7 Charte TIM — harmonisation et guidage (nouveau, hors périmètre direct de l'audit)

- **Proposition P9 (à arbitrer)** : harmoniser la **charte couleur TIM** entre la page `Scheduling` (rouge) et la page Triggers V1 (jaune, `TimEventsPage.tsx:200`), et guider l'utilisateur dans le choix entre **création d'événement locale V1** et **scheduler persisté** (deux boutons « créer » sur deux pages TIM).

### 9.8 Node scheduler sur la carte — pour le second audit (à venir)

- **Proposition P11 (notée pour le second audit scheduler)** : le bouton « Tester » du node CRON rouge déclenche un run sans explication de son comportement exact ; la palette de nœuds présente un **doublon apparent** entre les templates « Trigger » / « Planificateur » (`NodePalette.tsx:124-146`) et le node CRON J10 dédié (`J10TriggerNode.tsx`). À traiter dans le second audit consacré au node scheduler (page TIM + comportements sur la carte), noté ici pour ne pas perdre le finding.
