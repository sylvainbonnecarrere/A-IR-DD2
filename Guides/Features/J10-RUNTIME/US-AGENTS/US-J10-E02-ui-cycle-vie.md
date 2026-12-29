# US-J10-E02 — UI du cycle de vie : diodes 6 états + menu de publication (audit v3 §3, §4.1) — Jalon 2

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §3 (table des 6 états), §4.1, §8 (`WF-05`, `WF-07`, `WF-08`) — **`WF-09` reportée, voir §13**.
**Jalon :** 2. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`. **Prérequis :** gate Jalon 1 validée + US-J10-E01 (contrat).

## 1. Décision et objectif

- **Objectif** : rendre visibles dans l'UI les **6 états** du cycle de vie avec libellés, diodes et surfaces d'édition (v3 §3), et remplacer le sélecteur `En direct` par le **menu de publication** dans le triplet du header (structure posée par US-J10-E09).
- **Couverture des gates** :
  - `WF-05` : état `disabled` → pastille grise, `Activer l'atelier` (US-J10-E11) → workflow courant en `workshop`, diode verte `Atelier`.
  - `WF-07` : publication partielle → diode **orange** `Publié (à vérifier) ▾` → `Voir dans Monitoring Live`, `Désactiver` ; canevas **lecture seule**, bouton `S` verrouillé ; après `Désactiver`, l'édition redevient possible.
  - `WF-08` : échec → diode **rouge** `Échec ▾` → `Réessayer`, `Voir le détail` ; `Atelier` **modifiable** (diode verte), ancienne version active.
  - ~~`WF-09`~~ : **reportée** — aucun type de node `Error Trigger` n'existe dans le codebase (`WORKFLOW_TRIGGER_KIND_VALUES = ['cron', 'webhook']`) ; US dédiée avec @17 / second audit TIM (voir §13).
- **Ce que l'US ne fait pas** : ne change pas le contrat serveur (US-J10-E01) ; ne touche pas au bouton `S`/auto-save (US-J10-E05) ni à *Gérer ses workflows* (US-J10-E11) ; P9/P11 hors périmètre.

## 2. Agent responsable

- **Owner principal** : `@18-canvas-supervision-ui`.
- **Contributeurs** : `@07-designer-ux` (diodes/charte), `@06-frontend`, `@17-tim-triggers-specialist` (état des déclencheurs, `Error Trigger`), `@08-testeur-e2e`.
- **Fichiers** : `components/workflow/CanvasModeSelector.tsx`, `components/workflow/WorkflowToolbar.tsx` (menu de publication), `components/workflow/WorkflowCanvas.tsx` (surfaces lecture seule), nodes triggers, i18n, tests, E2E.

## 3. Analyse d'impact

- **Table §3 à implémenter** : libellés `Atelier` / `Publication…` / `En ligne` / `Publié (à vérifier)` / `Échec` / `Désactivé` ; diodes verte/grise/orange/rouge ; surfaces modifiable / verrouillé temporaire / lecture seule / inactif ; infobulles `Atelier` par état (« Désactiver la publication pour activer l'atelier », etc.).
- **Menu de publication** (`En ligne ▾`, `Publié (à vérifier) ▾`, `Échec ▾`) remplace `En direct` ; actions `Désactiver`, `Réessayer`, `Voir le détail`, `Voir dans Monitoring Live`.
- **Canvas** : `nodesDraggable`/édition conditionnés par la surface d'édition de l'état ; bandeau « Supervision — release active en lecture seule » conservé.
- **Déclencheurs** : règles §3 (tous actifs en `published`, valides seulement en `published_partial`, aucun nouveau en `publish_failed`/`disabled` — **exception `Error Trigger` reportée (WF-09, §13)**.

## 4. Dépendances

- **US-J10-E01** (contrat 6 états) ; **US-J10-E09** (triplet header) ; **US-J10-E05** (bouton `S` verrouillé en lecture seule, `WF-07`).
- Non-régression : Gate 1 Parcours, Gate 2 Preuve, G1-03 (déclencheurs).
- **Condition de passage** : `WF-05`, `WF-07`, `WF-08` verts en CI (**`WF-09` reportée, §13**).

## 5. Contrats et spécification fonctionnelle

- **Triplet header** : `Atelier` | **menu de publication** | `Historique` ; le menu affiche diode + libellé d'état + actions (§3).
- **Surfaces d'édition** : `workshop`/`publish_failed` = modifiable & interactif ; `publishing` = verrouillé temporaire (spinner désactivé) ; `published`/`published_partial` = lecture seule observable ; `disabled` = inactif (géré dans *Gérer ses workflows*).
- **Infobulles `Atelier`** : `published` → « Désactiver la publication pour activer l'atelier » ; `published_partial` → « Désactiver pour modifier » ; `disabled` → « Activer l'atelier » ; `publishing` → désactivé.
- **Exception `Error Trigger`** (`WF-09`) : **reportée** — pas de type de node `Error Trigger` existant ; ne pas en créer dans ce Jalon (US dédiée @17 / second audit TIM).
- **Invariants** : sélection ≠ activation ; run = release figée ; 0 logique runtime dans `V2AgentNode`.

## 6. Erreurs et politique de dégradation

- État serveur indeterminé → affichage « inconnu — recharger », pas de diode inventée.
- Transition refusée (409) → toast d'état courant, UI réalignée sur l'état serveur.
- `published_partial` : liens vers Monitoring Live pour les déclencheurs en erreur (onglet concerné).

## 7. UX et texte utilisateur

- Diodes + libellés §3, infobulles exactes §5 ; menu de publication avec actions contextuelles.
- Accessibilité : `aria-label` sur le menu, testids `workflow-header-publish-menu`, `j10-publish-state-<state>` ; i18n ×6.

## 8. Plan d'implémentation

1. Composant menu de publication + diodes/libellés §3 branchés sur l'état serveur (US-J10-E01).
2. Surfaces d'édition du canvas par état + infobulles `Atelier`.
3. ~~Exception `Error Trigger` en `workshop`~~ → **reportée (WF-09, §13)**.
4. Tests composant + E2E `WF-05`, `WF-07`, `WF-08`, `WF-09` ; insight §10.

## 9. Tests obligatoires

- **Composant** : diodes/libellés/surfaces pour chacun des 6 états ; infobulles exactes ; menu avec actions par état.
- **E2E** : `WF-05` (disabled → Activer l'atelier → workshop diode verte), `WF-07` (published_partial lecture seule + Désactiver → édition possible), `WF-08` (Échec ▾ Réessayer, ancienne version active) — **`WF-09` reportée, §13**.
- **Non-régression** : Gate 1/Gate 2 E2E, G1-03.

## 10. Livrables attendus

- Menu de publication + diodes 6 états + surfaces canvas + infobulles ; i18n ×6 ; tests composant ; E2E `WF-05/07/08` (`WF-09` reportée, §13) ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-05`, `WF-07`, `WF-08` verts en CI (**`WF-09` reportée, §13**).
- [ ] 6 états visibles avec diodes/libellés/surfaces §3 ; `En direct` remplacé par le menu de publication.
- [ ] Non-régression vertes ; 0 erreur console ; CI verte au head ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sorties E2E `WF-05/07/08` (`WF-09` reportée), insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 2.)

## 13. Risques et rollback

- **Arbitrage H acté (2026-12-29)** : **WF-09 reportée** — aucun type `Error Trigger` n'existe (`WORKFLOW_TRIGGER_KIND_VALUES = ['cron', 'webhook']`) ; US dédiée avec @17, à traiter avec le second audit TIM/scheduler. Le Jalon 2 se valide sans WF-09.
- **Risque** : lecture seule mal appliquée → tests surface par état + E2E `WF-07`.
- **Rollback** : revert UI (contrat serveur inchangé).
