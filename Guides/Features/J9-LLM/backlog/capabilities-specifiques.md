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
| 2026-12-04 | Médias natifs (image/vidéo/maps) **exécutés en cloud proxied** — le proxy J9 reste text-only, les boutons médias restent masqués en cloud (`mediaActionsAvailable = !cloudProxied`) | QA Corrections.md §4b + proposition v3 §4.7 Q3 | Proxification des appels média reportée | J10-RUNTIME (owner TBD) |
| 2026-12-04 | Toute future capability ajoutée au registre curaté sans mapping `LLMCapability` | règle v3 §3 | lister ici automatiquement (test CI possible : descripteur ∩ mapping) | chaque US |
