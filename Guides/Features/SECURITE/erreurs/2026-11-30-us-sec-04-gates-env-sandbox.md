# Erreur — environnement sandbox US-SEC-04 (gates purement environnementaux)

**Statut :** NON BLOQUANT — purement environnemental, aucun changement de code effectué pour faire passer quoi que ce soit.
**Contexte :** branche `feat/j8-sec-04`, session US-SEC-04, sandbox Node v22.23.5 / npm 10.9.9, Debian 13 (trixie), pas de daemon docker.

## 1. `npm ci` échoue sous npm 10 (faux positif lockfile)

- Identique à `erreurs/2026-11-30-us-sec-02-gates-env-sandbox.md` §1 : npm 10 juge le lockfile (lockfileVersion 3, `engines` Node `>=24.22.1 <25`) incomplet.
- Résolution (sandbox uniquement, aucun changement repo) : `npx --yes npm@11 ci --no-audit --no-fund` (root + `backend/`), puis `npx --yes npm@11 install --save openai@7.65.0` / `@google/genai@3.6.1` pour les nouvelles deps.

## 2. `npm run ci:node25:runtime` → exit 1 (environnemental, pré-existant)

- `scripts/ci/verify-node25-runtime.mjs` exige Node 24.22.1 pinné **et** un gestionnaire de version (nvm/Volta/fnm) ; le sandbox n'a que Node v22.23.5 (`/usr/bin/node` seul).
- Déjà documenté dans `2026-11-30-gates-preexistants-main.md` et l'erreur US-SEC-02 §2 (reproduit à l'identique sur `main`). Aucun changement repo.

## 3. MongoDB de test en sandbox : mongod 8.0.38 hors repo, loopback `127.0.0.1:27017`

- Aucun binaire `mongod` ni daemon docker dans le sandbox ; `fastdl.mongodb.org` est bloqué par le proxy sandbox (403) mais `repo.mongodb.org` (apt) est accessible.
- Mise en place hors repo : téléchargement du paquet `mongodb-org-server 8.0.38` (bookworm) via `apt-get download` (sources + keyring GPG en `/tmp`, utilisateur non-root) puis `dpkg-deb -x` en `/tmp/mongo`, lancement de `mongod --dbpath /tmp/mongo-data --bind_ip 127.0.0.1 --port 27017`.
- Conforme au garde-fou loopback-only de `backend/src/__tests__/testMongoUri.ts` (refuse tout host non-loopback). Bases de test isolées par worker (`irdd-test-<worker>-<uuid>`), nettoyées en `afterAll`.
