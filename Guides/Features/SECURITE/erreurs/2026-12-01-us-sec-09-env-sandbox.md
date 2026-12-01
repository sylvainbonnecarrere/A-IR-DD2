# Erreur — environnement sandbox US-SEC-09 (outillage local, aucun changement repo)

**Statut :** NON BLOQUANT — purement environnemental, aucun changement de code effectué pour faire passer quoi que ce soit.
**Contexte :** branche `feat/j8-sec-09`, session US-SEC-09, sandbox Node v22.23.5 / npm 10.9.9, Debian 13 (trixie), utilisateur non-root (`appuser`), pas de daemon docker.

## 1. `npm ci` échoue sous npm 10 (faux positif lockfile)

- Identique aux précédents (`erreurs/2026-11-30-us-sec-02-gates-env-sandbox.md` §1, US-SEC-04 §1).
- Résolution (sandbox uniquement) : `npx --yes npm@11 ci --no-audit --no-fund` (root + `backend/`).

## 2. `npm run ci:node25:runtime` → exit 1 (pré-existant, environnemental)

- Exige Node 24.22.1 pinné + gestionnaire de version (nvm/Volta/fnm) ; le sandbox n'a que Node v22.23.5.
- Déjà documenté dans `2026-11-30-gates-preexistants-main.md` ; reproduit à l'identique sur `main`. Aucun changement repo.

## 3. MongoDB de test en sandbox : `mongod 8.0.38` via apt, loopback `127.0.0.1:27017`

- Aucun binaire `mongod` ni daemon docker ; `fastdl.mongodb.org` bloqué par le proxy sandbox, mais `repo.mongodb.org` (apt) est accessible.
- Mise en place hors repo : source apt `deb [trusted=yes] http://repo.mongodb.org/apt/debian bookworm/mongodb-org/8.0 main` avec répertoires `Dir::State::lists`/`Dir::Cache` personnalisés en `/tmp` (non-root), `apt-get download mongodb-org-server` (8.0.38) puis `dpkg-deb -x` en `/tmp/mongo`, lancement `mongod --dbpath /tmp/mongo-data --bind_ip 127.0.0.1 --port 27017`.
- Conforme au garde-fou loopback-only de `backend/src/__tests__/testMongoUri.ts`. Bases de test isolées par worker (`irdd-test-<worker>-<uuid>`), droppées en `afterAll`.
- Résultat : suites backend jest jouées localement (7 suites, 49 tests OK, US-SEC-09).

## 4. Navigateur Playwright en sandbox : Chromium headless shell + libs système via apt

- `npx playwright install chromium` OK (CDN Playwright accessible) mais le binaire exige des libs système absentes (`libglib-2.0.so.0`…) et `playwright install-deps` exige root.
- Mise en place hors repo : `apt-get download` des paquets trixie (`libglib2.0-0t64`, `libnss3`, `libnspr4`, `libdbus-1-3`, `libatk1.0-0t64`, `libatk-bridge2.0-0t64`, `libcups2t64`, `libdrm2`, `libxkbcommon0`, `libxcomposite1`, `libxdamage1`, `libxfixes3`, `libxrandr2`, `libgbm1`, `libpango-1.0-0`, `libcairo2`, `libasound2t64`, `libatspi2.0-0t64`, `libexpat1`, `libx11-6`, `libxcb1`, `libxext6`, `libxi6`, `libxtst6`, `libxrender1`, `libxss1`, `libpangocairo-1.0-0`, `libx11-xcb1`, `libxcursor1`, `libxau6`, `libxdmcp6`, …) extraits en `/tmp/pw-libs`, puis lancement avec `LD_LIBRARY_PATH=/tmp/pw-libs/usr/lib/x86_64-linux-gnu:/tmp/pw-libs/lib/x86_64-linux-gnu`.
- Résultat : `npx playwright test tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts` → **2 tests OK** en local.

## 5. Constat CI (pas une erreur sandbox) : les specs semi-e2e ne sont pas câblées dans `ci.yml`

- `.github/workflows/frontend-tests.yml` est un **shim déprécié** ("The active CI workflow is ci.yml") ; `ci.yml` ne contient aucun job Playwright (jobs : frontend-build, component tests, hydration, canvas, backend-build, backend-tests-mongo, hygiene-gate, report).
- Les specs `tests/fonctionnels/*.semi-e2e.spec.ts` tournent via les scripts locaux (`test:j6:semi-e2e`, `test:j7:editor:semi-e2e`) — y compris la nouvelle `SEC.no-secret-in-browser.semi-e2e.spec.ts` (US-SEC-09).
- En CI, la couverture anti-leak US-SEC-09 vient donc du job `backend-tests-mongo` (suite jest `anti-leak.routes.test.ts` + `llm-usage/`) et du job `anti-secret-bundle` (`security.yml`). Piste de câblage Playwright en CI déposée dans `insight/insight-08-testeur-e2e.md` (à voter en revue §10).
