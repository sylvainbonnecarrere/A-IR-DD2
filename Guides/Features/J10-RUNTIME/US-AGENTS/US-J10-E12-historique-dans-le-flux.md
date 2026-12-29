# US-J10-E12 — Panneau `Historique` rendu dans le flux (audit v3 §5.3, P10 validé) — Jalon 3

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §5.3 (**P10 validé**), §8 (`WF-10`), règle A2 (`J10AuditPanel.tsx:20-27`).
**Jalon :** 3. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`. **Prérequis :** gate Jalon 2 validée.

## 1. Décision et objectif

- **Problème réel prouvé** (v3 §5.3, arbitrage §9 **P10 acceptée**) : le panneau `Historique` est rendu en **overlay absolu** (`absolute right-4 top-12`, `components/workflow/J10AtelierRunControls.tsx:467`), en contradiction avec la règle A2 « dans le flux » et en risque de recouvrir le bouton flottant `S`, la minimap React Flow et les toasts ancrés sous le header.
- **Objectif mesurable** (`WF-10`, assertion layout) : le panneau `Historique` est rendu **dans le flux** — **colonne latérale flex à droite du canevas qui réduit la largeur utile de React Flow à l'ouverture** — en **supprimant le positionnement `absolute right-4 top-12`** de `J10AtelierRunControls.tsx:467`. Asserté : le panneau n'est **pas** en `position: absolute` (`WF-10`).
- **Ce que l'US ne fait pas** : ne change pas les snapshots (US-J10-E06) ; ne touche pas au cycle de vie ni à la sauvegarde ; zero-secret inchangé.

## 2. Agent responsable

- **Owner principal** : `@18-canvas-supervision-ui`.
- **Contributeurs** : `@07-designer-ux` (layout), `@06-frontend`, `@08-testeur-e2e` (`WF-10`).
- **Fichiers** : `components/workflow/J10AtelierRunControls.tsx` (panneau historique), `components/WorkflowCanvas.tsx` (layout flex), styles, tests, E2E.

## 3. Analyse d'impact

- **Layout** : passage d'overlay `absolute` à **colonne latérale flex** à droite du canevas ; React Flow **réduit sa largeur utile à l'ouverture** du panneau (redimensionnement géré par React Flow).
- **Règle A2** : cohérent avec `J10AuditPanel.tsx:20-27` (« dans le flux, jamais d'overlay absolu ») ; les commentaires internes signalant des interceptions de pointer-events liées aux overlays absolus sont résolus par ce changement.
- **Non-recouvrement** : le panneau ne recouvre plus le bouton `S` (bas droite), la minimap ni les toasts sous le header (ancrage US-J10-E04).

## 4. Dépendances

- **US-J10-E06** (contenu des snapshots dans le panneau) ; **US-J10-E05** (bouton `S` bas droite — non-recouvrement).
- Non-régression : Gate 1 Parcours, Gate 2 Preuve (panneau Historique utilisé pour les runs).
- **Condition de passage** : `WF-10` vert en CI (layout non-`absolute` asserté).

## 5. Contrats et spécification fonctionnelle

- **Suppression** du style `absolute right-4 top-12` sur le panneau historique (`J10AtelierRunControls.tsx:467`).
- **Rendu** : colonne latérale flex à droite du canevas ; ouverture du panneau **réduit la largeur utile de React Flow**.
- **Assertion `WF-10`** : le panneau n'est **pas** en `position: absolute` ; il ne recouvre ni `S`, ni la minimap, ni les toasts.
- **Invariants** : règle A2 ; 0 logique runtime dans `V2AgentNode`.

## 6. Erreurs et politique de dégradation

- Panneau fermé : layout canvas pleine largeur (comportement inchangé).
- Redimensionnement React Flow à l'ouverture/fermeture : géré nativement par le layout flex, sans overlay.

## 7. UX et texte utilisateur

- Ouverture du `Historique` : panneau latéral qui pousse le canevas au lieu de le recouvrir.
- Accessibilité : testids `j10-runs-history-panel` conservés ; focus géré à l'ouverture ; i18n inchangé.

## 8. Plan d'implémentation

1. Retrait du positionnement `absolute` du panneau historique.
2. Intégration en colonne latérale flex dans `WorkflowCanvas` + redimensionnement React Flow.
3. Vérification non-recouvrement `S`/minimap/toasts.
4. Tests composant + E2E `WF-10` (layout) ; insight §10.

## 9. Tests obligatoires

- **Composant** : panneau en flux (pas de `position: absolute`), largeur canvas réduite à l'ouverture.
- **E2E `WF-10`** (v3 §8) : assertion `position != absolute` + parcours snapshots (avec US-J10-E06).
- **Non-régression** : Gate 1/Gate 2 E2E (utilisation du panneau Historique).

## 10. Livrables attendus

- `J10AtelierRunControls.tsx` / `WorkflowCanvas.tsx` en flux ; tests composant ; E2E `WF-10` (layout) ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-10` vert : panneau **non** en `position: absolute`, layout dans le flux.
- [ ] Aucun recouvrement de `S`, minimap ou toasts ; non-régression Gate 1/Gate 2 vertes.
- [ ] 0 erreur console ; CI verte au head ; insight §10.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sortie E2E `WF-10` (layout), insight §10. (US non implémentée à ce stade — cadrage soumis à gate Jalon 3.)

## 13. Risques et rollback

- **Risque** : redimensionnement React Flow instable à l'ouverture → tests E2E + ajustement du layout flex.
- **Rollback** : revert (réintroduction de l'overlay, réversible).
