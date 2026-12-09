# Erreur / warning 2026-12-09 — `[MONGOOSE] Warning: the 'new' option ... is deprecated` (post mongoose 9)

**Signalé par** : QA/déploiement après merge de US-INFRA-01 (#115) — au lancement de
`npm run dev`, le backend émet à chaque appel :

```
(node:XXXXX) [MONGOOSE] Warning: mongoose: the `new` option for `findOneAndUpdate()` and
`findOneAndReplace()` is deprecated. Use `returnDocument: 'after'` instead.
```

## Analyse

- Sous **mongoose 9.13.3** (driver 7.9.1), l'option `new: true|false` des requêtes
  `findOneAndUpdate()` / `findOneAndReplace()` / `findByIdAndUpdate()` est **dépréciée**
  (warning runtime à chaque appel). `returnDocument: 'after'` est l'alias moderne,
  supporté depuis mongoose 6 — **sémantiquement identique** (`new: true` ⇔
  `returnDocument: 'after'`, `new: false` ⇔ `'before'`).
- Recensement : **35 occurrences** de `new: true` dans 16 fichiers de `backend/src`
  (services, repositories, routes, contrôleur, j10 — + 2 assertions mock dans
  `UserRepository.test.ts`). Aucune occurrence hors contexte update (vérifié
  automatiquement : chaque `new:` est dans les options d'un appel
  `findOneAndUpdate|findOneAndReplace|findByIdAndUpdate`). Aucun `new: false`, aucun
  `useNewUrlParser`/`useUnifiedTopology`/`useCreateIndex`/`useFindAndModify`, aucun
  appel legacy `Model.update()`/`remove()`/`count()` (les `.update(` restants sont du
  `crypto.createHash().update()`).
- Reproduction locale (mongoose 9.13.3 + mongod 8.0 memory) : le warning est bien émis
  avec `{ new: true }` et **absent** avec `{ returnDocument: 'after' }` ; le document
  retourné est bien le document post-update (v=3) → sémantique conservée.

## Résolution (2026-12-09, sur main)

- Remplacement systématique `new: true` → `returnDocument: 'after'` (35 sites, 16
  fichiers, diff 1:1 ligne à ligne).
- **Garde-fou CI** : `scripts/ci/guard-no-mongoose-new-option.mjs` (scan `backend/src`,
  bloque `new: true|false` et les options de connexion supprimées ; `--self-test` avec
  dérive contrôlée → exit 1 attendu) + job CI `mongoose-no-new-option-gate`
  (`mongoose-no-new-option-gate` dans ci.yml, self-test compris) → toute réintroduction
  bloque la CI.

## Vérifications

- `node scripts/ci/guard-no-mongoose-new-option.mjs` → PASS exit 0 ; `--self-test` → OK exit 1.
- `tsc --noEmit` backend = 0 erreur (mongoose 9.13.3 installé localement).
- Tests ciblés (mongod 8.0 memory, mongoose 9.13.3) : **30/30 suites, 301 tests passés /
  0 échoué** (repositories, runs-command, user-tool-run ± retention, lease, orchestrator,
  supervised-attempt, workflowsV2Graph, j10 complet, self-healing, workspaces, routes
  media/agent/j10…).
- La CI (job `mongoose-no-new-option-gate` + suites Mongo) valide au head.

## Leçon retenue (à propager)

À chaque **major mongoose**, auditer non seulement les breaking changes (hooks `next`,
`updatePipeline`, typings `id` — voir insight US-INFRA-01) mais aussi les **options
dépréciées qui n'émettent qu'un warning runtime** (`new:` ici) : grep systématique +
garde-fou CI, car ils n'apparaissent qu'au `npm run dev`, pas en CI.

## Note de process

US-J10-16 a été lancée avant cette stabilisation de main post-mongoose-9 : sa revue
sera faite uniquement après rebase de sa branche sur ce main propre + PR + CI verte au
head (insight-19).
