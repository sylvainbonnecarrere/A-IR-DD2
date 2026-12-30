# Revue UX/QA page par page — 2026-12-21

> **Contexte** : session d'interview avec @09-architecte-applicatif, menée depuis `origin/main` (`ee670073`), branche docs-only `vibe/ux-review-2026-12-21`. **Aucun code modifié.** Objectif : valider ce que les testeurs/QA perçoivent « sans erreur visible » mais sans forcément comprendre l'UI, et identifier les use-cases pratiques manquants.
> **Méthode** : questions ouvertes par page, réponses notées fidèlement (verbatim), chaque élément d'UI cité au code (`fichier:ligne`). Règle suivie : un comportement non expliqué dans l'UI est un finding, même s'il est volontaire (fail-closed).

## Pages passées en revue (ordre)

1. Accueil / BOS (tableau de bord)
2. Gestion des workflows (poste de pilotage G2-04)
3. Carte workflow Atelier (toolbar complète, palette, node agent, node CRON)
4. Modes Atelier / En direct / Historique
5. Supervision d'un run (G2-01/02/03)
6. TIM Scheduling (formulaire CRON, presets)
7. TIM Triggers (V1)
8. Prototypes/robots (Archi) — si pertinent

---

## 1. Accueil / BOS

### Verbatim

- Page par défaut `/bos/dashboard` (`stores/useAppShellStore.ts:83`), titre « Dashboard - Carte des Workflows », description « Vue d'ensemble cartographique de tous les workflows et leur statut » (`i18n/fr.ts:739-740`), bloc « Robot Actuel » jaune (`components/RobotPageRouter.tsx:158-176, 300-316`).
- Menu latéral : 5 robots (ARCHI/BOS/COM/PHIL/TIM) avec icônes (`data/robotNavigation.ts:47+`), sous-menu au clic (`components/IconSidebar.tsx:30-40`).
- Header : « Mode Invité » + « Connexion »/« Inscription », ou email + « Déconnexion » (`components/Header.tsx:70-102`).

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 1.1 | Le sous-menu BOS promet « Monitoring en direct », « Analytics & coûts », « Gouvernance utilisateurs », « Playground public » (`data/robotNavigation.ts:106-135`), mais toutes ces routes retombent sur la même page de supervision (`utils/robotPageRouting.ts` : `/bos/monitoring`, `/bos/analytics`, etc. → `bosSupervision`). Idem COM (`/com/vector-db`, `/com/mcp`, `/com/hub` → `comApi`), PHIL, TIM. Le menu promet des pages qui n'existent pas distinctement. | **confus** |
| 1.2 | Aucune explication de ce que « BOS » fait concrètement ; la description décrit la carte, pas le rôle superviseur. Le robot actif n'est nommé nulle part en clair (icône seule dans la sidebar). | **manque de use-case** |

---

## 2. Gestion des workflows (poste de pilotage G2-04)

### Verbatim

- Cartes workflow (`WorkflowCard.tsx`) : bouton « Sélectionner »/« Actif » jaune vs poste de pilotage séparé (`WorkflowPilotageControls.tsx`) avec badge « Automatisation inactive/active ({hash8}) », « Arrêt d'urgence actif » et boutons « Activer/Arrêter l'automatisation », « Arrêt d'urgence » (lever = `window.prompt` avec raison obligatoire auditée, `fr.ts:31`). Commentaire explicite « Sélection ≠ activation : deux états indépendants » (`WorkflowCard.tsx:154-157`).
- Distinction « Arrêter l'automatisation » vs « Arrêt d'urgence » expliquée uniquement dans le `title` au survol (`fr.ts:32-33`).
- En mode invité : pilotage invisible sans explication du pourquoi (`WorkflowPilotageControls.tsx:96-100`). Runtime non câblé : activation désactivée avec raison (`fr.ts:38`).

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 2.1 | « Sélectionné » vs « automatisation active » vs « arrêt d'urgence » : la distinction est compréhensible, MAIS les deux boutons d'arrêt proches (« Arrêter l'automatisation » ambre vs « Arrêt d'urgence » rouge) se confondent sans survol. | **confus** |
| 2.2 | Le badge d'automatisation active n'affiche que le hash 8 caractères, pas la version `vN` (présent pourtant dans le toast d'activation) ; pas de lien vers la supervision des runs déclenchés par l'automatisation depuis cette page. | **manque de use-case** |
| 2.3 | Mode invité : les boutons de pilotage disparaissent sans dire pourquoi. | **confus** |

---

## 3. Carte workflow Atelier (toolbar, palette, nodes)

### Verbatim

- Toolbar (`WorkflowToolbar.tsx:166-235`), 9 zones : diode de connexion WebSocket (expliquée au survol, `fr.ts:292-296`), nom du workflow, statut du run + « 🔒 Verrou tenu », sélecteur de mode, badge runtime J10 (« Simulation » / « Runtime prêt » / « Runtime bloqué — Mongo < 7.0 (6.0.27) » + « Préparer le runtime »), commandes J10 (« Tester »/« Annuler »/« Rejouer »), déploiement (badge + activer/arrêter + sélecteur de release + kill switch), « Publier », export JSON, config.
- Node CRON rouge (`J10TriggerNode.tsx`) : handles sphères rouges, badge armé/désarmé, cron lisible + brut + timezone, « Prochain lancement », boutons Modifier/Armer/Tester.
- Palette (`NodePalette.tsx:49-160`) : 10 templates, descriptions génériques ; deux templates TIM « Trigger » et « Planificateur » (`NodePalette.tsx:124-146`) en doublon apparent avec le node CRON J10 dédié.

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 3.1 | Toolbar dense : 9 zones sans regroupement visuel entre « commandes du run », « cycle de déploiement » (Publier / Activer / Arrêter / Arrêt d'urgence) et « indicateurs d'état ». 4 boutons d'action sans en-tête de groupe. | **confus** |
| 3.2 | Badge « Runtime bloqué — Mongo < 7.0 (6.0.27) » : fail-closed volontaire et compréhensible (bouton d'activation désactivé avec raison, panneau « Préparer le runtime » explique les 3 modes + commande `npm run runtime:check`), MAIS le badge lui-même ne dit pas quoi faire, et ce n'est qu'un badge — pas de bandeau pleine largeur qui bloque visuellement la page. Perçu comme un bug possible par un QA non averti. | **confus** |
| 3.3 | Diode jaune « reconnecting/degraded » : pas de libellé distinct visible sans survol. | **confus** |
| 3.4 | Node CRON : « Tester » déclenche un run sans expliquer ce que « tester » fait exactement (toast = runId seul). Palette : doublon Trigger/Planificateur vs node CRON J10, descriptions génériques. | **manque de use-case** |

---

## 4. Modes Atelier / En direct / Historique

### Verbatim

- Sélecteur 3 segments colorés (`CanvasModeSelector.tsx:61-79, 132-157`). « En direct » et « Historique » passent tous deux en viewMode `supervision` ; la différence est « aucun run sélectionné » vs « un run sélectionné » (`CanvasModeSelector.tsx:10-16, 51-60`).
- « En direct » désactivé (opacité 40%) si aucune release active (`CanvasModeSelector.tsx:118-127`) — sans explication.
- Panneau Historique en overlay `absolute` (`J10AtelierRunControls.tsx:467`), alors que la règle interne A2 impose « dans le flux » (`J10AuditPanel.tsx:20-27`).
- Mode supervision : canvas read-only avec bandeau « Supervision — release active en lecture seule » (`WorkflowCanvas.tsx:1386-1393`).

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 4.1 | « En direct » vs « Historique » : sémantique non explicitée dans l'UI — un utilisateur peut croire « En direct » = run en cours temps réel. | **confus** |
| 4.2 | « En direct » grisé sans release active, sans explication du prérequis (release publiée + activée). | **confus** |
| 4.3 | Panneau Historique en overlay absolu, en contradiction avec la règle A2 notée dans le code. | **confus** |

---

## 5. Supervision d'un run (G2-01/02/03)

### Verbatim

- Badge de release exact : « release active » (cyan) / « release {hash8} (historique) » (ambre) / « Run interactif (brouillon) » (gris) + `v{version}` (`J10RunSupervisionPanel.tsx:243-267`). « Rejouer à l'identique » si run sur release non active.
- « Attente humaine (N) » : textarea instruction optionnelle (max 4000 car.) + Approuver/Rejeter (`J10RunSupervisionPanel.tsx:277-348`).
- « Détail par nœud » : nom, état, durée, tokens ↑/↓, coût, erreur + errorClass, artefacts (chemin, mime, taille, sha256 tronqué) — **résumé uniquement**, pas d'aperçu du contenu JSON des I/O.
- Audit (`J10AuditPanel.tsx`) : action + date + « Auteur : 8 derniers caractères de l'id » + reason, lazy au dépli, max 100 entrées, pas de pagination ni lien vers le run.

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 5.1 | Release figée bien identifiée (badge + version) — **OK**. | OK |
| 5.2 | I/O par nœud = métadonnées seules ; un QA ne peut pas inspecter la donnée échangée (pas d'aperçu JSON). | **manque de use-case** |
| 5.3 | Attente humaine : champ instruction « optionnel » sans indication de quand il est requis. Audit : auteur tronqué non attribuable sans ambiguïté. | **confus** |
| 5.4 | Tout est repliable « dans le flux », aucun overlay bloquant — conforme à la règle A2. | OK |

---

## 6. TIM Scheduling (formulaire CRON, presets)

### Verbatim

- Formulaire `j10-scheduler-form` : « Nom (obligatoire) » max 120 (zod + message dédié, `TimSchedulingPage.tsx:263-268`), presets minutes/heures/secondes/date fixe (`utils/j10CronPresets.ts`), timezone IANA pré-remplie, aperçu temps réel de l'expression générée (`TimSchedulingPage.tsx:648-668`).
- Limite « secondes » : accepté uniquement si multiple de 60 (cron 5 champs, pas de précision seconde), sinon erreur inline `secondes_precision_not_supported` (`j10CronPresets.ts:16-18, 87-90`) — **découverte uniquement en erreur**.
- Preset « Date/heure fixe » : génère un cron **annuel** (`M H J Mo *`, année ignorée, `j10CronPresets.ts:107-117`) — « le 15/03 à 09:00 » se répète chaque année sans que l'UI le dise.
- Blocs scheduler : badges armé/bloqué/désarmé, « Déployé · hash » / « Non déployé », runs, dernier/prochain run, webhook copiable sans secret, « Ajouter au workflow » désactivé avec explication au survol si mauvais workflow.

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 6.1 | Nom obligatoire bien expliqué (label + validation + message). | OK |
| 6.2 | « Secondes = multiple de 60 » : contrainte réelle mais découverte uniquement via l'erreur ; aucun hint préventif dans le label/champ. | **confus** |
| 6.3 | « Date/heure fixe » = récurrence annuelle silencieuse (l'année saisie est ignorée, le libellé ne le mentionne pas). | **bloquant** (use-case métier trompé) |
| 6.4 | « Ajouter au workflow » : explication au survol uniquement. | **confus** |

---

## 7. TIM Triggers (V1)

### Verbatim

- Page « Événements & planification » avec horloge **jaune** (`TimEventsPage.tsx:200`) alors que la charte TIM de Scheduling est **rouge** (`TimSchedulingPage.tsx:5, 514`).
- Bandeau honnête « Surface provisoire locale » : événements V1 locaux à la session vs triggers J10 persistés backend (`ProvisionalSurfaceNotice`, `TimEventsPage.tsx:262-269`) — **bon finding positif**.
- Formulaire V1 : champ CRON texte libre sans validation de format visible avant soumission (presets 1h/1j/1s à côté).

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 7.1 | Deux entrées « créer un événement planifié » (Triggers V1 local vs Scheduling persisté) : le bandeau explique la différence, mais la navigation TIM ne dit pas lequel utiliser pour un cron réel. | **confus** |
| 7.2 | Incohérence de charte couleur : deux pages du même robot TIM, jaune vs rouge. | **confus** |
| 7.3 | CRON libre accepté sans validation visible (impact limité, surface locale). | **confus** |

---

## 8. Prototypes/robots (Archi)

### Verbatim

- Page « Prototypage » (`ArchiPrototypingPage.tsx:499`) hors périmètre J10 ; impact d'une suppression demandé via `PrototypeImpactModal` ; lien avec le node orphelin (`J10OrphanedAgentNode.tsx:53`) non explicité ici.

### Findings

| # | Finding | Classe |
|---|---------|--------|
| 8.1 | Aucun parcours métier bloquant pour la revue J10. Le lien prototype supprimé → node orphelin mériterait d'être explicité. | **manque de use-case** |

---

## Propositions priorisées (candidats US)

| Priorité | Proposition | Lead suggéré |
|-----------|-------------|--------------|
| P1 | TIM Scheduling : afficher la contrainte de précision à la minute dans le label/hint du preset « secondes » (au lieu d'une erreur seulement), et expliciter que « Date/heure fixe » = récurrence annuelle (ou proposer un one-shot). | @17-tim-triggers-specialist + @07-designer-ux |
| P2 | Toolbar de la carte : regrouper visuellement les 3 familles (état / commandes de run / cycle de déploiement) avec en-têtes ou séparateurs nommés. | @07-designer-ux + @18-canvas-supervision-ui |
| P3 | Badge « Runtime bloqué » : transformer en bandeau pleine largeur avec action « Préparer le runtime » et explication du fail-closed volontaire. | @16-runtime-engine-specialist + @07-designer-ux |
| P4 | Menu latéral : soit retirer les entrées de sous-menu non implémentées, soit les marquer « à venir » (BOS monitoring/analytics/gouvernance/playground, COM, PHIL, TIM). | @09-architecte-applicatif + @06-frontend |
| P5 | Mode « En direct » désactivé : ajouter un hint du prérequis (release publiée + activée) ; expliciter la différence En direct vs Historique. | @18-canvas-supervision-ui |
| P6 | Page Gestion : afficher `vN` dans le badge d'automatisation active (pas seulement le hash) + lien vers la supervision des runs déclenchés. | @06-frontend |
| P7 | Distinction « Arrêter l'automatisation » vs « Arrêt d'urgence » : visible sans survol (libellé ou icône différenciée) sur carte et page Gestion. | @07-designer-ux |
| P8 | Supervision : aperçu du contenu JSON des I/O par nœud (en plus des métadonnées) pour le QA. | @18-canvas-supervision-ui + @05-testeur-domaine |
| P9 | TIM : harmoniser la charte couleur (rouge) entre Triggers V1 et Scheduling ; guider le choix entre création locale V1 et scheduler persisté. | @07-designer-ux + @17-tim-triggers-specialist |
| P10 | Panneau Historique : sortir de l'overlay `absolute` pour respecter la règle A2 « dans le flux ». | @18-canvas-supervision-ui |

---

*Rapport produit en session d'interview, sans modification de code. Captures non réalisées (revue conduite sur le code + parcours décrits) — à compléter par une passe visuelle si besoin.*
