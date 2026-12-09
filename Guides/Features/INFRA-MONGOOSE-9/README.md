# INFRA-MONGOOSE-9 — Jalon infra : migration Mongoose 8 → 9 (driver mongodb ≥ 7.8.0)

## Pourquoi (2026-12-08)

Deux advisories **CRITICAL** sur le driver `mongodb < 7.8.0` embarqué par mongoose 8
(lock : mongodb 6.20.0) :

- **GHSA-qmhq-mh7j-xr7c** — validation SRV pouvant rediriger le trafic hors du domaine
  attendu (non exploitable ici : URIs `mongodb://` uniquement, aucun `+srv`).
- **GHSA-77w5-j825-v4qm** — un timeout peut renvoyer les réponses d'une autre opération.

Aucun correctif dans la ligne mongoose 8 ; le fix upstream est **mongoose 9.13.3**
(driver mongodb ≥ 7.8.0, semver major). Les 2 advisories sont en **risques acceptés à
péremption** dans `scripts/ci/audit-gate.mjs` (`ACCEPTED_RISK_ADVISORIES`, `expiresOn`
**2026-12-31** — le gate échoue si une entrée expire). PR dependabot prête : **#111**
(branche `dependabot/npm_and_yarn/backend/multi-0c621b435c`).

## Périmètre

- `backend/package.json` + `backend/package-lock.json` : mongoose ^9.13.3 (driver mongodb ≥ 7.8.0).
- Breaking changes mongoose 9 à traiter (connect options, `strictQuery`, callbacks, index builds…).
- Lockfiles **dual-npm** (regénérés sous npm 10 ET vérifiés npm 11 — gate `lockfile-dual-npm-ci`).
- Suite backend complète verte en CI (Mongo), migrations `npm run migrate:*` rejouées, runbook.
- Une fois la CI verte : **retirer les 2 entrées de `ACCEPTED_RISK_ADVISORIES`** (le gate redevient strict) + self-test à jour.
- Hors périmètre : contrats `backend/src/domain/` (purs, inchangés), front (inchangé).

## Dossiers

- `backlog/infra-mongoose-9-backlog.md` — US-INFRA-01 au format méthodologie + §10.
- `backlog/prompts-vibe/us-infra-01.prompt.md` — prompt prêt à lancer.
- `runbook-mongoose-9.md` — procédure de migration/rollback (à remplir par l'agent).
- `insight/` — ≥1 insight déposé par l'agent.
