# Insight `08-testeur-e2e` — clôture US-SEC-09 (suite anti-leak navigateur + métriques + rate-limit)

Piste non bloquante, à voter en revue de jalon J8-SEC (§10 du backlog).

## 1. Câbler les semi-e2e Playwright dans la CI

Constat US-SEC-09 : `.github/workflows/frontend-tests.yml` est un shim déprécié pointant vers
`ci.yml`, et `ci.yml` ne contient **aucun job Playwright** — les specs
`tests/fonctionnels/*.semi-e2e.spec.ts` (dont la nouvelle
`SEC.no-secret-in-browser.semi-e2e.spec.ts`) ne tournent que via les scripts locaux
(`test:j6:semi-e2e`, `test:j7:editor:semi-e2e`). En CI, l'anti-leak navigateur n'est donc
pas rejoué automatiquement ; seuls le job `backend-tests-mongo` (suite jest anti-leak HTTP)
et le job `anti-secret-bundle` (`security.yml`) couvrent US-SEC-09.

Piste : ajouter un job `semi-e2e` à `ci.yml` (`npx playwright install --with-deps chromium`,
`npx playwright test tests/fonctionnels/*.semi-e2e.spec.ts`) ou ressusciter
`frontend-tests.yml` en workflow actif. À arbitrer avec `04-cicd-installation` (coût runner,
temps de build Vite dev ~ timeouts 120 s du webServer Playwright).

## 2. Le scan navigateur couvre `/api/**` ; le bundle est couvert par le gate dist

Le spec anti-leak intercepte tout le trafic `/api/**` (requêtes + réponses + headers) et
les deux stockages ; une fuite via un asset servi hors `/api/` serait dans le bundle, déjà
couvert par `scripts/ci/anti-secret-bundle.mjs` (scan `dist/`). Ne pas dupliquer le scan
dist dans le spec navigateur.

## 3. Métriques = compteurs uniquement (rappel pour US-SEC-10)

`LlmUsageMetric` persiste `tokensIn/tokensOut/totalTokens` + métadonnées, jamais de
contenu de prompt/complétion, et **jamais de `cost`** (calculé côté métrique Bos à partir
de `usage` + grille tarifaire — insight-09 §4). Le chunk `usage` du contrat figé
`domain/llm/` reste inchangé.
