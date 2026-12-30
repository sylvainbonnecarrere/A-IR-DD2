# Multi-workflows : gérer plusieurs workflows

## À quoi ça sert

Travailler sur plusieurs workflows dans le même compte : les créer, les nommer, basculer de l'un à l'autre, et savoir lequel est le **Workflow Actuel** (celui que vous éditez).

## Comment faire

1. Ouvrir la page **Gérer vos workflows** (robot Bos) — onglet **Mes workflows**.
2. **Créer un nouveau workflow** avec le bouton dédié ; chaque workflow a sa carte (nom, dates de création/modification, nombre d'agents et de nodes).
3. **Basculer** : cliquer sur la carte d'un workflow pour le rendre **Workflow Actuel** — le bandeau « Workflow Actuel : <nom> » suit partout dans l'application.
4. **Workflow par défaut** : une carte peut être marquée « Workflow par défaut » (étoile) — celle ouverte au démarrage.
5. Onglet **Supervision** de la même page : usage LLM sur 30 jours (tokens in/out, appels, coût estimé — lecture seule, coût estimé côté client).

> **À VÉRIFIER** : libellés exacts des boutons de la page (relevé sur captures propriétaire `capture-7`/`capture-8` au 2026-12-30 ; rejouer à l'écran pour confirmer).

## Ce qu'il faut savoir

- **Sélectionner un workflow ne le déploie pas** : changer de Workflow Actuel ne publie rien et n'active rien. La publication est une action explicite par workflow (voir [cycle-de-vie-publication.md](cycle-de-vie-publication.md)).
- Chaque workflow a **son propre cycle de vie** (Atelier / Publié / …) et **ses propres triggers** : publier l'un ne publie pas les autres.
- Les runs et l'historique sont **scopés par workflow** : l'Historique des runs et Monitoring Live concernent le Workflow Actuel.
- Suppression d'un workflow : action destructive sur la carte — vérifier les runs associés avant (comportement exact **À VÉRIFIER** à l'écran).
- Historiquement, cette fonctionnalité a été documentée dans `Guides/90-archive/Features/MULTIPLE_WORKFLOWS/` (docs d'époque 03/2026) — la présente page est la référence vivante (gap comblé en P5-b lot 2, 2026-12-30).

## Voir aussi

- [../premier-workflow.md](../premier-workflow.md) — créer son premier workflow
- [cycle-de-vie-publication.md](cycle-de-vie-publication.md) — états et publication
- [../glossaire.md](../glossaire.md) — « Workflow Actuel », règle sélection ≠ déploiement
- [supervision-runs.md](supervision-runs.md) — onglet Supervision
