# Analyse des retours archis — `archis.md` (02/12/2026) — compte rendu du responsable

**Auteur :** revue croisée (moi) sur `main` @ `2485478` · **Date :** 2026-12-02
**Source analysée :** `archis.md` (3 architectes externes, 224 lignes) — fichier **supprimé le 2026-12-02 après analyse** ; le plan général consolidé vit dans `PLAN-FEATURES.md` (même dossier).

## 1. Méthode

Lecture complète des 3 revues, puis **vérification factuelle contre le code** des affirmations vérifiables (pas de reprise à l'aveugle).

## 2. Faits vérifiés dans le code (main @ 2485478)

| Affirmation archi | Vérification | Résultat |
|---|---|---|
| Boucle agent dans le navigateur, dupliquée | `runAgentLoop` appelé depuis `components/V2AgentNode.tsx:1007` **et** `hooks/useAgentChat.ts:249` ; le worker durable backend n'exécute que des outils | ✅ confirmé |
| `V2AgentNode` god component | `wc -l` → **2215 lignes** | ✅ confirmé |
| Proxy appelable en process (userId explicite) | `LLMOrchestrationProxy.stream(userId, req, signal)` ; `runId`, `workspaceId`, `agentInstanceId` déjà dans le schéma de requête | ✅ confirmé |
| Contrat message pauvre (`content` string) | `UnifiedChatMessage.content: string` (contrat figé J8-SEC) ; `contentParts` multimodal déjà reporté à J9-LLM (backlog §10) | ✅ confirmé |
| `express.json({limit:'50mb'})` global | `backend/src/server.ts:148-149` | ✅ confirmé |
| `TaskLeaseService` en `Map` mémoire (viole invariant Mongo-seul) | `backend/src/services/taskRuntimeInfra.service.ts:31,87` | ✅ confirmé |
| `isActive` = workflow sélectionné (booléen) | champ booléen sur le modèle Workflow, indexé `(userId, isActive)` | ✅ confirmé |
| Catalogue `llmModels.ts` périmé (gemini-2.5, gpt-4o, pas de GLM…) | déjà acté en session J6/J7 | ✅ confirmé |
| CSP encore Report-Only | choix assumé US-SEC-07 (durcissement = US dédiée, tracée LOW) | ✅ confirmé |
| Un seul tour d'outils puis « faux message user » (useAgentChat) | logique de boucle côté front, sans vrais blocs `tool_result` persistés | ✅ confirmé |

## 3. Par architecte — accord / adaptation / rejet

### Architecte 1 (stratégie produit + fiabilité runtime)

- **Accord fort** : (a) la revue approfondie de la sandbox Docker (capabilities retirées, réseau, montages, limites CPU/mémoire, identité des processus, chemins d'évasion) — la passerelle dédiée ne prouve pas seule la contention → **US sécurité dédiée** ; (b) idempotence `(runId, toolCallId)` + état « résultat incertain » pour les outils à effet de bord, quarantaine réservée aux cas ambigus → **à intégrer au futur runtime serveur** ; (c) catalogue central de modèles/capacités avec **provenance + date de vérification** et tests reproductibles des adapters → **cœur de J9-LLM** ; (d) le repli émulé de tool-calling doit être **visible dans le diagnostic et testé comme mode distinct**, jamais présenté comme équivalent au natif → retenu ; (e) ordre de livraison « contrats d'abord » (modes/lieux d'exécution, capabilities, interface outils, états run/tâche, permissions, budgets) → **c'est exactement notre méthode backlog, on la garde**.
- **Pour le responsable (pas du code)** : fixer le cap produit (constructeur/runtime de workflows agents type n8n-agents/CrewAI, pas outil de contrôle d'agents de codage) et le différenciateur mesurable (exécutions reproductibles, contrôle des permissions, auditabilité, reprise fiable). À trancher avec toi, pas par moi.
- **Adaptation** : le périmètre « trop large pour un solo » — on ne réduit pas le scope d'un coup ; on séquence (voir §4).

### Architecte 2 (critique code + architecture serveur)

- **Accord fort — point le plus important** : « la boucle agentique tourne dans le navigateur » → fermer l'onglet tue l'agent, Tim (cron/webhooks) est impossible sans runtime serveur, et on a investi dans la durabilité de la feuille (l'outil) plutôt que du tronc (la boucle LLM). **C'est le chantier structurel n°1 après J9-LLM** → je le baptise **J10-RUNTIME** (AgentRunner serveur sur le worker durable, modèles WorkflowRelease/WorkflowRun/TaskInstance persistés, replay par numéro de séquence `afterSeq`, budgets par release + kill-switch, `executionLocus: 'browser'` pour les nœuds locaux, schedules Mongo avec claim atomique + clé `scheduleId+fireTime`, webhooks HMAC, délégation en tâches enfants avec `kind` sémantique sur les edges).
- **Accord** : un seul moteur serveur pour « live » et « suivi » (le navigateur devient client de `useRuntimeStore`/`useWorkflowRunSync`) ; activation = snapshot immuable `WorkflowRelease` (jamais le brouillon du canvas), validation à l'activation (cycles, provider joignable + clé dans le vault, outils autorisés, budgets) ; durabilité au grain du tour LLM (transcript en blocs, reprise par relecture) ; budgets + approbation humaine (`blocked`) pour les outils à effet de bord ; `web_fetch` borné (`allowed_domains`, `max_uses`).
- **Accord** : supprimer le `TaskLeaseService` en `Map` (ne rien bâtir dessus ; le remplacer par un lease Mongo dans J10-RUNTIME) ; réduire le `express.json` global 50mb (quick win, limites par route).
- **Adaptation** : « supprimer la boucle dupliquée dans le front » — oui comme objectif, mais **pas avant** que le runtime serveur existe : sinon on casse le chat live. Transition : front pour le live, serveur pour le background, puis migration.
- **Reporté (les deux archis 1 et 2 s'accordent)** : délégation/handoff/MCP serveur après stabilisation permissions + observabilité.

### Architecte 3 (catalogue LLM cloud — le cœur de J9-LLM)

- **Accord total sur le fond** : couplage fort `llmModels.ts` ↔ formulaires dispersés ; incompatibilités sémantiques modernes (exclusion mutuelle `temperature` vs `reasoning_effort`/`thinking.budget_tokens`, `json_schema` strict) provoquant des HTTP 400 à l'exécution ; duplication de la logique de rendu/validation ; absence de cycle de vie des modèles (découverte/dépréciation, alias).
- **Retenu pour J9-LLM** : (1) **contrat pivot `ModelDescriptor`** déclaratif (capabilities, `supportedParameters` avec `disables`/`visibleWhen`, pricing, `status`/`replacedBy`, limites) consommé par le backend (normalisation) **et** le front (formulaires dynamiques) — aucun `if provider === …` côté UI ; (2) **catalogue hybride** `ModelCatalogService` + `GET /api/llm/models` : registre curaté TS + découverte dynamique via `/models` des providers **côté serveur via le vault** (compatible zero-secret J8-SEC ✅), cache TTL, table `legacyAliases` ; (3) **normalisation dans chaque adapter** (`normalizeRequest` avant l'appel sortant) pour protéger les anciens workflows en base ; (4) `<LLMConfigForm />` unique (variantes full/compact) + `useResolvedLLMConfig` + `reconcileConfigWithDescriptor` au changement de modèle ; (5) prototype vs instance en « detach-on-edit » (`prototypeId`, `prototypeVersion`, `customizedFields`) ; (6) vagues d'adapters du plus complexe au plus simple : Anthropic/OpenAI → Gemini/xAI → GLM/Mistral/DeepSeek/Groq/locaux.
- **Adaptation** : les « semaines » proposées → à réestimer en jours pour un solo ; l'ordre des vagues reste le nôtre (lift & shift déjà posé en J8-SEC).

## 4. Conséquences — ordre retenu

1. **J9-LLM maintenant** (scope : contrats + catalogue + adapters sémantiques + formulaires dynamiques + `contentParts`/thinking signé en extension rétrocompatible du contrat figé). **Règle d'or** : J9-LLM ne doit rajouter **aucune** logique de boucle côté front — le catalogue sert les deux runtimes.
2. **Quick wins structurels immédiats** (peu coûteux, avant ou pendant J9) : `express.json` 50mb global → limites par route ; supprimer le `TaskLeaseService` Map ; durcissement CSP (US dédiée) ; revue sandbox Docker ; migration JWT `localStorage` → cookie HttpOnly (déjà tracée MEDIUM dans `recommandations-architecte.md`).
3. **J10-RUNTIME ensuite** (boucle serveur, releases, replay, budgets, Tim cron/webhooks multi-runs, délégation) — prérequis du volet D que tu voulais (événements CRON avec runs simultanés : lever le verrou one-run-per-workspace).
4. **Reportés** : MCP serveur, handoff, RAG vectoriel, RBAC multi-user, quotas — après J10.

## 5. Ce que ça change dans le backlog J9-LLM (à rédiger)

- US-J9-01 : contrat pivot `ModelDescriptor` + règles de compatibilité (source de vérité unique, tests).
- US-J9-02 : `ModelCatalogService` hybride + `GET /api/llm/models` + `legacyAliases` (appel `/models` côté serveur via vault, TTL, provenance/date).
- US-J9-03 : extension rétrocompatible du contrat `domain/llm` (`contentParts`, thinking signé) — même règle que SEC-03b.
- US-J9-04 : normalisation `normalizeRequest` dans les adapters (protection vieux workflows).
- US-J9-05…09 : vagues providers (Anthropic/OpenAI, Gemini/xAI, GLM/Mistral/DeepSeek/Groq, locaux) avec golden tests de capacités.
- US-J9-10 : UI polymorphe `<LLMConfigForm/>` + `useResolvedLLMConfig` + detach-on-edit.
- US-J9-11 : quick wins structurels (50mb, TaskLeaseService, CSP, sandbox review) — ou US séparées.
