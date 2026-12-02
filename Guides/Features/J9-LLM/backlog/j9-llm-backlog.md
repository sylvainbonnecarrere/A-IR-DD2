# Backlog J9-LLM — Catalogue de modèles central & sémantique providers (mise à jour post-J8-SEC)

**Auteur :** `09-architecte-applicatif` (`.vibe/agents/09-architecte-applicatif.agent.toml`)
**Date :** 2026-12-02 · **Branche :** `main`
**Statut :** OUVERT — jalon `J9-LLM`, US `US-J9-01` → `US-J9-10` à exécuter dans l'ordre strict.

**Sources de l'arbitrage :** retours d'architectes externes 2026-12-02
(`Guides/INSIGHTS/V2-STATE-INSIGHTS/analyse-retours-archis-2026-12-02.md`, ex-`archis.md`) +
reports du backlog J8-SEC §10 (`contentParts` multimodal, `reasoning_content` → `thinking`, GLM,
catalogue dynamique `/models`) + catalogue `llmModels.ts` périmé acté en J6/J7.

**Règle d'or :** aucune logique de boucle agentique côté front dans ce jalon (voir PLAN-FEATURES §2).
**Règle contrat :** `backend/src/domain/llm/` reste figé — **ajouts rétrocompatibles uniquement**
(identique à la règle SEC-03b pour le canal `thinking`).

---

### US-J9-01 — Contrat pivot `ModelDescriptor` + règles de compatibilité (fondation)

- **Agent responsable :** `09-architecte-applicatif` (lead) + `03-backend` · **Criticité :** HAUTE (tout le jalon en dépend)
- **Dépendances :** J8-SEC livré (contrat `domain/llm/` figé — extension rétrocompatible autorisée) ; aucun blocage externe.
- **Risques et conséquences :** si le descripteur est mal modélisé, chaque US suivante retombe dans le multi-fichiers dispersé (le mal actuel) ; si on touche aux formulaires existants dans la même US, régression UX assurée → migration progressive, US-J9-08/09 dédiées.
- **Impacts/tests :** nouveau module partagé (ex. `backend/src/domain/llm/modelDescriptor.ts` + type front miroir) : `ModelDescriptor` (id, providerId, displayName, family, status active|preview|deprecated, replacedBy?, limits, capabilities {streaming, toolCalling, strictStructuredOutputs, vision, audio, reasoning, promptCaching}, supportedParameters[] avec control/min/max/options/defaultValue/**disables**/visibleWhen, pricing, **provenance + date de vérification**) ; `LLMExecutionConfig` ; règles de compatibilité (exclusion mutuelle temperature vs reasoning_effort/thinking.budget_tokens, json_schema strict). Tests unitaires du schéma + des règles de compatibilité.
- **Critères d'acceptation :** schéma Zod partagé back/front compilé des deux côtés ; 0 `if provider ===` nécessaire pour décider des champs d'un formulaire (démo sur 3 modèles) ; tests verts ; Prettier ; contrat `domain/llm/` existant non cassé (ajout rétrocompatible uniquement).
- **État d'avancement :** … **Handoff US-J9-01 (`09` + `03`) :** …

### US-J9-02 — `ModelCatalogService` hybride + `GET /api/llm/models` + `legacyAliases`

- **Agent responsable :** `03-backend` · **Criticité :** HAUTE
- **Dépendances :** US-J9-01 (ModelDescriptor) ; vault J8-SEC (appels `/models` **côté serveur** avec la clé du vault — zero-secret respecté, aucun secret côté client).
- **Risques et conséquences :** appeler `/models` des providers pour chaque requête = latence/coût → cache TTL 6 h + pagination ; un provider down ne doit pas casser le catalogue (registre curaté = repli) ; fuite de métadonnées si on loggue les réponses → ne logger que les ids.
- **Impacts/tests :** `GET /api/llm/models` (requireAuth, scoping userId — le catalogue personnel dépend des clés en vault) : fusion registre curaté + découverte dynamique (profil de famille appliqué aux modèles inconnus, ex. `gpt-5.2-2026-11` hérite de `family: 'gpt-5'`) + table `legacyAliases` (migration des anciens ids) + `provenance`/`verifiedAt` par entrée. Tests avec providers mockés (réponses `/models` fixtures), test TTL, test repli provider down.
- **Critères d'acceptation :** endpoint répond { models: ModelDescriptor[], aliases, generatedAt } ; un modèle inconnu d'un provider apparaît avec le profil de sa famille ; un alias legacy résout vers le modèle courant ; tests verts ; gate zero-secret toujours PASS (aucun appel provider depuis le front — `guard-no-provider-fetch`).
- **État d'avancement :** … **Handoff US-J9-02 (`03`) :** …

### US-J9-03 — Extension rétrocompatible du contrat : `contentParts` multimodal + thinking signé + `tool_result` explicites

- **Agent responsable :** `03-backend` + `05-testeur-domaine` (golden tests) · **Criticité :** HAUTE
- **Dépendances :** US-J9-01 ; règle SEC-03b (ajout rétrocompatible = nouveau champ optionnel, jamais de changement de type existant).
- **Risques et conséquences :** `UnifiedChatMessage.content` reste une string (rétrocompat) — `contentParts` est **additionnel** et les anciens messages continuent de fonctionner ; ne pas casser le parsing SSE existant (chunk `thinking` déjà en place).
- **Impacts/tests :** `contentParts[]` (texte/image/pdf/audio + métadonnées) dans le contrat Zod + SSE ; bloc `thinking` avec **signature** (round-trip fidèle) ; blocs `tool_result` explicites dans le transcript. Golden tests par provider sur cas reproductibles. `hasForbiddenSecretKey` continue de rejeter toute clé.
- **Critères d'acceptation :** anciens payloads (content string seule) toujours valides (tests de rétrocompat) ; nouveaux champs optionnels validés ; chunk SSE inchangé pour le texte, nouveaux types de chunk pour thinking signé/contentParts ; tests verts ; contrat figé non cassé (diff = ajouts uniquement).
- **État d'avancement :** … **Handoff US-J9-03 (`03` + `05`) :** …

### US-J9-04 — Normalisation `normalizeRequest` dans chaque adapter (protection des vieux workflows)

- **Agent responsable :** `03-backend` · **Criticité :** HAUTE (évite les HTTP 400 en prod et dans les futures tâches Tim)
- **Dépendances :** US-J9-01 (règles de compatibilité du descripteur).
- **Risques et conséquences :** si la normalisation est silently permissive, on masque des bugs de formulaire → elle doit **logger** (sans secret) chaque ajustement appliqué ; si elle est trop stricte, elle casse des configs valides → s'appuyer exactement sur `disables`/`visibleWhen` du descripteur.
- **Impacts/tests :** chaque `ILLMProviderAdapter` exécute une passe `normalizeRequest(config, descriptor)` avant l'appel HTTP (ex. temperature retirée si le modèle impose un budget de thinking ; json_schema strict forcé si `strictStructuredOutputs`) ; tests par adapter sur configs legacy incohérentes (fixtures d'anciens workflows Mongo).
- **Critères d'acceptation :** une config legacy `temperature: 0.8 + reasoningEffort: 'high'` produit un payload provider valide (test) ; ajustements loggés (jamais de secret dans les logs) ; 0 régression sur les golden tests US-SEC-04 ; tests verts.
- **État d'avancement :** … **Handoff US-J9-04 (`03`) :** …

### US-J9-05 — Vague 1 adapters : Anthropic (thinking.budget_tokens, prompt caching, tools stricts) + OpenAI (gpt-5.x, reasoning_effort, json_schema)

- **Agent responsable :** `03-backend` + `05-testeur-domaine` · **Criticité :** HAUTE
- **Dépendances :** US-J9-01…04.
- **Risques et conséquences :** toucher aux pilotes les plus utilisés = risque de régression chat live → golden tests avant/après + comparaison de transcripts ; ne PAS changer le comportement par défaut (lift & shift sémantique : nouveaux champs optionnels, défauts = comportement actuel).
- **Impacts/tests :** adapters `anthropic`, `openai` mis à jour (nouveaux modèles du catalogue, paramètres reasoning/thinking, caching, strict tools, json_schema) ; golden tests de capabilities (tool calling natif vs repli émulé **visible dans le diagnostic et testé comme mode distinct** — jamais présenté comme équivalent).
- **Critères d'acceptation :** nouveaux modèles sélectionnables via le catalogue ; paramètres modernes appliqués ; repli émulé loggé/testé distinctement ; golden tests OK ; CI verte (tous les gates J8-SEC toujours PASS).
- **État d'avancement :** … **Handoff US-J9-05 (`03` + `05`) :** …

### US-J9-06 — Vague 2 adapters : Google Gemini 3 (thinking_level, context caching) + xAI Grok 4

- **Agent responsable :** `03-backend` + `05-testeur-domaine` · **Criticité :** MOYENNE
- **Dépendances :** US-J9-05 (patterns validés sur la vague 1).
- **Risques et conséquences :** SDK `@google/genai` à mettre à jour (version épinglée, audit OK) ; vision/multimodal via `contentParts` (US-J9-03).
- **Impacts/tests :** adapters `gemini`, `grok` ; golden tests ; multimodal via contentParts.
- **Critères d'acceptation :** idem vague 1 ; tests verts ; gates PASS.
- **État d'avancement :** … **Handoff US-J9-06 (`03` + `05`) :** …

### US-J9-07 — Vague 3 adapters : GLM (Zhipu, endpoint natif), Mistral, DeepSeek, Qwen, Kimi, Perplexity + locaux (Ollama/LMStudio)

- **Agent responsable :** `03-backend` · **Criticité :** MOYENNE
- **Dépendances :** US-J9-05/06 ; règle locaux US-SEC-06 inchangée (direct navigateur, sans clé, URL loopback validée).
- **Risques et conséquences :** GLM a son propre endpoint/SDK (Zhipu) — ne pas le forcer dans `OpenAICompatibleAdapter` si le natif est requis ; `reasoning_content` DeepSeek → mappé sur le canal `thinking` (report J8-SEC §10).
- **Impacts/tests :** adapters `glm` (nouveau), mistral, deepseek, qwen, kimi, perplexity + reglaçés ; golden tests ; mapping `reasoning_content` → `thinking`.
- **Critères d'acceptation :** 10 providers enregistrés (9 actuels + GLM) tous avec descripteur de famille ; tests verts ; gates PASS.
- **État d'avancement :** … **Handoff US-J9-07 (`03`) :** …

### US-J9-08 — UI polymorphe : `<LLMConfigForm />` unique + `useResolvedLLMConfig` + `reconcileConfigWithDescriptor`

- **Agent responsable :** `06-frontend` (lead) + `07-designer-ux` · **Criticité :** HAUTE
- **Dépendances :** US-J9-01 (descripteur) + US-J9-02 (catalogue servi par l'API).
- **Risques et conséquences :** remplacer 3 formulaires dispersés (Archi, AgentConfigurationModal, panneaux canvas) en une fois = risque UX régression → composant unique d'abord, branchement progressif, tests de non-régression e2e existants ; aucun `if provider ===` dans le composant (piloté par le descripteur).
- **Impacts/tests :** `components/llm/LLMConfigForm.tsx` (variantes `full`/`compact`) piloté par `ModelDescriptor.supportedParameters` (sliders/selects/toggles selon `control`, masquage `visibleWhen`, incompatibilités `disables`) ; `hooks/useResolvedLLMConfig.ts` ; `reconcileConfigWithDescriptor(current, newDescriptor)` au changement de modèle (garde les params compatibles, défauts pour les nouveaux, nettoie les invalides/exclus) ; branche dans Archi + AgentConfigurationModal + popovers canvas. Tests composants + e2e.
- **Critères d'acceptation :** un seul composant rend les formulaires LLM des 3 surfaces ; changer de modèle reconcile la config (test) ; 0 `if provider` dans le nouveau code (grep) ; suites front vertes ; Prettier.
- **État d'avancement :** … **Handoff US-J9-08 (`06` + `07`) :** …

### US-J9-09 — Prototype vs instance : detach-on-edit (`prototypeId`, `prototypeVersion`, `customizedFields`)

- **Agent responsable :** `06-frontend` + `09-architecte-applicatif` · **Criticité :** MOYENNE
- **Dépendances :** US-J9-08 ; persistance des instances (Mongo, ne pas casser les workflows existants → champs optionnels + migration lecture).
- **Risques et conséquences :** un workflow doit rester 100 % exécutable même si le prototype est modifié ou supprimé → `llmConfig` complet et autonome sur l'instance (copy-on-write) ; champs `customizedFields` explicites pour l'UI (« Profil Prototype » / « Personnalisé (Workflow) » + « Synchroniser avec le prototype » / « Réinitialiser selon le prototype »).
- **Impacts/tests :** modèle de données instance (champs optionnels, rétrocompat) ; UI des indicateurs + actions sync/reset ; tests de migration (instance sans prototypeId = comportement actuel).
- **Critères d'acceptation :** modifier un champ sur la carte bascule ce champ en « Personnalisé » ; le prototype peut évoluer sans casser l'instance ; reset/sync fonctionnent ; tests verts ; workflows existants inchangés (test de lecture).
- **État d'avancement :** … **Handoff US-J9-09 (`06` + `09`) :** …

### US-J9-10 — Migration des écrans depuis le catalogue + dépréciation/alias UX

- **Agent responsable :** `06-frontend` + `09-architecte-applicatif` · **Criticité :** MOYENNE
- **Dépendances :** US-J9-02, US-J9-08.
- **Risques et conséquences :** `llmModels.ts` (liste statique périmée) doit disparaître sans casser les prototypes enregistrés en base → alias + migration assistée (bannière « modèle déprécié, remplacé par X » avec action de migration) ; ne jamais supprimer un modèle referenced par un workflow sans proposition de remplacement (`replacedBy`).
- **Impacts/tests :** suppression de `llmModels.ts` et de ses imports ; listes de modèles, boutons de la carte, détails → servis par `GET /api/llm/models` ; UI dépréciation + migration assistée ; tests e2e (création agent avec nouveau modèle, workflow avec modèle déprécié).
- **Critères d'acceptation :** 0 import de `llmModels.ts` restant (grep) ; un workflow avec modèle déprécié affiche la bannière + migration ; tests verts ; gates PASS.
- **État d'avancement :** … **Handoff US-J9-10 (`06` + `09`) :** …

---

## 8. Definition of Done (DoD) du jalon J9-LLM

- Contrat pivot + catalogue hybride + 10 adapters à jour + UI polymorphe + detach-on-edit livrés, dans l'ordre, un commit par US/wave, PRs vers `main`.
- Preuves rejouées à chaque US : `npx tsc --noEmit` (front + backend) 0 erreur ; suites jest vertes ; `npm run format:changed` vert ; `npm run audit:workflow-architecture:strict` OK ; **tous les gates J8-SEC restent PASS** (`guard-no-provider-fetch`, `anti-secret-bundle`, `guard-no-secret-localstorage`, `guard-vault-only-decrypt`, `guard-sanitized-render`, `guard-no-sourcemaps`, audits, CodeQL 0 alerte nouvelle) ; contrat `domain/llm/` : diff = ajouts rétrocompatibles uniquement.
- Aucun secret committé (hook `anti-secret-scan.sh` exit 0).

## 9. Gate de clôture J9-LLM

**Trigger :** après US-J9-10. **GO** si DoD §8 entièrement validée avec preuves rejouées et si la revue read-only `@10-securite-audit` ne remonte **aucun CRITIQUE/HIGH ouvert** (réserves MEDIUM/LOW tracées avec owner + date dans `insight/recommandations-architecte.md`). Signé dans ce backlog.

## 10. Historique des revues d'insights avant merge

Règle reprise de J8-SEC : avant chaque merge sur `main`, évaluer tous les nouveaux `insight/*.md` de ce dossier et intégrer ceux qui valent le coup dans ce backlog ; décisions consignées ici.

| Date | Insight | Évaluation | Décision |
|---|---|---|---|
| — | (aucun pour l'instant) | — | — |
