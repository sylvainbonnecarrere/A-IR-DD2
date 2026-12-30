# Cas d'usage 2 — Deux agents enchaînés avec validation humaine

**Durée estimée** : ~15 min. **Statut : À VÉRIFIER** — scénario non exécuté à date.

## Résultat attendu

Un premier agent produit une proposition, un **step de validation humaine** met le run en attente, puis un second agent exploite la décision (approuvée ou refusée).

## Étapes

1. Créer deux agents (prototypes ou instances) et **les lier** sur la carte (Agent A → Agent B).
2. Configurer entre les deux une **étape d'attente humaine** (`waiting_human` scopé par `stepId`).
3. Lancer un run depuis l'Atelier.
4. Dans la **Supervision** du run, le panneau **Approuver / Refuser** apparaît pour l'étape en attente (testids `j10-human-*`).
5. **Approuver** : le run reprend et l'agent B s'exécute. (Refaire un run et **Refuser** pour voir la branche d'arrêt.)
6. Vérifier dans l'**Historique des runs** les deux runs et leurs états.

## Ce qu'il faut savoir

- La validation humaine est **scopée au `stepId`** : la réponse ne débloque que l'étape concernée, jamais une décision globale implicite.
- Un run en attente n'est pas « bloqué » : il attend explicitement une décision humaine, visible dans Monitoring Live.
- **À VÉRIFIER** : libellés exacts des boutons Approuver/Refuser dans votre version i18n.

## Voir aussi

- [../fonctionnalites/supervision-runs.md](../fonctionnalites/supervision-runs.md)
- [../fonctionnalites/carte-liens-nodes.md](../fonctionnalites/carte-liens-nodes.md)
