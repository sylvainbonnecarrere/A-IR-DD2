# PROMPT VIBE — US-SEC-04 : pilotes providers suivants du proxy SSE (J8-SEC)

> Colle ce prompt dans une **nouvelle session Vibe** sur le projet A-IR-DD2.
> **Prérequis :** US-SEC-03 livrée — partir de la branche `feat/j8-sec-03` (ou de `main` après son merge).
> Branche de travail : `feat/j8-sec-04` (PR vers `main`). **Un commit par provider.**

Tu es l'orchestrateur de l'US-SEC-04. Agent implémenteur : `@03-backend` ; revue `@02-securite`.

## Contexte à lire AVANT tout code

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md` (méthodo, §revue des insights avant merge)
3. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-04** + §10 (insights intégrés : golden tests, `list()`, etc.)
4. `Guides/Features/SECURITE/backlog/us-sec-00-spec-contrats-llm-proxy.md` §8 (table de mapping providers)
5. Code posé par US-SEC-03 : `backend/src/services/llm/llmProviderRegistry.ts`, `llmOrchestrationProxy.ts`, `adapters/anthropic.adapter.ts`, `routes/llm-completions.routes.ts` (pattern à reproduire)

## Mission — ordre de complexité décroissante, un commit par provider

1. **OpenAI** — SDK officiel `openai` côté backend (ajout dep `backend/package.json`, `npm run audit:deps` après) ; adapter lift & shift de `services/openAIService.ts`.
2. **Gemini** — `@google/genai` côté serveur (monter à la dernière version stable) ; lift & shift de `services/geminiService.ts`.
3. **Mistral**, puis **Grok / Qwen / Perplexity / Kimi / DeepSeek** via `OpenAICompatibleAdapter` paramétré par `baseURL` (table §8 de la spec) — lift & shift des `services/*Service.ts`.
4. Chaque adapter : `capabilities` déclarées ; `validateKey` réel branché sur le port `KeyValidatorPort` (remplace le format-check par provider) ; golden tests (mêmes fixtures → comparaison chunks ancien service mocké vs adapter).
5. Enregistrer chaque adapter dans le registre (`registry.register(...)`), `list()` déjà exposé depuis US-SEC-03.

## Règles strictes

- **Lift & shift uniquement** : aucun nouveau modèle, tool natif, structured output (J9-LLM). Comportement identique au service front d'origine.
- Contrat `backend/src/domain/llm/` figé (aucune modif). Ne pas toucher au front (US-SEC-05).
- La clé ne vit que dans la portée de `adapter.streamChat(req, apiKey, signal)` ; jamais loggée ; hook anti-secret actif.
- **Prettier** : `npm run format:changed` vert (Hygiene Gate bloquant). Un commit par provider.
- Ne jamais désactiver une protection pour faire passer un test.

## Validation (par provider, à coller dans le rapport)

```bash
cd backend && npx tsc --noEmit
cd backend && npx jest src/services/llm src/__tests__/llm-completions.routes.test.ts --runInBand
npm run format:changed
npm run audit:workflow-architecture:strict
npm run audit:all          # obligatoire après ajout de la dep openai
node scripts/ci/anti-secret-bundle.mjs --skip-dist
```

Note sandbox : si `ci:node25:runtime` échoue pour cause environnementale (Node 22 sans version manager), le documenter dans `Guides/Features/SECURITE/erreurs/` (pattern existant), ne rien changer au repo.

## Livrables à la clôture

1. Adapters commités (un commit par provider), PR ouverte.
2. Backlog : `État d'avancement` **US-SEC-04** + **`Handoff US-SEC-05 (06-frontend)`** : branche `feat/j8-sec-05` depuis celle-ci ; périmètre = `LLMProxyClient` SSE + migration appels directs + SettingsModal write-only ; pièges (SSE buffering, fallback stream:false, JWT expiré mid-stream, grep garde-fou "aucun fetch direct fournisseur hors proxy et hors locaux").
3. Insight éventuel : `insight/insight-03-backend.md` (compléter) ou nouveau fichier à ton nom. Erreurs → `erreurs/`.
