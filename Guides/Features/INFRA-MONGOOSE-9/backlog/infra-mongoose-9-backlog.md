# Backlog — INFRA-MONGOOSE-9 (jalon infra, 2026-12-08)

## US-INFRA-01 — Migration Mongoose 8 → 9.13.3 (driver mongodb ≥ 7.8.0)

- **Agents** : `@15-architecte-bdd-j10` (lead) + `@03-backend` + `@01-architecte-applicatif`.
- **Criticité** : critique sécurité (2 advisories CRITICAL, risques acceptés à péremption 2026-12-31).
- **Dépendances** : aucune feature ; branche de départ = `dependabot/npm_and_yarn/backend/multi-0c621b435c` (PR #111) mergée dans `feat/infra-mongoose-9`.
- **Risques** : breaking changes mongoose 9 (connect options, callbacks, `strictQuery`, index builds) ; lockfile dual-npm à régénérer proprement ; CI Node 24.22.1.
- **Impacts/tests** : suite backend complète verte en CI (Mongo service) ; `npm run migrate:*` rejoués ; `guard-j10-terminology`, `guard-agent-turn-isolation`, audit gates, CodeQL, zero-secret gates restent PASS ; `npm audit` ne montre plus GHSA-qmhq-mh7j-xr7c ni GHSA-77w5-j825-v4qm sur mongodb/mongoose.
- **Critères d'acceptation** : mongoose 9.13.3 locké (driver ≥ 7.8.0) ; lockfiles dual-npm OK (gate) ; backend tests Mongo 100 % verts ; les 2 entrées retirées de `ACCEPTED_RISK_ADVISORIES` + self-test mis à jour ; runbook migration/rollback ; **QA testable** : NON (infra) mais scénarios de smoke déclarés.
- **État** : ⏳ prompt prêt (`backlog/prompts-vibe/us-infra-01.prompt.md`).

## §10 — Évaluation des insights (merge)

| Date | Sujet | Évaluation | Décision |
|---|---|---|---|
| 2026-12-08 | Création du jalon (audit-gate `ACCEPTED_RISK_ADVISORIES`, échéance 2026-12-31, PR #111 prête) | conforme | GO — lancer `us-infra-01.prompt.md` |
| 2026-12-09 (suite) | PR #115 après correctif mongo:8.0 : le hang est levé (job en 7m26s) mais **109 tests failed / 1378 passed** (16 suites) — 500 sur routes runs-command, échecs lease/orchestrator/retention. Pistes mongoose 9 : minimize/strict/strictQuery, findOneAndUpdate (returnDocument/upsert), casting ObjectId, shape toObject() en pre('save'). **PR non mergée**, commentaire de revue déposé (#115). À rebrancher quand la suite Mongo est 100 % verte | bloquant | en attente agent |
