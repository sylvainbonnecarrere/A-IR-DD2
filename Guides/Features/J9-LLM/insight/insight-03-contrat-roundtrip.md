# J9-LLM / insight — US-J9-03 : extension rétrocompatible du contrat (contentParts, thinking signé, tool_result) + round-trip

Auteur : `03-backend` (avec `05-testeur-domaine`) — 2026-12-02, branche `feat/j9-llm-03`.

## Livré (bloquant US-J9-03, voir backlog §US-J9-03)

- Contrat `backend/src/domain/llm/` — **ajouts uniquement** (vérifié : `git diff main -- backend/src/domain/llm/` sans aucune ligne supprimée) :
  - `unifiedChat.types.ts` : `contentParts[]` (union discriminée `text`/`image`/`pdf`/`audio`, source `base64`|`url`, `metadata` optionnel) **additionnel** à `content: string` ; `blocks[]` (union discriminée) = `thinking` **avec `signature`**, `tool_result` explicite (`toolUseId`, `content`, `isError`), `server_tool_use` (`id`, `name`, `input`), `web_search_tool_result` (`toolUseId`, **`encryptedContent` renvoyé tel quel**, `content` optionnel).
  - `unifiedStream.types.ts` : nouveaux chunks `thinking_signed` (`text` + `signature`) et `content_part` (`part`) ajoutés à l'union discriminée + à l'enum des types ; les chunks `delta`/`thinking` historiques sont **inchangés** (le front les ignore déjà proprement via `isUnifiedStreamChunk`).
- Round-trip complet dans `formatMessages` (adapter Anthropic) et `defaultFormatMessages` (OpenAI-compatible) : un message assistant avec `toolCalls` **conserve son texte** (part `text` en tête, puis `thinking` signés, `server_tool_use`, `tool_use`) ; les blocs `tool_result` / `web_search_tool_result` suivent dans un message `user` avec `encrypted_content` **tel quel**. Côté flux : `signature_delta` accumulé → chunk `thinking_signed` (sinon chunk `thinking` historique, parsing SSE existant non cassé).
- Tests : rétrocompat (anciens payloads valides) + golden multi-tour tool_use + thinking signé + web search serveur (fixtures, payload sortant asserté) sur Anthropic et OpenAI + golden multimodal + test de contrat live **nocturne optionnel** (`llmContract.live.nightly.test.ts`, auto-skip sans env ; job `llm-contract-live-nightly` dans `security.yml`, `if: github.event_name == 'schedule'`, clé via secret `LLM_CONTRACT_TEST_API_KEY` jamais committée).

## Pistes non bloquantes (avec owner)

- `13-providers-llm` (US-J9-05/06) : mapper `contentParts` audio côté Gemini (seul provider ciblé à le supporter nativement) ; l'adapter Anthropic transmet l'audio tel quel, à valider côté doc provider.
- `13-providers-llm` (US-J9-05) : l'adapter Anthropic émet encore `computer_2025_01` pour web_search/web_fetch — correctifs types outils serveur à jour (`web_search_20250305`/`web_fetch_20250910`…), `output_config.format`, `max_tokens` configurable, `allowed_callers:["direct"]` sont du périmètre US-J9-05, pas US-J9-03.
- `03-backend` (US-J9-04) : `mistralFormatMessages` conserve son quirk historique `content: null` avec tool_calls (fix 422 documenté) — à réévaluer si Mistral accepte désormais une string ; ne pas casser son golden.
- Front (`06-frontend`, US-J9-08) : `isUnifiedStreamChunk` ignore les nouveaux chunks (`thinking_signed`, `content_part`) — à étendre quand l'UI affichera le thinking signé / rendra les contentParts.
