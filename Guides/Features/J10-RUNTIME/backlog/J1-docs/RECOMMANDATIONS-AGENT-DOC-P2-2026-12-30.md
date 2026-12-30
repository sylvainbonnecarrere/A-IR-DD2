---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Recommandations — agent documentation J1-docs (fin de phase P2, 2026-12-30)

## Livré (cette PR)

- **README.md** réécrit (EN, ~150 lignes) selon le plan imposé de l'audit v3 : titre + phrase + statut honnête, badges vérifiables uniquement (CI `ci.yml`, Node 24.22.1, MIT — `LICENSE` existe depuis P0), quick start groupé en 3 blocs avec objectif « une commande » explicitement planifié, listes « works today / planned » franches, 6 choix d'ingénierie vérifiables, 1 schéma d'architecture, section « built with AI agents under human governance », liens vers l'existant.
- **README.fr.md** — miroir français (arbitrage propriétaire n°3 : EN d'abord + FR en miroir).
- **CONTRIBUTING.md** — installer, tester, gates obligatoires, workflow git, règles zero-secret.
- **Décompte providers résolu** (§0.2 du prompt de suite) : définition retenue = *providerId avec adaptateur dédié* → **11 providers cloud** (`backend/src/services/llm/adapters/` : anthropic, bedrock, deepseek, gemini, glm, grok, kimi, mistral, openai, perplexity, qwen) + 1 adaptateur générique OpenAI-compatible + modèles locaux loopback. **Revue @13 demandée** en commentaire de PR (definition à confirmer).

## Vérifications faites

- Aucun script ne lit le contenu du README racine (`audit-workflow-architecture.ts` ne fait que classifier le chemin `README.md` comme documentation ; `collect-ci-report.mjs` cite `Guides/Features/REFONTE/README.md`, pas la racine).
- Tous les liens du nouveau README pointent vers des fichiers existants (FEATURES.md, Guides/README.md, DOCUMENTATION_MAP.md, CONTRIBUTING.md, LICENSE) ; badge CI = workflow `ci.yml` existant.
- Faits recalculés : 6 langues i18n, 11 adaptateurs providers, Node 24.22.1 pinné, scripts npm cités existants (`ci:node25:runtime`, `audit:workflow-architecture:strict`, `audit:all`, `test`, `dev`).

## Reste à faire / risques

1. **P3 (prochaine phase)** : créer `docs/` — installation 3 parcours (parcours B à exécuter sur installation propre, durée notée), 10 pages fonctionnalites, glossaire (vocabulaire i18n), 3 cas d'usage, `docs/monitoring-live.md` (note impact Jalon 4). Les liens « in preparation » du README devront être activés.
2. **P4 en pause** (arbitrage propriétaire n°4) : captures après validation du livrable, avant J11. Le README contient un commentaire HTML emplacement GIF — à remplacer par le visuel réel en P4.
3. **P5** : rangement `Guides/` en 2 étapes validées (arbitrage n°1) + archivage des 22 historiques (arbitrage n°2) + références mortes `Guides/WIP/*` + 7 chemins protégés + contrôle des liens CI. **Factuel repéré** : `Guides/README.md` annonce « 5 langues » (réel : 6) — à corriger en P5.
4. **P6** : gouvernance `AGENTS.md` additive ; règle P6 n°2 validée à application immédiate (arbitrage n°5).
5. **Ancien README détaillé** (installation, tableau sécurité, robots) : remplacé ; le contenu utile sera repris dans `docs/installation.md` en P3 — ne pas le perdre (historique git conservé).

## Validations en attente

- Merge de cette PR (CI verte requise).
- Revue **@13-providers-llm** sur la définition « provider = adaptateur dédié » (11 + générique OpenAI-compatible).
- Arbitrage n°4 (captures P4) : toujours en attente côté propriétaire.
