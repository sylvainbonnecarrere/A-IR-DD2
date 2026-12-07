# insight-23 — Registre curaté Mistral (Voxtral) + xAI (Grok) : faits vérifiés doc officielles (2026-12-07, US-J9-23)

## §1 — Faits Mistral (doc https://docs.mistral.ai/api, vérifiés 2026-12-07)

- **Voxtral** existe en deux tailles API : `voxtral-small-latest` (24B) et `voxtral-mini-latest` (3B).
  Les deux acceptent l'**entrée audio native** en chat completions (`content: [{type:'input_audio', ...}, {type:'text', ...}]`)
  → descripteur `audio:true` + `voiceInput:true`.
- **Function calling natif** (« function-calling straight from voice », annonce Voxtral) → `toolCalling:true`.
- Fenêtre **32k tokens** (jusqu'à 30 min d'audio en transcription). `maxOutputTokens` non documenté explicitement →
  valeur conservatrice 8 192 retenue.
- **Tarification au minute audio** (ex. $0.004/min input Voxtral Small), PAS per-1M-tokens → `pricing` volontairement
  **omis** des entrées Voxtral (le schéma `ModelPricingSchema` est per-1M-tokens ; ne pas y caser un tarif minute).
- `mistral-large-latest` confirmé : vision (images en entrée), tool calling, web search natif ; pas de raisonnement natif.
- Le bouton micro reste **reporté J10** (décision Q1) : en J9 le descripteur expose `voiceInput:true`, aucun bouton/panel front.

## §2 — Faits xAI / Grok (doc https://docs.grok.com/overview, vérifiés 2026-12-07)

- **Images** : API dédiée `POST /v1/images/generations` (modèles `grok-imagine-image-*`) + édition prompt-driven
  (images source en entrée) → `imageGeneration:true` + `imageModification:true` sur `grok-4`.
- **Vidéo** : API `POST /v1/videos/generations` (asynchrone, `request_id` + polling ; modèles `grok-imagine-video*`)
  → `videoGeneration:true`.
- **Recherche X/Twitter native** : tool serveur `x_search` (posts, users, threads) qui répond **avec citations**
  (grounding) + `web_search` général → `webSearchTool:true` + `webSearchGrounding:true`.
- **Retraits d'API** : `grok-4-0709`, `grok-code-fast-1` (et grok-3, grok-4-fast*) sont **retirés de l'API xAI le
  2026-05-15** — les requêtes sont redirigées automatiquement (grok-4.3 / grok-build-0.1) avec la tarification du
  modèle cible. **Décision** : ne PAS les curater comme entrées actives (ids fantômes = drift + mauvaise tarification
  affichée). Leçon : un id de modèle « latest » ou « alias » doit être re-vérifié à chaque vague de registre.
- Exécution des médias natifs en **cloud proxied** : masquée en J9 (décision Q2, spec J10 dans
  `capabilities-specifiques.md`) — les caps sont exposées dans les formulaires, pas les boutons média cloud.

## §3 — Où c'est appliqué

`backend/src/domain/llm/modelRegistry.curated.ts` (constantes `MISTRAL_REGISTRY_VERIFIED_AT` /
`GROK_REGISTRY_VERIFIED_AT` = 2026-12-07) + tests `modelRegistry.curated.test.ts` (golden 26 entrées, bloc US-J9-23,
fraîcheur `verifiedAt` ISO = insight-22). Aucun changement de forme du contrat `domain/llm/` ; miroir front inchangé
(`guard-model-descriptor-mirror` PASS).
