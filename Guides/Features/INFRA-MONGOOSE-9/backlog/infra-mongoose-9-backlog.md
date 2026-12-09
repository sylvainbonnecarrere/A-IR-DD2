# Backlog — INFRA-MONGOOSE-9 (jalon infra, 2026-12-08)

## US-INFRA-01 — Migration Mongoose 8 → 9.13.3 (driver mongodb ≥ 7.8.0)

- **Agents** : `@15-architecte-bdd-j10` (lead) + `@03-backend` + `@01-architecte-applicatif`.
- **Criticité** : critique sécurité (2 advisories CRITICAL, risques acceptés à péremption 2026-12-31).
- **Dépendances** : aucune feature ; branche de départ = `dependabot/npm_and_yarn/backend/multi-0c621b435c` (PR #111) mergée dans `feat/infra-mongoose-9`.
- **Risques** : breaking changes mongoose 9 (connect options, callbacks, `strictQuery`, index builds) ; lockfile dual-npm à régénérer proprement ; CI Node 24.22.1.
- **Impacts/tests** : suite backend complète verte en CI (Mongo service) ; `npm run migrate:*` rejoués ; `guard-j10-terminology`, `guard-agent-turn-isolation`, audit gates, CodeQL, zero-secret gates restent PASS ; `npm audit` ne montre plus GHSA-qmhq-mh7j-xr7c ni GHSA-77w5-j825-v4qm sur mongodb/mongoose.
- **Critères d'acceptation** : mongoose 9.13.3 locké (driver ≥ 7.8.0) ; lockfiles dual-npm OK (gate) ; backend tests Mongo 100 % verts ; les 2 entrées retirées de `ACCEPTED_RISK_ADVISORIES` + self-test mis à jour ; runbook migration/rollback ; **QA testable** : NON (infra) mais scénarios de smoke déclarés.
- **État** : ✅ migration livrée en PR sur `feat/infra-mongoose-9` (2026-12-09) — ✅ **mergée PR #115** (`2d65d72` sur main, 2026-12-09 21:13 UTC) — voir Handoff ci-dessous.

## État d'avancement — US-INFRA-01 (2026-12-09)

- ✅ Bump `mongoose@^9.13.3` (via PR #111 mergée) ; lockfile régénéré sous **npm 10** puis
  validé `npm ci --dry-run` sous **npm 10 + npm 11** (racine + backend) — driver
  `mongodb 7.9.1 ≥ 7.8.0`, lockfileVersion 3.
- ✅ Breaking changes traités : hooks `pre('save')`/`pre('validate')` réécrits en `async`
  sans `next` (`User.model.ts`, `MediaReference.model.ts`) ; virtual `id` re-déclaré
  `id: string` sur `IUser`/`IWorkflow`/`IAgentInstance`/`IAgentPrototype` (présent au
  runtime, retiré des typings mongoose 9) ; `CreateWorkflowInstanceUseCase` paramétré en
  `Array<Partial<…>>` (accepte `Model.create` mongoose 9 sans `any`) ; fixtures de test
  (`as const` enums, `null`→`undefined` ObjectId). Ratchet hygiène stable 0→0.
  Contrats `backend/src/domain/` inchangés. `tsc --noEmit` = **0 erreur**.
- ✅ `npm audit` backend : **0 high / 0 critical**, plus aucune trace de
  GHSA-qmhq-mh7j-xr7c ni GHSA-77w5-j825-v4qm → les 2 entrées retirées de
  `ACCEPTED_RISK_ADVISORIES` (liste vide) + self-test mis à jour ; gate **root + backend PASS**.
- ✅ Guards locaux PASS : `guard-j10-terminology`, `guard-agent-turn-isolation`,
  `guard-no-sourcemaps`, prettier sur fichiers modifiés.
- ✅ Runbook : `Guides/Features/INFRA-MONGOOSE-9/runbook-mongoose-9.md` (procédure,
  rollback = revert bump + lockfile, points de vigilance, smoke déclarés).
- ✅ Insight : `Guides/Features/INFRA-MONGOOSE-9/insight/insight-us-infra-01-mongoose-9.md`.
- ✅ CI verte au head PR `b03d3757` : runs `48403941207` (CI) + `48403941175` (Security)
  `completed success`, suite GitHub Advanced Security (CodeQL) `success` — `gh pr checks 115` : **27 pass / 1 skipping** (nightly by design). Validation locale Vibe (mongod 8.0 memory) : 16/16 suites anciennement en échec → 193 passed / 0 failed, batch j10+routes+domain 31/31 (355 tests), tsc 0, audit-gate self-test OK, `npm audit --package-lock-only` 0 high/critical.
- **Historique CI** : head `5fa4596` → 25/26 checks PASS, seul `Backend Tests With Mongo`
  en échec : (a) `mongoose.connect()` hang sous Jest = NODE-7832 (driver ≥ 7.6, `import('os')`
  dynamique) → contournement `runtimeAdapters: { os }` dans `setup.ts` + test replica ;
  images service Mongo `mongo:6.0` → `mongo:8.0` (commit c42c4ae) ; (b) 109 tests en échec
  « Cannot pass an array to query updates » → `updatePipeline: true` sur les 7 updates
  pipeline modèle (commit `ec21b5f`). Head `26c6a0e` : check-suite CI en `queued` — aucune
  exécution GitHub Actions démarrée dans le dépôt depuis 14:25 UTC (blocage plateforme).

## Handoff US-INFRA-01 (2026-12-09)

Branche `feat/infra-mongoose-9` = `main` + PR #111 (dependabot multi-0c621b435c).
Livraison par **PR dès le 1er push** ; « livré » seulement quand la CI est verte au head.

**Preuve `npm audit` (backend, 2026-12-09)** :
`{"info":0,"low":0,"moderate":17,"high":0,"critical":0,"total":17}` — 0 GHSA cible
(GHSA-qmhq-mh7j-xr7c / GHSA-77w5-j825-v4qm absentes), 17 moderate = chaîne picomatch
withdrawn (GHSA-fc5q-39xc-vjpf, gérée par `WITHDRAWN_ADVISORIES`). Gate :
`node scripts/ci/audit-gate.mjs --prefix backend` → **PASS**, self-test OK.

**Vérifications locales** : `npx tsc --noEmit` 0 erreur ; `npm ci --dry-run` npm@10 et
npm@11 × racine/backend OK ; `node scripts/ci/audit-gate.mjs --self-test` OK.

**Smoke déclarés (CI)** : démarrage serveur + création/lecture workflow, run J10
(queue à leases, `withGraphTransaction`, TTL 30 j), `npm run migrate:*` rejoués 2×.

**Rollback** : revert du bump `package.json` + `package-lock.json` (mongoose 8) et
ré-ajout des 2 entrées `ACCEPTED_RISK_ADVISORIES` — aucune migration de données requise.

## §10 — Évaluation des insights (merge)

| Date | Sujet | Évaluation | Décision |
|---|---|---|---|
| 2026-12-08 | Création du jalon (audit-gate `ACCEPTED_RISK_ADVISORIES`, échéance 2026-12-31, PR #111 prête) | conforme | GO — lancer `us-infra-01.prompt.md` |
| 2026-12-09 | Insight migration mongoose 9 (`insight/insight-us-infra-01-mongoose-9.md`) : virtual `id` runtime-vs-types, hooks sans `next`, `create()` strict, `updatePipeline: true` (driver 7), NODE-7832 sous Jest, lockfile régénéré sous npm 10 | conforme | GO — merger avec la PR US-INFRA-01 |
| 2026-12-09 | Revue Vibe PR #115 : `npm audit --package-lock-only` sur le lock de la branche = **0 crit/high**, mongoose 9.13.3 + driver 7.9.1 lockés, `ACCEPTED_RISK_ADVISORIES` vidée + self-test OK (vérifié localement : self-test OK, 17 moderate = chaîne picomatch withdrawn). **MAIS** CI Backend Tests With Mongo en échec (timeout 30 min) : handshake driver 7.9.1 ↔ serveur mongo:6.0 en boucle. Correctif poussé sur la branche : `mongo:6.0` → `mongo:8.0` dans ci.yml/runtime.yml/deploy.yml (5 services de test/gates uniquement) + runbook : prérequis serveur ≥ 7.0, prod externe à vérifier avant rollout | en revue | bloquant avant merge |
| 2026-12-09 (suite) | PR #115 après correctif mongo:8.0 + `updatePipeline: true` (agent, commit `ec21b5f`) : 184 × « Cannot pass an array to query updates » résolus. Revue Vibe suite : **2 tests restaient en échec** (POST /v2/nodes, DELETE /v2/edges → 500) — cause racine driver ≥ 7 : l'erreur transaction-sur-standalone est enveloppée (`originalError`, message « does not support retryable writes ») et `isTransactionUnsupported` ne la matchait plus → repli standalone US-J10-15 inopérant. **Fix Vibe `e3c51ff`** : le helper déroule `originalError`/`errorResponse` et matche aussi le message retryable-writes. Rejoué localement (mongod 8.0 memory, branche head) : **16/16 suites CI en échec passent — 193 passed / 0 failed**, tsc 0. Contrat `domain/` inchangé (0 fichier). CI au head PR : en attente — la PR est en **draft** (aucun run `pull_request` depuis 15:40 ; commit vide `4ec992e` poussé pour re-déclencher, sans effet tant que draft) → à passer « ready for review » pour lancer la CI au head | conforme | **VALIDÉ localement** — merge après CI verte au head (insight-19) |
| 2026-12-09 | Revue finale PR #115 (head `b03d3757`) : PR passée « ready for review » (les runs `pull_request` ne se déclenchaient plus depuis 15:40 car la PR était en draft — commit vide `4ec992e` sans effet, `gh pr ready` a débloqué). CI verte au head : runs `48403941207` (CI) + `48403941175` (Security) success, **suite GitHub Advanced Security CodeQL success** (27 pass / 1 skipping nightly). Correctifs revue Vibe poussés sur la branche : `e3c51ff` (isTransactionUnsupported déroule `originalError`/`errorResponse` — driver 7 enveloppe l'erreur standalone « retryable writes », repli US-J10-15 restauré, 2 tests 500→OK) et `9efc27a`/`b03d375` (guards `typeof === 'string'` sur `executionId`/`expectedCode` — barrières reconnues par js/sql-injection, la valeur zod safeParse reste taintée pour CodeQL ; alerte « new on PR » due au reformatage du fichier). Validation locale Vibe (mongod 8.0 memory) : 16/16 suites CI en échec → 193 passed/0 failed ; j10+routes+domain 31/31 (355 tests) ; tsc 0 ; `domain/` inchangé (0 fichier) ; audit-gate self-test OK ; `npm audit --package-lock-only` 0 high/critical (17 moderate = chaîne picomatch withdrawn). `insight-us-infra-01-mongoose-9.md` évalué — règles NOTÉES : (a) ne jamais livrer un lockfile régénéré uniquement sous npm 11 (gate dual-npm) ; (b) à chaque major mongoose, grep `function(next`/`next(` + updates en tableau (`updatePipeline: true`) + virtual `id` runtime-vs-types ; (c) sous Jest le driver ≥ 7.6 a besoin de `runtimeAdapters: { os }` (NODE-7832) ; (d) driver ≥ 7.9 exige un serveur ≥ 7.0 (handshake) — images CI `mongo:8.0`, **prod externe ≥ 7.0 à vérifier avant rollout** (runbook) ; (e) les commentaires `// codeql[...]` ne sont honorés que par notre job (packs AlertSuppression.ql) — le code scanning par défaut (suite Advanced Security) les ignore → préférer une vraie barrière de type quand c'est possible, sinon dismissal manuel | conforme | **VALIDÉ — mergé #115 (`2d65d72`)**. PR #111 fermée (supersédée). Reste : vérif prod Mongo ≥ 7.0 avant rollout + dismissal manuel des 3 FP CodeQL runWorkspace (US-J10-04) toujours en attente côté responsable |
| 2026-12-09 | Correctif post-merge (signalé au déploiement) : warning runtime mongoose 9 `the 'new' option ... is deprecated. Use 'returnDocument: 'after''` à chaque findOneAndUpdate — 35 occurrences `new: true` dans 16 fichiers de `backend/src` (vérifié : toutes en contexte update, aucun `new: false`, aucune option de connexion supprimée, aucun `Model.update()/remove()/count()` legacy). Remplacées par `returnDocument: 'after'` (alias identique depuis mongoose 6 ; repro locale mongoose 9.13.3 : warning émis avec `new:true`, absent avec `returnDocument`, doc post-update retourné). Garde-fou CI `scripts/ci/guard-no-mongoose-new-option.mjs` + job `mongoose-no-new-option-gate` (self-test exit 1 contrôlé). Validation locale (mongod 8.0 memory, mongoose 9.13.3) : 30/30 suites, 301 tests passés/0 échoué ; tsc 0 ; guard PASS + self-test OK. Doc : `erreurs/2026-12-09-warning-mongoose-option-new-depreciee.md`. Règle NOTÉE : à chaque major mongoose, auditer aussi les options dépréciées qui ne warn qu'au runtime (grep + gate CI) — elles n'apparaissent pas en CI | conforme | **RÉSOLU sur main** — US-J10-16 lancée avant cette stabilisation : revue de sa PR seulement après rebase sur ce main + CI verte au head |
