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
| 2026-12-04 | Toute future capability ajoutée au registre curaté sans mapping `LLMCapability` | règle v3 §3 | lister ici automatiquement (test CI possible : descripteur ∩ mapping) | chaque US |
