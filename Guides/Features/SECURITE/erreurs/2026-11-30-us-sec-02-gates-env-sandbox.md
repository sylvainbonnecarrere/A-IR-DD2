# Erreur — environnement sandbox US-SEC-02 (gates pré-existants + outillage local)

**Statut :** NON BLOQUANT — reproduit à l'identique sur `main` (worktree propre `main @ bd7f9a8`) ou purement environnemental. Aucun changement de code effectué pour faire passer quoi que ce soit.
**Contexte :** branche `feat/j8-sec-02`, session US-SEC-02, sandbox Node v22.23.5 / npm 10.9.9, MongoDB de test loopback.

## 1. `npm ci` échoue sous npm 10 (faux positif lockfile)

- Sortie : `EUSAGE ... Invalid: lock file's picomatch@4.0.7 does not satisfy picomatch@4.0.4`.
- Cause : npm 10 juge le lockfile (lockfileVersion 3, `engines` Node `>=24.22.1 <25`) incomplet. Le sandbox tourne Node v22.23.5.
- Résolution (sandbox uniquement, aucun changement repo) : `npx --yes npm@11 ci --no-audit --no-fund` (root + `backend/`).

## 2. `npm run ci:node25:runtime` → exit 1 (pré-existant, environnemental)

- Le script exige Node 24.22.1 **et** un gestionnaire de version (nvm/Volta/fnm) ; le sandbox n'a ni l'un ni l'autre (Node v22.23.5, `/usr/bin/node` seul).
- Déjà documenté dans `2026-11-30-gates-preexistants-main.md` (reproduit sur `main` en worktree). Les 3 suites backend du gate passent sous jest dans cette session (36 tests verts, US-SEC-02).

## 3. `npm run audit:workflow-architecture:strict` → exit 1 (pré-existant sur `main`)

- 3 `UNKNOWN` : `AGENTS.md:38` (`Workflow.nodes`/`Workflow.edges` en prose) + `.vibe/prompts/12-planificateur.agent.md:26`.
- **Vérifié dans cette session** : worktree propre de `main` (`bd7f9a8`) → même exit 1, mêmes occurrences. Aucun hit des fichiers US-SEC-02. Documenté dans `2026-11-30-gates-preexistants-main.md`.

## 4. MongoDB de test en sandbox : `mongodb-memory-server` loopback (hors repo)

- Aucun `mongod` binaire ni daemon docker dans le sandbox ; `backend/src/__tests__/testMongoUri.ts` **refuse tout host non-loopback** (garde-fou à conserver).
- Mis en place hors repo (`/tmp/mongo-runner`, `mongodb-memory-server`, `MONGOMS_VERSION=7.0.14` car Debian 13 n'a pas de binaires 6.0) écoutant sur `127.0.0.1:27017` — conforme à la règle loopback-only. Base de test isolée par worker (`irdd-test-<worker>-<uuid>`), droppée en `afterAll`.
