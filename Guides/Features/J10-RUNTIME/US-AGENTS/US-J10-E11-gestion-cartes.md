# US-J10-E11 — Gérer ses workflows : `vN` (P6), note mode invité (P6b), transitions depuis une carte (audit v3 §3) — Jalon 2

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §3 (« Transitions et affichage dans la page Gérer ses workflows », `P6`/`P6b` intégrés), §9 (arbitrages `P6` ajustée, `P6b` acceptée).
**Jalon :** 2. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`. **Prérequis :** gate Jalon 1 validée + US-J10-E01/E02.

## 1. Décision et objectif

- **Objectif** (v3 §3, arbitrages §9) sur la page **Gérer ses workflows** :
  1. **Transitions depuis une carte au statut `Désactivé`** : deux actions explicites — **`Activer l'atelier`** (sélectionne le workflow comme workflow courant par défaut en mode `workshop` et ouvre le canevas interactif) et **`Publier`** (déclenche `publishing` côté serveur sans obliger à ouvrir l'éditeur).
  2. **Repère de version (`P6`, acceptée ajustée)** : afficher la **version publiée active `vN`** **en remplacement du hash tronqué à 8 caractères dans la vue principale** (le hash reste consultable dans le détail technique), ainsi qu'un **lien direct vers BOS → Monitoring Live** du workflow.
  3. **Mode invité (`P6b`, acceptée)** : lorsque les boutons de pilotage sont masqués faute de session authentifiée, afficher la ligne **« Connectez-vous pour publier ou piloter ce workflow »** au lieu d'un vide silencieux.
- **Gates associées** : `WF-05` (`Activer l'atelier`), `WF-07` (`Désactiver`), `WF-11` (lien Monitoring Live — assertion plein au Jalon 4).
- **Ce que l'US ne fait pas** : n'**ajoute pas** l'`Arrêt d'urgence` sur les cartes (P7 : confinement à Monitoring Live au Jalon 4 — l'état transitoire du Jalon 1 est maintenu jusqu'à ce jalon) ; ne change pas le contrat d'états (US-J10-E01).

## 2. Agent responsable

- **Owner principal** : `@06-frontend`.
- **Contributeurs** : `@07-designer-ux`, `@18-canvas-supervision-ui`, `@09-architecte-applicatif` (arbitrages), `@08-testeur-e2e`.
- **Fichiers** : `components/BosWorkflowManagementPage.tsx`, `components/WorkflowCard.tsx`, `components/workflow/WorkflowPilotageControls.tsx`, i18n, tests, E2E.

## 3. Analyse d'impact

- **Cartes** : badge d'automatisation affiche `vN` (vue principale) au lieu du hash 8 car. ; hash conservé en détail technique ; lien Monitoring Live (cible effective au Jalon 4).
- **Carte `Désactivé`** : actions `Activer l'atelier` et `Publier` explicites (§3).
- **Mode invité** : ligne d'explication à la place des boutons masqués ; **aucun changement de permissions** (P6b).
- **Sélection ≠ activation** invariant EZIM maintenu (`Workflow.isActive` = sélection).

## 4. Dépendances

- **US-J10-E01/E02** (états + transitions) ; **Jalon 4 (US-J10-E07)** pour la cible effective du lien Monitoring Live.
- Non-régression : G2-04 (pilotage cartes), G1-02 (activation/désactivation).
- **Condition de passage** : `WF-05` vert + tests composant ; lien Monitoring Live validé au Jalon 4 (`WF-11`).

## 5. Contrats et spécification fonctionnelle

- **Carte `Désactivé`** : `Activer l'atelier` → workflow courant en `workshop` + ouverture du canevas interactif (`WF-05`) ; `Publier` → transition `publishing` serveur sans ouverture de l'éditeur.
- **`vN`** : version publiée active affichée en vue principale ; hash 8 car. en détail technique ; lien direct `BOS → Monitoring Live` du workflow.
- **Mode invité** : ligne exacte « Connectez-vous pour publier ou piloter ce workflow ».
- **Interdit** : dupliquer l'`Arrêt d'urgence` sur les cartes au-delà de l'état transitoire validé en gate Jalon 1 (point D).

## 6. Erreurs et politique de dégradation

- Transition refusée → toast d'état courant (toaster unifié).
- Mode invité : pas de requête J10 (règle existante « zéro requête j10 en invité ») — la note explique l'absence de boutons.
- Lien Monitoring Live avant Jalon 4 : cible générique existante, assertion pleine au Jalon 4.

## 7. UX et texte utilisateur

- Libellés exacts : `Activer l'atelier`, `Publier`, « Connectez-vous pour publier ou piloter ce workflow », `vN` + lien Monitoring Live.
- Accessibilité : testids `j10-activate-atelier-<workflowId>`, `j10-publish-<workflowId>`, `workflow-version-<workflowId>` ; i18n ×6.

## 8. Plan d'implémentation

1. Cartes `Désactivé` : actions `Activer l'atelier` / `Publier` branchées sur les transitions serveur (US-J10-E01).
2. Badge `vN` + hash en détail + lien Monitoring Live.
3. Note mode invité `P6b`.
4. Tests composant + E2E `WF-05` ; insight §10.

## 9. Tests obligatoires

- **Composant** : actions sur carte `Désactivé` ; `vN` en vue principale + hash en détail ; note mode invité présente, boutons masqués.
- **E2E `WF-05`** : carte `disabled` → pastille grise (`S`, US-J10-E05) → `Activer l'atelier` → workflow courant en `workshop`, diode verte `Atelier`.
- **Non-régression** : G2-04, G1-02 ; `WF-07` (Désactiver) avec US-J10-E02.

## 10. Livrables attendus

- Cartes mises à jour (`vN`, actions, note invité) ; i18n ×6 ; tests composant ; E2E `WF-05` ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-05` vert ; `Activer l'atelier`/`Publier` fonctionnels depuis carte `Désactivé`.
- [ ] `vN` en vue principale + lien Monitoring Live ; note mode invité exacte ; **0 duplication de l'Arrêt d'urgence** au-delà de l'état transitoire acté.
- [ ] Non-régression vertes ; 0 erreur console ; CI verte au head ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sortie E2E `WF-05`, insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 2.)

## 13. Risques et rollback

- **Risque** : confusion `vN`/hash → vue principale `vN` uniquement, hash en détail (arbitrage §9 acté).
- **Risque** : lien Monitoring Live vers page inexistante avant Jalon 4 → assertion reportée (`WF-11`).
- **Rollback** : revert UI (aucune migration).
