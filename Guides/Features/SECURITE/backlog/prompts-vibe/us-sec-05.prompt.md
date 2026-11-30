# PROMPT VIBE — US-SEC-05 : `LLMProxyClient` front + migration des appels cloud + fenêtres LLM write-only (J8-SEC)

> Colle ce prompt dans une **nouvelle session Vibe** sur le projet A-IR-DD2.
> **Prérequis :** US-SEC-04 livrée — branche `feat/j8-sec-05` depuis `main` (après merge de la PR US-SEC-04).
> Un commit par vague (3 vagues). PR vers `main`.

Tu es l'orchestrateur de l'US-SEC-05. Agent implémenteur : `@06-frontend` ; revue `@02-securite` ; designer `@07-designer-ux` pour les états visuels des fenêtres concernées.

## Contexte à lire AVANT tout code

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md`
3. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-05** (inventaire exhaustif des surfaces + stratégie 3 vagues) + §10
4. Backend posé : `POST /api/llm/completions` (SSE, contrat `UnifiedStreamChunk` incl. `thinking`), `GET /api/llm/credentials/status`, `POST /api/llm/credentials`, `/test`, 410 sur `get-api-key*`

## Mission (3 vagues, un commit chacune)

0. **`services/llmProxyClient.ts`** : client SSE unique (fetch + ReadableStream, parse `event:`/`data:`, abort via AbortController — le bouton Stop doit `reader.cancel()`/abort pour couper le flux amont côté serveur, cf. erreurs req-close), fallback `stream:false`, gestion 401 (refresh token puis erreur claire), mapping erreurs `{code, retryable}`. Contrat `ILLMAdapter`-compatible (`ProxyLLMAdapter`) pour brancher `AgentLoop`/`useAgentChat`.
1. **Vague 1 — chat + config write-only** : `llmService.ts` devient un thin mapper cloud→proxy ; `useAgentChat.ts` + `V2AgentNode.tsx` chat cloud via proxy (locaux inchangés, US-SEC-06) ; `SettingsModal.tsx` + `LLMConfigModal.tsx` : saisie clé → `POST /credentials` (jamais renvoyée), Tester → `/test`, statut → `/status` (maskedHint/capabilities) ; **aucune clé en state/store/localStorage**.
2. **Vague 2 — média/grounding** : panneaux image/vidéo/maps/websearch + `imageServiceAdapter` + `historySynthesisService` via proxy.
3. **Vague 3 — prototypes & boutons nodes** : `ArchiPrototypingPage`, `AgentFormModal`, `AgentConfigurationModal`, `AgentPersistenceForm`, `TemplateSelectionModal`, `agentTemplates` : provider/modèle/capabilities depuis `/status` ; boutons des nodes `V2AgentNode`/`ToolCallBlock` activés selon `capabilities`.

## Règles strictes

- **Locaux inchangés** : LMStudio/Ollama restent en direct navigateur sans clé (US-SEC-06), via `createAdapter`/`AgentLoop` existants.
- Aucune clé API dans le state front, localStorage, sessionStorage, ni les requêtes (hors `POST /credentials` write-only) — test e2e anti-leak (trafic réseau inspecté).
- Garde-fou CI : aucun `fetch` vers un domaine fournisseur hors `llmProxyClient` et hors règle locaux (grep bloquant).
- Chunk `thinking` : handler par défaut = ignorer (affichage étendu en J9-LLM).
- Mapping front : fusionner le préambule `fileContent` (Mistral) dans `content` (insight-03 US-SEC-04 §6) ; `useCodestralCompletion` et multimodal → J9-LLM, ne rien faire dessus.
- Ne pas toucher au backend (`backend/src/`) ni aux contrats `domain/llm/`. Prettier (`npm run format:changed` vert). Jamais de secret committé. Ne jamais désactiver une protection pour un test.

## Validation (par vague, à coller dans le rapport)

```bash
npx tsc --noEmit                                  # front 0 erreur
npx jest tests/services/AgentLoop.test.ts tests/components/V2AgentNode.agentloop.test.tsx tests/hooks tests/components/SettingsModal* --runInBand   # mocks LLMProxyClient au contrat
npm test -- --runInBand                           # pas de régression globale (ou suites ciblées + rapport)
npm run format:changed
npm run audit:workflow-architecture:strict
node scripts/ci/anti-secret-bundle.mjs --skip-dist
```
Semi-e2e : login → config clé (write-only) → chat via proxy → stop mid-stream → aucune clé dans le trafic.

## Livrables

1. 3 commits (une par vague) sur `feat/j8-sec-05`, PR vers `main`.
2. Backlog : `État d'avancement` **US-SEC-05** (par vague, preuves, validations) + **`Handoff US-SEC-06/07`** (règle locaux loopback + CSP Report-Only/DOMPurify).
3. Insight/erreurs si besoin dans `Guides/Features/SECURITE/`.
