# A-IR-DD2 — AI Robot Design & Development System V2

Plateforme visuelle d'orchestration multi-agents IA : canvas React Flow, 5 robots métier
(Archi = agents, Bos = supervision, Com = connecteurs API/DB/MCP, Phil = fonctions PY/TS + RAG,
Tim = events/webhooks/cron), 9 providers LLM cloud + modèles locaux (LMStudio/Ollama).

Ce fichier est lu automatiquement par Mistral Vibe à l'ouverture d'une session sur ce dossier
(dossier à "trust"). Les agents custom vivent dans `.vibe/agents/*.toml` + `.vibe/prompts/*.md`.

## Stack

- **Frontend** : React 19 + TypeScript + Vite 8, Tailwind, Zustand, React Flow 11, socket.io-client, Monaco. Tests : Jest + Playwright (semi-e2e).
- **Backend** : Node.js **24.22.1** (pinned : `.nvmrc`, `.node-version`, `engines`) + Express 4 + TS, MongoDB 6 (Mongoose), Zod, Passport JWT, socket.io, secrets AES-256-GCM. Tests : Jest + supertest.
- **Runtime** : exécution code user en sandbox Docker éphémère (en prod via `airdd2-docker-gateway` sur socket Unix — le backend n'est jamais dans le groupe docker), fonctions natives Python (`backend/python/native/`) et TS.

## Commandes

```bash
# Dev : 2 terminaux
npm run dev                      # front sur http://127.0.0.1:4000
cd backend && npm run dev        # back sur http://localhost:3001
cd backend/docker && docker-compose --env-file ../.env up -d   # MongoDB
# Après chaque `git pull` qui touche package.json / package-lock.json (root ou backend/) :
# relancer `npm ci` dans le package concerné AVANT de démarrer (sinon "Cannot find module '<dep>'").
# Node pinné 24.22.1 requis ; sous npm < 11 : npx --yes npm@11 ci --no-audit --no-fund
# ⚠️ TOUJOURS tuer les processus node (vite dev + backend) avant/après un pull : la config
# Vite (dont le header CSP) est chargée AU DÉMARRAGE — un serveur non redémarré sert l'ancien
# header. En mode prod (`npm start` = node backend/dist/... compilé) : `npm run build` dans
# backend/ AVANT de relancer, sinon c'est l'ancien dist (ex: ancien header CSP helmet) qui
# est servi. Voir Guides/Features/J9-LLM/erreurs/2026-12-04-qa-csp-inline-stale-server.md.

# Tests
npm test                         # front (Jest)
cd backend && npm test           # back (Jest + supertest)
# Suites ciblées : voir les scripts "test:*" dans package.json (test:j6:backend, test:web-search-py, test:canvas:non-regression, test:j6:semi-e2e...)

# Gates avant push/merge (obligatoires)
npm run ci:node25:runtime
npm run audit:workflow-architecture:strict
npm run audit:all                # npm audit root + backend (gate avec allowlist tracée)
```

## Invariants architecturaux (cutover V2 — stricts)

1. **MongoDB = seule source de vérité persistante.** Pas de Redis. Aucune `Map` en mémoire ne porte l'état métier de prod.
2. **Zéro reliquat V1** : ne jamais lire/écrire les champs embarqués legacy `nodes` / `edges` du modèle `Workflow`. Graphe V2 : `useDesignStore` (front, source unique en édition) + `WorkflowNodeV2` / `WorkflowEdge` (back).
3. **Robots** : chaque prototype appartient à un robot (`creator_id`) — Archi, Bos, Com, Phil, Tim — avec gouvernance (`robot-governance.middleware.ts`).
4. **Sécurité — zero-secret browser (J8-SEC livré)** :
   - **Aucune clé API côté navigateur** : clés chiffrées AES-256-GCM au repos, vault write-only côté serveur (`POST /api/llm/credentials`, seul déchiffreur = `CredentialVaultService`), tous les appels cloud via le proxy BFF `POST /api/llm/completions` (SSE), `get-api-key*` → `410 CREDENTIALS_ENDPOINT_REMOVED`. Détails : `Guides/Features/SECURITE/`.
   - Clés API chiffrées AES-256-GCM au repos ; **jamais** de secret exposé au navigateur (réponse API, log, événement WS, localStorage guest, bundle `dist/`).
   - **Ne jamais mettre de clé dans `.env` racine ni dans `vite.config.ts`** (`define` grave la clé en clair dans `dist/`).
   - Secrets guest = `sessionStorage` + wipe on `pagehide`. Modèles locaux = appel direct navigateur **sans clé**, URL validée `localhost/127.0.0.1/[::1]`.
   - WebSocket : `userId` uniquement depuis le JWT vérifié, deny-by-default, ownership check sur `workspace:join`.
5. **Sandbox** : code utilisateur uniquement via conteneur éphémère (`ExecutionOrchestrator`), timeouts + AbortController, SSRF guard (`urlValidator.ts`).

## Layout

- Front : `components/`, `hooks/`, `stores/`, `services/`, `contexts/`, `types.ts`, `App.tsx` (catalogue LLM : `GET /api/llm/models`, voir `Guides/Features/J9-LLM/`)
- Back : `backend/src/` avec `application/` (use cases), `domain/` (contrats purs, state machines), `repositories/`, `services/` (dont `runtime/` : orchestrator, gateway, leases, fencing), `routes/` (minces), `websocket/`
- Docs/specs/backlogs : `Guides/Features/**` (ex. `Guides/Features/feature/refonte/` pour la refonte V1→V2, `Guides/Features/feature/j8/` à venir)
- Agents : `.vibe/agents/` + `.vibe/prompts/` (Mistral Vibe), `.github/agents/` (Copilot), config Vibe : `.vibe/config.toml`, `.vibe/hooks.toml`

## Workflow git

- Branche `vibe/<slug>-<hash>`, PR **draft** via `gh pr create --draft`, review + CI vertes avant merge. Ne jamais push directement sur `main`.
- Commits conventionnels : `feat(scope):`, `fix(scope):`, `docs:`, `chore:`, `ci:`.
- Toujours lancer les gates (ci:node25:runtime, audit strict, tests front+back) avant de merge.

## Agents Vibe disponibles (invoquer avec @)

`@01-architecte-bdd` `@02-securite` `@03-backend` `@04-cicd-installation` `@05-testeur-domaine`
`@06-frontend` `@07-designer-ux` `@08-testeur-e2e` `@09-architecte-applicatif`
`@10-securite-audit` (subagent read-only) `@10-documentaliste` `@11-codeur-fonctions` (subagent) `@12-planificateur`
`@13-providers-llm` (J9-LLM : adapters providers, ModelDescriptor, catalogue, golden tests)
`@14-designer-blur` (UX jeu vidéo façon Blur, respecte/organise la charte `Guides/UX/APP_DESIGN.md`, POC des 5 robots)
