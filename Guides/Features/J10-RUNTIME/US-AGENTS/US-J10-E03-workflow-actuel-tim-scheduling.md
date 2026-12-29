# US-J10-E03 — Bandeau « Workflow Actuel » lecture seule + TIM Scheduling (audit v3 §2.1) — Jalon 1

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §2.1, §8 (`WF-13`), §9 (`P1`, `P1b` acceptés).
**Jalon :** 1 — Socle transverse. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`.

## 1. Décision et objectif

- **Problème réel prouvé** (v3 §1.3 ; revue UX 2026-12-21 finding 1.1 et page 6) : la Carte affiche `Workflow Actuel : <Nom>` mais la page **TIM → Scheduling** expose un menu déroulant permettant de basculer entre workflows — double source de vérité pour le workflow courant.
- **Objectif mesurable** (`WF-13`) :
  1. **Règle globale** : toutes les pages métier (hors *Gérer ses workflows*) affichent dans leur header le bandeau fixe **`Workflow Actuel : <Nom>` en lecture seule**, synchronisé avec le workflow courant du store.
  2. **Source unique de changement** : aucune page métier ne propose de menu déroulant pour changer de workflow ; le changement passe obligatoirement par *Gérer ses workflows*.
  3. **TIM → Scheduling** : suppression du menu déroulant des workflows (`j10-scheduling-workflow-select`, `components/TimSchedulingPage.tsx:525-545`) remplacé par l'affichage standard en lecture seule.
  4. **Libellés CRON sur TIM → Scheduling uniquement** (arbitrages §9) : preset « toutes les XXX secondes » affiche **« multiple de 60 — précision à la minute »** en amont de l'erreur `secondes_precision_not_supported` (`utils/j10CronPresets.ts:87-90`) ; preset « Date/heure fixe » affiche **« répétée chaque année »** (`j10CronPresets.ts:107-117`). Contraintes **visibles avant soumission** (`WF-13`).
- **Ce que l'US ne fait pas** (hors périmètre strict) : ne touche pas au reste de TIM — **P9** (charte couleur V1/J10, double création d'événement) et **P11** (bouton « Tester » de `J10TriggerNode.tsx`, doublon `NodePalette.tsx:124-146`) sont reportés au second audit scheduler ; **pas d'exécution one-shot** (P1b option B rejetée pour ce lot) ; ne change pas la machine de cycle de vie (Jalon 2).

## 2. Agent responsable

- **Owner principal** : `@18-canvas-supervision-ui` (bandeau global).
- **Contributeurs** : `@17-tim-triggers-specialist` (TIM Scheduling + libellés CRON), `@06-frontend`, `@09-architecte-applicatif` (arbitrages), `@08-testeur-e2e` (`WF-13`).
- **Fichiers sous responsabilité** : `components/TimSchedulingPage.tsx`, `components/Header.tsx` / `components/NavigationLayout.tsx` (bandeau global), `data/robotNavigation.ts` (libellés si concernés), `utils/j10CronPresets.ts` (libellés d'aide uniquement), i18n, tests, E2E.

## 3. Analyse d'impact

- **UI transverse** : nouveau bandeau lecture seule dans le header de toutes les pages métier ; `WorkflowToolbar` (Carte) consomme le même bandeau (US-J10-E09).
- **TIM Scheduling** : les schedulers affichés sont scopés au **workflow courant du store** (plus de sélecteur multi-workflows) ; le formulaire de création/édition reste fonctionnel pour le workflow courant.
- **Store** : réutilisation du workflow courant existant (`useAppShellStore` / `currentWorkflowId`) — aucune nouvelle source de vérité.
- **Sécurité** : zero-secret ; le bandeau est en lecture seule (aucun champ editable, aucune exposition de secret).

## 4. Dépendances

- **US-J10-E09** (header épuré Carte, Jalon 1) — cohérence du bandeau à gauche.
- Non-régression obligatoire : **G1-03** (triggers UI CRON/webhook — `j10-e2e` scheduler), parcours *Gérer ses workflows* (changement de workflow courant).
- **Condition de passage à l'US suivante** : `WF-13` vert en CI + non-régression G1-03 verte.

## 5. Contrats et spécification fonctionnelle

- **Bandeau** : texte exact `Workflow Actuel : <Nom>`, **lecture seule** (aucun input/select), synchronisé avec le workflow courant du store sur chaque page métier (hors *Gérer ses workflows*).
- **TIM Scheduling** :
  - Suppression de `j10-scheduling-workflow-select` et de toute logique de bascule de workflow depuis cette page.
  - Schedulers/formulaire scopés au workflow courant ; affichage standard `Workflow Actuel : <Nom>` dans le header de la page.
  - Libellés d'aide **avant soumission** : « multiple de 60 — précision à la minute » (preset secondes) et « répétée chaque année » (preset date/heure fixe).
- **État vide** (point de spec) : si aucun workflow courant, afficher une ligne explicite invitant à passer par *Gérer ses workflows* plutôt qu'un formulaire orphelin — à valider en gate.
- **Invariants** : sélection ≠ activation ; 0 écriture legacy `Workflow.nodes/edges` ; changement de workflow courant exclusivement via *Gérer ses workflows*.

## 6. Erreurs et politique de dégradation

- Aucun workflow courant : message explicite (état vide §5), pas de formulaire muet.
- Erreurs de validation CRON inchangées (`secondes_precision_not_supported` reste l'erreur inline si la contrainte est violée malgré l'aide) ; erreurs métier typées, 0 erreur console.
- Backend indisponible : bandeau en état « inconnu — recharger » (pattern existant).

## 7. UX et texte utilisateur

- Bandeau : `Workflow Actuel : <Nom>` ; TIM Scheduling : plus de sélecteur, libellés d'aide CRON visibles en amont de la saisie.
- Débutant : pour changer de workflow, passage obligé par *Gérer ses workflows* (sélection du workflow par défaut).
- Accessibilité : bandeau en lecture seule non focusable comme champ ; testids `workflow-current-name` ; suppression du testid `j10-scheduling-workflow-select` ; i18n ×6.

## 8. Plan d'implémentation

1. Composant bandeau `Workflow Actuel` lecture seule + branchement sur le header global (toutes pages métier).
2. TIM Scheduling : retrait du sélecteur + scoping au workflow courant.
3. Libellés d'aide CRON P1/P1b (option A) sur TIM Scheduling.
4. Tests composant + E2E `WF-13` ; non-régression G1-03.
5. Insight §10 + index US-AGENTS.

## 9. Tests obligatoires

- **Composant** `TimSchedulingPage` : absence du sélecteur de workflows ; libellés « multiple de 60 — précision à la minute » et « répétée chaque année » **présents avant soumission**.
- **E2E `WF-13`** (v3 §8) : utilisateur avec ≥2 workflows — header `Workflow Actuel : <Nom>` lecture seule sur TIM Scheduling et autres pages métier, **aucun menu déroulant de sélection de workflow**, contraintes CRON visibles avant soumission.
- **Non-régression** : G1-03 (scheduler CRON/webhook), changement de workflow via *Gérer ses workflows*, `WF-01` (cohérence header Carte avec US-J10-E09).

## 10. Livrables attendus

- Bandeau global lecture seule ; `TimSchedulingPage.tsx` sans sélecteur + scoping workflow courant ; libellés P1/P1b ; i18n ×6 ; tests composant ; E2E `WF-13` ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-13` vert en CI (bandeau lecture seule, aucun sélecteur, libellés CRON visibles avant soumission).
- [ ] Aucun menu déroulant de changement de workflow hors *Gérer ses workflows* (grep + tests).
- [ ] Non-régression G1-03 verte ; 0 erreur console ; CI verte au head PR ; insight §10 consigné.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sortie E2E `WF-13`, insight §10. (US non implémentée à ce stade — cadrage validé en gate Jalon 1.)

## 13. Risques et rollback

- **Risque** : schedulers d'autres workflows inaccessibles depuis Scheduling → comportement voulu §2.1 (changement centralisé dans *Gérer ses workflows*) ; à documenter dans l'UI (état vide §5).
- **Risque** : libellés CRON ambiguës → formulations exactes §1, validées en gate.
- **Rollback** : revert (aucune migration, suppression du sélecteur réversible).
