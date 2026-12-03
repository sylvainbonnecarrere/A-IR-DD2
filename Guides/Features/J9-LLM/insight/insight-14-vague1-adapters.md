# J9-LLM / insight — US-J9-05 : vague 1 adapters Anthropic + OpenAI, parcours E2E, garde-fous web_fetch

Auteur : `13-providers-llm` (lead) + `05-testeur-domaine` (golden) + `08-testeur-e2e` — 2026-12-03, branche `feat/j9-llm-05`.

## Livré (bloquant US-J9-05, voir backlog §US-J9-05)

- Registre curaté vague 1 : `claude-sonnet-5-5` / `claude-opus-5-5` / `claude-haiku-5-5` / `claude-opus-5-1`, `gpt-5` / `gpt-5-mini` (+ `gpt-4o` déprécié) ; `verifiedAt` 2026-12-03.
- Correctifs Anthropic (revue archis `Retour-plan-feature.md`) : `web_search_20250305` / `web_fetch_20250910` + `allowed_callers: ["direct"]` ; `output_config.format` ; `max_tokens` configurable (défaut 4096) ; `thinking { type: 'enabled', budget_tokens }` ; `cache_control: ephemeral` (opt-in `enablePromptCaching`) ; `server_tool_use` amont → `tool_call_*` ; `encrypted_content` echo tel quel (multi-tours).
- OpenAI : `reasoning_effort` natif (hors `'none'`).
- Garde-fous web_fetch à l'activation : `WEB_FETCH_GUARDRAILS_MISSING` (422) si capability `Web Fetch Tool` sans `allowed_domains` + `max_uses`.
- Alias legacy résolus côté proxy (`legacy-alias-resolved`, chunk `normalization_adjustments`, jamais silencieux).
- E2E parcours complet `claude-sonnet-5-5` (niveau API réel, upstream mocké) + live nocturne étendu (env `LLM_CONTRACT_TEST_API_KEY`).

## Pistes non bloquantes (avec owner)

| # | Piste | Owner | Statut |
|---|---|---|---|
| 1 | Le toggle runtime `webFetchEnabled` (V2AgentNode) n'est PAS persisté par instance — le signal persisté pour le garde-fou est la capability `Web Fetch Tool`. Si J10 persiste le toggle, resserrer la règle d'activation sur le toggle plutôt que la capability. | `03-backend` (J10) | OUVERT |
| 2 | Garde-fous web_fetch à appliquer aussi au niveau run (J10-RUNTIME) : un run autonome web_fetch sans `allowed_domains`/`max_uses` doit être refusé, pas seulement l'activation. | `03-backend` (J10) | OUVERT |
| 3 | `resolveModelAlias` fait un `findOne` Mongo par requête de complétion (index unique sur `alias`) — acceptable (le proxy fait déjà vault + usage par requête), mais un cache TTL violerait l'invariant « aucune Map d'état métier » ; ne pas ajouter de cache in-memory. | `13-providers-llm` | OUVERT (décision : pas de cache) |
| 4 | Variantes de versions d'outils `_20260209`/`_20260318` (doc revue archis) : non retenues ici — `web_search_20250305` / `web_fetch_20250910` restent valides ; à re-vérifier à la prochaine revue de doc provider (bumper `CURATED_REGISTRY_VERIFIED_AT`). | `13-providers-llm` (US-J9-06+) | OUVERT |
| 5 | Pas de spec Playwright ajoutée pour US-J9-05 : le chat SSE live navigateur exige une vraie clé fournisseur (hors CI/sandbox) — le parcours E2E est couvert au niveau API réel (supertest + Mongo loopback) et le contrat live par le job nocturne `schedule`. Preuve manuelle live à rejouer avec clé. | `08-testeur-e2e` | OUVERT |

## Constats `fichier:ligne`

- `backend/src/services/llm/adapters/anthropic.adapter.ts` — `ANTHROPIC_NATIVE_TOOLS` (types versionnés + `allowed_callers`), `applyOutputConfig` (`output_config.format`), body (`max_tokens` configurable, `thinking`, `cache_control`), parsing `server_tool_use`.
- `backend/src/validators/workflow-validator.ts` — `validateWebFetchGuardrails` (pur) + intégration `validateActivation`.
- `backend/src/services/llm/llmOrchestrationProxy.ts` — résolution alias + chunk `normalization_adjustments` règle `legacy-alias-resolved`.
- `backend/src/__tests__/j9-llm-05-e2e-parcours.test.ts` — parcours complet (catalogue → proxy SSE → tool call natif → multi-tour → alias).
- Aucun secret loggé/sérialisé (anti-secret-scan exit 0) ; valeurs d'ajustement = valeurs de config uniquement.
