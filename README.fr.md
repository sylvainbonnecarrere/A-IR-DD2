# A-IR-DD2 — AI Robot Design & Development System

[![CI](https://github.com/sylvainbonnecarrere/A-IR-DD2/actions/workflows/ci.yml/badge.svg)](https://github.com/sylvainbonnecarrere/A-IR-DD2/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-24.22.1-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Licence : MIT](https://img.shields.io/badge/Licence-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**Une plateforme visuelle d'orchestration multi-agents : concevez, connectez et exécutez des agents IA spécialisés sur un canvas de workflow interactif.**

> **Statut : développement actif.** Voici ce qui fonctionne aujourd'hui et ce qui est encore prévu — honnêtement, ci-dessous.

A-IR-DD2 permet de construire des workflows IA via un **éditeur visuel à nœuds** : des agents créés à partir de prototypes réutilisables, connectés à des LLM cloud ou locaux, avec des fonctions Python/TypeScript personnalisées exécutées dans un runtime sandboxé Docker. Cinq « Robots » spécialisés (Archi, Bos, Com, Phil, Tim) gèrent chacun un domaine : agents, supervision, connexions, fonctions, événements.

<!-- GIF de démonstration prévu (phase P4, après validation du livrable). Rafraîchissement des captures en cours. -->

## Démarrage rapide

L'installation en une commande est un **objectif planifié** (suivi dans le backlog docs). Le parcours actuel le plus court :

```bash
# 1. Cloner et installer (Node.js 24.22.1 exact — pinné via .nvmrc / engines)
git clone https://github.com/sylvainbonnecarrere/A-IR-DD2.git && cd A-IR-DD2
npm ci && npm --prefix backend ci

# 2. Configurer les secrets et démarrer MongoDB (Docker requis)
cp backend/.env.example backend/.env
cd backend && node scripts/generate-secrets.js && cd ..
cd backend/docker && docker compose --env-file ../.env up -d && cd ../..

# 3. Démarrer backend et frontend (deux terminaux)
npm --prefix backend run dev     # backend  → http://localhost:3001
npm run dev                      # frontend → http://127.0.0.1:4000
```

Prérequis : **Node.js 24.22.1** (exact), **Docker** avec Compose, **Python 3.11+** (fonctions natives : `pip install -r backend/python/requirements.txt`). Vérifier la santé du backend sur `http://localhost:3001/api/health/ready`. Guide pas à pas complet avec sections Windows/macOS/Linux : [`docs/installation.md`](docs/installation.md).

## Ce qui fonctionne / Ce qui est prévu

**Fonctionne aujourd'hui**
- Canvas visuel de workflow : dessiner, lier, sauvegarder, recharger agents et liens
- Prototypes et instances d'agents, chat avec les LLM cloud via un proxy serveur
- Fonctions Python/TypeScript personnalisées exécutées dans un sandbox Docker éphémère
- Cycle de vie des workflows : publication, déclencheurs (CRON, webhooks), exécution et observation — avec releases figées et replay à l'identique
- Navigateur zero-secret : les clés API n'atteignent jamais le navigateur (voir ci-dessous)
- 6 langues d'interface (de, en, es, fr, pt, ua)

**Prévu / pas encore livré**
- Connecteurs (Com : nœuds API, connecteurs bases de données) : **POC en état local uniquement** — pas encore de persistance backend
- Runtime autonome : actuellement **un seul outil** (`web_fetch`)
- **Pas encore de support MCP**
- Installation en une commande (profil démo `docker compose up`)
- Site de documentation utilisateur (`docs/`) et captures rafraîchies — en cours

## Choix d'ingénierie (chacun vérifiable dans le code)

- **Navigateur zero-secret** : clés chiffrées AES-256-GCM au repos dans un coffre en écriture seule (`CredentialVaultService` est le seul déchiffreur) ; tous les appels LLM cloud passent par le proxy backend `POST /api/llm/completions` (SSE) ; les anciens endpoints `get-api-key*` répondent `410`.
- **Runs durables sur MongoDB** : MongoDB est l'unique source de vérité — file de runs durable avec baux et fencing, aucun état métier en mémoire.
- **Releases figées** : un workflow publié est un snapshot immuable ; les runs historiques lisent leur release figée et peuvent être rejoués à l'identique.
- **Exécution sandboxée** : le code utilisateur ne s'exécute que dans des conteneurs Docker éphémères, avec timeouts, AbortController et garde-fou SSRF (`urlValidator.ts`) ; `web_fetch` fonctionne par liste blanche avec protection anti-rebinding DNS.
- **Modèles locaux sans clé** : LMStudio/Ollama sont appelés directement depuis le navigateur sur des URL loopback validées uniquement — aucune clé en jeu.
- **CI avec gates E2E pilotés par l'UI** : des scénarios Playwright pilotent la vraie interface de bout en bout (enrichis à chaque jalon).

## Architecture

```text
┌──────────────┐        ┌───────────────┐        ┌──────────────┐
│   Frontend   │ ◄────► │    Backend    │ ◄────► │   MongoDB    │
│ React 19 +TS │  HTTP  │ Node 24+Express│  (source│  (utilisateurs,│
│ React Flow   │  +WS   │               │   de     │  workflows,   │
└──────────────┘        │  proxy LLM    │   vérité) │  runs, coffre)│
       │                └──────┬────────┘        └──────────────┘
       │ loopback, sans clé            │
┌──────▼───────┐                ┌──────▼────────┐
│ Modèles      │                │ LLM cloud     │
│ locaux       │                │ 11 providers  │
│ LMStudio/    │                │ + OpenAI-     │
│ Ollama       │                │ compatible    │
└──────────────┘                └───────────────┘
                       ┌──────────────┐
                       │ Sandbox      │
                       │ Docker       │
                       │ (code user)  │
                       └──────────────┘
```

## Comment ce projet est construit

Ce projet est développé avec une **équipe d'agents IA sous gouvernance humaine** : des agents spécialisés (architecture, sécurité, backend, frontend, QA, documentation) travaillent sur des jalons à gates, avec revue de code, gates CI et décisions écrites (ADR). Le rôle du propriétaire : cadrage, arbitrages, recette et qualité — une compétence à part entière. La documentation technique et les décisions sont dans [`Guides/`](Guides/README.md).

## Documentation et liens

- [FEATURES.md](FEATURES.md) — vue d'ensemble des fonctionnalités
- [Guides/README.md](Guides/README.md) — index de la documentation technique (architecture, sécurité, runtime)
- [DOCUMENTATION_MAP.md](DOCUMENTATION_MAP.md) — carte de la documentation
- [CONTRIBUTING.md](CONTRIBUTING.md) — installer, tester, ouvrir une PR
- [LICENSE](LICENSE) — MIT
- **[docs/index.md](docs/index.md)** — documentation utilisateur : installation, tutoriels, fonctionnalités, glossaire, dépannage

La documentation utilisateur est dans [`docs/`](docs/index.md) : [guide d'installation](docs/installation.md), [tutoriel premier workflow](docs/premier-workflow.md), [fonctionnalités](docs/fonctionnalites/README.md), [glossaire](docs/glossaire.md), [dépannage](docs/depannage.md). Les captures sont en cours de rafraîchissement (phase P4).

## Licence

MIT — voir [LICENSE](LICENSE).

---

Projet solo de **Sylvain Bonnecarrère** — développeur senior fullstack & SecOps, spécialisé en IA générative.
