# Fonctions personnalisées (éditeur, sandbox)

## À quoi ça sert

Écrire vos propres fonctions **Python ou TypeScript** et les attacher à vos agents, exécutées dans un **sandbox Docker éphémère**.

## Comment faire

1. Ouvrir l'**éditeur de fonctions** (robot **Phil** — custom function IDE).
2. Écrire la fonction (Python ou TypeScript), la tester depuis l'éditeur.
3. **Attacher** la fonction à un agent (node) du workflow.
4. À l'exécution, le code tourne dans un **conteneur Docker éphémère** avec timeout et AbortController.

## Ce qu'il faut savoir

- **Sandbox obligatoire** : le code utilisateur ne s'exécute jamais hors conteneur éphémère (orchestrateur `ExecutionOrchestrator`, gateway Docker dédiée en production).
- **Garde-fou SSRF** (`urlValidator.ts`) : les appels réseau sortants sont filtrés.
- **Fonctions natives** : 11 fonctions natives Python existent dans `backend/python/native/` (`bash`, `write`, `edit`, `multi_edit`, `ls`, `read`, `todo_read`, `todo_write`, `agent`, `web_fetch`, `web_search`). **Tests de contrat en chantier** (audit §4.4) : toute fonction sans test doit être désactivée par défaut — ne pas considérer toutes les natives comme validées à date.
- Le runtime autonome n'exploite à date qu'**un seul outil** (`web_fetch`).
- **À VÉRIFIER** : limites exactes de taille/temps du sandbox dans votre configuration.

## Voir aussi

- [securite-utilisateur.md](securite-utilisateur.md) — ce que le sandbox garantit
- [llm-providers-cles-coffre.md](llm-providers-cles-coffre.md) — modèles utilisables par les fonctions
