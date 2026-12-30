# A-IR-DD2 — AI Robot Design & Development System

[![CI](https://github.com/sylvainbonnecarrere/A-IR-DD2/actions/workflows/ci.yml/badge.svg)](https://github.com/sylvainbonnecarrere/A-IR-DD2/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-24.22.1-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**A visual multi-agent orchestration platform: design, connect and run specialized AI agents on an interactive workflow canvas.**

> **Status: active development.** Here is what works today and what is still planned — honestly, below.

A-IR-DD2 lets you build AI workflows through a **visual node-based editor**: agents created from reusable prototypes, connected to cloud or local LLMs, with custom Python/TypeScript functions executed in a sandboxed Docker runtime. Five specialized "Robots" (Archi, Bos, Com, Phil, Tim) each manage a domain: agents, supervision, connections, functions, events.

<!-- Demo GIF planned (phase P4, after deliverable validation). Screenshots refresh in progress. -->

## Quick start

One-command install is a **planned objective** (tracked in the docs backlog). The shortest current path:

```bash
# 1. Clone and install (Node.js 24.22.1 exact — pinned via .nvmrc / engines)
git clone https://github.com/sylvainbonnecarrere/A-IR-DD2.git && cd A-IR-DD2
npm ci && npm --prefix backend ci

# 2. Configure secrets and start MongoDB (Docker required)
cp backend/.env.example backend/.env
cd backend && node scripts/generate-secrets.js && cd ..
cd backend/docker && docker compose --env-file ../.env up -d && cd ../..

# 3. Start backend and frontend (two terminals)
npm --prefix backend run dev     # backend  → http://localhost:3001
npm run dev                      # frontend → http://127.0.0.1:4000
```

Prerequisites: **Node.js 24.22.1** (exact), **Docker** with Compose, **Python 3.11+** (native agent functions: `pip install -r backend/python/requirements.txt`). Verify backend health at `http://localhost:3001/api/health/ready`. Full step-by-step guide with Windows/macOS/Linux sections: [`docs/installation.md`](docs/installation.md).

## What works today / What is planned

**Works today**
- Visual workflow canvas: design, link, save, reload agents and edges
- Agent prototypes and instances, chat with cloud LLMs through a server-side proxy
- Custom Python/TypeScript functions executed in an ephemeral Docker sandbox
- Workflow lifecycle: publish, triggers (CRON, webhooks), run and observe — with frozen releases and identical replay
- Zero-secret browser: API keys never reach the browser (see below)
- 6 interface languages (de, en, es, fr, pt, ua)

**Planned / not yet shipped**
- Connectors (Com: API nodes, database connectors): **local-state POC only** — no backend persistence yet
- Autonomous runtime: currently a **single tool** (`web_fetch`)
- **No MCP** support yet
- One-command install (`docker compose up` demo profile)
- User documentation site (`docs/`) and refreshed screenshots — in progress

## Engineering choices (each verifiable in the code)

- **Zero-secret browser**: keys encrypted AES-256-GCM at rest in a write-only vault (`CredentialVaultService` is the only decryptor); all cloud LLM calls go through the backend proxy `POST /api/llm/completions` (SSE); legacy `get-api-key*` endpoints return `410`.
- **Durable runs on MongoDB**: MongoDB is the single source of truth — durable run queue with leases and fencing, no in-memory business state.
- **Frozen releases**: a published workflow is an immutable snapshot; historical runs read from their frozen release and can be replayed identically.
- **Sandboxed execution**: user code runs only in ephemeral Docker containers, with timeouts, abort controllers and an SSRF guard (`urlValidator.ts`); `web_fetch` is allowlist-based with anti-DNS-rebinding protections.
- **Local models without keys**: LMStudio/Ollama are called directly from the browser over validated loopback URLs only — no key involved.
- **CI with UI-driven E2E gates**: Playwright scenarios drive the real interface end-to-end (expanded at each milestone).

## Architecture

```text
┌──────────────┐        ┌───────────────┐        ┌──────────────┐
│   Frontend   │ ◄────► │    Backend    │ ◄────► │   MongoDB    │
│ React 19 +TS │  HTTP  │ Node 24+Express│  (source│  (users,     │
│ React Flow   │  +WS   │               │   of     │  workflows,   │
└──────────────┘        │  LLM proxy    │   truth) │  runs, vault) │
       │                └──────┬────────┘        └──────────────┘
       │ loopback, no key              │
┌──────▼───────┐                ┌──────▼────────┐
│ Local models │                │ Cloud LLMs    │
│ LMStudio/    │                │ 11 providers  │
│ Ollama       │                │ + OpenAI-     │
│              │                │ compatible    │
└──────────────┘                └───────────────┘
                       ┌──────────────┐
                       │ Docker       │
                       │ sandbox      │
                       │ (user code)  │
                       └──────────────┘
```

## How this project is built

This project is developed with a **team of AI agents under human governance**: specialized agents (architecture, security, backend, frontend, QA, documentation) work on gated milestones, with code review, CI gates and written decisions (ADRs). The owner's role is framing, arbitration, acceptance testing and quality — a skill in itself. Technical documentation and decision records live in [`Guides/`](Guides/README.md).

## Documentation & links

- [FEATURES.md](FEATURES.md) — feature overview
- [Guides/README.md](Guides/README.md) — technical documentation index (architecture, security, runtime)
- [DOCUMENTATION_MAP.md](DOCUMENTATION_MAP.md) — documentation map
- [CONTRIBUTING.md](CONTRIBUTING.md) — install, test, open a PR
- [LICENSE](LICENSE) — MIT
- **[docs/index.md](docs/index.md)** — user documentation: installation, tutorials, features, glossary, troubleshooting

User documentation lives in [`docs/`](docs/index.md): [installation guide](docs/installation.md), [first workflow tutorial](docs/premier-workflow.md), [features](docs/fonctionnalites/README.md), [glossary](docs/glossaire.md), [troubleshooting](docs/depannage.md). Screenshots are being refreshed (phase P4).

## License

MIT — see [LICENSE](LICENSE).

---

Solo project by **Sylvain Bonnecarrère** — senior fullstack & SecOps developer, specialized in generative AI.
