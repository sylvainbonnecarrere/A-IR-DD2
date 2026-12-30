# Fournisseurs LLM, clés et coffre ; modèles locaux

## À quoi ça sert

Connecter vos agents à des LLM cloud (11 providers avec adaptateurs dédiés + endpoint OpenAI-compatible) ou à des modèles locaux (LMStudio/Ollama), sans jamais exposer de clé au navigateur.

## Comment faire

1. Ouvrir les paramètres de credentials LLM (robot **Archi** / settings).
2. Choisir le provider et **écrire** la clé API : elle part chiffrée (AES-256-GCM) vers le coffre serveur en écriture seule (`POST /api/llm/credentials`).
3. Tester la credential (`POST /api/llm/credentials/test`) — seul un `maskedHint` (≤ 4 caractères) est renvoyé.
4. Sélectionner le modèle dans le node agent.

**Modèles locaux** : aucun paramétrage de clé — LMStudio/Ollama sont appelés directement depuis le navigateur, uniquement sur des URL loopback validées (`localhost` / `127.0.0.1` / `[::1]`).

## Ce qu'il faut savoir

- **Zero-secret** : la clé n'est jamais renvoyée au navigateur ; les anciens endpoints `get-api-key*` répondent `410 CREDENTIALS_ENDPOINT_REMOVED`.
- Tous les appels cloud passent par le proxy backend `POST /api/llm/completions` (SSE) — pas d'appel direct navigateur → provider.
- Providers cloud au 2026-12-30 (adaptateurs dédiés, `backend/src/services/llm/adapters/`) : anthropic, bedrock, deepseek, gemini, glm, grok, kimi, mistral, openai, perplexity, qwen + adaptateur générique OpenAI-compatible. Définition confirmée en revue @13 (PR #187).
- En mode autonome, les modèles locaux sont refusés (`LOCAL_MODEL_NOT_ALLOWED`) — choix d'architecture assumé.

## Voir aussi

- [securite-utilisateur.md](securite-utilisateur.md) — où vont les clés
- [modes-execution.md](../modes-execution.md) — modes d'exécution
