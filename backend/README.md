# Backend A-IR-DD2

API Node.js + Express de la plateforme d'orchestration multi-agents (voir le
[README racine](../README.md)).

## Stack

- **Node.js 24.22.1** épinglé (`.nvmrc`, `.node-version`, `engines.node` racine et backend)
- **Express 4** + TypeScript, **MongoDB** (Mongoose — seule source de vérité persistante, pas de Redis)
- **Zod v4** (validation), **Passport JWT** (auth), **socket.io** (événements runtime, deny-by-default)
- **Passerelle Docker sandbox** : exécution des fonctions utilisateur en conteneur éphémère ; en
  production via le socket Unix `airdd2-docker-gateway` (`DOCKER_GATEWAY_REQUIRED=true`), le
  backend n'est jamais dans le groupe docker

## Couches (`src/`)

- `domain/` — contrats purs et state machines (dont `domain/llm/` : contrats du proxy LLM)
- `application/` — use cases ; `repositories/` — persistance MongoDB
- `services/` — logique métier (dont `services/llm/` : vault, registre, adapters, orchestrateur
  et `services/runtime/` : orchestrator, gateway, leases, fencing)
- `routes/` — routes minces ; `websocket/` — Socket.IO ; `middleware/` — auth, validation,
  ownership, gouvernance robots

## Proxy LLM BFF — zero-secret browser (J8-SEC)

Le navigateur ne reçoit, ne stocke et ne manipule **aucune** clé API fournisseur :

- **Contrats** : `src/domain/llm/` (Zod, garde-fou zero-secret `hasForbiddenSecretKey`)
- **Vault write-only** : `POST /api/llm/credentials` (chiffre AES-256-GCM, ne renvoie jamais la
  clé), `POST /api/llm/credentials/test`, `GET /api/llm/credentials/status` (`maskedHint`) ;
  `CredentialVaultService` est le **seul déchiffreur** (cache scopé `(userId, provider)` TTL 60 s,
  audit des accès sans la valeur)
- **Complétions** : `POST /api/llm/completions` en **SSE** (abort sur déconnexion client, rate-limit
  par user, métriques d'usage) ; `GET /api/llm/usage/summary` (compteurs, read model côté Bos)
- **410** : `POST /api/llm/get-api-key` et `/get-all-api-keys` → `410 CREDENTIALS_ENDPOINT_REMOVED`
- **Adapters** : un par provider cloud dans `services/llm/adapters/` (9 enregistrés :
  Anthropic, OpenAI, Gemini, Mistral, Grok, Qwen, Perplexity, Kimi, DeepSeek), lift & shift ;
  modèles locaux (LMStudio/Ollama) appelés en direct depuis le navigateur **sans clé**, URL
  loopback validée côté client

Détail et preuves : [Guides/Features/SECURITE/](../Guides/Features/SECURITE/README.md) et
[backlog J8-SEC](../Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md).

## Worker durable + verrou de workspace

Un worker Mongo-backed tourne dans le processus API : file durable de runs, lease de 60 s
(renouvelé toutes les 10 s), verrou de workspace par run, reprise après redémarrage et
réconciliation par `POST /api/workspaces/:workspaceId/runs/:runId/fence-and-retry`
(`Idempotency-Key`) uniquement.

## Commandes

```bash
npm ci                 # npm >= 11 requis (Node 24)
npm run dev            # http://localhost:3001 (hot reload)
npm run build          # compile TS -> dist/
npm start              # lance dist/src/server.js
npm test               # Jest + supertest (MongoDB loopback requis)
```

Gate runtime (depuis la racine du dépôt) : `npm run ci:node25:runtime` — vérifie la baseline
Node 24.22.1 épinglée et la slice d'exécution workspace/sandbox.

Configuration : copier `.env.example` en `.env` puis `node scripts/generate-secrets.js`.
Après chaque `git pull` touchant `package.json`/`package-lock.json`, relancer `npm ci`.

### Trois modes runtime J10 (US-EZIM-G0-01, Gate 0)

| Variable | Mode 1 démo (défaut) | Mode 2 local réel | Mode 3 production |
|---|---|---|---|
| `J10_EFFECT_HANDLERS` | absent/`stub` | `wired` | `wired` |
| `J10_WORKER_MODE` | `embedded` | `embedded` | `dedicated` (`npm run worker:j10`) |
| `J10_WORKER_ID` | — | optionnel | recommandé (métriques/leases) |
| `J10_STORAGE_ROOT` | défaut `backend/storage/j10` | chemin absolu writable | chemin absolu writable |

Commande de preuve : `npm run runtime:check -- --json` (exit 0 si la config est
cohérente avec le mode déclaré, **exit 1 sinon** — ex. `dedicated` sans `wired` →
l'activation sera refusée 422 `RUNTIME_NOT_WIRED`). Le mode démo est **fail-closed** :
jamais de run simulé présenté comme preuve de production. `npm run runtime:scan` ne
valide que les images sandbox, pas la configuration applicative. Détail :
[Guides/Features/J10-RUNTIME/README.md](../Guides/Features/J10-RUNTIME/README.md).

## Documentation

- [Architecture backend](documentation/architecture/ARCHITECTURE_BACKEND.md)
- [Guides opérationnels](documentation/guides/)
- [Docker / MongoDB local](docker/README.md)
- [Sécurité (J8-SEC)](../Guides/Features/SECURITE/README.md)
