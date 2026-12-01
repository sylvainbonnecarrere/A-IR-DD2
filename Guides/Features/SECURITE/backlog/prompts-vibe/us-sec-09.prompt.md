# PROMPT VIBE — US-SEC-09 : suite anti-leak (HTTP + navigateur + bundle) + métriques usage + vérification rate-limit (J8-SEC)

> Nouvelle session Vibe sur A-IR-DD2. **US-SEC-09 après US-SEC-08** (dépendance backlog : US-SEC-02/03/04/05/08).
> Branche : `feat/j8-sec-09` depuis `main` (US-SEC-08 mergée). Commits logiques (max 3), une PR vers `main`.

Agents : `@05-testeur-domaine` + `@08-testeur-e2e` (partie métriques backend : `@03-backend`). Revue `@02-securite`.

## Contexte à lire

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md` + `backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-09** + handoffs US-SEC-08/07
3. `backlog/us-sec-00-spec-contrats-llm-proxy.md` (patterns de secrets, erreurs 429/410) et `us-sec-02-spec-vault-credentials.md`
4. Code : `backend/src/routes/llm-completions.routes.ts`, `llm-credentials.routes.ts`, `llm-proxy.routes.ts` (410), `backend/src/middleware/rateLimiter.ts` (`createLlmProxyRateLimiter`, env `LLM_PROXY_RATE_LIMIT_PER_MIN`, 429 + `Retry-After` — **déjà en place depuis US-SEC-03 : vérifier, ne pas reconstruire**), `backend/src/services/llm/llmOrchestrationProxy.ts` (`recordUsage` ligne ~150 : audit seul aujourd'hui), `scripts/ci/anti-secret-bundle.mjs`, `.github/workflows/security.yml`, `tests/fonctionnels/` (exemples de specs semi-e2e Playwright)

## Mission

1. **Tests anti-leak HTTP** — `backend/src/__tests__/anti-leak.routes.test.ts` (supertest) : poser une **clé canary** via le vrai chemin (`POST /api/llm/credentials` ou fixture vault), puis appeler toutes les routes sensibles (`/api/llm/credentials` GET status/test, `/api/llm/completions` `stream:false`, `/api/llm/get-api-key*` → 410, `/api/llm-configs*`, routes auth/workspace) et affirmer qu'aucune réponse (body + headers) ne contient le canary ni ne matche les patterns `sk-[A-Za-z0-9_-]{8,}`, `AIza[A-Za-z0-9_-]{8,}`, `xai-[A-Za-z0-9_-]{8,}`, `ghp_[A-Za-z0-9]{8,}`, `-----BEGIN [A-Z ]*PRIVATE KEY-----`. Exclure explicitement les routes de test/fixtures et documenter les exclusions. (Le hook anti-secret exclut les fichiers de test des patterns.)
2. **Semi-e2e Playwright anti-leak navigateur** — `tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts` : intercepter tout le trafic réseau + inspecter `localStorage`/`sessionStorage` pendant le parcours login → config clé (canary) → chat cloud (stream SSE) → fermer ; aucune clé ne doit apparaître dans une réponse, un header, `localStorage`, ni `sessionStorage` (hors corps du POST write-only `/api/llm/credentials`) ; vérifier aussi `get-api-key` → 410. **⚠️ insight-06 §2/§4 (US-SEC-08) : vider les DEUX stockages (`localStorage` + `sessionStorage`) avant le scénario** — une ancienne version de l'app peut avoir réécrit `localStorage` entre-temps et la migration one-shot réapparaîtrait (attendu, pas une fuite) ; ajouter un scénario « login après session guest avec secrets en `sessionStorage` ET copie legacy en `localStorage` → les deux stockages vides après login » (`wipeGuestData` couvre les deux). Un scénario cross-onglet verra les secrets absents de `sessionStorage` — c'est le comportement attendu (US-SEC-08), ne pas le compter comme fuite. Si l'environnement sandbox n'a pas les navigateurs Playwright, documenter dans `Guides/Features/SECURITE/erreurs/` et s'appuyer sur la CI (`frontend-tests.yml`) — ne pas bloquer.
3. **Vérifier le gate bundle** (`anti-secret-bundle.mjs` + job `security.yml`, US-SEC-01) : confirmer qu'il tourne en CI, ajouter un contrôle si un trou est constaté, sinon noter « déjà en place » dans le rapport.
4. **Métriques usage (backend)** : `backend/src/models/LlmUsageMetric.model.ts` — champs `userId` (ref), `provider`, `model`, `tokensIn`, `tokensOut`, `totalTokens`, `agentInstanceId?`, `runId?`, `createdAt` ; index `(userId, createdAt)` et `(provider, createdAt)` ; **aucun contenu de prompt/complétion** (RGPD — compteurs et métadonnées uniquement). Persister dans `llmOrchestrationProxy.recordUsage` (en plus de l'audit existant, fire-and-forget avec catch). Route read `GET /api/llm/usage/summary` (`requireAuth`, agrégation par jour/provider/model pour l'utilisateur courant). **Aucun champ `cost`** ni dans le chunk `usage` ni stocké : le coût est calculé côté métrique Bos à partir de `usage` + grille tarifaire (insight-09 §4). Tests : modèle + route + persistance dans le proxy.
5. **Rate-limit** : vérifier que `createLlmProxyRateLimiter` est bien keyed par user JWT (repli IP), env-configurable (`resolveLlmProxyRateLimitPerMin`), 429 au format contrat + `Retry-After` — test existant `llm-completions.routes.test.ts` (~ligne 283) ; compléter si un cas manque (ex. test unitaire de `resolveLlmProxyRateLimitPerMin`). Ne pas refondre.

## Règles strictes

- Ne pas toucher aux contrats figés `backend/src/domain/llm/` (ajouts rétrocompatibles uniquement si absolument nécessaire, à justifier).
- Jamais de contenu de prompt loggé (métriques = compteurs uniquement). Jamais de secret commité. Prettier vert. Pas de protection désactivée pour un test.
- ⚠️ Environnement sandbox : le setup global backend (`src/__tests__/setup.ts`) exige MongoDB — si les tests backend sont bloqués localement pour cette raison environnementale, le documenter dans `erreurs/` (précédent US-SEC-05) et s'appuyer sur la CI ; idem Playwright si navigateurs absents.

## Validation (à coller dans le rapport)

```bash
# front
npx tsc --noEmit
npm run format:changed
npm run audit:workflow-architecture:strict
node scripts/ci/guard-sanitized-render.mjs --self-test
node scripts/ci/guard-no-provider-fetch.mjs --self-test
# backend (ciblé ; Mongo requis par le setup global — sinon CI)
cd backend && npx tsc --noEmit && npx jest src/__tests__/anti-leak.routes.test.ts src/__tests__/llm-usage --runInBand src/services/llm/__tests__/llmOrchestrationProxy.test.ts --runInBand
# semi-e2e navigateur (si dispo)
npx playwright test tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts
# gates globaux
node scripts/ci/anti-secret-bundle.mjs --skip-dist
bash .vibe/hooks/anti-secret-scan.sh
```

## Livrables

1. Code + tests sur `feat/j8-sec-09`, PR vers `main` (CI verte : HTTP + bundle + navigateur si dispo).
2. Backlog : `État d'avancement` **US-SEC-09** + **Handoff US-SEC-10** (rappeler : rate-limit déjà en place, métriques = compteurs sans contenu, pas de `cost` dans le chunk). `insight/` + `erreurs/` si pertinent.
