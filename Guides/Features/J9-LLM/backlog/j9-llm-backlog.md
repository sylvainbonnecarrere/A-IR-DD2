# Backlog J9-LLM — Catalogue de modèles central & sémantique providers (mise à jour post-J8-SEC)

**Auteur :** `09-architecte-applicatif` (`.vibe/agents/09-architecte-applicatif.agent.toml`)
**Date :** 2026-12-02 · **Branche :** `main`
**Statut :** OUVERT — jalon `J9-LLM`, US `US-J9-00` → `US-J9-10`. **Cœur du jalon : US-J9-00 → US-J9-05** (dans l'ordre strict) ; US-J9-06 → US-J9-10 peuvent tourner **en parallèle ou après** le cœur (les contrats de domaine purs de J10-RUNTIME peuvent aussi démarrer dès maintenant, en parallèle — voir PLAN-FEATURES §3).

**Sources de l'arbitrage :** retours d'architectes externes 2026-12-02
(`Guides/INSIGHTS/V2-STATE-INSIGHTS/analyse-retours-archis-2026-12-02.md`, ex-`archis.md`) **+ revue
validée du plan** (`Guides/INSIGHTS/V2-STATE-INSIGHTS/Retour-plan-feature.md`, 2026-12-02 — GO
conditionnel, critiques intégrées dans les US ci-dessous et consignées au §10) + reports du
backlog J8-SEC §10 (`contentParts` multimodal, `reasoning_content` → `thinking`, GLM, catalogue
dynamique `/models`) + catalogue `llmModels.ts` périmé acté en J6/J7.

**Règle d'or :** aucune logique de boucle agentique côté front dans ce jalon (voir PLAN-FEATURES §2).
**Règle contrat :** `backend/src/domain/llm/` reste figé — **ajouts rétrocompatibles uniquement**
(identique à la règle SEC-03b pour le canal `thinking`).

**Organisation du parallélisme** (voir aussi `backlog/prompts-vibe/README.md`) : **US-J9-00 ∥ US-J9-02
en parallèle dès maintenant** (US-J9-01 mergée ✅ PR #61 ; fichiers disjoints : sandbox/CI vs
catalogue `domain/llm/` + routes) ;
cœur **séquentiel strict** 00 → 01 → 02 → 03 → 04 → 05 (chaque branche repart du `main` à jour, rebase
avant merge) ; **US-J9-06…10 en parallèle après le cœur** (adapters `@13-providers-llm` vs UI
`@06-frontend`, zones disjointes). Règle de conflit : même fichier touché par deux US parallèles →
le premier PR mergé gagne, l'autre rebase et résout ; jamais de force-push sur une branche de PR.

---

### US-J9-00 — Quick wins structurels bloquants avant J10-RUNTIME

- **Agent responsable :** `02-securite` (lead, sandbox) + `03-backend` + `04-cicd-installation` · **Criticité :** HAUTE — **bloquant avant J10** (dernier surface d'attaque critique une fois les secrets verrouillés par J8-SEC)
- **Dépendances :** aucune (peut démarrer immédiatement, en parallèle de US-J9-01).
- **Risques et conséquences :** hardening sandbox = changements d'exécution des fonctions → tests de non-régression des fonctions existantes (`hello_test` en référence, et la fonction native web search `test:web-search-py`) ; **ne PAS appliquer `--network none` en bloc** : les contrats d'exécution distinguent déjà `none` et `restricted`, et la fonction native web search a besoin d'egress → politique réseau **`none` par défaut, `restricted` par politique d'outil via un egress filtré** (recommandation revue 2026-12-02) ; express.json 50mb → vérifier les routes qui en ont besoin (uploads média) avant de réduire.
- **Impacts/tests :** (a) **revue + hardening sandbox Docker** : réseau `none` par défaut + `restricted` par politique d'outil via egress filtré (allowlist de domaines/egress), `cap-drop: ALL` (+ caps explicitement requises), user non-root, montages read-only, limites CPU/mémoire/timeout, chemins d'évasion — rapport d'audit déposé dans `insight/` ; test de non-régression `test:web-search-py` (web search native fonctionne en `restricted`) ; (b) `express.json({limit:'50mb'})` global (`backend/src/server.ts:148`) → limites par route (uploads média gardent une limite explicite, le reste 1mb) ; (c) supprimer `TaskLeaseService` en `Map` mémoire (`backend/src/services/taskRuntimeInfra.service.ts:31,87` — viole l'invariant « Mongo seul ») : code mort ou remplacé par un lease Mongo quand J10-RUNTIME démarre.
- **Critères d'acceptation :** (a) conteneur sandbox en `none` par défaut, `restricted` avec egress filtré selon la politique d'outil, sans cap, non-root, limites appliquées — prouvé par des tests d'exécution de fonction (incluant `test:web-search-py`) + rapport ; (b) `grep "50mb"` → 0 hit global, limites par route en place ; (c) 0 `new Map` dans `taskRuntimeInfra.service.ts` ; suites backend vertes ; gates PASS ; Prettier.
- **État d'avancement :** … **Handoff US-J9-00 (`02` + `03` + `04`) :** …

### US-J9-01 — Contrat pivot `ModelDescriptor` + règles de compatibilité (fondation)

- **Agent responsable :** `09-architecte-applicatif` (lead) + `03-backend` · **Criticité :** HAUTE (tout le jalon en dépend)
- **Dépendances :** J8-SEC livré (contrat `domain/llm/` figé — extension rétrocompatible autorisée) ; aucun blocage externe.
- **Risques et conséquences :** si le descripteur est mal modélisé, chaque US suivante retombe dans le multi-fichiers dispersé (le mal actuel) ; si on touche aux formulaires existants dans la même US, régression UX assurée → migration progressive, US-J9-08/09 dédiées.
- **Impacts/tests :** nouveau module partagé (ex. `backend/src/domain/llm/modelDescriptor.ts` + type front miroir) : `ModelDescriptor` (id, providerId, displayName, family, status active|preview|deprecated, replacedBy?, limits, capabilities {streaming, toolCalling, strictStructuredOutputs, vision, audio, reasoning, promptCaching}, supportedParameters[] avec control/min/max/options/defaultValue/**disables**/visibleWhen, pricing, **provenance + date de vérification**) ; `LLMExecutionConfig` ; règles de compatibilité (exclusion mutuelle temperature vs reasoning_effort/thinking.budget_tokens, json_schema strict). Tests unitaires du schéma + des règles de compatibilité.
- **Critères d'acceptation :** schéma Zod partagé back/front compilé des deux côtés ; 0 `if provider ===` nécessaire pour décider des champs d'un formulaire (démo sur 3 modèles) ; tests verts ; Prettier ; contrat `domain/llm/` existant non cassé (ajout rétrocompatible uniquement).
- **État d'avancement :** LIVRÉE 2026-12-02. Module `backend/src/domain/llm/modelDescriptor.ts` (ajout rétrocompatible, contrat existant non touché) + miroir front `types/llm/modelDescriptor.types.ts`. Contenu : `ModelDescriptorSchema` (id, providerId, displayName, family, status, replacedBy?, limits, capabilities 7 flags, supportedParameters[] avec control slider|select|number|toggle|json_schema + min/max/step/options/defaultValue/disables[]/visibleWhen, pricing, provenance curated|inferred|verified + verifiedAt), `LLMExecutionConfigSchema`, `ParameterDefinitionSchema`, fonctions pures `checkCompatibility` (5 règles : température vs reasoning, json_schema strict, promptCaching, tools, paramètre non supporté), `getDisabledParameters`, `isParameterVisible`, `getVisibleParameters`, `buildInferredDescriptor` (profil conservateur). Preuves : `cd backend && npx tsc --noEmit` 0 erreur ; `npx tsc --noEmit` (front) 0 erreur ; `cd backend && npx jest src/domain/llm --runInBand` 55/55 PASS (6 suites dont 18 nouveaux tests modelDescriptor) ; `npx jest tests/unitaires/modelDescriptor.types.test.ts --runInBand` 5/5 PASS ; suites complètes rejouées : `cd backend && npx jest --runInBand` 149 suites/1018 tests PASS (exit 0, 5 suites skippées préexistantes) et `npx jest --runInBand` (front) 105 suites/769 tests PASS (exit 0) ; `npx prettier --check` sur les 4 nouveaux fichiers OK + `npm run format:changed` OK ; `npm run audit:workflow-architecture:strict` OK ; gates J8-SEC tous PASS (`audit:gate:no-provider-fetch`, `audit:gate:no-secret-localstorage`, `audit:gate:vault-only-decrypt`, `audit:gate:sanitized-render`, `audit:gate:no-sourcemaps`, `audit:gate:anti-secret-bundle`, `node scripts/ci/audit-gate.mjs` racine + `--prefix backend`) ; `bash .vibe/hooks/anti-secret-scan.sh` exit 0. Piège rencontré : `disables[].parameters` exige `min(1)` côté Zod (un fixture avec `[]` faisait échouer le parse). Démo 0 `if provider` : test `getVisibleParameters` sur 3 modèles (claude-sonnet-5-5, gpt-5, profil inferred local) piloté exclusivement par supportedParameters/visibleWhen.
- **Handoff US-J9-01 (`09` + `03`) :** (1) **Provenance** : `inferred` = profil conservateur construit par `buildInferredDescriptor` (streaming seul, limites par défaut 128k/4k) — US-J9-02 doit l'utiliser pour toute entrée découverte via `/models`, et ne jamais inférer de capacités depuis le nom/famille ; le passage à `verified` + `verifiedAt` se fait par test de capability explicite. (2) **Règles de compatibilité** : `checkCompatibility(descriptor, config)` retourne des `CompatibilityViolation[]` — consommable côté backend (normalisation US-J9-04, jamais silencieuse) et front (désactivation de champs). Règles actives : température↔reasoningEffort/thinkingBudgetTokens, json_schema↔strictStructuredOutputs+jsonSchema présent, enablePromptCaching↔promptCaching, enableTools↔toolCalling, tout paramètre réglé doit être dans supportedParameters. (3) **Points d'extension** : ajouter un paramètre = une entrée `ParameterDefinition` dans le descripteur (champ optionnel, rétrocompatible) ; ajouter une règle = une branche dans `checkCompatibility` + test ; le miroir front `types/llm/modelDescriptor.types.ts` doit rester aligné (types + helpers purs uniquement, pas de Zod côté client pour alléger le bundle). Aucun secret n'est typé ni sérialisé par ce contrat.

### US-J9-02 — `ModelCatalogService` hybride + `GET /api/llm/models` + `legacyAliases`

- **Agent responsable :** `03-backend` · **Criticité :** HAUTE
- **Dépendances :** US-J9-01 (ModelDescriptor) ; vault J8-SEC (appels `/models` **côté serveur** avec la clé du vault — zero-secret respecté, aucun secret côté client).
- **Risques et conséquences :** appeler `/models` des providers pour chaque requête = latence/coût → cache TTL 6 h + pagination ; un provider down ne doit pas casser le catalogue (registre curaté = repli) ; fuite de métadonnées si on loggue les réponses → ne logger que les ids.
- **Impacts/tests :** `GET /api/llm/models` (requireAuth, scoping userId — le catalogue personnel dépend des clés en vault) : fusion registre curaté + découverte dynamique + table `legacyAliases` + `provenance`/`verifiedAt` par entrée. **Règles revues par les archis :** un modèle découvert via `/models` n'hérite JAMAIS de capacités fiables de son seul nom/famille → il reçoit un **profil conservateur** (capacités minimales sûres : streaming uniquement, pas de tool-calling natif supposé, pas de vision) marqué **`provenance: 'inferred'`** jusqu'à vérification explicite (curated registry ou test de capability) qui passe `provenance: 'verified'` + `verifiedAt` ; le **cache est isolé par (userId, credential)** (jamais de cache global cross-user). Note J10 : une `WorkflowRelease` **fige le descripteur** du modèle embarqué (une dépréciation ne modifie pas silencieusement un workflow activé). Tests avec providers mockés (fixtures `/models`), test TTL, test repli provider down, test cache isolé par user, test provenance inferred→verified. **Registre curaté = fichier versionné d'abord** (`backend/src/domain/llm/modelRegistry.curated.ts`, revue de diff dans les PR ; migration Mongo seulement si le catalogue grossit — insight-09 §1) + **petit script CI** `scripts/ci/` vérifiant l'alignement du miroir front `types/llm/modelDescriptor.types.ts` (insight-09 §2, owner `@04-cicd-installation`).
- **Critères d'acceptation :** endpoint répond { models: ModelDescriptor[], aliases, generatedAt } ; un modèle inconnu apparaît avec profil **conservateur + `provenance: 'inferred'`** (test) ; un alias legacy résout vers le modèle courant ; tests verts ; gate zero-secret toujours PASS (aucun appel provider depuis le front — `guard-no-provider-fetch`).
- **État d'avancement :** … **Handoff US-J9-02 (`03`) :** …

### US-J9-03 — Extension rétrocompatible du contrat : `contentParts` multimodal + thinking signé + `tool_result` explicites

- **Agent responsable :** `03-backend` + `05-testeur-domaine` (golden tests) · **Criticité :** HAUTE
- **Dépendances :** US-J9-01 ; règle SEC-03b (ajout rétrocompatible = nouveau champ optionnel, jamais de changement de type existant).
- **Risques et conséquences :** `UnifiedChatMessage.content` reste une string (rétrocompat) — `contentParts` est **additionnel** et les anciens messages continuent de fonctionner ; ne pas casser le parsing SSE existant (chunk `thinking` déjà en place).
- **Impacts/tests :** `contentParts[]` (texte/image/pdf/audio + métadonnées) dans le contrat Zod + SSE ; bloc `thinking` avec **signature** ; blocs `tool_result` explicites dans le transcript. **Round-trip complet (revu archis) :** dans `formatMessages`, un message assistant avec `toolCalls` **conserve son texte** ; les blocs thinking signés sont **renvoyés avec les `tool_use`** (sinon l'API rejette le multi-tour) ; les blocs serveur `server_tool_use` / `web_search_tool_result` sont gérés et leur `encrypted_content` est **renvoyé tel quel** en multi-tours (exigé par la doc provider). Golden tests par provider sur cas reproductibles (incluant un multi-tour avec tool_use + thinking). `hasForbiddenSecretKey` continue de rejeter toute clé.
- **Critères d'acceptation :** anciens payloads (content string seule) toujours valides (tests de rétrocompat) ; nouveaux champs optionnels validés ; chunk SSE inchangé pour le texte, nouveaux types de chunk pour thinking signé/contentParts ; **round-trip multi-tour tool_use + thinking signé + web search (serveur) validé en critère d'acceptation** (message assistant avec `toolCalls` conserve son texte, thinking signé renvoyé avec les `tool_use`, `encrypted_content` des blocs `server_tool_use`/`web_search_tool_result` renvoyé tel quel) — ce scénario était déjà dans Impacts/tests, il devient CA ; **test de contrat live optionnel nocturne** (job CI `if: schedule`, avec une clé de test dédiée, jamais committée — en complément des golden tests à fixtures, qui sont ce qui a laissé passer `computer_2025_01`) ; tests verts ; contrat figé non cassé (diff = ajouts uniquement).
- **État d'avancement :** … **Handoff US-J9-03 (`03` + `05`) :** …

### US-J9-04 — Normalisation `normalizeRequest` dans chaque adapter (protection des vieux workflows)

- **Agent responsable :** `03-backend` · **Criticité :** HAUTE (évite les HTTP 400 en prod et dans les futures tâches Tim)
- **Dépendances :** US-J9-01 (règles de compatibilité du descripteur).
- **Risques et conséquences :** la normalisation ne doit **jamais corriger silencieusement** (revu archis) : logger ne suffit pas → chaque ajustement est **retourné dans la réponse/les métadonnées et signalé à l'utilisateur** (accepter ou corriger), sinon un réglage demandé peut être supprimé sans qu'il le sache ; en tâche background (futur Tim), les ajustements sont loggés + flaggés dans le run. Si elle est trop stricte, elle casse des configs valides → s'appuyer exactement sur `disables`/`visibleWhen` du descripteur.
- **Impacts/tests :** chaque `ILLMProviderAdapter` exécute une passe `normalizeRequest(config, descriptor)` avant l'appel HTTP (ex. temperature retirée si le modèle impose un budget de thinking ; json_schema strict forcé si `strictStructuredOutputs`) et **retourne la liste des ajustements appliqués** (`NormalizationAdjustment[]` : champ, ancienne→nouvelle valeur, raison) ; le proxy les remonte dans le chunk/les métadonnées SSE (jamais de secret) ; le front les affiche (toast/bannière « ajusté pour le modèle X : … » avec actions accepter/corriger). **Validateur de compatibilité esquissé dès J9** (prépare J10) : mode « brouillon » (canvas) **tolérant** vs mode « activation/release » **strict** — un brouillon invalide ne bloque pas l'itération, une release invalide est refusée. Tests par adapter sur configs legacy incohérentes (fixtures d'anciens workflows Mongo) + test de remontée des ajustements. **Défauts effectifs** (insight-09 §4) : `LLMExecutionConfigSchema` est `.partial()` — si les défauts (`enableTools: true`, `enablePromptCaching: false`) sont nécessaires, appliquer `.default()` au niveau champ (sans `.partial()` global) ou normaliser via `getDefaultConfig(descriptor)` côté consommateur.
- **Critères d'acceptation :** une config legacy `temperature: 0.8 + reasoningEffort: 'high'` produit un payload provider valide **et** un ajustement remonté/signalé (test) ; ajustements loggés sans secret ; 0 régression sur les golden tests US-SEC-04 ; tests verts.
- **État d'avancement :** … **Handoff US-J9-04 (`03`) :** …

### US-J9-05 — Vague 1 adapters : Anthropic + OpenAI — **parcours complet de bout en bout sur un modèle prioritaire**

- **Agent responsable :** `13-providers-llm` (lead, nouvel agent) + `05-testeur-domaine` (golden) · **Criticité :** HAUTE — **cette US valide le tunnel de livraison complet** (catalogue → descripteur → formulaire → proxy → adapter → SSE → affichage) avec **un modèle + un provider prioritaires** avant d'élargir (revu archis : éviter le tunnel de livraison)
- **Dépendances :** US-J9-01…04.
- **Risques et conséquences :** toucher aux pilotes les plus utilisés = risque de régression chat live → golden tests avant/après + comparaison de transcripts ; ne PAS changer le comportement par défaut (nouveaux champs optionnels, défauts = comportement actuel).
- **Impacts/tests :** adapters `anthropic`, `openai` mis à jour (modèles 5.x/curated à jour — **claude-sonnet-5-5 / claude-opus-5-5 / claude-haiku-5-5**, gpt-5.x ; paramètres reasoning/thinking, caching, strict tools, json_schema). **Correctifs Anthropic listés par la revue archis :** types d'outils serveur à jour (`web_search_20250305` / `web_fetch_20250910`, ou variantes `_20260209`/`_20260318` — plus `computer_2025_01`) ; `output_config.format` au lieu de `response_format` ; `max_tokens` **configurable** (plus figé à 4096) ; blocs `server_tool_use` et `web_search_tool_result` gérés avec echo de `encrypted_content` tel quel en multi-tours ; `allowed_callers: ["direct"]` pour du web search direct (depuis `_20260209` le défaut `code_execution` exige un modèle compatible). Golden tests de capabilities (tool calling natif vs repli émulé **visible dans le diagnostic et testé comme mode distinct** — jamais présenté comme équivalent) + **test E2E complet** (création agent → choix modèle via catalogue → chat stream SSE → tool call → réponse).
- **Critères d'acceptation :** parcours E2E complet vert sur le modèle prioritaire ; nouveaux modèles sélectionnables via le catalogue ; correctifs Anthropic appliqués (golden tests **+ test de contrat live optionnel nocturne avec clé de test**, voir US-J9-03) ; paramètres modernes appliqués ; repli émulé loggé/testé distinctement ; **`web_fetch` : `allowed_domains` + `max_uses` obligatoires dès la publication d'un workflow utilisant cet outil** (validation d'activation esquissée dès J9, bloquante avant les runs autonomes J10 — un workflow publié avec web_fetch sans ces garde-fous est refusé) ; golden tests OK ; CI verte (tous les gates J8-SEC toujours PASS).
- **État d'avancement :** … **Handoff US-J9-05 (`03` + `05`) :** …

### US-J9-06 — Vague 2 adapters : Google Gemini 3 (thinking_level, context caching) + xAI Grok 4 — *parallèle/après le cœur 00-05*

- **Agent responsable :** `13-providers-llm` + `05-testeur-domaine` · **Criticité :** MOYENNE
- **Dépendances :** US-J9-05 (patterns validés sur la vague 1).
- **Risques et conséquences :** SDK `@google/genai` à mettre à jour (version épinglée, audit OK) ; vision/multimodal via `contentParts` (US-J9-03).
- **Impacts/tests :** adapters `gemini`, `grok` ; golden tests ; multimodal via contentParts.
- **Critères d'acceptation :** idem vague 1 ; tests verts ; gates PASS.
- **État d'avancement :** … **Handoff US-J9-06 (`03` + `05`) :** …

### US-J9-07 — Vague 3 adapters : GLM (Zhipu, endpoint natif), Mistral, DeepSeek, Qwen, Kimi, Perplexity + locaux (Ollama/LMStudio) — *parallèle/après le cœur 00-05*

- **Agent responsable :** `13-providers-llm` · **Criticité :** MOYENNE
- **Dépendances :** US-J9-05/06 ; règle locaux US-SEC-06 inchangée (direct navigateur, sans clé, URL loopback validée).
- **Risques et conséquences :** GLM a son propre endpoint/SDK (Zhipu) — ne pas le forcer dans `OpenAICompatibleAdapter` si le natif est requis ; `reasoning_content` DeepSeek → mappé sur le canal `thinking` (report J8-SEC §10).
- **Impacts/tests :** adapters `glm` (nouveau), mistral, deepseek, qwen, kimi, perplexity + reglaçés ; golden tests ; mapping `reasoning_content` → `thinking`.
- **Critères d'acceptation :** 10 providers enregistrés (9 actuels + GLM) tous avec descripteur de famille ; tests verts ; gates PASS.
- **État d'avancement :** … **Handoff US-J9-07 (`03`) :** …

### US-J9-08 — UI polymorphe : `<LLMConfigForm />` unique + `useResolvedLLMConfig` + `reconcileConfigWithDescriptor` — *en parallèle/après le cœur, avec règle anti-god-component*

- **Agent responsable :** `06-frontend` (lead) + `07-designer-ux` · **Criticité :** HAUTE
- **Dépendances :** US-J9-01 (descripteur) + US-J9-02 (catalogue servi par l'API).
- **Risques et conséquences :** remplacer 3 formulaires dispersés (Archi, AgentConfigurationModal, panneaux canvas) en une fois = risque UX régression → composant unique d'abord, branchement progressif, tests de non-régression e2e existants ; aucun `if provider ===` dans le composant (piloté par le descripteur). **Règle anti-god-component (revue archis) :** les nouveaux composants UI de configuration LLM vivent dans des **modules neufs et découplés** (ex. `components/llm/`) — **aucune ligne ajoutée dans `V2AgentNode` (2 215 lignes) ni `App.tsx`** pendant J9 ; un grep CI ou une revue de PR bloque le diff si ces fichiers sont touchés par cette US.
- **Impacts/tests :** `components/llm/LLMConfigForm.tsx` (variantes `full`/`compact`) piloté par `ModelDescriptor.supportedParameters` (sliders/selects/toggles selon `control`, masquage `visibleWhen`, incompatibilités `disables`) ; `hooks/useResolvedLLMConfig.ts` ; `reconcileConfigWithDescriptor(current, newDescriptor)` au changement de modèle (garde les params compatibles, défauts pour les nouveaux, nettoie les invalides/exclus) ; branche dans Archi + AgentConfigurationModal + popovers canvas. Tests composants + e2e.
- **Critères d'acceptation :** un seul composant rend les formulaires LLM des 3 surfaces ; changer de modèle reconcile la config (test) ; 0 `if provider` dans le nouveau code (grep) ; suites front vertes ; Prettier.
- **État d'avancement :** … **Handoff US-J9-08 (`06` + `07`) :** …

### US-J9-09 — Prototype vs instance : detach-on-edit (`prototypeId`, `prototypeVersion`, `customizedFields`) — *reportable si le besoin n'est pas avéré (revue archis)*

- **Agent responsable :** `06-frontend` + `09-architecte-applicatif` · **Criticité :** MOYENNE (peut attendre le cœur 00-05, voire J10+)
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

- Cœur US-J9-00…05 livré dans l'ordre (quick wins bloquants + contrat pivot + catalogue + contrat étendu + normalisation + vague 1 **avec parcours E2E complet validé sur un modèle prioritaire**) ; US-J9-06…10 en parallèle ou après, un commit par US/wave, PRs vers `main`.
- Preuves rejouées à chaque US : `npx tsc --noEmit` (front + backend) 0 erreur ; suites jest vertes ; `npm run format:changed` vert ; `npm run audit:workflow-architecture:strict` OK ; **tous les gates J8-SEC restent PASS** (`guard-no-provider-fetch`, `anti-secret-bundle`, `guard-no-secret-localstorage`, `guard-vault-only-decrypt`, `guard-sanitized-render`, `guard-no-sourcemaps`, audits, CodeQL 0 alerte nouvelle) ; contrat `domain/llm/` : diff = ajouts rétrocompatibles uniquement.
- Règles transverses vérifiées à chaque US : 0 ligne ajoutée dans `V2AgentNode`/`App.tsx` (god component) ; modèles `provenance: 'inferred'` = profil conservateur ; normalisation jamais silencieuse (ajustements remontés) ; aucun run background en guest.
- Aucun secret committé (hook `anti-secret-scan.sh` exit 0).

## 9. Gate de clôture J9-LLM

**Trigger :** après US-J9-10. **GO** si DoD §8 entièrement validée avec preuves rejouées et si la revue read-only `@10-securite-audit` ne remonte **aucun CRITIQUE/HIGH ouvert** (réserves MEDIUM/LOW tracées avec owner + date dans `insight/recommandations-architecte.md`). Signé dans ce backlog.

## 10. Historique des revues d'insights avant merge

Règle reprise de J8-SEC : avant chaque merge sur `main`, évaluer tous les nouveaux `insight/*.md` de ce dossier et intégrer ceux qui valent le coup dans ce backlog ; décisions consignées ici.

| Date | Insight | Évaluation | Décision |
|---|---|---|---|
| 2026-12-02 | `Retour-plan-feature.md` (revue validée du plan + J9 par les archis, hors dossier `insight/`) | GO conditionnel, critiques légitimes | **INTÉGRÉ** : US-J9-00 quick wins bloquants (sandbox Docker, 50mb, TaskLeaseService) ; US-J9-02 profil conservateur + `provenance:'inferred'` + cache isolé par (user, credential) + release fige le descripteur ; US-J9-03 round-trip complet (texte+toolCalls, thinking signé renvoyé, server_tool_use/web_search_tool_result) ; US-J9-04 normalisation jamais silencieuse (ajustements signalés) + validateur brouillon/release esquissé ; US-J9-05 parcours E2E complet sur 1 modèle prioritaire + correctifs Anthropic (types outils serveur à jour, `output_config.format`, `max_tokens` configurable, echo `encrypted_content`, `allowed_callers:["direct"]`) + modèles claude-5.x ; US-J9-06/07/08 en parallèle après le cœur, US-J9-09 reportable ; règle anti-god-component (0 ligne dans `V2AgentNode`/`App.tsx`) ; PLAN-FEATURES §2 : background réservé aux comptes authentifiés (guest sans clé vault), joignabilité provider = préflight pas condition de publication, `executionLocus` explicite appareil-vs-serveur, snapshot fige descripteur + versions d'outils |
| 2026-12-02 | Second tour de recommandations (complément de revue, 2026-12-02) — **attribution prudente** : `Retour-plan-feature.md` reprend en partie le texte du responsable verbatim, chaque point n'est pas une validation indépendante (note de traçabilité ajoutée à PLAN-FEATURES §6) | légitimes | **INTÉGRÉ** : US-J9-00 politique réseau sandbox **`none` par défaut, `restricted` par politique d'outil via egress filtré** (pas de `--network none` en bloc — ne pas casser la fonction native web search `test:web-search-py`) ; US-J9-03 CA += round-trip multi-tour tool_use + thinking + web search **en critère d'acceptation** + **test de contrat live optionnel nocturne** (clé de test, job `schedule`, jamais committée) à côté des golden tests à fixtures ; US-J9-05 CA += `web_fetch` : `allowed_domains` + `max_uses` **obligatoires à la publication** d'un workflow avec cet outil (bloquant avant runs autonomes J10) |
| 2026-12-02 | `insight-09-model-descriptor.md` (US-J9-01) §1 registre curaté = fichier versionné d'abord | souhaitable, revue de diff en PR | **INTÉGRÉ** US-J9-02 (`modelRegistry.curated.ts` versionné ; migration Mongo plus tard) |
| 2026-12-02 | `insight-09` §2 sync miroir back/front via script CI | souhaitable, anti-drift | **INTÉGRÉ** US-J9-02 (script `scripts/ci/`, owner `@04-cicd-installation`) |
| 2026-12-02 | `insight-09` §3 piège `disables[].parameters` min(1) | documenté | **NOTÉ** (dans l'insight, à relire au registre curaté) |
| 2026-12-02 | `insight-09` §4 `LLMExecutionConfigSchema` `.partial()` — défauts non appliqués si clé absente | à prendre en compte | **INTÉGRÉ** US-J9-04 (`.default()` par champ ou `getDefaultConfig(descriptor)`) |
| 2026-12-02 | Revue PR #61 : flake CI `credential-vault.service.test.ts › recordAccess` (`findOne` sans tri sur audit multi-docs — `setCredential` écrit un audit sans tokens) | bug de test préexistant, order-dependent | **CORRIGÉ** commit `53499cf` (tri `at:-1, _id:-1`) ; incident documenté `erreurs/2026-12-02-flake-ci-credential-vault-recordaccess.md` ; CI PR #61 20/20 PASS |
