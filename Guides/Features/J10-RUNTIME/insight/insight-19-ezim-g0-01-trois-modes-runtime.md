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

## Retour d'expérience CI (run 50133861506, job `j10-gate0-validation`)

**Échec constaté** : step « Mode démo » exit 1. Cause racine : sur le runner GitHub,
Docker est disponible mais les images runtime ne sont pas buildées → l'ancien
critère « image non vérifiée = exit 1 » dominait le diagnostic de configuration.

**Correction appliquée** : une image **absente** est désormais `degraded` non
bloquante (build via `runtime:setup`) ; une image **présente mais non vérifiée**
reste `unhealthy` → exit 1 (comportement conservé) ; Docker présent mais
exécution non prête → exit 1. Le exit code reflète donc bien le contrat Gate 0 :
« exit 1 sur config applicative incohérente avec le mode déclaré », et non plus
l'état des images sandbox. Aucun autre job CI n'utilisait `runtime:check`.

**Second échec (même job, run 50139425645)** : `npm run runtime:check -- --json >
fichier` capturait le banner npm (`> llm-agent-workflow-backend@…`) dans le JSON.
Correction : le job CI appelle directement `node backend/scripts/runtime/check-runtime.cjs --json`.

**Troisième échec (run 50140583130)** : le banner `◇ injected …` de dotenv v17
(stdout) polluait encore la redirection JSON. Correction : `dotenv.config({ quiet: true })`
dans `runtime-utils.cjs` — la sortie `--json` des scripts CLI est désormais pure.

**Quatrième échec (run 50141766366, step « Mode local réel »)** : `require('mongodb')`
depuis le script CJS échouait — le driver n'est pas hoisté à `backend/node_modules`
mais imbriqué sous `mongoose/node_modules`. Correction : résolution via
`createRequire(require.resolve('mongoose/package.json'))`. Vérifié localement
(mongodb-memory-server 8.3.16 → `mongo.status:"ok"`).

**Cinquième échec (run 50143410674, step Jest du job)** : la config jest inline du
job omettait `setupFilesAfterEnv` (`src/__tests__/setup.ts`) → pas de connexion
mongoose, timeout de hook à 5 s. Correction : `setupFilesAfterEnv` ajouté à la
config inline + `afterAll` défensif dans le test. Les 3 steps `runtime:check`
(démo / prod incohérent / wired+Mongo) passaient déjà à ce stade.

**Propositions d'amélioration** (à arbitrer par @09) :
1. Distinguer explicitement dans le payload JSON deux verdicts : `app.coherent`
   (config Gate 0) et `images.ready` (exécution sandbox), avec un flag CLI
   `--strict-images` pour restaurer l'ancien exit 1 sur images manquantes quand
   on veut valider un poste d'exécution complet.
2. Faire echo du mode détecté en première ligne du rapport texte
   (`Mode runtime: demo (stub) — …`) pour qu'un opérateur voie le mode sans
   lire le JSON.
3. Envisager un healthcheck CI dédié « images prêtes » (`runtime:setup` +
   vérification) séparé du gate de configuration, afin que `j10-gate0-validation`
   reste rapide et ciblé.
