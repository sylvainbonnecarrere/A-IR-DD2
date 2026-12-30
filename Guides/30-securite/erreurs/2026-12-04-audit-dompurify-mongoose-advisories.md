# 2026-12-04 — Advisories npm bloquant le gate `audit:all` sur main (dompurify HIGH, mongoose HIGH)

## Contexte

Lors de la revue de la PR #79 (fix QA Corrections.md), `Root Audit` et `Backend Audit`
passent au rouge sur la branche comme sur `main` (mêmes lockfiles) :

- **dompurify ≤ 3.4.18 — HIGH** : GHSA-hrxw-jjj6-2g2j (CVE-2026-144292, CVSS 7.6,
  publié 2026-12-03) + GHSA-qm7q-q8h9-jg8q — bypass `SAFE_FOR_TEMPLATES` (expressions
  template qui se réassemblent au re-parse, nested `<form>` / end tags orphelins).
  Fix : **≥ 3.5.0**. Installé : `3.4.17` (direct front) + `3.4.8` (transitif monaco-editor).
- **mongoose 8.0.0–8.24.9 — HIGH** : GHSA-25v4-hrwm-qj9f (`sanitizeFilter` bypass via
  opérateurs internes `$_internalSchemaXor`) + GHSA-xfcm-rmv3-crmq (`sanitizeProjection`
  bypass). Fix : **8.24.10+** (patch 8.x) ou 9.x (major, PR dependabot #76).

Note : notre wrapper `utils/sanitizeHtml.ts` n'utilise PAS `SAFE_FOR_TEMPLATES`, mais le
gate audite la plage de versions → upgrade quand même (défense en profondeur, contrat
US-SEC-07 inchangé).

## Correctif (branche `fix/deps-audit-2026-12-04`)

- Root : `dompurify` direct `3.4.17` → `^3.5.0` + `overrides.dompurify = "^3.5.0"`
  (couvre aussi le transitif monaco-editor) → lockfile résolu à **3.5.0**.
- Backend : `npm update mongoose` dans la plage `^8.24.9` → **8.24.12** (patch, PAS le
  major 9.x de la PR #76 — décision : le major sera évalué séparément, hors correction
  QA ; voir proposition J9 v3 §4.1 amendée).
- `audit:gate:root` et `audit:gate:backend` : **PASS** (0 high+ après filtrage).
- Tests : front `sanitizeHtml` 51/51, `tests/unitaires`+`tests/services` 376/376,
  backend 1152/1184 (6 suites Mongo skippées en sandbox, comme d'habitude), tsc front
  0 / backend 0, `anti-secret-bundle` + `guard-sanitized-render` PASS.

## Suivi

- PR dependabot #76 (mongoose 9.13.1, major) : **laisser ouvert pour évaluation séparée**
  (migration Mongoose 8→9 à valider : breaking changes, tests Mongo en CI). Le patch
  8.24.12 débloque le gate en attendant.
- Surveiller les prochains advisories via les runs dependabot sur main.
