# Recommandations — Dette dépendances : advisories `ws` + `js-yaml`

**Date :** 2026-12-31 — **Branche :** `vibe/j10-dette-deps-ws`
**Arbitrage :** propriétaire acté — US dette deps séparée, **PAS d'allowlist**
(constat établi sur PR #203, commentaire `8238202479`).

## 1. Causes racines confirmées

3 advisories **high** publiées le **2026-12-30** (postérieures à la branche) :

| GHSA | Package | Sévérité | Publiée | Range vulnerable | Fix |
|---|---|---|---|---|---|
| GHSA-rx28-c24h-x234 | ws — DoS mémoire via retained backing buffers | high | 2026-12-30 21:10 UTC | `>=8.0.0 <8.23.2` | **ws ≥ 8.23.2** |
| GHSA-w7p6-25gg-jppr | ws — DoS via uncaught TypeError (frames) | high | 2026-12-30 21:17 UTC | `>=8.0.0 <8.23.2` | **ws ≥ 8.23.2** |
| GHSA-2xrw-5p2q-h55j | js-yaml — Uncontrolled Resource Consumption | high | 2026-12-30 21:02 UTC | `>=4.0.0 <4.3.3` / `>=3.0.0 <3.15.3` | **js-yaml ≥ 4.3.3 / ≥ 3.15.3** |

Tous les autres packages en échec audit **héritaient** de `ws`
(`@google/genai`, `engine.io`, `engine.io-client`, `jsdom`, `openai`,
`socket.io-adapter` ← `ws` ; `socket.io` ← `engine.io` → `ws`).

**Cause racine du pin** : les overrides `package.json` figeaient
`"ws": "8.23.1"` (root + backend) — c'est lui qui maintenait la version
vulnerable malgré des ranges dependants permissifs.

## 2. Correctifs appliqués (versions avant → après)

| Fichier | Avant | Après |
|---|---|---|
| `package.json` (root) — override `ws` | `8.23.1` | **`8.23.2`** |
| `package-lock.json` (root) — `ws` | `8.23.1` | **`8.23.2`** |
| `package-lock.json` (root) — `js-yaml` (eslint `@eslint/eslintrc`, range `^4.3.2`) | `4.3.2` | **`4.3.3`** |
| `package-lock.json` (root) — `js-yaml` (`@istanbuljs/load-nyc-config`, range `^3.13.1`) | `3.15.2` | **`3.15.3`** |
| `backend/package.json` — override `ws` | `8.23.1` | **`8.23.2`** |
| `backend/package-lock.json` — `ws` | `8.23.1` | **`8.23.2`** |

- `js-yaml` root : **pas d'override ajouté** — `npm update js-yaml` a suffixé
  dans les ranges requis des dependants (4.3.3 ∈ `^4.3.2`, 3.15.3 ∈ `^3.13.1`),
  donc **aucun changement de majeur** pour les dependants.
- Backend `js-yaml` : déjà overridé en `5.5.0` (non vulnérable) — inchangé.
- **Allowlist `scripts/ci/audit-gate.mjs` : NON TOUCHÉE** (liste = withdrawn
  GHSA-fc5q-39xc-vjpf uniquement, inchangée).

## 3. Vérification audits

- `npm audit` root : **0 high / 0 critical** (20 moderate restants, sous le
  seuil de la gate `high`).
- `npm audit` backend : **0 high / 0 critical** (17 moderate restants).
- `node scripts/ci/audit-gate.mjs` (root) : **PASS** exit 0.
- `node scripts/ci/audit-gate.mjs --prefix backend` : **PASS** exit 0.

## 4. Non-régression

- jest front complet : **188 suites / 1358 tests verts** (dont
  `tests/unitaires/webSocketService.auth-error.test.ts` et les tests temps
  réel runs/monitoring/triggers).
- jest backend temps réel/websocket ciblé (`--runInBand --forceExit`, pattern
  websocket|socket|realtime|runs|triggers|monitoring|runtime-status) :
  **7 suites / 90 tests verts**.
- jest backend complet local (236 fichiers, `--runInBand`) : suite longue —
  progression observee sans echec lie aux deps ; les **2 echecs rencontres sont
  environnemental Windows** (`EPERM: fs.symlink`, tests de rejet de symlinks
  artifactResolver + j10-runWorkspace — la CI Linux les passe). La suite
  complete backend fait foi en **CI Linux** (job `backend-tests-mongo`).
- tsc : root `tsconfig.json` + `tsconfig.test.json` + backend `tsconfig.json`
  : **clean**.
- Builds : backend `npm run build` (tsc) **OK**, front `npm run build`
  (vite) **OK**.

## 5. Note importante pour la suite (branches de PR ouvertes)

**Après merge de cette PR sur `main`**, les branches des PR ouvertes
dont les locks n'ont pas été corrigés devront **merger `origin/main`** pour
récupérer les locks corrigés et repasser les audits verts :

- **PR #203** (`vibe/j10-qa-tim-nodes-independance`, US-QA-TIM)
- **PR #193** (`vibe/j10-qa-429-save`, read-limiter + bouton S)
- toute autre PR ouverte portant des locks non rebasés.

Procédure : `git checkout <branches-de-pr> && git merge origin/main` (conflits
locks possibles → résoudre en gardant les versions corrigées de cette PR),
puis push. Les audits CI repasseront verts sans allowlist.

## 6. Suites proposées

- Les **20/17 moderate** restants (postcss-selector-parser, glob, etc.) sont
  sous le seuil de la gate — à traiter dans une dette deps ultérieure si
  souhaité, sans urgence.
- Pérenniser la règle : **ne pas figer `ws`/deps temps réel en override exact
  sans revue trimestrielle** — les advisories de la famille `ws` sont
  récurrentes (DoS).
