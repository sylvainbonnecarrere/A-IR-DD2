# Cas d'usage

Trois scénarios complets, reproductibles en moins de 15 minutes chacun. **Règle** : un scénario n'est publié comme « vérifié » qu'après exécution réelle ; sinon il est marqué **À VÉRIFIER**.

| # | Scénario | Durée | Statut |
|---|---|---|---|
| 1 | [Un agent qui résume une page web chaque matin](resume-page-web-cron.md) (CRON + `web_fetch`) | ~10 min | **À VÉRIFIER** — non exécuté à date |
| 2 | [Deux agents enchaînés avec validation humaine](deux-agents-validation-humaine.md) | ~15 min | **À VÉRIFIER** — non exécuté à date |
| 3 | [Un webhook entrant qui déclenche un workflow](webhook-entrant.md) | ~10 min | **À VÉRIFIER** — preuves E2E partielles existantes (test webhook 202) |

> Les captures d'écran de chaque scénario seront ajoutées en phase P4 (en pause à date) dans `docs/assets/`.
