# lancement de l'application
en console le npm ci e backend ne marche plus etrenvoie l'erreur suivante : "npm error code EUSAGE
npm error
npm error `npm ci` can only install packages when your package.json and package-lock.json or npm-shr
inkwrap.json are in sync. Please update your lock file with `npm install` before continuing.
npm error
npm error Missing: gaxios@5.1.3 from lock file
npm error Missing: https-proxy-agent@5.0.1 from lock file
npm error Missing: agent-base@6.0.2 from lock file
npm error Missing: debug@4.4.3 from lock file
npm error
npm error Clean install a project
npm error
npm error Usage:
npm error npm ci
npm error
npm error Options:
npm error [--install-strategy <hoisted|nested|shallow|linked>] [--legacy-bundling]
npm error [--global-style] [--omit <dev|optional|peer> [--omit <dev|optional|peer> ...]]
npm error [--include <prod|dev|optional|peer> [--include <prod|dev|optional|peer> ...]]
npm error [--strict-peer-deps] [--foreground-scripts] [--ignore-scripts] [--no-audit]
npm error [--no-bin-links] [--no-fund] [--dry-run]
npm error [-w|--workspace <workspace-name> [-w|--workspace <workspace-name> ...]]
npm error [--workspaces] [--include-workspace-root] [--install-links]
npm error
npm error aliases: clean-install, ic, install-clean, isntall-clean
npm error
npm error Run "npm help ci" for more info
npm error A complete log of this run can be found in: C:\Users\Sylvain\AppData\Local\npm-cache\_logs
\2026-12-08T20_42_43_897Z-debug-0.log
"
## Analyse & résolutions (2026-12-08 — revue Vibe)

### Cause racine
Le lockfile backend (lockfileVersion 3) avait été écrit/régénéré sous **npm 11** (Node 24.22.1
pinné = CI) : npm 11 a hoisté autrement la chaîne `mongoose → mongodb → google-auth-library@9
→ gaxios@5 / gcp-metadata@5 / https-proxy-agent@5 / agent-base@6 / debug@4` et n'a pas écrit les
entrées imbriquées. Résultat : `npm ci` sous **npm 10** (Node 22, poste QA Windows) échoue
`EUSAGE — Missing: gaxios@5.1.3, gcp-metadata@5.3.0, https-proxy-agent@5.0.1, agent-base@6.0.2,
debug@4.4.3 from lock file`, et npm 10 **wipe node_modules** à l'échec. Idem à la racine
(picomatch : lock 4.0.7 vs override 4.0.4). Reproduit en local : npm 10.9.9 → EUSAGE (mêmes
packages), npm 11.21.3 → « up to date ». La CI (Node 24 → npm 11) était verte : le trou de revue
était de ne valider `npm ci` que sous le major de la CI.

### Correctif (livré sur main)
- `backend/package-lock.json` régénéré sous npm 10 (`npm install --package-lock-only`) :
  **+80 lignes purement additives** (entrées imbriquées
  `node_modules/mongoose/node_modules/{gaxios,gcp-metadata,https-proxy-agent,agent-base,debug}`),
  aucune version modifiée.
- `package-lock.json` racine : idem, réconciliation picomatch → 4.0.4 (l'override), 16+/21−.
- Vérifié : `npm ci --dry-run` **exit 0 sous npm 10.9.9 ET npm 11.21.3**, racine ET backend.
- Pins sécurité intacts après regen : cross-spawn 7.1.2 (root+backend), ws 8.23.1,
  engine.io 6.6.13, picomatch 4.0.4 ; `npm audit --audit-level=high` exit 0 (npm 11) root+backend.
- **Gate CI `lockfile-dual-npm-ci`** ajouté à `.github/workflows/ci.yml` (+ job `report`) :
  4 dry-runs `npx --yes npm@10|11 ci --dry-run` × (racine, backend) — bloque toute régression.

### Leçon
CI verte sous Node 24/npm 11 ne prouve PAS `npm ci` sous npm 10 (poste QA Node 22). Tout
lockfile modifié doit être validé `ci --dry-run` sous **les deux majors npm** avant merge
(désormais imposé par le gate `lockfile-dual-npm-ci`).
