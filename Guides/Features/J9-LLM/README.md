# J9-LLM — Catalogue de modèles central & mise à jour sémantique des providers — README de synthèse

**État :** backlog **OUVERT** (2026-12-02) — jalon `J9-LLM`, US `US-J9-01` → `US-J9-10` à exécuter dans l'ordre.
**Détail des US :** `backlog/j9-llm-backlog.md` · **Prompts Vibe prêts à l'emploi :** `backlog/prompts-vibe/` · **Incidents/erreurs :** `erreurs/` · **Pistes & rapports d'agents :** `insight/`

> Méthodologie identique à `Guides/Features/SECURITE/` (post-clôture allégée) : `README.md` (ce fichier), `backlog/`, `erreurs/`, `insight/`. Règle reprise de J8-SEC : avant chaque merge sur `main`, évaluer tous les nouveaux `insight/*.md` et intégrer ceux qui valent le coup dans le backlog (décisions consignées au §10 du backlog).

## 1. Objectif et arbitrage acté

J8-SEC a livré le **transport** (proxy BFF zero-secret, vault write-only, registre d'adapters en lift & shift). **J9-LLM fait la sémantique** : modèles à jour (GLM, gpt-5.x, gemini-3, grok-4, claude-5.x…), capabilities vérifiées, paramètres modernes (reasoning, thinking, json_schema strict), multimodal, cycle de vie des modèles (découverte/dépréciation/alias), et **une seule source de vérité** qui pilote backend (normalisation) et frontend (formulaires dynamiques).

**Arbitrage (revu avec les retours d'architectes externes, voir `Guides/INSIGHTS/V2-STATE-INSIGHTS/analyse-retours-archis-2026-12-02.md`) :**
- Contrat pivot **`ModelDescriptor`** déclaratif (capabilities, `supportedParameters` avec `disables`/`visibleWhen`, pricing, `status`/`replacedBy`, limites, **provenance + date de vérification**) — consommé par les deux côtés, aucun `if provider === …` dans l'UI.
- **Catalogue hybride** `ModelCatalogService` + `GET /api/llm/models` : registre curaté TS + découverte dynamique des `/models` providers **côté serveur via le vault** (compatible zero-secret J8-SEC), cache TTL 6 h, table `legacyAliases`, profil de famille appliqué aux nouveaux modèles inconnus.
- **Défense en profondeur** : `normalizeRequest` dans chaque adapter avant l'appel sortant → les vieux workflows en base (configs incohérentes type `temperature` + `reasoningEffort`) ne plantent plus (HTTP 400) ni en prod ni dans les tâches Tim.
- UI polymorphe : un seul composant `<LLMConfigForm />` (variantes `full`/`compact`) + `useResolvedLLMConfig` + `reconcileConfigWithDescriptor` au changement de modèle ; prototype vs instance en **detach-on-edit** (`prototypeId`, `prototypeVersion`, `customizedFields`).
- Vagues d'adapters **du plus complexe au plus simple** (même ordre que le lift & shift J8-SEC) : 1) Anthropic + OpenAI, 2) Gemini + xAI, 3) GLM/Mistral/DeepSeek/Qwen/Kimi/Perplexity + locaux.

**Règles d'or J9-LLM** (validées par la revue d'architectes, `Guides/INSIGHTS/V2-STATE-INSIGHTS/Retour-plan-feature.md`) :

- aucune logique de boucle agentique ajoutée côté front — le catalogue sert les deux runtimes (live navigateur et futur runtime serveur J10-RUNTIME, voir PLAN-FEATURES §2) ;
- **god component interdit** : les composants UI de configuration LLM sont des **modules neufs et découplés** — aucune ligne ajoutée dans `V2AgentNode` (2 215 lignes) ni `App.tsx` pendant J9 ;
- **capacités inconnues = conservatrices** : un modèle découvert via `/models` reçoit un profil prudent marqué `provenance: 'inferred'` jusqu'à vérification explicite (jamais de déduction depuis le seul nom/famille) ; cache du catalogue isolé par (utilisateur, credential) ;
- **normalisation jamais silencieuse** : les ajustements de `normalizeRequest` sont retournés et **signalés à l'utilisateur** (accepter/corriger), pas seulement loggés ;
- **parcours complet d'abord** : valider le chemin de bout en bout avec **un modèle + un provider prioritaires** (US-J9-05, Anthropic/OpenAI) avant d'élargir aux autres adapters ;
- **pas de runs background en guest** : sans clé dans le vault, un invité ne peut pas exécuter d'agent en arrière-plan (zero-secret) — le mode background (J10) est réservé aux comptes authentifiés.

## 2. Architecture cible (résumé)

```text
GET /api/llm/models ── ModelCatalogService (hybride)
   ├─ Couche 1 : registre curaté TS (ModelDescriptor[], pricing, provenance + date de vérif)
   ├─ Couche 2 : /models des providers appelés CÔTÉ SERVEUR via CredentialVaultService (TTL 6 h)
   └─ Fusion par famille + legacyAliases → profil auto pour les nouveaux modèles inconnus
        │
        ▼ consommé par
Backend : chaque ILLMProviderAdapter.normalizeRequest() nettoie la config (exclusions
          temperature/reasoning, json_schema strict) avant l'appel HTTP sortant
Frontend : <LLMConfigForm descriptor={…} variant="full|compact" /> (Archi, AgentConfigurationModal,
           panneaux canvas) + useResolvedLLMConfig + reconcileConfigWithDescriptor
           + detach-on-edit (prototypeId / prototypeVersion / customizedFields)
Contrat domain/llm : extensions RÉTROCOMPATIBLES uniquement (contentParts multimodal,
           thinking signé, tool_result explicites) — même règle que SEC-03b
```

## 3. Hors périmètre (reportés — voir PLAN-FEATURES §4)

Runtime serveur des runs (J10-RUNTIME : boucle agent, releases, replay, budgets, Tim), MCP serveur,
handoff, RAG, RBAC multi-user, durcissement CSP, JWT cookie HttpOnly (feature auth dédiée),
sandbox Firecracker. Les modèles **locaux** restent en direct navigateur sans clé (règle loopback US-SEC-06 inchangée).

## 4. Fonctionnement du dossier

- Chaque US a un **agent responsable**, une **criticité**, des **dépendances**, des **risques et conséquences**, des impacts/tests, des **critères d'acceptation**, et se clôture par un bloc **`État d'avancement` + `Handoff US-J9-XX`** rédigé par l'agent.
- Les agents déposent leurs pistes dans `insight/insight-<agent>.md` ; les incidents dans `erreurs/`.
- Prompts Vibe prêts à coller : `backlog/prompts-vibe/us-j9-XX.prompt.md` (branche `feat/j9-llm-XX` depuis `main`).
