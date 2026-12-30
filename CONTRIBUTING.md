# Contributing to A-IR-DD2

Short guide: install, test, open a pull request. For the full technical documentation, see [`Guides/README.md`](Guides/README.md).

## Prerequisites

- **Node.js 24.22.1 exact** — pinned via `.nvmrc`, `.node-version` and `engines` (root + `backend/`). On Windows with nvm-windows: `. .\scripts\Enter-NodeVersionShell.ps1 -Version 24.22.1`
- **Docker** with Compose (MongoDB + sandboxes)
- **Python 3.11+** for native agent functions
- **Git**

## Install

```bash
git clone https://github.com/sylvainbonnecarrere/A-IR-DD2.git && cd A-IR-DD2
npm ci && npm --prefix backend ci
cp backend/.env.example backend/.env
cd backend && node scripts/generate-secrets.js && cd ..
cd backend/docker && docker compose --env-file ../.env up -d && cd ../..
pip install -r backend/python/requirements.txt
```

After any `git pull` that touches `package.json` / `package-lock.json` (root or `backend/`), re-run `npm ci` in the affected package **before** starting.

## Run

```bash
npm --prefix backend run dev     # backend  → http://localhost:3001
npm run dev                      # frontend → http://127.0.0.1:4000
```

Verify: `http://localhost:3001/api/health` (liveness) and `http://localhost:3001/api/health/ready` (readiness — HTTP 200 only when MongoDB is connected and the run worker is up).

## Test

```bash
npm test                         # frontend (Jest)
npm --prefix backend test        # backend (Jest + supertest)
npm run ci:node25:runtime        # runtime/installation contract gate
```

Backend tests use the MongoDB pointed by `MONGODB_URI` (localhost by default) with uniquely named temporary databases — use a disposable instance, never a shared or production one.

## Gates before pushing / merging (mandatory)

```bash
npm run ci:node25:runtime
npm run audit:workflow-architecture:strict
npm run audit:all                # npm audit root + backend (allowlisted gate)
```

CI must be green on the PR head before merge.

## Workflow

- Branch: `vibe/<slug>-<hash>` from `main`. **Never push directly to `main`.**
- Pull requests via `gh pr create`; review + green CI before merge.
- Conventional commits: `feat(scope):`, `fix(scope):`, `docs:`, `chore:`, `ci:`.
- Kill dev processes (vite + backend) before/after a pull that changes config — the Vite config (including CSP header) is loaded at startup.

## Security rules (non-negotiable)

- **Never put an API key in the root `.env` or in `vite.config.ts`** (`define` would bake it into `dist/`).
- No secret ever exposed to the browser: API response, log, WebSocket event, `localStorage`, bundle. Keys live in the server-side AES-256-GCM vault; all cloud LLM calls go through the backend proxy.
- Guest secrets: `sessionStorage` only, wiped on `pagehide`.
- User code executes only in the ephemeral Docker sandbox.

## Documentation

- User-facing claims must be verified in the code or marked « À VÉRIFIER » — never invent.
- Don't create a new doc file if an existing section fits; update the living page.
- Any PR that changes a screen updates the corresponding `docs/` page and flags the screenshot to redo.
