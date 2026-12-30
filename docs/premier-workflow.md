# Premier workflow — tutoriel 10 minutes

Objectif : créer un workflow avec deux agents liés, le sauvegarder, puis comprendre comment le publier et le déclencher.

> **À VÉRIFIER** : les clics exacts de ce tutoriel doivent être rejoués dans l'application avant publication définitive (règle : toute affirmation utilisateur vérifiée). Les libellés cités sont ceux de `i18n/fr.ts` au 2026-12-30.

## 1. Ouvrir l'Atelier

1. Lancer l'application (voir [installation.md](installation.md)) et se connecter.
2. Ouvrir la **carte des workflows** — le bandeau indique « Workflow Actuel : <nom> ».
3. Vérifier que le mode **Atelier** est actif (onglet « Atelier » de la carte).

## 2. Placer deux agents et les lier

1. Ajouter un premier node agent depuis le catalogue (robot **Archi** — prototypes d'agents).
2. Ajouter un second node agent.
3. **Lier** les deux nodes par un edge (glisser d'un port de sortie vers un port d'entrée).

> **À VÉRIFIER** : geste exact de création de lien (ports typés) — à confirmer à l'écran.

## 3. Sauvegarder

1. Cliquer sur le bouton flottant **S** (sauvegarde) ou laisser l'auto-save (1–5 s) travailler.
2. Vérifier l'indicateur `saved` / `saving` / `error`.

**Résultat attendu** : le workflow est persisté (MongoDB) et se recharge à l'identique au refresh — y compris les **liens** (edges V2).

## 4. Publier (pour aller plus loin)

1. Ouvrir le menu **Publication** de la carte.
2. Cliquer **Publier** — la publication fige une **release** (snapshot immuable).
3. Suivre l'état : « Publication en cours… » puis « Publié » (ou « Partiel » / « Échec » avec la cause).

> **Rappel** : publier ne suffit pas à automatiser — il faut aussi un **trigger armé** (voir [fonctionnalites/declencheurs-tim.md](fonctionnalites/declencheurs-tim.md)).

## 5. Observer un run

1. Lancer un run depuis l'Atelier (contrôles de run) ou attendre un déclenchement.
2. Ouvrir **BOS → Monitoring Live** (`/bos/monitoring-live`) : onglet « Vue d'ensemble » puis « Par node ».
3. Ouvrir la **Supervision** du run : état par node, tokens, coût, erreurs ; possibilité de **Rejouer à l'identique**.

## Et ensuite ?

- Ajouter un déclencheur CRON ou webhook : [fonctionnalites/declencheurs-tim.md](fonctionnalites/declencheurs-tim.md)
- Comprendre les états de publication : [fonctionnalites/cycle-de-vie-publication.md](fonctionnalites/cycle-de-vie-publication.md)
- Suivre un scénario complet : [cas-usage/](cas-usage/)
