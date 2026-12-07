# Capabilities spécifiques non encore gérées — J9-LLM (livrable QA §4c)

**Règle** : toute capability déclarée par un `ModelDescriptor` (catalogue hybride
`GET /api/llm/models`) **sans mapping UI ni implémentation** est listée ici — aucune ne
reste silencieuse. Ce fichier est revu à chaque US du plan de correction et vidé en fin de
jalon (implémentée, ou reportée J10 avec owner nommé). Voir
`backlog/proposition-capabilities-hors-settings.md` v3 §3 (mapping descripteur ↔
`LLMCapability`) et §4.8.

| Date | Capability (descripteur / LLMCapability) | Demandée par | Décision | Owner / jalon |
|---|---|---|---|---|
| 2026-12-04 | `audio` / commande vocale pour les prompts (voice input) | QA Corrections.md §4c | À traiter en fin de jalon J9 | TBD — J9 vague correction |
| 2026-12-04 | Médias natifs (image/vidéo/maps) **exécutés en cloud proxied** — le proxy J9 reste text-only, les boutons médias restent masqués en cloud (`mediaActionsAvailable = !cloudProxied`) | QA Corrections.md §4b + décision responsable Q2 (2026-12-04) : reporté J10 **avec solution préparée** | **SPEC J10 PRÉPARÉE** : proxifier les appels média via le BFF existant — étendre le contrat SSE `domain/llm/` (ajouts rétrocompatibles uniquement) avec un canal média binaire (base64 chunké ou upload préalable → `fileId` référencé dans `UnifiedChatRequest`), endpoints `POST /api/llm/media` (upload) + mapping par adapter (Gemini `files`/`generateVideos`, OpenAI images/videos, Anthropic non applicable) ; front : `mediaActionsAvailable` devient `descriptor.capabilities.imageGeneration && serverHas(...)` au lieu de `!cloudProxied` ; garde-fous : taille max, allowlist mime, pas de secret navigateur (clé vault côté proxy, déjà le cas). Ne pas se retrouver coincé en J10 : cette spec + le tableau boutons de la proposition v4 §4.7 sont le point de départ | J10-RUNTIME (owner TBD) |
| 2026-12-07 | `voiceInput` / bouton micro + flux sonore (Voxtral, Mistral) sur instance d'agent | QA vague 4 (Voxtral) — décision responsable 2026-12-07 (Q1) | **REPORTÉ J10 — SPEC PRÉPARÉE** : bouton micro sur le bloc agent quand `resolveAgentCapabilities` inclut la cap vocale (descripteur `voiceInput:true`, ex. Voxtral) ; enregistrement via `MediaRecorder` → upload BFF `POST /api/llm/media` (même canal que la spec médias J10 ci-dessus) → transcription provider (Mistral Voxtral STT / Whisper) injectée dans le prompt. En J9 : Voxtral listé + descripteur exposé, bouton non rendu (capacities-spécifiques) | J10-RUNTIME |
| 2026-12-07 | Médias natifs Grok (création/modification image, vidéo) + recherche X/Twitter en **cloud proxied** | QA vague 4 (Grok) — décision responsable 2026-12-07 (Q2) : confirme Q2 | **REPORTÉ J10 — SPEC PRÉPARÉE** : descripteurs xAI curatés en J9 (US-J9-23 : `imageGeneration`/`imageModification`/`videoGeneration` + webSearchTool X) ; l'exécution cloud proxied passe par la spec médias J10 (proxy BFF canal média) avec mapping adapter xAI (`/v1/images`, `/v1/videos`, recherche X native) | J10-RUNTIME |
| 2026-12-04 | Toute future capability ajoutée au registre curaté sans mapping `LLMCapability` | règle v3 §3 | lister ici automatiquement (test CI possible : descripteur ∩ mapping) | chaque US |
