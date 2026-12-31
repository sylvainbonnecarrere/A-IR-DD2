# Insight-54 — Dette deps : advisories `ws` + `js-yaml` corrigées sans allowlist

**Contexte :** arbitrage propriétaire (PR #203, commentaire 8238202479) — US
dette deps séparée. 3 advisories high publiées le 2026-12-30. Branche
`vibe/j10-dette-deps-ws`. Voir `backlog/recommandations-dette-deps-2026-12-31.md`.

## §10 — Règles notées (réutilisables)

### 1. Une advisory de transitive = chercher le pin, pas la range

- Les advisories `ws`/`js-yaml` ne étaient **pas** corrigeables par
  `npm update` seul : les overrides `package.json` figeaient `"ws": "8.23.1"`
  en **version exacte**, court-circuitant les ranges permissifs des dependants.
- **Règle :** quand `npm audit` signale une transitive alors que
  `npm update <pkg>` ne la fait pas bouger → inspecter les `overrides`
  (`npm ls <pkg>` montre le marqueur `overridden`). Le correctif = bump de
  l'override + `npm install`, pas une modif des dependants.

### 2. Transitive sans override : update dans la range suffit

- `js-yaml` root n'avait **pas** d'override : les dependants
  (`@eslint/eslintrc@^4.3.2`, `@istanbuljs/load-nyc-config@^3.13.1`) acceptent
  les correctifs — `npm update js-yaml` a suffixé 4.3.2→4.3.3 et 3.15.2→3.15.3
  **sans changer de majeur**. Préférer ça à un override global qui forcerait
  un majeur sur tous les dependants.

### 3. Gate audit : corriger plutôt qu'allowlister

- La gate `audit-gate.mjs` est stricte au seuil `high` (tout high/critical =
  exit 1), allowlist = withdrawn/accepted-risk **tracés**. Après correctif :
  **0 high / 0 critical** root + backend, gate PASS des deux côtés, allowlist
  intacte. Les moderate restants (20 root / 17 backend) sont sous seuil.
- **Hygiene de suivi :** après merge sur `main`, les branches de PR ouvertes
  avec locks non corrigés doivent **merger `origin/main`** pour repasser les
  audits verts (PR #203, #193 notamment) — à tracer dans le handoff.

### Leçons

- `npm audit fix` à l'aveugle risque d'élargir le diff à des moderates sans
  lien — préférer des correctifs **ciblés** (override ws + `npm update
  js-yaml`) et vérifier le diff des locks package par package.
- Commandes de non-régression backend alignées sur la CI :
  `jest --runInBand --forceExit` — **sans `--forceExit`, jest reste bloqué sur
  les handles ouverts** (Mongo/socket.io) même quand les tests sont verts.
