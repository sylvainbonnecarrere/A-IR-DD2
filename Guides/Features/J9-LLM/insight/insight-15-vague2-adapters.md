# J9-LLM / insight — US-J9-06 : vague 2 adapters Gemini 3 (thinking_level, context caching, multimodal audio) + xAI Grok 4

Auteur : `13-providers-llm` (lead) + `05-testeur-domaine` (golden) — 2026-12-03, branche `feat/j9-llm-06`.

## Livré (bloquant US-J9-06, voir backlog §US-J9-06)

- Registre curaté vague 2 : `gemini-3-pro` / `gemini-3-flash` (family `gemini`, `audio: true`, `reasoning: true`, `promptCaching: true`, `reasoningEffort` select none/low/medium/high désactivant `temperature` hors 'none') et `grok-4` (family `grok`, `reasoning: true`, `promptCaching: false`) ; `CURATED_REGISTRY_VERIFIED_AT` bumpé 2026-12-03T18:30Z (revue doc provider, cf. insight-14 §4).
- Adapter Gemini (`backend/src/services/llm/adapters/gemini.adapter.ts`) :
  - `thinking_level` natif gemini-3 piloté par `outputConfig.reasoningEffort` : `low`→'low', `medium`/`high`→'high', `none`→aucun champ, absent→'high' (**défaut inchangé**) ; `temperature`/`maxTokens` transmis (`maxOutputTokens`) uniquement s'ils sont réglés.
  - Context caching : `enablePromptCaching: true` + API `caches.create` présente → mode **natif** (`caches.create` puis `config.cachedContent`) ; sinon repli **émulé** (aucun champ, comportement actuel). Le mode est loggé (`[GeminiAdapter] prompt caching : mode natif|repli émulé`) — natif vs émulé = modes distincts visibles dans le diagnostic et assertés par les golden tests.
  - Multimodal via `contentParts` (insight-03 §1) : `mapContentPartToGemini` — texte→`{text}`, image/pdf/**audio** base64→`inlineData`, url→`fileData` (audio natif Gemini).
  - Capabilities : `audio`, `reasoning`, `prompt_caching` ajoutées.
- Adapter Grok (`grok.adapter.ts`) : `grokBuildBody` — `reasoning_effort` natif pour les modèles `grok-4*` (hors 'none' = aucun champ) ; autres modèles inchangés (repli).
- SDK `@google/genai` bumpé et **épinglé** `3.7.0` (package.json + lock) ; `npm audit` : 0 vulnérabilité effective ≥ high (gate `audit-gate.mjs` PASS root + backend ; le seul advisory restant `glob` < high est préexistant, dev-only).
- Golden tests : thinking_level (5 cas natif vs défaut), context caching natif vs émulé (distinct), multimodal contentParts (image/pdf/audio), normalisation pilotée par le descripteur curaté (`normalization_adjustments` en tête, `temperature` retirée), règle conservatrice `inferred` = pass-through, **rétrocompat contrat** (payload legacy sans `contentParts` valide + golden byte-identique). Grok : `reasoning_effort` natif vs 'none'/non-grok-4, normalisation curatée, pass-through inferred.
- Contrat `domain/llm/` non touché (0 ligne modifiée) ; comportements par défaut inchangés (champs optionnels uniquement).

## Pistes non bloquantes (avec owner)

| # | Piste | Owner | Statut |
|---|---|---|---|
| 1 | Côté Gemini, le cache créé par `caches.create` a une TTL provider (ex. 1 h) : le renettoyage des caches expirés est à la charge du provider ; rien à persister côté proxy (invariant « aucune Map d'état métier »). | `13-providers-llm` | OUVERT (doc) |
| 2 | Les blocs `thinking` signés du transcript (contrat US-J9-03) ne sont pas encore renvoyés côté Gemini en multi-tour (`formatHistory` ignore `blocks`) — Gemini signe ses thoughts dans le stream ; à mapper si un multi-tour signé Gemini est requis. | `13-providers-llm` (US-J9-08+) | OUVERT |
| 3 | `temperature`/`maxTokens` gemini ne sont envoyés que s'ils sont explicitement réglés dans `outputConfig` (défaut = non émis, comme avant) — les formulaires dynamiques (US-J9-08) appliqueront les `defaultValue` du descripteur via `getDefaultConfig`. | `06-frontend` (US-J9-08) | OUVERT |

## Constats `fichier:ligne`

- `backend/src/services/llm/adapters/gemini.adapter.ts` — `mapContentPartToGemini`, `buildConfig` (thinkingLevel/temperature/maxOutputTokens), bloc context caching dans `streamChat`, `GeminiCachesLike` optionnel.
- `backend/src/services/llm/adapters/grok.adapter.ts` — `grokBuildBody` (`reasoning_effort` natif grok-4).
- `backend/src/domain/llm/modelRegistry.curated.ts` — entrées `gemini-3-pro`, `gemini-3-flash`, `grok-4`.
- `backend/src/services/llm/__tests__/gemini.adapter.test.ts`, `grok.adapter.test.ts` — golden vague 2.
- Aucun secret loggé/sérialisé (anti-secret-scan exit 0) ; la clé n'entre que dans le constructeur du client SDK.
