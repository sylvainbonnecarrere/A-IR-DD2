# Erreur — advisory `cross-spawn` (GHSA-ghv9-86vm-4v8m / CVE-2026-137199) : blocage pré-existant sur `main`, hors périmètre US-SEC-10

**Statut :** BLOQUEUR EXTERNE sur le workflow Security (`Root Audit` / `Backend Audit`), **non causé par la PR #56** — aucun lockfile modifié sur `feat/j8-sec-10` (`git diff main...HEAD --name-only | grep lock` → vide).

## 1. Constat

- Advisory publié le **2026-12-01** (après le premier run Security vert de la PR #56 à 02:04 et après le dernier push Security vert de `main` à 01:08) : `cross-spawn >=7.0.0 <7.1.0`, **critical**, injection de commande sur Windows lors du spawn de fichiers batch (GHSA-ghv9-86vm-4v8m / CVE-2026-137199, CVSS 9.2). Correctif : `cross-spawn@7.1.0`.
- Le lockfile (identique root/backend sur `main` et sur la branche) épingle `cross-spawn@7.0.6` (transitif, ex. via les devDeps de build).
- Reproduction locale sur la branche (lockfile inchangé) : `node scripts/ci/audit-gate.mjs` → `FAIL: critical ... cross-spawn (critical)` ; `--prefix backend` → `cross-spawn (critical)` + `engine.io (high)`. Donc `main` échoue pareil aujourd'hui.
- Corroboration côté `main` : les runs dependabot `npm_and_yarn ... Update #1742857852 / #1742857855` sur `main` (2026-12-01 06:18) sont en `failure` pour ce même advisory.

## 2. Impact

- Le gate `audit-gate.mjs` (niveau `high`, allowlist d'advisories retirés tracée) bloque à bon droit : l'advisory n'est PAS retiré. Le workflow Security de la PR #56 échoue sur `Root Audit` + `Backend Audit` uniquement ; **tous les gates sécurité ajoutés par US-SEC-10 passent** (Vault Only Decrypt, No Secret In localStorage, Anti-Secret Bundle, No Direct Provider Fetch, Sanitized Render, CodeQL, Dependency Review) et le workflow CI est entièrement vert (dont le job `semi-e2e-playwright` : 13/13 après correctifs de specs).
- Portée réelle : injection de commande **Windows uniquement** lors du spawn de `.bat/.cmd` ; le backend tourne sur Linux et `cross-spawn` n'est ici qu'une dépendance transitive de tooling de build. Le risque applicatif direct est faible, mais le gate CI est et doit rester bloquant.

## 3. Pistes (décision responsable à prendre, hors périmètre US-SEC-10)

- **Recommandé :** PR dédiée (ou laisser aboutir dependabot) : override `"cross-spawn": "^7.1.0"` dans `package.json` racine + `backend/package.json` (l'`overrides` existe déjà), régénérer les lockfiles (`npm ci`/`npm install` sous npm 11), rejouer `audit:all` + suites. Ne pas mettre l'advisory dans l'allowlist (il n'est pas retiré — ce serait désactiver une protection).
- Ne PAS faire dans US-SEC-10 : aucun changement de dépendance dans une PR de cutover sécurité (scope figé), et l'allowlist du gate ne doit pas être assouplie pour un advisory actif.

## 4. Liens

- Advisory : GHSA-ghv9-86vm-4v8m / CVE-2026-137199 (publié 2026-12-01, patched 7.1.0 / 6.0.7).
- Runs : PR #56 Security 46607088458 (Root/Backend Audit fail sur cross-spawn) ; main dependabot #1742857852/#1742857855 (failure).

## 5. Résolution (2026-12-01, commit dédié sur `main`, hors PR #56)

- Overrides ajoutés : `"cross-spawn": "^7.1.0"` (root + backend), `"engine.io": "6.6.13"` (backend — GHSA-v775-f652-7rv6 high, `<6.6.12`, transitif via socket.io).
- `.npmrc` racine : `min-release-age-exclude[] = cross-spawn` — les versions fixées 7.1.x (publiées 2026-11-28/29) sont dans la fenêtre `min-release-age=3` ; exception **ciblée à ce package uniquement**, la politique supply-chain reste intacte pour tout le reste.
- Lockfiles régénérés (npm 11) : cross-spawn **7.1.2** (root + backend), engine.io **6.6.13** (backend).
- `node scripts/ci/audit-gate.mjs` → **PASS** (root), `--prefix backend` → **PASS**. `npm ci` rejoué localement : tsc front/backend 0 erreur, eslint OK, jest OK.
- L'advisory n'a PAS été mis dans l'allowlist (actif, non retiré) — upgrade uniquement.
