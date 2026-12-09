# Prompt Vibe — US-INFRA-01 : Migration Mongoose 8 → 9.13.3 (jalon infra, échéance 2026-12-31)

> Branche : `feat/infra-mongoose-9` depuis `main`, **avec la branche dependabot mergée dedans**
> (`dependabot/npm_and_yarn/backend/multi-0c621b435c`, PR #111 — bump mongodb+mongoose).
> Agents : **`@15-architecte-bdd-j10`** (lead) + **`@03-backend`** + **`@01-architecte-applicatif`**.
> **QA-testable : NON** (infra) — mais suite backend complète Mongo verte + smoke déclarés.

## 0. Contexte — pourquoi maintenant

2 advisories **CRITICAL** driver `mongodb < 7.8.0` embarqué par mongoose 8 (lock 6.20.0) :
GHSA-qmhq-mh7j-xr7c (SRV — non exploitable ici, URIs `mongodb://` uniquement) et
GHSA-77w5-j825-v4qm (timeout). Aucun fix dans la ligne mongoose 8 ; fix = **mongoose 9.13.3**.
Les 2 advisories sont en risques acceptés à péremption dans `scripts/ci/audit-gate.mjs`
(`ACCEPTED_RISK_ADVISORIES`, expiresOn **2026-12-31** — le gate échoue après). Ne JAMAIS
pousser directement sur main : PR dès le 1er push + attente CI verte au head.

## 1. Mission

1. **Bump** : `backend/package.json` mongoose → `^9.13.3` (vérifier que le lock embarque
   `mongodb >= 7.8.0`). Régénérer `backend/package-lock.json` proprement et **vérifier le
   dual-npm** (lockfile utilisable par npm 10 ET npm 11 — gate `lockfile-dual-npm-ci`) :
   si npm 11 écrit des champs inconnus de npm 10, régénérer sous npm 10 comme à l'accoutumée
   (`69bee5a`).
2. **Breaking changes mongoose 9** : connect options (`useNewUrlParser`/`useUnifiedTopology`
   supprimés…), callbacks retirés → async/await, `strictQuery`, construction d'index
   (`syncIndexes`), `autoIndex`, typings `HydratedDocument`, etc. Grepper tout le backend.
   Les contrats `backend/src/domain/` restent purs et inchangés (lecture seule).
3. **Tests** : suite backend **complète** verte en CI (service Mongo) — incluant
   `src/services/j10` (queue à leases, transactions `withGraphTransaction`, TTL 30 j),
   les migrations `npm run migrate:*` rejouées 2× (idempotence), et un smoke
   (démarrage serveur + création/lecture workflow/run).
4. **Gate audit** : une fois `npm audit` sans les 2 GHSA sur mongodb/mongoose → **retirer les
   2 entrées de `ACCEPTED_RISK_ADVISORIES`** dans `scripts/ci/audit-gate.mjs`, mettre à jour le
   self-test (les cas acceptés/expirés), gate root+backend PASS.
5. **Runbook** : `Guides/Features/INFRA-MONGOOSE-9/runbook-mongoose-9.md` (procédure, rollback
   = revert du bump + lockfile, points de vigilance).
6. Tous les gates existants restent PASS (terminology, agentTurn isolation, zero-secret,
   CSP, CodeQL…).

## 2. Règles

- tsc 0 ; prettier sur les fichiers modifiés uniquement ; سن keine donnonnée modifiée en prod
  sans migration idempotente. Scénarios de smoke déclarés dans le rapport.

## 3. Rapport obligatoire

Backlog `Guides/Features/INFRA-MONGOOSE-9/backlog/infra-mongoose-9-backlog.md` → US-INFRA-01 :
`État d'avancement` + **`Handoff US-INFRA-01`** + preuve `npm audit` (0 GHSA cible) + CI verte.

> **Livraison** : PR dès le 1er push ; CI verte constatée au head (`gh pr checks <N>`) avant
> « livré » ; ≥1 insight dans `Guides/Features/INFRA-MONGOOSE-9/insight/`.
