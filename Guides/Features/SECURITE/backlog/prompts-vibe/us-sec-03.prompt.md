# PROMPT VIBE — US-SEC-03 : proxy LLM SSE `POST /api/llm/completions` — pilote Anthropic (J8-SEC)

> Colle ce prompt dans une **nouvelle session Vibe** sur le projet A-IR-DD2.
> **Prérequis :** US-SEC-02 livrée — partir de la branche `feat/j8-sec-02` (ou `main` après son merge).
> Branche de travail : `feat/j8-sec-03` (PR vers `main` / ou vers `feat/j8-sec-02`). Un commit pour cette US.

Tu es l'orchestrateur de l'US-SEC-03. Agent implémenteur : `@03-backend` ; revue `@02-securite`.

## Contexte à lire AVANT tout code

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md`
3. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-03** (§5 archi cible, §8 DoD)
4. `Guides/Features/SECURITE/backlog/us-sec-00-spec-contrats-llm-proxy.md` — contrats figés (chunks, wire SSE, erreurs)
5. Code existant à lifter : `services/anthropicService.ts` (front, incl. `nativeToolsConfig` web_search/web_fetch), `backend/src/services/llm/credentialVault.service.ts` (US-SEC-02), `backend/src/domain/llm/` (contrats)

## Mission (résumé)

1. `LLMProviderRegistry` (impl) + `ILLMProviderAdapter` Anthropic en **lift & shift fidèle** de `services/anthropicService.ts` (mêmes endpoints/payloads/parsing, mapping vers `UnifiedStreamChunk`), avec `capabilities` déclarées.
2. `LLMOrchestrationProxy` : résout l'adapter via le registre, récupère la clé via le vault (`getDecryptedApiKeyForRequest(userId, provider)`), appelle `adapter.streamChat(req, apiKey, signal)`, mappe les erreurs vers `llmProxyErrors` (401 upstream → `PROVIDER_KEY_INVALID` 403, 429 → `RATE_LIMITED`, 5xx → `PROVIDER_UPSTREAM_ERROR` 502), enregistre l'`usage` (audit + métriques).
3. Route `POST /api/llm/completions` (SSE) : `requireAuth` + Zod (`UnifiedChatRequestSchema`) + garde-fou `hasForbiddenSecretKey(body)` → 400 ; headers `SSE_RESPONSE_HEADERS`, frames via `formatSseFrame` ; `AbortController` sur `req.on('close')` (distinguer abort client vs fin normale) ; rate-limit par user (env `LLM_PROXY_RATE_LIMIT_PER_MIN`, valeur basse en test) ; stream ou réponse complète si `stream:false`.
4. Le port `KeyValidator` de US-SEC-02 est branché sur l'adapter Anthropic (`validateKey` = appel léger `/models` ou messages count=0).

## Règles strictes

- **Lift & shift uniquement** : aucun nouveau modèle, tool natif ou comportement provider (J9-LLM). Le mapping doit être fidèle (golden fixtures : mêmes entrées → chunks attendus).
- La clé n'existe que dans la portée de `adapter.streamChat(req, apiKey, signal)` — jamais stockée dans l'adapter/proxy, jamais loggée.
- SSE : `X-Accel-Buffering: no`, flush par chunk ; fin de flux = chunk `done`.
- Prettier : `npm run format:changed` vert. Un commit pour l'US. Jamais de secret committé.
- Ne pas toucher au front (US-SEC-05).

## Validation (à exécuter et coller dans le rapport)

```bash
cd backend && npx tsc --noEmit
cd backend && npx jest src/__tests__/llm-completions.routes.test.ts src/services/llm   # SSE, abort, erreurs, usage, anti-leak
npm run format:changed
npm run audit:workflow-architecture:strict
npm run ci:node25:runtime
npm run audit:all
```

Tests SSE avec supertest : lire le stream chunk par chunk ; abort client mid-stream → upstream interrompu (mock) ; aucune clé dans les logs.

## Livrables à la clôture

1. Code + tests commités, PR ouverte.
2. Backlog : `État d'avancement` **US-SEC-03** + **`Handoff US-SEC-04 (03-backend)`** : pilotes suivants (OpenAI SDK, Gemini @google/genai, puis OpenAI-compatible baseURL), branche `feat/j8-sec-04`.
3. Optionnel : `insight/insight-03-backend.md`. Erreurs → `erreurs/`.
