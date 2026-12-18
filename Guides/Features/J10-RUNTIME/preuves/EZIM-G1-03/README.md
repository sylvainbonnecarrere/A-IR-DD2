# Preuves — US-EZIM-G1-03 (triggers configurables)

**Date :** 2026-12-18 · **Runtime :** Node `v24.22.1` · **Branche :** `vibe/ezim-g1-03-triggers-9f9e76`.

Preuves locales exécutées sur MongoDB 8 et des serveurs limités à `127.0.0.1`. Le backend E2E `3002` utilise
`J10_EFFECT_HANDLERS=wired` avec le faux provider local de protocole ; ces résultats ne remplacent pas la preuve
staging avec un vrai provider demandée par G1-05.

## Commandes et résultats

| Vérification | Résultat | Preuve |
|---|---|---|
| `npm run ci:node25:runtime` | Node `24.22.1` exact ; 3 suites, **20/20** tests | [node24-runtime.txt](node24-runtime.txt) |
| Batch backend contrats + routes + scheduler + webhooks + graphe V2 + déploiements + migration 014 | 10 suites, **129/129** tests | [backend-tests.txt](backend-tests.txt) |
| Batch frontend panel + toolbar + client + adapter + déploiements | 8 suites, **57/57** tests | [frontend-tests.txt](frontend-tests.txt) |
| `npx playwright test -c playwright.j10e2e.config.ts` | **9/9** tests : 2 G1-03 + 7 non-régressions J10 | [playwright-all-node24.txt](playwright-all-node24.txt) |
| `npm run lint -- --concurrency 4` | **0 erreur, 0 warning ESLint** | [lint.txt](lint.txt) |
| `npm run hygiene` + `npm run hygiene:self-test` | Dette stable à zéro ; self-test OK | [hygiene.txt](hygiene.txt), [hygiene-self-test.txt](hygiene-self-test.txt) |
| `tsc --noEmit` front, build backend, `npm run build` front | OK | [builds.txt](builds.txt) |
| `npm run audit:workflow-architecture:strict` | `Audit result: OK` | [architecture-strict.txt](architecture-strict.txt) |
| `npm run audit:all` | PASS root et backend, aucune vulnérabilité effective ≥ high | [audit-all.txt](audit-all.txt) |
| `npm run contract:check` + `npm run contract:check:self-test` | Parité du contrat runtime OK ; self-test OK | [contract-check.txt](contract-check.txt), [contract-check-self-test.txt](contract-check-self-test.txt) |
| Guards terminologie, raw-fs, Mongoose, vault, localStorage, sanitized-render, provider-fetch, anti-secret | **8/8 PASS** | [security-guards.txt](security-guards.txt) |
| Prettier sur tous les fichiers source/documentaires modifiés | **OK** | [prettier.txt](prettier.txt) |

Les commandes Jest complètes figurent dans les en-têtes des logs backend et frontend.

## Captures E2E

1. [CRON armé, premier run et prochain lancement](01-cron-arme-run-et-prochain-lancement.png).
2. [CRON désarmé après le premier run](02-cron-desarme-apres-premier-run.png).
3. [Même dernier run après deux minutes désarmé — prochain lancement « Aucune », aucun nouveau run](03-cron-desarme-deux-minutes-sans-nouveau-run.png).
4. [URL webhook copiée, sans secret](04-webhook-url-copiee.png).
5. [Test webhook accepté en 202](05-webhook-test-202.png).

Les assertions E2E comparent le `runId` initial et les comptes de runs avant/après l'attente de deux minutes. Les
assertions de non-exposition portent sur `webhookSecretRef`, `encryptedValue` et `vault://` dans les réponses API et le
graphe V2 ; les cinq captures finales ont été relues : prochain lancement « Aucune » une fois désarmé, dernier run
inchangé et aucun secret, HMAC ou référence vault visible.
