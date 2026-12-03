# J9-LLM / insight — US-J9-07 : vague 3 adapters — GLM (Zhipu natif), Mistral, DeepSeek, Qwen, Kimi, Perplexity + 10e provider

Auteur : `13-providers-llm` (lead) + `05-testeur-domaine` (golden) — 2026-12-03, branche `feat/j9-llm-07`.

## Livré (bloquant US-J9-07, voir backlog §US-J9-07)

- **GLM natif Zhipu** (`backend/src/services/llm/adapters/glm.adapter.ts`, nouveau) : endpoint natif `https://api.zhipu.ai/api/paas/v4` (PAS forcé dans le générique) ; `thinking: { type: 'enabled'|'disabled' }` natif pour les modèles `glm-4.x` (`reasoningEffort` mappé : 'none'→disabled, low/medium/high→enabled ; `glm-4-plus` non concerné). Enregistré comme **10e provider** : `llmProviderRegistry` (alias `glm`/`zhipu`) + `PROVIDER_MODELS_ENDPOINTS['glm']`.
- **DeepSeek** : `deepseekParseChunk` mappe `reasoning_content` → canal `thinking` du contrat (report J8-SEC §10 ; jamais dans `delta`). Les tools restent exclus pour les modèles reasoning (doc provider, inchangé).
- **Mistral** (insight-03 §3 réévalué) : quirk `content: null` avec `tool_calls` **conservé** (fix 422 documenté) — golden Mistral byte-identique + test de décision explicite.
- Registre curaté vague 3 : `glm-4.6`, `glm-4-plus`, `mistral-large-latest`, `deepseek-chat`, `deepseek-reasoner` (reasoning sans toolCalling), `qwen-plus`, `qwen-max`, `kimi-k2`, `sonar` — chacun avec descripteur de famille (`family === providerId`).
- Locaux (Ollama/LMStudio) : règle US-SEC-06 inchangée (direct navigateur, sans clé, URL loopback validée) — non touchés.
- Golden tests : GLM (enregistrement 10 providers, golden SSE, `thinking` natif vs aucun champ, normalisation curatée `normalization_adjustments`, pass-through `inferred`, **rétrocompat contrat** legacy), DeepSeek `reasoning_content`→`thinking`, Mistral quirk conservé. Contrat `domain/llm/` non touché ; `normalizeRequest` seul ajusteur.

## Pistes non bloquantes (avec owner)

| # | Piste | Owner | Statut |
|---|---|---|---|
|| 1 | GLM : le champ natif `thinking` n'a que enabled/disabled (pas de budget de tokens) — si Zhipu expose un budget, l'ajouter dans `glmBuildBody` + descripteur `thinkingBudgetTokens`. | `13-providers-llm` | OUVERT |
| 2 | Qwen/Kimi/Perplexity : pas de mapping `reasoning` natif ajouté (leurs modèles curatés restent non-reasoning ou émulé) — à réévaluer à la prochaine revue de doc provider. | `13-providers-llm` (US-J9-08+) | OUVERT |
| 3 | Quirk Mistral `content: null` : si l'API accepte désormais une string avec tool_calls, passer le texte de l'assistant — **sans casser le golden** (changement de payload = revue dédiée). | `13-providers-llm` | OUVERT (décision : conservé) |

## Constats `fichier:ligne`

- `backend/src/services/llm/adapters/glm.adapter.ts` — nouveau, `glmBuildBody` (`thinking.type`, gate `glm-4.`).
- `backend/src/services/llm/adapters/deepseek.adapter.ts` — `deepseekParseChunk` (`reasoning_content` → `thinking`).
- `backend/src/services/llm/llmProviderRegistry.ts` — + `createGlmProviderAdapter`, alias `zhipu`.
- `backend/src/services/llm/modelCatalog.providerEndpoints.ts` — + endpoint `/models` Zhipu.
- `backend/src/domain/llm/modelRegistry.curated.ts` — 9 entrées vague 3 (16 modèles curatés au total).
- Tests : `glm.adapter.test.ts` (nouveau), `deepseek.adapter.test.ts`, `mistral.adapter.test.ts`, `normalizeRequest.adapters.test.ts` (10 providers), `modelRegistry.curated.test.ts` (familles vague 3).
- Aucun secret loggé/sérialisé (anti-secret-scan exit 0).
