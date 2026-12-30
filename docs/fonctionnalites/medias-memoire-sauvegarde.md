# Médias, mémoire, modes de sauvegarde (invité / authentifié)

## À quoi ça sert

Gérer les fichiers produits par les agents (médias), la mémoire conversationnelle, et comprendre comment vos données sont sauvegardées selon votre mode (invité ou authentifié).

## Comment faire

1. **Médias** : explorer les fichiers produits via l'explorateur médias du robot **Bos** (catalogue média projeté depuis les workspaces de run).
2. **Mémoire** : activer l'**historique conversationnel** dans la configuration d'un agent (« Activer l'historique conversationnel (mémoire à long terme) », `agentForm_history_enableLabel`) ou la **synthèse d'historique** (`agentConfig_history_enableLabel`).
3. **Sauvegarde** : en mode **authentifié**, les workflows sont persistés dans MongoDB ; en mode **invité**, les données restent locales au navigateur.

## Ce qu'il faut savoir

- **Mode invité** : secrets en `sessionStorage` uniquement (onglet, effacés au `pagehide`) ; données non secrètes en `localStorage` (gate CI `guard-no-secret-localstorage.mjs`).
- **Mode authentifié** : MongoDB = source de vérité unique (users, workflows, runs, coffre).
- Les sorties de sandbox sont publiées dans des **workspaces** scopés au workflow puis projetées dans le catalogue média (`MediaReference`).
- Persistance cloud (S3/GCS) via **profils** : les credentials restent côté serveur, les agents ne référencent qu'un identifiant de profil.
- **À VÉRIFIER** : parcours exact de l'explorateur médias à l'écran.

## Voir aussi

- [securite-utilisateur.md](securite-utilisateur.md) — invité vs authentifié côté secrets
- [fonctions-personnalisees.md](fonctions-personnalisees.md) — d'où viennent les fichiers produits
