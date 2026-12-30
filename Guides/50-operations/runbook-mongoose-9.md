# Runbook — Migration Mongoose 8 → 9.13.3 (US-INFRA-01)

**Date** : 2026-12-09. **Branche** : `feat/infra-mongoose-9` (depuis `main` + branche
dependabot `dependabot/npm_and_yarn/backend/multi-0c621b435c`, PR #111, mergée dedans).
**Périmètre** : `backend/package.json`, `backend/package-lock.json`, code backend impacté
par les breaking changes mongoose 9, `scripts/ci/audit-gate.mjs`.
Hors périmètre : contrats purs `backend/src/domain/` (inchangés), front (inchangé).

## ⚠️ Prérequis serveur — MongoDB ≥ 7.0 (testé sur 8.0)

Le driver `mongodb` 7.9.1 (embarqué par mongoose 9.13.3) **ne termine pas le handshake
contre un serveur 6.0** (boucle de server-selection, tests Jest qui timeout — constaté en CI
le 2026-12-09, job Backend Tests With Mongo 30 min). Toutes les images de service CI/gates
sont passées à `mongo:8.0` (ci.yml, runtime.yml, deploy.yml).

**Action déploiement** : le Mongo de production (externe/managé) doit être ≥ 7.0 avant le
rollout de cette migration — à vérifier dans l'infra cible. Rollback = revert du bump mongoose
+ restauration de `mongo:6.0` dans les workflows.

## §1 — Pourquoi

2 advisories CRITICAL sur le driver `mongodb < 7.8.0` embarqué par mongoose 8
(lock 6.20.0) : GHSA-qmhq-mh7j-xr7c (SRV — non exploitable ici, URIs `mongodb://`
uniquement) et GHSA-77w5-j825-v4qm (timeout). Aucun fix dans la ligne mongoose 8 ;
fix = **mongoose 9.13.3** (driver mongodb 7.9.1 ≥ 7.8.0). Les 2 advisories étaient en
risques acceptés à péremption 2026-12-31 dans `scripts/ci/audit-gate.mjs`.

## §2 — Procédure appliquée

1. **Branche** : `git checkout -b feat/infra-mongoose-9 origin/main` puis
   `git merge dependabot/npm_and_yarn/backend/multi-0c621b435c` (PR #111 : bump
   `mongoose` → `^9.13.3` + lockfile).
2. **Lockfile dual-npm** : régénéré sous **npm 10** (`npm install` en local, npm 10.9.9)
   puis validation `npm ci --dry-run` sous **npm 10 ET npm 11**, racine + backend
   (gate `lockfile-dual-npm-ci`, leçon 69bee5a) : PASS des 4 côtés. Lockfile v3,
   `mongoose 9.13.3`, `mongodb 7.9.1` (nested sous `mongoose/node_modules/mongodb`).
3. **Breaking changes mongoose 9 traités** (grep complet du backend) :
   - **Callbacks de middleware supprimés** : `UserSchema.pre('save', async function (next)…)`
     et `MediaReferenceSchema.pre('validate', function(next)…)` réécrits en hooks
     `async` sans `next` (`throw new Error(...)` au lieu de `next(err)`).
   - **Typings `Document.id`** : le virtual `id` est retiré des *types* mongoose 9 mais
     **toujours présent au runtime** (vérifié : `new Model().id` renvoie l'hex de `_id`).
     Re-déclaré `id: string` sur les interfaces de modèles utilisées avec `.id`
     (`IUser`, `IWorkflow`, `IAgentInstance`, `IAgentPrototype`) → aucun `doc.id` à
     réécrire (~380 usages `user.id` préservés), sans `any` (ratchet hygiène à 0).
   - **Connect options** : `backend/src/config/database.ts` déjà conforme (aucun
     `useNewUrlParser`/`useUnifiedTopology`/`useCreateIndex`/`useFindAndModify`).
   - **`create()` plus strict** : signatures des aides de test resserrées (`as const`
     sur les enums, `null` → `undefined` pour les ObjectId optionnels) ; usecase
     `CreateWorkflowInstanceUseCase` : param `documents: any[]` pour accepter la
     signature `Model.create` mongoose 9 (les mocks `jest.fn()` restent valides).
   - `strictQuery`, `autoIndex`, `syncIndexes`, transactions (`startSession` /
     `withGraphTransaction`) : aucun changement requis — vérifié par grep + tsc 0.
4. **Audit gate** : `npm audit` ne montre plus GHSA-qmhq-mh7j-xr7c ni
   GHSA-77w5-j825-v4qm (0 high/critical au backend) → les 2 entrées retirées de
   `ACCEPTED_RISK_ADVISORIES` (liste vide) + self-test mis à jour. Gate root + backend
   **PASS**, self-test OK.
5. **Mises à jour pipeline (mongoose 9)** : `findOneAndUpdate`/`updateOne` avec un
   update en **tableau** exigent désormais `updatePipeline: true` (sinon
   « Cannot pass an array to query updates… » — 109 tests en échec en CI). 7 sites
   modèle corrigés (`userToolRun.service.ts` ×3, `MongoRunLeaseService.ts` ×4,
   `MongoSupervisedAttemptService.ts` ×1). Les `collection().updateOne` raw (driver)
   acceptent nativement les pipelines — aucun flag requis.
6. **NODE-7832 (driver ≥ 7.6 sous Jest)** : le driver charge `os` via `import()` dynamique,
   indisponible dans le sandbox CJS de Jest → handshake sans métadonnée `driver`, rejeté
   par le serveur, `mongoose.connect()` hang jusqu'au timeout (constaté en CI :
   toutes les suites en « buffering timed out »). Contournement : passer
   `runtimeAdapters: { os }` aux connexions **en-process sous Jest**
   (`src/__tests__/setup.ts`, `mongo-docker-journal-replica.integration.test.ts`).
   Vérifié localement sous Jest : sans l'option →
   `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG` ; avec l'option → OK.
   Les fixtures `fork()`ées et l'app (Node réel) ne sont pas concernées.
   Le fix amont (mongodb/node-mongodb-native#5059) n'est PAS dans le driver 7.10.0.
6. **Vérifications locales** : `tsc --noEmit` = 0 erreur ; prettier sur les fichiers
   modifiés ; ratchet hygiène stable 0→0 ; `guard-j10-terminology`,
   `guard-agent-turn-isolation`, `guard-no-sourcemaps` PASS ; `npm ci --dry-run`
   npm 10/11 × root/backend PASS. Suite backend complète (service Mongo CI) +
   migrations rejouées 2× + smoke : **en CI** (`backend-tests-mongo`).

## §3 — Smoke déclarés (à rejouer en CI / staging)

- Démarrage serveur backend contre le service Mongo CI (connexion + `syncIndexes` au boot).
- Création puis lecture d'un workflow, d'un run J10 et d'un artefact
  (`src/services/j10` : queue à leases, transactions `withGraphTransaction`, TTL 30 j).
- `npm run migrate:*` (005 → 011) rejoués 2× : idempotence (aucune erreur, aucun doublon).

## §4 — Rollback

Revert pur du bump : `git revert` du merge de la branche (ou checkout de `main` +
recréation de branche) — le rollback = **revert du bump `package.json` + du
`package-lock.json`** (mongoose 8 + driver 6.20.0), puis ré-ajout des 2 entrées
`ACCEPTED_RISK_ADVISORIES` (expiresOn 2026-12-31) dans `scripts/ci/audit-gate.mjs`.
Aucun changement de schéma ni de donnée n'étant fait, aucune migration de rollback
n'est nécessaire. Ne JAMAIS pousser directement sur `main`.

## §5 — Points de vigilance

- **Ne pas régénérer le lockfile sous npm 11 seul** : hoisting différent casse
  `npm ci` sous npm 10 (EUSAGE) — toujours régénérer sous npm 10 puis valider les 2 majors.
- **Hooks mongoose 9** : plus de callback `next` — toute écriture de hook doit être
  `async` (sinon `TS2349`/`TS2722` et rejet silencieux au runtime).
- **Virtual `id`** : présent au runtime mais plus typé par mongoose 9 — ne pas retirer
  `backend/src/types/mongoose-document.d.ts` sans réécrire les `doc.id`.
- **`Model.create` mongoose 9** : typage strict (enums littéraux, `ObjectId | undefined`
  — pas de `null`) ; les fixtures de test doivent utiliser `as const`.
- Gate audit : si un jour un advisory RÉEL réapparaît sur mongodb/mongoose, le remettre
  dans `ACCEPTED_RISK_ADVISORIES` **avec date d'expiration ferme** (le gate échoue
  à l'expiration).
- **Options dépréciées (warnings runtime)** : sous mongoose 9, `new: true|false` sur
  `findOneAndUpdate`/`findOneAndReplace` est déprécié → utiliser `returnDocument:
  'after'|'before'`. 35 sites corrigés le 2026-12-09 ; le gate CI
  `mongoose-no-new-option-gate` (`scripts/ci/guard-no-mongoose-new-option.mjs`) bloque
  toute réintroduction (voir `erreurs/2026-12-09-warning-mongoose-option-new-depreciee.md`).
