# Insight-47 — US-J10-E12 : panneau Historique dans le flux (P10)

**Contexte :** Jalon 3, commit `2bb03f9b` (branche `vibe/jalon3-e06-e12-snapshots`). Arbitrage P10 acté (audit v3 §9).

## Règles notées (réutilisables)

### Position `absolute` vs flux — règle P10

1. **Ne jamais positionner un panneau de supervision en `absolute right-4 top-12`** : cela recouvre le bouton flottant `S`, la minimap React Flow et les toasts ancrés sous le header. Le panneau Historique doit être **dans le flux**, en **colonne latérale flex** à droite du canevas — il réduit la largeur utile de React Flow à l'ouverture au lieu de recouvrir le canvas.
2. **Montage en colonne latérale** : le parent (`RobotPageRouter`) passe le conteneur canvas en `flex flex-row` avec le canevas (`flex-1 min-w-0`) + la colonne latérale (`flex-shrink-0`). Le panneau (`J10AtelierRunControls variant="historyPanel"`) ne porte **plus** de `absolute` — sa largeur (`w-96`) et son `flex-shrink-0` suffisent.
3. **Ne pas monter le panneau dans le toolbar** : le toolbar est au-dessus du canvas, un panneau y monté avec `absolute` flotte par-dessus le canvas. La colonne latérale doit être au niveau du conteneur canvas, pas du toolbar.

### Cohérence post-E06

4. **Snapshot en haut du dropdown Historique (C5) + snapshots unifiés dans le panneau (E06)** : le bouton Snapshot du dropdown (`j10-snapshot-button`, crée une release `manual` via `createRelease`) et le bouton « Marquer une version » inline du panneau (`j10-mark-version`) font tous deux des snapshots `manual` — cohérents, pas de doublon de concept. Le dropdown reste le point d'entrée rapide, le panneau la vue complète.

## Fichiers (US)

- `components/workflow/J10AtelierRunControls.tsx` — suppression du `absolute right-4 top-12`, panneau en bloc `w-96 flex-shrink-0`, intégration de `J10SnapshotsPanel` en haut.
- `components/workflow/WorkflowToolbar.tsx` — retrait du montage `<J10AtelierRunControls variant="historyPanel" />`.
- `components/RobotPageRouter.tsx` — conteneur canvas en `flex flex-row`, colonne latérale `J10AtelierRunControls variant="historyPanel"` à droite du canevas.
