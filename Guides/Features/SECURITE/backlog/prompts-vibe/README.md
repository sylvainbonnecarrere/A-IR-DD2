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

- `us-sec-00.prompt.md` — contrats purs du proxy LLM (agents `@09-architecte-applicatif` + `@01-architecte-bdd`)
- `us-sec-01.prompt.md` — purge secrets build + gate CI anti-secret `dist/` (agents `@04-cicd-installation` + `@02-securite` + `@10-securite-audit`)
- `us-sec-00-spec-contrats-llm-proxy.md` (dans `backlog/`) — spec détaillée référencée par le prompt US-SEC-00
