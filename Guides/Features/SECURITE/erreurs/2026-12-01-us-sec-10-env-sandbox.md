# Erreur — environnement sandbox US-SEC-10 (outillage local, aucun changement repo)

**Statut :** NON BLOQUANT — purement environnemental, aucun changement de code effectué pour
faire passer quoi que ce soit. Reproduit à l'identique sur `main` quand pertinent.
**Contexte :** branche `feat/j8-sec-10`, sandbox Node v22.23.5 / npm 10.9.9, Debian 13 (trixie),
utilisateur non-root (`appuser`).

## 1. `npx --yes npm@11 ...` ne fonctionne pas ici (npx résout le binaire `npm` système)

- Symptôme : `npx --yes npm@11 ci` et `npx --yes -p npm@11 npm ci` exécutent en réalité
  **npm v10.9.9** (log `verbose npm v10.9.9`) → `EUSAGE Invalid: lock file's picomatch@4.0.7
  does not satisfy picomatch@4.0.4` (faux positif npm 10, déjà documenté
  `erreurs/2026-11-30-us-sec-02-gates-env-sandbox.md` §1).
- Solution sandbox : installer npm@11 dans un préfixe dédié puis appeler son CLI directement :
  `mkdir -p /tmp/npm11 && cd /tmp/npm11 && npm install npm@11 --no-save --no-audit --no-fund`
  puis `node /tmp/npm11/node_modules/npm/bin/npm-cli.js ci --no-audit --no-fund`
  (root → 532 packages, `backend/` → 389 packages, OK).

## 2. `npm run ci:node25:runtime` → exit 1 (pré-existant, environnemental)

- Exige Node 24.22.1 pinné + gestionnaire de version ; le sandbox n'a que Node v22.23.5.
  Déjà documenté `erreurs/2026-11-30-gates-preexistants-main.md`, reproduit à l'identique sur
  `main`. Aucun changement repo.

## 3. MongoDB de test : `mongod 8.0.38` via apt (repo.mongodb.org), loopback `127.0.0.1:27017`

- Source apt `deb [trusted=yes] http://repo.mongodb.org/apt/debian bookworm/mongodb-org/8.0 main`
  avec répertoires d'état/cache en `/tmp`, `apt-get download mongodb-org-server`,
  `dpkg-deb -x` en `/tmp/mongo`, lancement
  `/tmp/mongo/usr/bin/mongod --dbpath /tmp/mongo-data --bind_ip 127.0.0.1 --port 27017 --fork`.
- Conforme au garde-fou loopback-only de `backend/src/__tests__/testMongoUri.ts`.
  Résultat : 9 suites backend jest jouées localement (62 tests OK), dont
  `llm-configs-no-decrypt.test.ts` (US-SEC-10) avec
  `MONGODB_URI=mongodb://127.0.0.1:27017/irdd-test`.

## 4. Playwright chromium en sandbox : headless shell + libs système via apt en `/tmp/pw-libs`

- `npx playwright install chromium` OK (CDN Playwright accessible) ; le binaire exige des libs
  absentes et `playwright install-deps` exige root → `apt-get download` des paquets trixie
  (libglib2.0-0t64, libnss3, libnspr4, libdbus-1-3, libatk1.0-0t64, libatk-bridge2.0-0t64,
  libcups2t64, libdrm2, libxkbcommon0, libxcomposite1, libxdamage1, libxfixes3, libxrandr2,
  libgbm1, libpango-1.0-0, libcairo2, libasound2t64, libatspi2.0-0t64, libexpat1, libx11-6,
  libxcb1, libxext6, libxi6, libxtst6, libxrender1, libxss1, libpangocairo-1.0-0, libx11-xcb1,
  libxcursor1, libxau6, libxdmcp6) extraits en `/tmp/pw-libs`, lancement avec
  `LD_LIBRARY_PATH=/tmp/pw-libs/usr/lib/x86_64-linux-gnu:/tmp/pw-libs/lib/x86_64-linux-gnu`.
  (Listes apt en `/tmp` : `Dir::State::lists`/`Dir::Cache` personnalisés, sources
  deb.debian.org trixie + repo.mongodb.org.)
- Résultat : `SEC.no-secret-in-browser.semi-e2e.spec.ts` → **2 tests OK**.

## 5. Constat sandbox (identique sur `main`) : 11 specs semi-e2e autres que la spec SEC échouent

- `npx playwright test tests/fonctionnels/*.semi-e2e.spec.ts` → **2 passed / 11 failed** sur la
  branche, et **strictement identique (2 passed / 11 failed, mêmes specs) sur un worktree propre
  de `main`** (`88126a3`) : A2.4.AuthSessionWorkspace (9), J7.Editor.RealBrowser (5),
  minimize-restore, WorkflowCanvas.route-reentry — `expect(locator).toBeVisible()` timeouts,
  warnings dbus/UPower, sessions chromium interrompues : le sandbox chromium (libs minimales,
  pas de fonts/GPU) ne rend pas ces parcours UI lourds. **Ce n'est PAS une régression US-SEC-10.**
- La spec anti-leak navigateur visée par le job CI (`SEC.no-secret-in-browser`, US-SEC-09)
  passe (2/2). En CI GitHub (`ubuntu-latest` + `npx playwright install --with-deps chromium`),
  l'environnement est complet — à confirmer au premier run du job `semi-e2e-playwright`.
