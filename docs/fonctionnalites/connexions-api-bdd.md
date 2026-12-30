# Connexions API et bases de données (Com)

> **POC en état local uniquement** — la persistance backend des connecteurs n'existe pas encore. Ne pas considérer cette fonctionnalité comme livrée en production.

## À quoi ça sert

Configurer des nœuds **API** (appels HTTP) et des **connecteurs bases de données** dans vos workflows (robot **Com**).

## Comment faire (état actuel : POC local)

1. Ouvrir les pages **Com** (nœuds API / BDD) depuis le robot Connexions.
2. Configurer une connexion HTTP ou une base (PostgreSQL, MySQL, MongoDB, Redis, ElasticSearch, Oracle…).
3. Tester la connexion depuis l'écran.

> **À VÉRIFIER** : parcours exact des modales Com à l'écran (refonte UX en cours côté autre agent).

## Ce qu'il faut savoir

- **État local (POC)** : les configurations de connexion ne sont **pas persistées côté backend** à date — vérifié dans `backend/src/models/` (aucun modèle de persistance des connecteurs API/BDD ; seul `CloudConnectionProfile` existe pour les profils cloud S3/GCS).
- **Pas de MCP** à date.
- La persistance backend des connecteurs est **bloquée tant que le chantier sécurité L1–L4 n'est pas soldé** (arbitrage propriétaire : sécurité avant nouveautés COM/MCP).
- Ne pas stocker de secrets de connexion dans des captures ou documents partagés.

## Voir aussi

- [securite-utilisateur.md](securite-utilisateur.md) — règles zero-secret
- [../README.fr.md](../../README.fr.md) — statut honnête du projet
