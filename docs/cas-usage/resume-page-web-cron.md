# Cas d'usage 1 — Un agent qui résume une page web chaque matin (CRON + `web_fetch`)

**Durée estimée** : ~10 min. **Statut : À VÉRIFIER** — scénario non exécuté à date (règle : exécuter avant de retirer ce marqueur).

## Résultat attendu

Chaque matin à l'heure choisie, un run s'exécute tout seul : l'agent récupère la page web via `web_fetch` et produit un résumé visible dans la **Supervision** du run.

## Étapes

1. Créer un agent avec un modèle cloud (clé dans le coffre — voir [../fonctionnalites/llm-providers-cles-coffre.md](../fonctionnalites/llm-providers-cles-coffre.md)).
2. Dans le prompt de l'agent, demander le résumé d'une URL fixe (ou passer l'URL en entrée du node).
3. Ajouter un node **trigger CRON** (robot Tim) : planification quotidienne (ex. `0 8 * * *`, fuseau `Europe/Paris`).
4. **Armer** le trigger (node vert).
5. **Publier** le workflow (menu Publication → Publier) — vérifier l'état « Publié ».
6. Attendre l'heure planifiée (ou lancer un run manuel pour valider la chaîne).
7. Ouvrir **BOS → Monitoring Live** → onglet « Par node » : vérifier le run, les tokens/coût, et le résumé produit.

## Ce qu'il faut savoir

- Le runtime autonome ne supporte à date que l'outil **`web_fetch`** (liste blanche + anti-rebinding DNS) : l'URL doit être allowed, sinon 422.
- **Publié + trigger armé** : les deux sont nécessaires, sinon rien ne se lance (codes `deployment_not_active` / `trigger_disarmed`).
- En mode **Démonstration** (`stub`), le run échoue au lieu de simuler — utiliser le mode **Local réel** pour ce scénario.

## Voir aussi

- [../fonctionnalites/declencheurs-tim.md](../fonctionnalites/declencheurs-tim.md)
- [../fonctionnalites/supervision-runs.md](../fonctionnalites/supervision-runs.md)
