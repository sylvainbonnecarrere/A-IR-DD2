# Corrections UX — carte workflow, Gérer ses workflows, pages COM/TIM (2026-12-29)

**Demande @09 (via utilisateur) :** reprendre chaque point sous forme de liste à analyser puis à résoudre de façon robuste, **point par point avec les agents**. Rien n'est transmis à l'architecte (@09) à ce stade. Lot à mener **après** la livraison du Jalon 2 (PR #172) qui doit rester mergable pour permettre les tests des états.

**Références UX :** `Guides/40-ux/APP_DESIGN.md` (charte), onglets de la page PHIL « Fonctions personnalisées » (modèle d'onglets), page prototypes ARCHI (modèle de modales de création/édition), Mistral Studio (inspiration formulaires webhooks TIM).

## 1. Carte du workflow (header de carte + nodes)

| ID | Point | Analyse / résolution attendue |
|---|---|---|
| **C1** | Les 3 boutons d'état sont inversés avec les 3 petits points (icône export/configuration) | Inverser l'ordre : les actions (points, export/config) et le triplet d'états doivent être dans le bon ordre visuel. |
| **C2** | Triplet erroné : « atelier, atelier, historique » | Le triplet doit être **Atelier \| Publication \| Historique** (publication = menu d'état, pas un second Atelier). |
| **C3** | Atelier : sous-menu absent | Atelier = **pas de sous-menu**, juste une **diode discrète** : verte si on est en mode Atelier, grise sinon. |
| **C4** | Publication : sous-menu et état | Publication = **sous-menu** ; en haut il doit indiquer l'état : **Publié** ou **À publier**, plus les états intermédiaires du plan (publication en cours, en erreur, inactif). |
| **C5** | Historique : menu + snapshot | Historique = **menu déroulant** ; tout en haut un **bouton Snapshot** qui **remplace le bouton Test** placé sous Atelier et permet de **créer des snapshots en mode Atelier**. |
| **C6** | Nodes triggers : edges mal placés | Les 2 edges de connexion des nodes triggers doivent être **en haut, coin gauche et coin droit**, comme les nodes agents actuellement. |
| **C7** | Nodes triggers : header incomplet | Tous les types de nodes doivent avoir au minimum dans leur **header** : bouton **modification (modale)**, bouton **suppression**, bouton **agrandissement/réduction de fenêtre** — même si le contenu peut être vu plus tard. |
| **C8** | Node trigger : position perdue au drag | Quand on déplace le node, il **revient à sa position de départ** après un moment : vérifier que les **coordonnées en direct sont bien enregistrées** (persistées). |
| **C9** | Recentrage aléatoire après navigation | Bug récurrent : la page carte du workflow ne **revient pas centrée sur ses nodes** après une navigation vers d'autres pages. |

## 2. Page « Gérer vos workflows »

| ID | Point | Analyse / résolution attendue |
|---|---|---|
| **G1** | Bloc « Triggers J10 » | **Anomalie : à retirer** de cette page — les triggers sont gérés par **Tim** dans ses pages. |
| **G2** | Onglets + Usage LLM | Interface à structurer en **onglets sous le header** : onglet par défaut **« Mes workflows »** (blocs des workflows créés par l'utilisateur) et onglet **« Supervision »** contenant le bloc **« Usage LLM (30 derniers jours) »**. Modèle : onglets de la page PHIL « Fonctions personnalisées ». **Noter cette règle dans les règles UX du dossier `Guides/`.** |
| **G3** | Conformité des cartes aux états de la carte workflow | Dans chaque bloc workflow de « Gérer vos workflows » : **remplacer le bouton « Activer l'automatisation »** par l'**état de publication avec diode discrète** (rouge/jaune/verte) aligné sur la carte du workflow : **Publié, En cours de publication, En erreur, Désactivé** — et un bouton **« Publier » ou « Désactiver » selon l'état** (mêmes libellés et mêmes états que le menu de publication de la carte). Réutiliser `types/workflow/lifecycle.contract.ts` + `J10PublishMenu` (libellés/diodes) pour éviter toute divergence. |

## 3. Pages POC COM (connecteurs API / connexions BDD) et TIM (triggers/webhooks, scheduling)

| ID | Point | Analyse / résolution attendue |
|---|---|---|
| **T1** | UX générale de création/modification | Ces pages ne respectent pas l'UX générale : **onglets si besoin**, mais sur la **page principale les blocs créés par l'utilisateur** (sur son workflow) avec **boutons suppression et modification dans le header** de chaque bloc. |
| **T2** | Création/modification en modales | Tous les processus de **création ou modification** de ces blocs doivent se faire dans des **modales**, comme sur la page prototypes d'**ARCHI**. |
| **T3** | TIM : ordre et formulaires | Remettre de l'ordre dans les pages TIM et **refaire des formulaires simples en modale**, clairs et intuitifs — inspiration **Mistral Studio** pour les webhooks. |

## Décisions utilisateur actées (2026-12-29, lot T)

1. **T1-T2 (COM) — source de données** : **Local POC + US backend séparée** — stockage local provisoire pour le POC, UX (blocs + modales) implémentée maintenant, persistance backend tracked comme US séparée (aucun backend connexions n'existe).
2. **T3 (TimEventsPage)** : **J10 uniquement** — suppression du formulaire V1 local (`EventPrototype` / `useProvisionalPrototypeCollection`) au profit du domaine J10.
3. **T2 (pages COM)** : **Pages simples + modales** — refonte de `ComApiPage`/`ComDatabasesPage` en pages simples de gestion de connexions (blocs + actions header + modales), éditeur HTTP/visualiseur POC non conservés.

## Suivi d'implémentation — TERMINÉ (2026-12-29)

- [x] C1 … C9 — implémentés et validés (PR #173, CI 35/36).
- [x] G1, G2, G3 — implémentés et validés (PR #173, CI 35/36).
- [x] T1 … T3 — implémentés et validés (PR #173, CI 35/36), décisions utilisateur actées §Décisions.
- [x] Rapport de livraison : `Guides/Features/J10-RUNTIME/rapport-ux-corrections-2026-12-29.md` (inclut le prompt mis à jour).

Points reportés : affinage contrat snapshots v3 au Jalon 3 (insight-44), US backend COM séparée, ComConnectionsPage hors périmètre routeur.

## Analyse du code (2026-12-29, agents explore-canvas / explore-pages)

### Carte workflow (C1-C9)

- **C1** : l'ordre DOM actuel est déjà actions (nom + kebab export/config) à gauche, triplet à droite (`WorkflowToolbar.tsx:113-176`) ; l'inversion perceptionnelle vient du `flex-wrap` à largeur réduite. À verrouiller/tester, pas de refonte structurelle.
- **C2** : cause racine confirmée — `J10PublishMenu` utilise le **libellé de l'état métier** (`workshop → "Atelier"`) comme titre du trigger, d'où « atelier, atelier, historique ». Il faut un **titre fixe `Publication`** avec l'état affiché séparément dans le sous-menu (`J10PublishMenu.tsx:187-218`, `types/workflow/lifecycle.contract.ts`, i18n 6 locales).
- **C3** : Atelier a encore un dropdown de run (`atelierOpen`, `CanvasModeSelector.tsx:102-128,143-172`) et sa diode dépend du **cycle de vie** au lieu du **mode affiché**. À supprimer : pas de sous-menu, diode verte si `mode === 'atelier'`, grise sinon.
- **C4** : les actions existent mais titre/état sont confondus et le menu est **verrouillé pendant `publishing`** (trigger disabled → hint inaccessible). À implémenter : titre fixe + **bloc de statut en première position du dropdown** (workshop → À publier ; publishing → Publication en cours ; published → Publié ; published_partial → Publié/partiel à vérifier ; publish_failed → En erreur ; disabled → Inactif), ouverture possible en `publishing` avec actions désactivées.
- **C5** : aucun menu Historique ni bouton Snapshot. Historique force actuellement le mode `supervision` ; le bouton **Tester** sous Atelier crée un **run**, pas un snapshot. À implémenter : `historyMenuOpen` distinct, passage en Supervision seulement à la sélection d'un run, **bouton Snapshot en haut** (réutiliser `flushSave` + `createRelease` si snapshot = release immuable, sinon contrat API dédié), retrait/réaffectation du bouton Tester.
- **C6** : handles trigger centrés verticalement (`J10TriggerNode.tsx:86-91`) vs agents remontés `top: -8` (`connectionContracts.ts`). **Conserver les IDs `trigger-input`/`trigger-output`** (edges persistés), aligner uniquement position/style.
- **C7** : agents ont déjà le header complet (edit modale, suppression, minimize/fullscreen) ; le trigger a un header minimal + navigation `/tim/scheduling?edit=…` au lieu d'une modale, actions dans le corps, pas de suppression/minimize. À implémenter : header complet sur le trigger + **modale de trigger** (base `AccessibleModal`, `updateTrigger`/`deleteTrigger` déjà dans `j10RuntimeService.ts`), généraliser la suppression (`useNodePersistenceActions`, `workflowService`).
- **C8** : cause racine confirmée — après drag, la position est écrite dans le design store mais la **persistance ciblée est court-circuitée pour les nodes sans `agentInstance`** (trigger) : `useNodePersistenceActions.ts:83-107` early-return si `!instanceId`, `appWorkflowPersistenceService.persistNodePosition` exige `instanceId`. À corriger : mise à jour V2 du node (`WorkflowNodeService.updateNode` → `PUT /v2/nodes/:nodeId` persiste `position`) pour les triggers, persistance backend au `dragStop`.
- **C9** : le **non-recentrage au retour est intentionnel et codé dans les tests** (`viewportFitHistory`, `lastViewportByWorkflow`, test `WorkflowCanvas.render.test.tsx` qui impose l'absence de refit). Aucune appel `fitView()` dans le canvas. Règle cible : **vrai `fitView` après montage/retour une fois les nodes disponibles** ; inverser le test qui impose l'absence de refit, neutraliser `viewportFitHistory`.

### Gérer vos workflows (G1-G2)

- **G1** : `BosWorkflowManagementPage.tsx:13` importe `J10TriggersPanel` et le rend `:262-266` (`data-testid="j10-management-triggers"`). **Retirer l'import + le bloc**, WITHOUT toucher `J10TriggersPanel` (encore utilisé par `TimEventsPage.tsx:191`). Ajouter test de régression + règle dans `guides/UX/APP_DESIGN.md`.
- **G2** : page empilée verticalement, `LlmUsagePanel` affiché en permanence (`:259-260`). Modèle PHIL : `PhilFunctionsPage.tsx:945-1038` (`activeTab`, barre d'onglets soulignée, montage conditionnel). À implémenter : `activeTab: 'workflows' | 'supervision'`, défaut **Mes workflows**, **Supervision** = `LlmUsagePanel` (montage conditionnel pour ne lancer la requête que si l'onglet est ouvert), i18n 6 locales, règle UX documentée dans `Guides/40-ux/APP_DESIGN.md`.

### Pages COM / TIM (T1-T3)

- **T1** : routes actives `/com/connections` → `ComApiPage`, `/com/databases` → `ComDatabasesPage`, `/tim/triggers` → `TimEventsPage`, `/tim/scheduling` → `TimSchedulingPage`. `ComConnectionsPage` n'est **pas montée par le routeur actif** (périmètre à clarifier). Les pages COM actives sont des POC à 3 colonnes avec **données de démonstration en mémoire**, non scopées au workflow ; `ConnectionListItem` a déjà des actions Modifier/Supprimer dans son header (à conserver). Point de fond : brancher ou adapter la **source de données** pour des blocs réellement créés par l'utilisateur.
- **T2** : formulaires COM intégrés au layout POC (`ComApiPage.tsx:554-683`, `ComDatabasesPage.tsx:625-815`), création/édition non modélisées. Modèle ARCHI : `ArchiPrototypingPage.tsx` + `AgentFormModal` (modal partagé `components/UI.tsx` `Modal`). À implémenter : modales de création/édition COM (`ApiConnectionFormModal`, `DatabaseConnectionFormModal`) avec cartes + actions header.
- **T3** : TIM implémente **deux fois le même domaine J10** : `TimEventsPage` (formulaire inline V1 local + `J10TriggersPanel`) et `TimSchedulingPage` (formulaire inline cron + liste triggers/webhooks). `J10TriggersPanel` mélange liste/création/palette/actions runtime, cartes sans modifier/supprimer. **Ordre cible** : `/tim/triggers` = gestion triggers/webhooks (création, modification, suppression, armement/test, copie URL publique) ; `/tim/scheduling` = schedulers CRON uniquement (presets, timezone, missedRuns, prochaine exécution, réutiliser `utils/j10CronPresets.ts`). Webhooks : formulaire minimal (nom + explication métier) puis URL publique en lecture seule avec copie/test après création, **jamais de secret**. **Aucun changement backend nécessaire** (`j10RuntimeService.ts` : list/create/update/delete déjà disponibles).

**Tests à adapter (recensés par les agents)** : `WorkflowToolbar.j10-22.test.tsx`, `J10AtelierRunControls.test.tsx`, `J10TriggerNode.test.tsx`, `WorkflowCanvas.render.test.tsx` (inverser le test anti-refit), `WorkflowCanvas.drag-collision.test.tsx`, `WorkflowCanvas.hydration-trigger.test.tsx`, `BosWorkflowManagement.test.tsx`, `J10TriggersPanel.test.tsx`, `TimSchedulingPage.test.tsx`, E2E `EZIM.G1.triggers`, `EZIM.Gate1.parcours`, `EZIM.Jalon1.socle-transverse`.

**Contraintes transverses :** aucune régression sur les gates Jalon 1/Jalon 2 (WF-01…WF-08, Gate 1/Gate 2) ; zero-secret intact ; commits conventionnels + insights §10 ; CI verte avant merge ; **rien n'est transmis à @09 pour l'instant**.

---

## Note de périmètre (lot T1-T3, 2026-12-29)

- **`ComConnectionsPage` n'est PAS montée par le routeur actif**
  (`RobotPageRouter.tsx`) : hors périmètre actif du lot T1-T3. Les routes COM
  actives sont `/com/connections` → `ComApiPage` et `/com/databases` →
  `ComDatabasesPage` (toutes deux refondues en pages simples + modales).
- **Persistance backend COM** : les connexions API/BDD sont en mémoire locale
  (POC, session). La persistance backend est trackée comme **US séparée**
  (hors lot T1-T3) — aucune route backend n'existe pour les connexions COM.
- **TimEventsPage** : formulaire V1 local (`EventPrototype` via
  `useProvisionalPrototypeCollection`) **supprimé** — le domaine J10
  (`J10TriggersPanel`) est l'unique source sur `/tim/triggers`.

## Modèle confirmé & reprise (2026-12-29, validé utilisateur)

**Principe directeur : repartir du modèle utilisateur, pas de la machine backend.**
L'« Activer l'automatisation » a été INVENTÉ par transposition de la machine de déploiement backend — à SUPPRIMER de toute l'UI.

### Modèle d'états confirmé
- **TIM triggers (CRON, webhooks, events)** : **deux états seulement — « armé » ou « désactivé »**. Armé = peut se lancer ; désactivé = coupé. Rien d'autre.
- **Carte workflow — Publication** : ligne 1 = **état du workflow** (diode + libellé = état de publication, PAS le mode Atelier) ; ligne 2 = **une seule action** : **Publier** si non publié, **rendre inactif (Désactiver)** si publié.
- **Diode Publication** : `workshop` → grise (À publier) ; `publishing` → orange (en cours) ; `published` → verte ; `published_partial` → orange ; `publish_failed` → rouge (en erreur) ; `disabled` → grise (inactif).
- **Atelier** : pas de sous-menu ; diode verte si mode Atelier sinon grise ; un seul workflow en atelier à la fois (actif/par défaut) ; un workflow **publié ne passe en Atelier que s'il est inactif**.
- **Header carte** : uniquement **Atelier | Publication | Historique** — **retirer le bouton Tester/launch du header** (remplacé par Snapshot dans Historique).
- **Historique** : dropdown avec **Snapshot en haut** (création de snapshot en mode Atelier).
- **Gérer les workflows** : chaque bloc = **état du workflow** (jamais « Atelier ») + **Publier** ou **rendre inactif** selon l'état. « Activer l'atelier » réservé aux cartes **Désactivé** (WF-05).
- **COM** : pages simples + modales, **en conservant tester/requêter dans les formulaires** (test de requête + réponse pour API, test de connexion pour BDD). Blocs en état local (POC), backend = US séparée.
- **TIM** : formulaires **en modale** (Scheduling CRON inline → modale ; triggers/webhooks création/modification en modale, webhooks : nom + explication métier puis URL publique copie/test, jamais de secret).

### Conséquences specs E2E
- **Gate 1 Parcours** : **armer le trigger dans TIM** (pas de bouton Activer) et **lancer les runs via l'API** (`request`) puisque le bouton Tester/launch est retiré du header — préserver l'intention du parcours complet (publication, armement, run, supervision).
- Adapter les autres specs si testids/libellés changent, sans casser WF-01…WF-08.
- Préserver les acquis Jalon 1 (TIM Scheduling, hints CRON, état vide) et zero-secret.

## Corrections complémentaires (2026-12-29, retour utilisateur)

- **H1 — Bandeau « Workflow Actuel » sur Gérer vos workflows** : la page ne l'affiche pas alors que les autres pages métier l'affichent en haut à gauche. Monter `GlobalWorkflowBanner` sur `BosWorkflowManagementPage`.
- **H2 — Page Scheduling** : les blocs schedule ne doivent PAS avoir les boutons « Désarmer »/« Tester » sur la page (ces boutons appartiennent au **node scheduleur sur la carte**). Le bouton **Modifier** doit être une **icône dans le header** du bloc, comme les cartes prototypes ARCHI (pas en bas).
- **H3 — Page Triggers & Webhooks** : refonte complète — presentation simple comme les prototypes/POC (blocs créés + **bouton « Ajouter au workflow »**), **création/modification/suppression** des blocs webhooks, **formulaire sans CRON** (CRON = page Scheduling uniquement). **Supprimer l'affichage « Triggers J10 » avec le jargon** (enabled/armed/deployed/breakpoint). **Boutons de création dans le header à gauche**, à côté de « Robot Actuel — Tim » (ex. « Créer un trigger » / « Créer un webhook »), comme les autres pages de création de nodes.
- **H4 — Nodes TIM sur la carte** : nom = **nom donné par l'utilisateur (OBLIGATOIRE) + spécialité (scheduler/webhook)**, pas « TIM + spécialité ». Supprimer la mention **« noeud actif » sur fond vert** du header et la remplacer par une **diode rouge ou verte selon armé/désarmé**. Règle : tout webhook/scheduler/event créé par TIM et **ajouté au workflow est par défaut DÉSARMÉ** et propose le bouton **« Armer »**.
- **H5 — Nodes TIM qui reviennent à leur position au drag** : les coordonnées ne sont pas enregistrées durablement (retour à la position après quelques secondes). Investiguer la persistance (resynchronisation depuis l'entité trigger, reprojection, hydration) et corriger.
- **H6 — Publication bloquée par les garde-fous web_fetch** : `POST /releases` et `/deployments/activate` retournent 422 `WEB_FETCH_GUARDRAILS_MISSING` car des agents ont la capability **'Web Fetch Tool'** (backfill migration 009) sans `webSearchParams.allowed_domains`/`max_uses`. **Ne pas affaiblir la sécurité** : deux voies — (a) configurer `webSearchParams` sur l'agent concerné (voie prévue par le garde-fou), (b) US backend pour **scoper le garde-fou aux agents qui utilisent réellement web_fetch dans le graphe** (revue @02-sécurité requise).

### H6 — suivi (2026-12-29)
- **Agents de test débloqués** : `webSearchParams.allowed_domains` renseigné sur l'agent « Gemini Studio » (workflow 69a329818569331e5e37a9b9) avec la valeur placeholder `['example.com']` — **à ajuster aux domaines réels** dans les paramètres de recherche web de l'agent. `max_uses` existant conservé.
- **US à planifier (préoccupation nouvelles installations)** : un utilisateur fraîchement installé peut être bloqué de la même façon si ses prototypes/agents portent la capability 'Web Fetch Tool' sans `webSearchParams`, avec une erreur peu actionnable. US proposée : (a) ne pas attribuer par défaut la capability web fetch sans `webSearchParams`, (b) rendre l'erreur 422 `WEB_FETCH_GUARDRAILS_MISSING` **actionnable dans l'UI** (explication + lien vers les paramètres de recherche web de l'agent), (c) **scoper le garde-fou aux agents qui utilisent réellement web_fetch dans le graphe** — revue **@02-sécurité** requise pour (c).

## Livraisons finales (2026-12-29, PR #173 head 628c61ea — CI verte 35/36)

- [x] **H1-H5** livrés (`7b2a55ca`) : bandeau « Workflow Actuel » sur Gestion, Scheduling épuré
  (icônes header + infos last/next run en lecture seule avec polling 15 s), Triggers&Webhooks
  refondus (webhooks-only, modales sans CRON, bouton création header), nodes TIM (nom utilisateur
  + spécialité, diode armé/désarmé, désarmé par défaut), persistance position corrigée
  (`WorkflowNodeService.updateNode`).
- [x] **Correctifs E2E** (`f9c22104`, `36e43a25`, `628c61ea`) : auth injectée avant goto,
  réhydratation store Zustand, payload webhook strict (kind + name), testid `j10-trigger-test-<key>`.
  Causes racines documentées dans **insight-45**.
- [x] **H6** : agents de test débloqués (placeholder `example.com` à remplacer par les domaines réels) ;
  US nouvelles installations à planifier (revue @02-sécurité pour le scoping du garde-fou).
- Rapport final : `Guides/Features/J10-RUNTIME/rapport-ux-corrections-2026-12-29.md` (§7 = prompt @09).
- PR #172 (Jalon 2) CI verte, en attente de validation gate @09 et d'autorisation de merge.
