# US-J10-E05 — Bouton flottant `S`, auto-save 1–5 s et `flushBeforePublish` (audit v3 §4.2, §4.3) — Jalon 2

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §4.2 (table complète), §4.3, §7 (`SaveMode`, `AutoSaveIndicator`), §8 (`WF-02` à `WF-06`).
**Jalon :** 2. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`. **Prérequis :** gate Jalon 1 validée + US-J10-E04 (toaster unifié).

## 1. Décision et objectif

- **Problème réel prouvé** (v3 §1.4) : le bouton flottant circulaire rouge `S` (bas droite, au-dessus zoom/minimap) gère l'enregistrement manuel alors que l'**auto-save (1–5 s) n'est pas branché**.
- **Objectif mesurable** (table §4.2) :
  - **Manuel + état modifiable** (`workshop`, `publish_failed`) : bouton `S` **cliquable** ; **rouge si `isDirty === true`** (« Modifications non enregistrées — cliquer pour sauvegarder ») ; au clic : toast **vert** « Workflow enregistré » ou **rouge** en échec (`WF-02`).
  - **Auto (1–5 s) + état modifiable** : `S` remplacé par **loader/pastille discrète non cliquable** ; toast **orange** « Enregistrement automatique… » pendant debounce/requête → **vert** « Modifications enregistrées automatiquement » une fois sauvegardé (dédup `workflow-save`) ; **rouge** en erreur avec `isDirty` maintenu et relance proposée (`WF-03`, `WF-04`).
  - **`disabled` ou lecture seule** (`published`, `published_partial`, `publishing`) : `S` masqué / **pastille neutre verrouillée gris** « Modification désactivée dans cet état » ; **aucun toast de sauvegarde** (`WF-05`, `WF-07`).
  - **`flushBeforePublish`** (§4.3) : tout clic sur `Publier`/`Réessayer` **annule le debounce**, exécute immédiatement la sauvegarde si `isDirty`, **bloque la publication avec toast rouge** en cas d'échec, puis bascule l'état serveur à `publishing` (`WF-06`).
- **Ce que l'US ne fait pas** : ne change pas le contrat d'états (US-J10-E01) ni l'UI du cycle de vie (US-J10-E02) ; zero-secret : toasts de sauvegarde expurgés.

## 2. Agent responsable

- **Owner principal** : `@06-frontend`.
- **Contributeurs** : `@18-canvas-supervision-ui` (emplacement bas droite, minimap/zoom), `@07-designer-ux` (toasts), `@15-architecte-bdd-j10` (sauvegarde serveur), `@08-testeur-e2e` (`WF-02`…`WF-06`).
- **Fichiers** : bouton flottant `S` (composant existant), store sauvegarde/`useDesignStore` (dirty tracking), toaster (US-J10-E04), `J10PublishReleaseControls`/`J10DeploymentControls` (Publier/Réessayer), tests, E2E.

## 3. Analyse d'impact

- **Contrats §7** : `SaveMode = 'manual' | 'auto'` ; `AutoSaveIndicator = 'saved' | 'saving' | 'error' | 'locked'`.
- **Auto-save** : debounce 1–5 s sur le store de design ; chaque transition d'état de sauvegarde émet le toast correspondant **sous le header** avec **dédup clé fixe `workflow-save`**.
- **Interaction header/minimap/toasts** : le panneau `Historique` passe **dans le flux au Jalon 3** (US-J10-E06, P10) pour ne jamais recouvrir `S`, la minimap ni les toasts — à ce stade, vérifier l'absence de chevauchement.
- **Invariants** : run autonome = release figée ; la sauvegarde ne modifie jamais la release active.

## 4. Dépendances

- **US-J10-E04** (toaster + dédup) ; **US-J10-E01/E02** (états modifiables vs lecture seule).
- Non-régression : Gate 1 Parcours, Gate 2 Preuve, semi-E2E anti-leak.
- **Condition de passage** : `WF-02`, `WF-03`, `WF-04`, `WF-05`, `WF-06` verts en CI.

## 5. Contrats et spécification fonctionnelle

- **Rendu à l'emplacement de `S`** : bouton cliquable (manuel modifiable) / loader discret non cliquable (auto modifiable) / pastille grise verrouillée (disabled ou lecture seule) — table §4.2.
- **Couleurs & toasts** : rouge si `isDirty` (manuel) ; orange→vert (auto) ; rouge + `isDirty` maintenu en erreur ; gris sans toast en verrouillé.
- **`flushBeforePublish`** : annulation du debounce → sauvegarde immédiate si `isDirty` → blocage publication + toast rouge si échec → transition `publishing` serveur.
- **Dédup** : un seul toast de sauvegarde à la fois (`workflow-save`).

## 6. Erreurs et politique de dégradation

| Cas | Indicateur | Toast |
|---|---|---|
| Sauvegarde auto en échec (HTTP 500) | `error` rouge, `isDirty` maintenu | rouge + relance au clic (`WF-04`) |
| Sauvegarde manuelle en échec | `S` rouge | rouge |
| `flushBeforePublish` en échec | inchangé | **rouge bloquant la publication** |
| État verrouillé | `locked` gris | aucun toast |

## 7. UX et texte utilisateur

- Libellés exacts §4.2 : « Modifications non enregistrées — cliquer pour sauvegarder », « Workflow enregistré », « Enregistrement automatique… », « Modifications enregistrées automatiquement », « Modification désactivée dans cet état ».
- Accessibilité : testids `workflow-save-button`, `workflow-save-indicator`, `data-state="error"` (`WF-04`) ; `aria-live` via toaster ; i18n ×6.

## 8. Plan d'implémentation

1. Brancher le debounce auto-save 1–5 s sur le store de design (`SaveMode`).
2. Rendre les 3 rendus à l'emplacement de `S` (§5) + indicateurs `AutoSaveIndicator`.
3. Coupler les transitions de sauvegarde au toaster unifié (dédup `workflow-save`).
4. Implémenter `flushBeforePublish` sur `Publier`/`Réessayer`.
5. Tests composant + E2E `WF-02`…`WF-06` ; insight §10.

## 9. Tests obligatoires

- **Composant** : 3 rendus §5 ; rouge si `isDirty` ; dédup `workflow-save` ; `locked` sans toast.
- **E2E** : `WF-02` (manuel : `S` rouge → vert + toast vert sous header), `WF-03` (auto : loader orange + toast orange → vert dédupliqué), `WF-04` (HTTP 500 : `data-state="error"`, `isDirty` vrai, relance → vert), `WF-05` (`disabled` : pastille grise, `Activer l'atelier` → workshop), `WF-06` (flush avant publication + reload → `Publication…`).
- **Non-régression** : Gate 1/Gate 2, anti-leak.

## 10. Livrables attendus

- Bouton `S`/loader/pastille + auto-save 1–5 s + `flushBeforePublish` ; toasts couplés (dédup) ; i18n ×6 ; tests composant ; E2E `WF-02`…`WF-06` ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-02` à `WF-06` verts en CI (manuel, auto orange→vert, erreur `isDirty`, disabled, flush+reload).
- [ ] Table §4.2 intégralement respectée ; dédup `workflow-save` prouvée ; 0 toast en état verrouillé.
- [ ] Non-régression vertes ; 0 erreur console ; CI verte au head ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sorties E2E `WF-02`…`WF-06`, insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 2.)

## 13. Risques et rollback

- **Risque (G, arbitrage gate)** : `SaveMode` manual/auto — emplacement de la configuration (store local vs préférence utilisateur) à confirmer ; recommandation : store UI local par défaut.
- **Risque** : chevauchement `S`/minimap/toasts → vérification visuelle + ajustement Jalon 3 (Historique dans le flux).
- **Rollback** : revert (aucune migration).
