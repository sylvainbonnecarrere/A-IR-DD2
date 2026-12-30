# Prototypes et instances d'agents

## À quoi ça sert

Réutiliser la définition d'un agent (prototype) pour créer des instances dans vos workflows, sans tout reconfigurer à chaque fois.

## Comment faire

1. Créer un **prototype** d'agent (robot **Archi**) : rôle, modèle LLM, mémoire, fonctions.
2. Dans le canvas, **instancier** le prototype dans un workflow : le node agent référence le prototype.
3. Modifier un prototype met à jour les instances qui s'y réfèrent (sauf version figée dans une release publiée).

> **À VÉRIFIER** : geste exact d'instanciation à l'écran (glisser depuis le catalogue ou menu contextuel) — rejouer avant publication définitive.

## Ce qu'il faut savoir

- Une **release publiée** fige la version du prototype utilisée : les runs historiques lisent toujours leur version figée, même si le prototype a changé depuis.
- Instance **orpheline** (prototype supprimé) : l'UI signale le node orphelin (`J10OrphanedAgentNode.tsx`) et propose un **reattach** vers un prototype existant — réparation par mise à jour de l'instance existante, jamais suppression/recréation.
- Chaque prototype appartient à un robot (`creator_id`) avec gouvernance dédiée.

## Voir aussi

- [carte-liens-nodes.md](carte-liens-nodes.md) — lier les agents
- [cycle-de-vie-publication.md](cycle-de-vie-publication.md) — releases figées
