# Prompts d'orchestration Vibe — J8-SEC (US-SEC-00 / US-SEC-01)

Prompts prêts à coller dans **Mistral Vibe** pour lancer les deux premières US en parallèle.

## Comment lancer dans Vibe

### A. Vibe Code Web (suivi depuis le navigateur — recommandé pour suivre les sessions)
1. Ouvre l'app Vibe (`chat.mistral.ai` / vibe) → **Projects** → ton projet lié **A-IR-DD2** (repo GitHub connecté).
2. **New session** (Code) → choisis le repo/branche de départ → colle le contenu de `us-sec-00.prompt.md` dans le premier message. La session tourne dans un **sandbox cloud isolé** sur une branche dédiée.
3. Refais une **deuxième session** (parallèle) avec `us-sec-01.prompt.md`.
4. **Suivi en direct** : dans Projects → A-IR-DD2 → onglet **Sessions**, tu vois chaque session active avec sa progression en streaming (plan/todos, tool calls, fichiers modifiés, commandes exécutées avec approbation). Tu peux intervenir, approuver/refuser, ou arrêter à tout moment. Chaque session ouvre une **branche + PR** sur GitHub (onglet PR du projet/repo) où tourne la CI GitHub Actions.

### B. Extension VS Code (travail local)
1. Installe l'extension **« Mistral Vibe »** (publisher `mistralai`) → panneau Vibe dans la barre latérale.
2. Ouvre le dossier du projet, marque-le **trusted** (Vibe charge alors `AGENTS.md` + `.vibe/`).
3. Dans le panneau : invoque l'agent concerné (`@09-architecte-applicatif` / `@04-cicd-installation`) puis colle le prompt de l'US. Le fichier actif et la sélection sont envoyés automatiquement en contexte ; `@chemin/de/fichier` pour citer un fichier.

### C. CLI (terminal)
```bash
uv tool install mistral-vibe   # puis: vibe  dans le dossier du projet (dossier trusté, ou vibe --trust)
vibe --agent 09-architecte-applicatif   # puis colle le prompt de l'US
```
Historique des sessions : `vibe` puis `/sessions` (ou `~/.vibe/logs/`).

## Règles communes aux prompts

- Lire `AGENTS.md` + `Guides/Features/SECURITE/README.md` + le backlog avant de coder.
- Branche par US (`feat/j8-sec-00-01`, `feat/j8-sec-01`), un commit par US, PR vers `main`.
- À la clôture de chaque US : renseigner `État d'avancement` + `Handoff` dans le backlog, déposer un éventuel `insight/insight-<agent>.md`, et toute erreur dans `erreurs/`.
- Gates avant merge : `tsc --noEmit` (front+back) 0 erreur, eslint 0 erreur, suites ciblées vertes, `npm run audit:workflow-architecture:strict`, `npm run ci:node25:runtime`, `npm run audit:all`, anti-secret bundle.
- Jamais de secret committé (hook `.vibe/hooks/anti-secret-scan.sh` + `sensitive_patterns`).

## Fichiers

- `us-sec-00.prompt.md` — contrats purs du proxy LLM (agents `@09-architecte-applicatif` + `@01-architecte-bdd`) — **livré : PR #45**
- `us-sec-01.prompt.md` — purge secrets build + gate CI anti-secret `dist/` (agents `@04-cicd-installation` + `@02-securite` + `@10-securite-audit`) — **livré : PR #46**
- `us-sec-02.prompt.md` — CredentialVaultService + credentials write-only/test/status + 410 (agent `@03-backend`, revue `@02-securite`/`@10-securite-audit`) — **branche `feat/j8-sec-02`, PREREQUIS : merger #45 et #46 sur `main` d'abord** (sinon partir de `origin/feat/j8-sec-00-01`)
- `us-sec-03.prompt.md` — proxy SSE `POST /api/llm/completions`, pilote Anthropic (agent `@03-backend`) — **branche `feat/j8-sec-03`, part de `feat/j8-sec-02`** (ou de `main` après merge de US-SEC-02)
- `us-sec-03b.prompt.md` — US-SEC-03b : canal `thinking` optionnel dans le contrat de stream (à donner dans la session US-SEC-03 encore ouverte, ou nouvelle session) — **branche `feat/j8-sec-03b` depuis `main`** (PR #48 mergée)
- `us-sec-04.prompt.md` — pilotes providers suivants (OpenAI SDK, Gemini, puis OpenAI-compatible), un commit par provider (agent `@03-backend`) — **branche `feat/j8-sec-04`, part de `main` après merge de US-SEC-03/03b**
- Specs : `backlog/us-sec-00-spec-contrats-llm-proxy.md`, `backlog/us-sec-02-spec-vault-credentials.md`

## Ordre de lancement conseillé

1. Merger PR #45 (US-SEC-00) et #46 (US-SEC-01) sur `main` (CI verte requise — le Hygiene Gate bloque sur le format Prettier).
2. Session Vibe n°1 : `us-sec-02.prompt.md` → branche `feat/j8-sec-02` → PR.
3. Quand US-SEC-02 est livrée : session Vibe n°2 : `us-sec-03.prompt.md` → branche `feat/j8-sec-03` partant de `feat/j8-sec-02`.
4. US-SEC-04 (autres providers) : `us-sec-04.prompt.md`, un pilote par commit.
5. US-SEC-05 : `us-sec-05.prompt.md` — **livré : PR #51 mergée** — `LLMProxyClient` SSE front + migration des appels cloud en 3 vagues (chat+config write-only → média/grounding → prototypes Archi + boutons des nodes) ; locaux inchangés (US-SEC-06). Inventaire complet des fenêtres dans le backlog US-SEC-05.
6. US-SEC-06 (`us-sec-06.prompt.md`) et US-SEC-07 (`us-sec-07.prompt.md`) sont **indépendantes** → lancer en **2 sessions parallèles**, branches `feat/j8-sec-06` / `feat/j8-sec-07` depuis `main` (après merge de PR #51) : règle locaux loopback sans clé (06) ; CSP Report-Only + DOMPurify 100 % surfaces LLM (07).

**Avant chaque merge sur `main`** : le responsable fait la revue (checklist dans `SECURITE/README.md` §3) **et évalue les `insight/insight-*.md` déposés depuis le dernier merge** (décisions consignées dans `backlog/sec-zero-secret-browser-backlog.md` §10).
