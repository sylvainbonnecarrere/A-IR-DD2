# Insight 19 — US-EZIM-G0-01 : standardiser les trois modes runtime (Gate 0)

**Date :** 2026-12-17 · **Auteur :** @16-runtime-engine-specialist · **Gate :** 0 (P0 bloquante)

## Règles notées

1. **Parité env↔code gardée par CI, pas par relecture** : `guard-env-example.mjs`
   scanne `backend/src` (`process.env.J10_*` / `env.J10_*`) et exige que chaque
   variable soit documentée dans `backend/.env.example` — 7 variables couvertes
   (`J10_EFFECT_HANDLERS`, `J10_WORKER_MODE`, `J10_WORKER_ID`, `J10_STORAGE_ROOT`,
   `J10_EVENT_TAILER_POLL_MS`, `J10_RUNS_RATE_LIMIT_PER_MIN`,
   `J10_WEBHOOK_RATE_LIMIT_PER_MIN`). Toute dérive = CI rouge + self-test inversé.
2. **Zéro secret dans `.env.example`** : placeholders `change-me-…` uniquement,
   lignes J10 commentées par défaut → copier le fichier tel quel = mode démo
   fail-closed (un opérateur ne peut pas croire être en prod par défaut).
3. **Fail-closed conservé** : `J10_EFFECT_HANDLERS` non `wired` → activation
   422 `RUNTIME_NOT_WIRED` (test `j10-gate0-activate-guard.test.ts`), run forcé
   sur stub → `failed`/classe `security`. Aucun default changé (note ADR :
   « aucun default changé »).
4. **`runtime:check` rapporte la config applicative en plus des images** :
   `app.mode` (`demo`/`local`/`prod` déduit de `J10_WORKER_MODE` +
   `J10_EFFECT_HANDLERS`), `effectHandlers`, `workerMode`, `storageRoot` (résolu +
   sonde d'écriture), `mongo` (version + `migration010` via la collection
   `workflow_deployments`, `unknown` non bloquant hors prod). Exit 1 si mode prod
   déclaré sans `wired`, stockage non writable, ou (prod) Mongo < 7.0 / migration
   010 absente.
5. **`runtime:scan` ≠ preuve de config applicative** : scan des seules images
   sandbox (Docker Scout/Trivy) — documenté dans les deux README.
6. **Docker absent hors CI = dégradé non bloquant** (exit 0 si config cohérente) ;
   Docker présent mais image non vérifiée = exit 1 (comportement images conservé).

## Preuve

- `node scripts/ci/guard-env-example.mjs` → PASS ; `--self-test` → exit 1 (dérives bloquées).
- `runtime:check -- --json` : démo → exit 0 `stub` ; `J10_WORKER_MODE=dedicated` sans
  `wired` → exit 1 avec problème `RUNTIME_NOT_WIRED` ; `wired` + Mongo 8.0 + migration
  010 → exit 0 `local`/`wired`.
- CI : job `j10-gate0-validation` (mongo:8.0 + migration 010 + les 3 assertions
  `runtime:check` + jest `j10-gate0-activate-guard` 422/200) ; job `j10-env-example-gate`.

## Risques résiduels

- Mode prod réel (worker dédié + egress) reste à prouver par l'opérateur staging :
  `GATE-0-VALIDATION.md` section Mode 3 laissée « ⏳ à remplir par l'opérateur ».
- Le driver `mongodb` est résolu paresseusement dans `runtime-utils.cjs` ; s'il est
  absent, `mongo.status = "unknown"` (non bloquant hors prod).
