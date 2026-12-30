# Cycle de vie : Atelier, Publication, Historique

## À quoi ça sert

Comprendre les **6 états** d'un workflow et ce que font Publier / Désactiver / Snapshot, pour savoir dans quel état est votre workflow et ce qui peut se déclencher.

## Les 6 états (machine à états serveur, `WorkflowLifecycleState`)

| État | Libellé écran | Signification |
|---|---|---|
| `workshop` | **Atelier** | Mode interactif : on dessine et teste. |
| `publishing` | **Publication en cours…** | Publication en cours. |
| `published` | **Publié** | Release figée active. |
| `published_partial` | **Partiel** | Publication partielle (certains nodes non publiables). |
| `publish_failed` | **Échec** | La publication a échoué (cause affichée). |
| `disabled` | **Inactif** | Désactivé : plus rien ne se déclenche. |

## Comment faire

1. **Publier** : menu **Publication** de la carte → fige une **release** (snapshot immuable du graphe + versions des prototypes).
2. **Snapshot** : bouton « Snapshot » — crée une version manuelle figée (« Snapshot créé : v{n} »), listée dans **Snapshots (versions)**.
3. **Historique** : panneau « Ouvrir le panneau Historique » — **Historique des runs** + snapshots ; un run historique lit sa **release figée** (badge « release {hash} (historique) »).
4. **Désactiver** : repasse le workflow en `disabled`.

## Ce qu'il faut savoir

- **Publié ≠ automatisé** : il faut aussi un trigger **armé** (voir [declencheurs-tim.md](declencheurs-tim.md)).
- La publication peut être **bloquée** si la sauvegarde a échoué (« Publication bloquée : la sauvegarde a échoué », `j10_publish_blocked_save_error`).
- Un graphe invalide (issues de snapshot bloquantes, US-J10-26) empêche la publication — l'UI affiche les issues (`J10GraphIssuesError.tsx`).
- **À VÉRIFIER** : libellés exacts des 6 états dans votre version d'i18n — relever à l'écran et aligner ce tableau.

## Voir aussi

- [declencheurs-tim.md](declencheurs-tim.md) — triggers armés/désarmés
- [supervision-runs.md](supervision-runs.md) — runs historiques et replay
- [../glossaire.md](../glossaire.md) — vocabulaire
