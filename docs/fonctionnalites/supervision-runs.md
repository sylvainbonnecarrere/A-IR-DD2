# Supervision : lire un run, tokens/coût, validation humaine, replay

## À quoi ça sert

Comprendre ce qui s'est passé dans une exécution : état par node, tokens et coût, erreurs, validations humaines en attente, et rejouer un run à l'identique.

## Comment faire

1. Ouvrir **BOS → Monitoring Live** (`/bos/monitoring-live`) ou la **Supervision** d'un run depuis l'**Historique des runs**.
2. **Onglet « Vue d'ensemble »** : indicateurs globaux, santé runtime, logs avec auteur lisible.
3. **Onglet « Par node »** : tableau filtrable (type, statut) + panneau de détail au clic — exécutions, inférences, **tokens et coût**, latence, erreurs, **aperçu JSON I/O caviardé**.
4. **Validation humaine** : quand un run attend une approbation (`waiting_human` par `stepId`), le panneau propose **Approuver / Refuser** — la soumission se fait via `human-input` scopé au stepId.
5. **Rejouer à l'identique** : même release figée + mêmes entrées, **nouveau runId** (`supervisionReplayIdentical`).

## Ce qu'il faut savoir

- Un run **historique** se lit depuis sa **release figée** (badge « release {hash} (historique) »), jamais depuis le brouillon courant — garantie de fidélité.
- L'aperçu JSON I/O est **expurgé côté backend** (zero-secret) : vous voyez les compteurs de caviardage, jamais les secrets.
- Le replay à l'identique ne ré-exécute pas les effets incertains sans fence : les runs incertains sont quarantainés puis réconciliés via `fence-and-retry` (mécanisme backend).
- **À VÉRIFIER** : parcours exact des boutons Approuver/Refuser à l'écran (testids `j10-human-*`).

## Voir aussi

- [../monitoring-live.md](../monitoring-live.md) — la page Monitoring Live
- [cycle-de-vie-publication.md](cycle-de-vie-publication.md) — releases figées
- [../cas-usage/deux-agents-validation-humaine.md](../cas-usage/deux-agents-validation-humaine.md) — scénario avec validation
