# Carte du workflow : liens entre nodes

## À quoi ça sert

Dessiner le graphe d'exécution : relier les agents, les triggers et les fonctions pour définir l'ordre et les données qui circulent.

## Comment faire

1. Ouvrir la carte en mode **Atelier**.
2. Glisser un node depuis le catalogue, puis **lier** les nodes par leurs ports (sortie → entrée).
3. Sauvegarder (bouton **S** ou auto-save) : les **liens sont persistés** et rechargés à l'identique (edges V2, `clientEdgeId`).

> **À VÉRIFIER** : geste exact de liaison et types de ports à l'écran.

## Ce qu'il faut savoir

- **Sélectionner un workflow ne le déploie pas** : le bandeau « Workflow Actuel » indique seulement ce que vous éditez.
- Les liens persistés sont rechargés au refresh (hydratation complète du graphe V2).
- **Décision d'architecture en cours** (ADR « relations entre nodes », audit §4.6) : deux familles de liens sont à distinguer — **flux** (ordre et données) et **capacité** (cet agent dispose de cet outil/connecteur) — avec ports typés et branches d'erreur. Cette page sera mise à jour quand l'ADR sera actée.
- Node **trigger** : voir [declencheurs-tim.md](declencheurs-tim.md).

## Voir aussi

- [premier-workflow.md](../premier-workflow.md) — tutoriel
- [cycle-de-vie-publication.md](cycle-de-vie-publication.md) — ce que fige la publication
