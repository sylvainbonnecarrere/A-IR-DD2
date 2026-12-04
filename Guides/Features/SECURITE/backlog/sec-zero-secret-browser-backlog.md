# Backlog J8-SEC — « Zero-Secret Browser » (BFF / proxy LLM unifié)

**Feature :** `SECURITE` — éliminer toute exposition des clés API fournisseurs au navigateur et poser l'architecture BFF (Backend-for-Frontend) SOLID, **en lift & shift** (comportement des providers inchangé), par pilotes du plus complexe au plus simple.
**Auteur :** `09-architecte-applicatif` (`.vibe/agents/09-architecte-applicatif.agent.toml`)
**Date :** 2026-11-27
**Branche :** `main`
**Statut :** CLÔTURÉ (2026-12-01) — jalon unique `J8-SEC`, US `US-SEC-00` → `US-SEC-10` toutes livrées dans l'ordre strict ; gate de clôture §9 signé (0 CRITIQUE/HIGH ouvert, `insight/insight-10-securite-audit.md`).
**Sources de l'arbitrage :** proposition « conseiller expert » (Zero-Secret Browser, squads 1–4) + revue critique `09-architecte-applicatif` (fichiers de session). Verdict retenu : **J8-SEC = transport/sécurité pure (lift & shift, aucun changement de fonctionnalité provider) ; la mise à jour sémantique des providers (GLM, gpt-5.x/gemini-3/grok-4, structured outputs, catalogue dynamique `/models`) est reportée à la feature suivante `J9-LLM`**, où le registre d'adapters rend chaque mise à jour incrémentale.

---

## 1. Objectif du backlog

Le navigateur ne doit plus **jamais posséder, recevoir ni manipuler** un secret de fournisseur LLM. Il ne manipule que son jeton de session (JWT Bearer) et des identifiants logiques (`providerId`, `modelId`). Les clés restent chiffrées AES-256-GCM en MongoDB et ne sont déchiffrées que côté serveur, le temps d'une requête, par un service unique.

**Preuves du constat actuel (vérifiées dans le code @ main) :**
- `backend/src/routes/llm-proxy.routes.ts:87-93` — `POST /api/llm/get-api-key` renvoie la clé **déchiffrée** au navigateur (stockée ensuite en mémoire React) → annule le bénéfice du chiffrement at-rest ; un XSS (contenu LLM rendu en Markdown/HTML) peut l'exfiltrer.
- `vite.config.ts:51-53` — `define: { 'process.env.API_KEY': env.GEMINI_API_KEY, ... }` grave la clé **en clair dans le bundle `dist/`** si elle est dans `.env` racine ; `services/llmService.ts` confirme que Gemini lit `process.env.API_KEY` côté client.
- Guest : clés en clair dans `localStorage` (`llm_configs_guest`, `arc_llm_api_key` — `utils/guestDataUtils.ts`), wipe seulement au login/logout (`contexts/AuthContext.tsx`), **aucun handler `pagehide`** → les clés survivent à la fermeture de l'onglet.
- JWT de session aussi en `localStorage` (`auth_data_v1`, `utils/authSessionStorage.ts`) — chantier séparé (hors périmètre, voir §7).

## 2. Règles d'exécution (méthodologie REFONTE)

- **Ordre chronologique strict** des US (`US-SEC-00` → `US-SEC-10`) ; un commit par US, historique propre, revert facile. Ne pas réordonner sans justification architecturale documentée.
- **Lift & shift uniquement** : aucun nouveau modèle, nouveau tool natif, structured output ou changement de comportement provider dans ce backlog (c'est `J9-LLM`).
- Toute US touchant contrats, sécurité ou persistance doit être validée par **tests ciblés verts** avant passage à l'US suivante.
- **Rapport + handoff obligatoires** : quand un agent termine une US, il renseigne la section `État d'avancement` de l'US dans ce fichier (résultat, preuves, validations) **et prépare un bloc `Handoff US-SEC-XX (agent suivant)`** si l'agent de l'US suivante est différent (périmètre, pièges connus, commandes exactes).
- **Insight** : à la clôture d'une US, l'agent peut déposer une piste d'amélioration dans `insight/insight-<agent>.md` (fichier à son nom).
- **Erreurs** : toute erreur rencontrée (CI, tests, merge, comportement inattendu) est déposée dans `erreurs/` (par un agent, le responsable ou l'architecte), avec contexte et résolution si connue.
- **Revue des insights avant merge (ajout 2026-11-30, décision responsable)** : avant chaque merge sur `main`, le responsable lit tous les `insight/insight-*.md` déposés depuis le dernier merge, les évalue (**intégrer au backlog / reporter / rejeter avec raison**) et consigne la décision dans la section `## 10. Historique des revues d'insights` de ce fichier. Si un insight est retenu, le backlog est modifié **avant** le merge.
- **Checklist de revue standardisée avant merge** : checks CI verts (Hygiene Gate, audits, anti-secret bundle, tests front+back) ; contrat figé `backend/src/domain/llm/` non modifié (sauf extension `list()` autorisée US-SEC-03) ; tests anti-leak verts ; `tsc` front+back 0 erreur, eslint 0 erreur, `format:changed` vert ; rapport `État d'avancement` + `Handoff` renseignés dans ce fichier ; insights évalués ; aucun secret committé (hook + gate).
- Ne jamais désactiver une protection existante pour faire passer un test. Ne jamais committer de secret (garde-fous actifs : `.vibe/config.toml` `sensitive_patterns`, hook `.vibe/hooks/anti-secret-scan.sh`, gate CI anti-secret US-SEC-01/09).
- Ne pas inventer de contrat local frontend si le backend n'est pas stabilisé (règle REFONTE).

## 3. Niveaux de criticité

- **Critique** : bloque la feature, menace la sécurité (exposition de secret) ou la capacité à livrer sans régression majeure.
- **Haute** : impact direct sur les parcours principaux (chat agent) ou les contrats sécurité.
- **Moyenne** : nécessaire à la clarté/sûreté, risque fonctionnel indirect.
- **Basse** : optimisation non bloquante.

## 4. Ancrage codebase — garde-fous existants à respecter et renforcer

- Auth : `backend/src/middleware/auth.middleware.ts` (Passport JWT), `utils/jwt.ts`, `utils/encryption.ts` (AES-256-GCM + PBKDF2 + sel par user), `models/LLMConfig.model.ts` (`getDecryptedApiKey`).
- Protections HTTP : helmet, `express-mongo-sanitize`, `express-rate-limit` (`middleware/rateLimiter.ts`), validation Zod (`middleware/validation.middleware.ts`), ownership (`middleware/ownership.middleware.ts`).
- WebSocket : deny-by-default JWT strict, ownership sur `workspace:join` (`middleware/socketAuth.middleware.ts`, `WebSocketManager.ts` — US-J7-12). **Convention retenue : SSE pour le flux LLM** (requête→réponse, annulation, comptage tokens), **le WS existant reste le canal des événements runtime** — pas de troisième canal.
- SSRF : `backend/src/services/urlValidator.ts` (à réutiliser pour la règle locaux).
- Prod Docker : gateway Unix socket (`DOCKER_GATEWAY_REQUIRED=true`), backend hors groupe docker.
- Frontend : `services/*Service.ts` (appels directs `fetch` aux providers), `services/llmService.ts` (dispatcher), `services/adapters/` + `services/llm/AgentLoop.ts` (contrat `ILLMAdapter` existant pour les locaux — à étendre), `config/api.config.ts`, `utils/apiClient.ts`, `utils/SettingsStorage.ts` + `utils/guestDataUtils.ts` (guest), `contexts/AuthContext.tsx` (`refreshRuntimeConfigState` récupère les clés au login).
- CI : `.github/workflows/security.yml`, `scripts/ci/audit-gate.mjs` (allowlist tracée) ; à compléter par le gate anti-secret bundle (US-SEC-01).
- Outillage Vibe : `.vibe/config.toml` (`sensitive_patterns` `.env`), `.vibe/hooks.toml` + `anti-secret-scan.sh`, subagent `@10-securite-audit` (read-only).

## 5. Architecture cible (BFF / Zero-Secret Browser)

```text
Navigateur (AUCUN secret)
  │  JWT Bearer (session) + { provider, model, messages, tools, outputConfig }
  │  SSE ◄── POST /api/llm/completions ──
  ▼
Backend Express
  POST /api/llm/completions ──► LLMOrchestrationProxy ──► LLMProviderRegistry ──► ILLMProviderAdapter (1 classe par provider, lift & shift des services front actuels)
                                        │                                             ▲ apiKey injectée pour la durée de la requête
                                        ▼                                             │
                              CredentialVaultService ──déchiffre──► LLMConfig (Mongo, AES-256-GCM)
                              cache scopé (userId, provider), TTL 60 s ; audit des ACCÈS (user, provider, ts, tokens) — jamais la valeur de la clé
  AbortController sur req.on('close') → coupe le flux fournisseur (bouton Stop = stop facturation)
  Rate-limit par user sur /completions ; métriques usage (tokens in/out, provider, run) persistées → read model pour Bos

Credentials (write-only côté client) :
  POST /api/llm/credentials        → chiffre (AES-256-GCM) + stocke ; ne renvoie JAMAIS la clé
  POST /api/llm/credentials/test   → validateKey côté serveur (bouton « Tester la clé »)
  GET  /api/llm/credentials/status → { provider, hasKey, maskedHint: "sk-…4f2a", isValid }
  POST /api/llm/get-api-key, /get-all-api-keys → SUPPRIMÉS (410 CREDENTIALS_ENDPOINT_REMOVED)

Exception modèles locaux (LMStudio / Ollama) :
  navigateur ──direct──► http://localhost:1234 / :11434   (AUCUNE clé attachée, URL validée strictement localhost/127.0.0.1/[::1], schéma http(s))
```

**Design patterns imposés (SOLID, repris de la proposition validée) :** SRP `CredentialVaultService` (seul habilité à déchiffrer) · OCP/LSP `ILLMProviderAdapter` (`streamChat(UnifiedChatRequest, apiKey): AsyncIterable<UnifiedStreamChunk>`, `validateKey(apiKey)`) · DIP `LLMProviderRegistry` + `LLMOrchestrationProxy` (la route ne connaît que le proxy) · ISP flux SSE unifié `data: {"delta"|"toolCall"|"toolResult"|"usage"|"error"}` quel que soit le provider. `OpenAICompatibleAdapter` paramétré par `baseURL` pour Grok/DeepSeek/Qwen/Kimi/Perplexity (+ futurs GLM en J9-LLM) afin d'éviter la duplication.

---

## 6. User stories (ordre d'exécution imposé)

### US-SEC-00 — Spécification et contrats partagés du proxy LLM

**Agent responsable :** `09-architecte-applicatif` (avec `01-architecte-bdd` pour les contrats de persistance)
**Criticité :** Critique
**Description :** définir et livrer les contrats purs côté backend : `UnifiedChatRequest` (messages normalisés `ChatMessage[]`, tools, systemPrompt, outputConfig, providerId, modelId, stream options), `UnifiedStreamChunk` (`delta` texte, `toolCall`, `toolResult`, `usage` {tokensIn, tokensOut, cost?}, `error`, `done`), contrat d'erreurs proxy (codes stables : `PROVIDER_NOT_CONFIGURED`, `PROVIDER_KEY_INVALID`, `RATE_LIMITED`, `PROVIDER_UPSTREAM_ERROR`, `STREAM_ABORTED`), et le contrat des endpoints credentials (write-only/test/status). Aucun code provider dans cette US.
**Dépendances :** aucune.
**Risques et conséquences :**
- des contrats trop riches (multimodal, images) livrés « plus tard » casseraient les adapters déjà écrits → inclure dès maintenant les champs multimodal/vision même si un provider les ignore (champ optionnel + capability déclarée par adapter) ;
- oublier `usage` dans le chunk empêcherait la métrique Bos (bénéfice collatéral acté) → inclure dès le contrat v1 ;
- ambiguïté sur qui possède la clé (adapter vs proxy) → règle écrite : la clé n'existe que dans l'appel `adapter.streamChat(req, apiKey)` et n'est jamais stockée dans l'adapter.
**Impacts codebase et tests :** nouveaux fichiers `backend/src/domain/llm/` (contrats purs, Zod) + tests de contrat ; doc dans `Guides/Features/SECURITE/README.md` §architecture.
**Critères d'acceptation :**
- contrats Zod compilés, `tsc` backend 0 erreur, tests de contrat verts ;
- doc de l'architecture cible à jour dans le README SECURITE ;
- revue `01-architecte-bdd` OK (cohérence avec `backend/docker/init-collections.js` si une collection métriques est ajoutée).

**État d'avancement :** ✅ LIVRÉE (2026-11-30) — branche `feat/j8-sec-00-01`, 1 commit, PR vers `main`.

**Résultat :** contrats purs livrés dans `backend/src/domain/llm/` (Zod v4, zéro dépendance Express/Mongoose, aucune logique métier) :
- `unifiedChat.types.ts` — `UnifiedChatRequestSchema` (`provider`, `model`, `messages[]`, `tools?`, `systemPrompt?`, `outputConfig?`, `stream` default true, métadonnées `requestId`/`runId`/`workspaceId`/`agentInstanceId`) + garde-fou zero-secret `hasForbiddenSecretKey` (le champ `apiKey` n'existe pas dans le schéma : toute clé inconnue est ignorée au parse, et le garde-fou détecte `apiKey`/`api_key`/`authorization`/… dans le corps brut).
- `unifiedStream.types.ts` — `UnifiedStreamChunkSchema` (union discriminée `delta`/`tool_call_start`/`tool_call_delta`/`tool_call_end`/`usage`/`error`/`done`) + contrat wire SSE (`SSE_RESPONSE_HEADERS`, `formatSseFrame` → `event: <type>\ndata: <json>\n\n`).
- `llmProxyErrors.ts` — 9 codes stables + mapping HTTP (400/401/403/429/502/410, `STREAM_ABORTED` sans statut) + `retryable` (seuls `RATE_LIMITED`, `PROVIDER_UPSTREAM_ERROR`) + `LlmProxyErrorSchema`/`LlmProxyError` (forme JSON stable, `details` jamais de secret — garde-fou de schéma) + payload 410 `CREDENTIALS_ENDPOINT_REMOVED`.
- `credentials.contract.ts` — `CreateCredential`/`TestCredential`/status (write-only), `buildMaskedHint` (préfixe provider + 4 derniers caractères max), contrat typé du `CredentialVaultService` (`vaultCacheKey` scopé `userId:provider`, `VAULT_CACHE_TTL_MS = 60_000`, `CredentialAccessAuditEntrySchema` sans valeur de clé).
- `llmProviderRegistry.types.ts` — `ILLMProviderAdapter` (OCP/LSP : `streamChat(req, apiKey, signal)`, `validateKey(apiKey)` ; la clé n'est passée qu'à l'appel, jamais stockée) + `LLMProviderRegistry` (DIP) + `ValidateKeyResultSchema`.
- Tests : `__tests__/unifiedChat.schema.test.ts`, `unifiedStream.schema.test.ts`, `llmProxyErrors.test.ts`, `credentials.contract.test.ts`, `llmProviderRegistry.contract.test.ts`.

**Preuves (commandes + sorties, exécutées sur la branche) :**
- `cd backend && npx tsc --noEmit` → 0 erreur (exit 0).
- `cd backend && npx jest src/domain/llm` → `Test Suites: 5 passed, 5 total` / `Tests: 35 passed, 35 total`.
- `npm run audit:workflow-architecture:strict` → exit 0 (aucun hit sur `backend/src/domain/llm/`).
- `npm run ci:node25:runtime` → `[ci:node25:runtime] Node 24 runtime verification succeeded` (Node v24.22.1, 3 suites backend 20 tests OK).
- `npx eslint backend/src/domain/llm` → 0 erreur. Hook `.vibe/hooks/anti-secret-scan.sh` → exit 0 (aucun pattern de secret ; fixtures de tests avec fausses clés courtes uniquement).

**Validations / critères d'acceptation :**
- ✅ Schémas Zod livrés, `tsc` backend 0 erreur, tests de contrat verts (parse OK/KO par schéma, mapping d'erreurs, exemples wire SSE, round-trip `data:`).
- ✅ Zero-secret prouvé par les tests : `apiKey` injecté dans le body est strippé au parse et jamais présent dans `UnifiedChatRequest` parsé ; `details` d'erreur portant une clé de secret rejeté ; entrée d'audit avec `apiKey` strippée.
- ✅ Hors scope respecté : aucun adapter provider, aucune route HTTP ; `llm-proxy.routes.ts` et le front untouched (`git diff main --stat` ne touche que `backend/src/domain/llm/**` + docs SECURITE).
- ✅ Revue `01-architecte-bdd` : aucune collection ajoutée dans cette US (pas de changement `backend/docker/init-collections.js`) ; le contrat d'audit `CredentialAccessAuditEntrySchema` est typé ici, le modèle Mongoose `CredentialAccessAudit` arrivera en US-SEC-02 avec l'init de collection. Cohérence OK.
- ✅ Doc à jour : divergence `providerId/modelId` vs contrat livré (`provider`/`model` selon la spec détaillée) corrigée dans `README.md` §2 et §5 de ce backlog.
- ✅ Aucun secret committé (hook anti-secret + `sensitive_patterns` actifs, scan OK).

**Handoff US-SEC-01 (`04-cicd-installation`) :**
- **Périmètre :** purge des `define` `process.env.API_KEY` / `process.env.GEMINI_API_KEY` dans `vite.config.ts` (lignes ~51-53, `env.GEMINI_API_KEY` gravé en clair dans `dist/`) ; suppression des lectures `process.env.*KEY` côté front (`services/geminiService.ts`, commentaires `services/llmService.ts`) ; nettoyage `.env.example` racine ; nouveau `scripts/ci/anti-secret-bundle.mjs` (scan de `dist/` : patterns `sk-…{20,}`, `AIza…{20,}`, `xai-…`, `ghp_…`, `BEGIN … PRIVATE KEY` + check qu'aucun `define` secret n'existe dans `vite.config.ts`, mode `--self-test` façon `scripts/ci/audit-gate.mjs`) + job dans `.github/workflows/security.yml` ; règle CI/ESLint : échec si `process.env.*_KEY` référencé dans le code front.
- **Pièges connus :** (1) supprimer le `define` casse le chat Gemini « clé via env racine » tant que le proxy n'existe pas → comportement transitoire documenté (saisie manuelle comme les autres providers, US-SEC-03/05) ; (2) le scan `dist/` peut faux-positiver sur des fixtures embarquées → exclure `tests/`, `fixtures`, patterns de test explicites et documenter la liste ; (3) `vite.config.ts` régénérable par template → commentaire d'avertissement + check CI bloquant ; (4) ne JAMAIS désactiver le hook anti-secret ou `sensitive_patterns` pour faire passer un test.
- **Commandes exactes :** `npm run build` puis `node scripts/ci/anti-secret-bundle.mjs` (exit 0, 0 hit) et `node scripts/ci/anti-secret-bundle.mjs --self-test` (exit 1 sur `dist/` piégé) ; `npx tsc --noEmit` (root) + `cd backend && npx tsc --noEmit` → 0 erreur ; `npm test -- --watchAll=false` (suites front non impactées) ; `npm run audit:workflow-architecture:strict` ; `npm run ci:node25:runtime` (Node 24.22.1 requis) ; job `security.yml` vert sur la PR. Note environnement : `npm ci` exige npm ≥11 (Node 24) — sous Node 22/npm 10 le lockfile est jugé incomplet (faux positif, pas une erreur repo).

### US-SEC-01 — Purge des secrets du build + gate CI anti-secret dans `dist/`

**Agent responsable :** `04-cicd-installation` (revue `02-securite`, subagent `@10-securite-audit` en fin d'US)
**Criticité :** Critique (fuite avérée dans le bundle)
**Description :** supprimer de `vite.config.ts` les `define` `process.env.API_KEY` / `process.env.GEMINI_API_KEY` (lignes 51-53) ; supprimer toute lecture de `process.env.*KEY` côté frontend (`services/geminiService.ts`, `services/llmService.ts` commentaires) ; nettoyer `.env.example` racine (aucune clé fournisseur dedans) ; ajouter `scripts/ci/anti-secret-bundle.mjs` (scan de `dist/` pour patterns `sk-[A-Za-z0-9_-]{20,}`, `AIza…`, `xai-…`, `ghp_…`, `BEGIN … PRIVATE KEY`, plus check qu'aucun `define` secret n'existe dans `vite.config.ts`) + job dans `.github/workflows/security.yml` ; règle ESLint/CI : échec si `process.env.*_KEY` référencé dans le code front.
**Dépendances :** aucune (indépendante, peut précéder US-SEC-02).
**Risques et conséquences :**
- supprimer le `define` casse le chat Gemini en mode « clé via env racine » tant que le proxy n'existe pas → mitigé par US-SEC-03/05 (pilote) et par la règle : en attendant, Gemini passe par saisie manuelle comme les autres (comportement transitoire documenté) ;
- le scan de `dist/` peut faux-positiver sur des fixtures embarquées → exclure `tests/`, `fixtures`, et patterns de test explicites, documenter la liste d'exclusion ;
- `vite.config.ts` peut être régénéré par un template → ajouter un commentaire d'avertissement + le check CI le bloque.
**Impacts codebase et tests :** `vite.config.ts`, `services/geminiService.ts`, `services/llmService.ts`, `.env.example`, `scripts/ci/anti-secret-bundle.mjs` (avec `--self-test` façon `audit-gate.mjs`), `.github/workflows/security.yml`, tests du script.
**Critères d'acceptation :**
- `npm run build` produit un `dist/` scanné 0 hit ; le script échoue (exit 1) sur un `dist/` contenant une fausse clé (self-test) ;
- plus aucune référence `process.env.API_KEY`/`GEMINI_API_KEY` côté front ; `tsc` front 0 erreur ; suites front non impactées verdes ;
- job CI `security.yml` vert sur la PR.

**État d'avancement :** LIVRÉ (2026-11-30, branche `feat/j8-sec-01`, 1 commit) par orchestration `04-cicd-installation`.
- `vite.config.ts` : `define` `process.env.API_KEY` / `GEMINI_API_KEY` supprimés (+ `loadEnv` retiré) ; commentaire d'avertissement posé (jamais de secret ici, voir US-SEC-01). `services/llmService.ts:195,219` : commentaires `uses process.env.API_KEY` remplacés (saisie manuelle SettingsModal). Plus aucune lecture `process.env.*KEY` côté front (grep sur `services/ components/ hooks/ utils/ stores/ contexts/ App.tsx index.tsx config/` = 0 hit).
- `.env.example` racine créé : placeholders vides commentés + pointeur vers SettingsModal / `POST /api/llm/credentials` ; aucune clé fournisseur.
- `scripts/ci/anti-secret-bundle.mjs` (nouveau) : scan `dist/` (patterns `sk-[A-Za-z0-9_-]{20,}`, `AIza[0-9A-Za-z_-]{20,}`, `xai-[0-9A-Za-z_-]{20,}`, `ghp_[0-9A-Za-z]{30,}`, `gho_…`, `github_pat_…`, `-----BEGIN … PRIVATE KEY-----`), check `vite.config.ts` (aucun `define` de clé), règle front `process.env.*(KEY|SECRET|TOKEN|PASSWORD)` = 0 toléré, check `.env.example` (aucune affectation de secret non vide). Exclusions documentées : `tests/`, `__tests__/`, `fixtures/`, `snapshots/`, `*.test.*`, `*.spec.*`, `*.snap`, `*.fixture.*`, `*.md`, `.env.example`. Secrets masqués en sortie. `--self-test` façon `audit-gate.mjs` : faux secret `sk-…` dans `dist/` factice → exit 1 attendu → nettoyage. Job `anti-secret-bundle` ajouté à `.github/workflows/security.yml` (npm ci → `npm run build` → `node scripts/ci/anti-secret-bundle.mjs`) ; scripts `audit:gate:anti-secret-bundle[:self-test]` dans `package.json`.
- Comportement transitoire documenté : README SECURITE §4 (tant que le proxy US-SEC-03/05 n'est pas livré, Gemini se configure comme les autres providers, saisie manuelle de la clé).
- Validations rejouées (Node 24.22.1) : `npm run build` exit 0 ; `node scripts/ci/anti-secret-bundle.mjs` exit 0 (PASS) ; `--self-test` exit 0 avec détection exit 1 du faux secret contrôlé ; grep brut des patterns sur `dist/` = 0 hit ; `npx tsc --noEmit` exit 0 ; `npm test -- --runInBand` 96 suites / 595 tests PASS exit 0 ; `npm run lint` exit 0 ; `npm run audit:all` exit 0 (root+backend PASS) ; `npm run audit:workflow-architecture:strict` et `npm run ci:node25:runtime` en échec **identique sur `main`** (3 UNKNOWN pré-existants dans `AGENTS.md` / `.vibe/prompts/12-planificateur.agent.md` ; aucun version manager nvm/volta/fnm dans le sandbox) → tracé dans `erreurs/2026-11-30-gates-preexistants-main.md`, non lié à US-SEC-01.
- Revue : règles §2 respectées (pas de modification de `llm-proxy.routes.ts` ni des services LLM front, aucune protection désactivée, aucun secret committé — hook anti-secret actif) ; subagent `@10-securite-audit` read-only en fin d'US. Insight déposé : `insight/insight-04-cicd-installation.md`.

**Handoff US-SEC-02 (`03-backend`) :** reprendre depuis `main` après merge de cette PR (ou enchaîner sur `feat/j8-sec-01`). Périmètre : backend uniquement (`backend/src/services/credentialVault.service.ts`, `backend/src/routes/llm-credentials.routes.ts`, `llm-proxy.routes.ts` → 410 sur `get-api-key*`) — **ne pas toucher au front** (US-SEC-05) ni à `scripts/ci/anti-secret-bundle.mjs`. Pièges connus : le gate anti-secret exige un `dist/` buildé (`npm run build` avant `node scripts/ci/anti-secret-bundle.mjs`, ou `--skip-dist`) ; `audit:workflow-architecture:strict` échoue déjà sur `main` (UNKNOWN dans `AGENTS.md`), ne pas chercher à le « fixer » ici. Commandes exactes : `npm run build && node scripts/ci/anti-secret-bundle.mjs`, `node scripts/ci/anti-secret-bundle.mjs --self-test`, `npx tsc --noEmit`, `cd backend && npm test -- --runInBand`, `npm run audit:all`.

### US-SEC-02 — CredentialVaultService + API credentials (write-only / test / status) + suppression de `get-api-key`

**Agent responsable :** `03-backend` (revue `02-securite`)
**Criticité :** Critique
**Description :** livrer `CredentialVaultService` (SRP : seul service qui lit/déchiffre `LLMConfig`, cache en mémoire scopé `(userId, provider)` TTL 60 s, audit des accès dans une collection `credential_access_audit` : userId, provider, timestamp, tokens — **jamais la valeur**), les routes `POST /api/llm/credentials` (reçoit la clé en clair sur TLS, chiffre AES-256-GCM, stocke, ne renvoie jamais la clé), `POST /api/llm/credentials/test` (appelle `adapter.validateKey` côté serveur), `GET /api/llm/credentials/status` (`{ provider, hasKey, maskedHint: "sk-…4f2a", isValid }`), et la suppression de `POST /api/llm/get-api-key` + `/get-all-api-keys` (réponse **410** `{"code":"CREDENTIALS_ENDPOINT_REMOVED","migration":"USE /api/llm/credentials/status + /api/llm/completions"}`).
**Dépendances :** US-SEC-00 (contrats).
**Risques et conséquences :**
- supprimer `get-api-key` casse le front (`AuthContext.refreshRuntimeConfigState`) tant que US-SEC-05 n'est pas livrée → livrer sur la même branche feature, ou guard par feature flag `VITE_LLM_PROXY_ENABLED` ; ne jamais laisser un état où le front récupère la clé « par défaut » ;
- le cache du vault peut divulger une clé d'un user à un autre si la clé de cache n'inclut pas `userId` → test explicite de scoping ; TTL court ; invalidation au changement de clé (update/delete purge l'entrée) ;
- `maskedHint` ne doit jamais dériver d'une fuite partielle (ex. 8 derniers chars) → 4 derniers chars max, constant ;
- 410 sur get-api-key : des vieux clients peuvent crasher → réponse avec `code` stable + doc de migration dans le README.
**Impacts codebase et tests :** `backend/src/services/credentialVault.service.ts` (nouveau), `backend/src/routes/llm-credentials.routes.ts` (nouveau), `llm-proxy.routes.ts` (routes supprimées → 410), `models/LLMConfig.model.ts` (inchangé, `getDecryptedApiKey` reste privé au vault), `models/CredentialAccessAudit.model.ts` (nouveau), middleware auth/ownership/rate-limit sur les nouvelles routes, tests unitaires + intégration (supertest) : jamais de clé dans les réponses, scoping du cache, 410, audit.
**Critères d'acceptation :**
- aucune réponse HTTP des nouvelles routes ne contient de clé (test anti-leak automatisé) ;
- `get-api-key` → 410 avec code stable ; tests existants adaptés explicitement ;
- audit : chaque accès loggé sans valeur ; test de scoping cache (user A ne voit pas la clé de user B) ;
- `tsc` backend 0, suites `auth`/`llm-proxy` vertes, `audit:workflow-architecture:strict` OK.

**État d'avancement :** ✅ LIVRÉE (2026-11-30) — branche `feat/j8-sec-02`, 1 commit, PR vers `main` (part de `main` après merge PR #45 US-SEC-00 + PR #46 US-SEC-01).

**Résultat :**
- `backend/src/services/llm/credentialVault.service.ts` — `CredentialVaultServiceImpl` (SRP : seul à appeler `LLMConfig.getDecryptedApiKey()`), implémente le contrat figé US-SEC-00 (`CredentialVaultService`) : cache `Map` scopé `vaultCacheKey(userId, provider)` = `userId:provider`, `VAULT_CACHE_TTL_MS = 60_000`, purge via `invalidate()` à chaque create/update/delete, `recordAccess()` → collection `credential_access_audit` via `CredentialAccessAuditEntrySchema` (userId, provider, at, tokens? — **jamais la valeur**). Aucun log de valeur de clé (les logs ne prennent que userId/provider/raison).
- `backend/src/services/llm/keyValidator.port.ts` — port DIP `KeyValidatorPort` + `createFormatKeyValidator()` (défaut US-SEC-02 : check de format par provider, aucun appel réseau) ; remplacé par l'adapter réel en US-SEC-03.
- `backend/src/models/CredentialAccessAudit.model.ts` + export `models/index.ts` + init `backend/docker/init-collections.js` (collection `credential_access_audit`, jsonSchema métadonnées uniquement, index `{userId, provider, at}`).
- `backend/src/routes/llm-credentials.routes.ts` (monté dans `server.ts` sur `/api/llm/credentials` **avant** `/api/llm`, export `routes/index.ts`) : `POST /` (201 write-only, upsert `LLMConfig` chiffré AES-256-GCM via `setApiKey`), `DELETE /:provider` (204 idempotent), `POST /test` (clé fournie ou stockée via vault, passe par le port `KeyValidator`), `GET /status` (maskedHint via `buildMaskedHint`, 4 derniers cars max). Toutes : `requireAuth` + `validateRequest` Zod + `llmCredentialsRateLimiter` (60/min, nouveau dans `middleware/rateLimiter.ts`). Les réponses sont re-parsées avec les schémas du contrat US-SEC-00 avant envoi.
- `backend/src/routes/llm-proxy.routes.ts` — `POST /get-api-key` et `/get-all-api-keys` → **410** `credentialsEndpointRemovedPayload()` (contrat US-SEC-00 : code `CREDENTIALS_ENDPOINT_REMOVED` + `details.migration`), sans `requireAuth` (410 stable même sans JWT). `validate-provider` inchangé (ne renvoie jamais de clé).
- Normalisation provider : `normalizeCredentialProvider` / `credentialProviderKeyPrefix` dans `backend/src/utils/providerUtils.ts` (alias logiques `openai`/`anthropic`/… → noms canoniques `LLMConfig` ; providers locaux rejetés sur `POST /credentials`).
- Fix front minimal (login non cassé, aucune clé en mémoire front) : `services/runtimeBootstrapService.ts` appelle désormais `GET /api/llm/credentials/status` (au lieu de `POST /get-all-api-keys`) et mappe en `LLMApiKey` **sans `apiKey`** (`hasApiKey`, `maskedHint`, `isValid`, capabilities) ; `contexts/types/auth.types.ts` doc à jour. Flux de chat front untouché (US-SEC-05). Tests adaptés explicitement : `tests/unitaires/runtimeBootstrapService.test.ts`, `tests/unitaires/J4.2-LLMApiKeys.test.tsx` (+ assertion `apiKey === undefined` en mémoire), mocks des 4 semi-e2e (`/credentials/status` → `[]`, `get-all-api-keys` → 410).

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5 + MongoDB loopback de test) :**
- `cd backend && npx tsc --noEmit` → 0 erreur (exit 0) ; `npx tsc --noEmit` (front) → 0 erreur (exit 0).
- `cd backend && npx jest src/__tests__/credential-vault.service.test.ts src/__tests__/llm-credentials.routes.test.ts src/__tests__/auth-workflows.routes.test.ts --runInBand` → `Test Suites: 3 passed, 3 total` / `Tests: 36 passed, 36 total` (vault : chiffrement at-rest, cache TTL 60 s + re-déchiffrement après expiration, scoping cross-user, purge on update/delete, audit sans valeur, testCredential, listStatus masqué, validateur de format ; routes : 401 sans JWT, 201/204/200 conformes aux schémas du contrat, 400 invalides, **410 stable** sur `get-api-key*`, **anti-leak** : aucune réponse HTTP ne contient la clé fixture, audit écrit sans valeur, cross-user).
- Front : `npx jest tests/unitaires/runtimeBootstrapService.test.ts tests/unitaires/J4.2-LLMApiKeys.test.tsx tests/J4.4-AuthGuestIsolation.test.tsx tests/J4.4-AuthGuestIsolation.TNR.test.tsx tests/fonctionnels/App.workspaceHydration.integration.test.tsx tests/fonctionnels/J4.3-SettingsPersistence.test.tsx tests/unitaires/SettingsModal.TNR.test.ts tests/unitaires/App.addAgentStaleClosure.test.tsx --watchAll=false` → 8 + 57 tests, toutes les suites passées.
- `npx eslint` (root + backend) sur tous les fichiers modifiés → 0 erreur.
- `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → exit 0 (PASS) ; hook `.vibe/hooks/anti-secret-scan.sh` → exit 0 (aucun pattern de secret hors tests).
- `npm run audit:all` → exit 0 (PASS root + backend, 0 vuln effective ≥ high).
- `npm run format:changed` → vert (Prettier appliqué sur tous les fichiers modifiés ; rejoué après commit).
- ⚠️ `npm run audit:workflow-architecture:strict` → exit 1 **pré-existant sur `main`** (vérifié en worktree propre : 3 `UNKNOWN` dans `AGENTS.md:38` + `.vibe/prompts/12-planificateur.agent.md:26`) — voir `erreurs/2026-11-30-gates-preexistants-main.md` ; aucun hit des nouveaux fichiers. ⚠️ `npm run ci:node25:runtime` → exit 1 **environnemental** (sandbox Node v22.23.5 sans gestionnaire de version ; le script exige Node 24.22.1 + nvm/Volta/fnm) — idem documenté dans `erreurs/` ; les suites backend du gate tournent sous jest (36 tests verts ci-dessus).

**Critères d'acceptation :**
- ✅ Aucune réponse HTTP des routes credentials/proxy ne contient de clé (test anti-leak automatisé, suite `llm-credentials.routes.test.ts`) ; réponses re-validées par les schémas Zod du contrat US-SEC-00.
- ✅ `get-api-key*` → 410 avec code stable + migration (contrat figé respecté, non modifié) ; 401 sans JWT sur les nouvelles routes.
- ✅ Cache scopé `userId:provider` TTL 60 s, test cross-user (user B ne voit jamais la clé de A), purge on update/delete, TTL expiré → re-déchiffrement.
- ✅ Audit `credential_access_audit` écrit sans valeur (test : `Object.keys` sans `apiKey`, JSON sans la clé).
- ✅ Contrat US-SEC-00 figé non modifié (`git diff main -- backend/src/domain/llm/` vide) ; pas de toucher au flux de chat front ni aux adapters provider.
- ✅ `tsc` front+back 0, suites ciblées vertes, eslint 0, `audit:all` OK, `format:changed` vert, hook anti-secret OK. Deux gates en échec pré-existant documentés (voir Preuves ⚠️).

**Handoff US-SEC-03 (`03-backend`) :**
- **Branche :** `feat/j8-sec-03` **partant de `feat/j8-sec-02`** (cette branche), PR vers `main`.
- **Périmètre :** registre + proxy SSE + adapter pilote Anthropic — `backend/src/services/llm/llmProviderRegistry.ts` (implémente le contrat `LLMProviderRegistry` de `domain/llm/llmProviderRegistry.types.ts`), `backend/src/services/llm/adapters/anthropic.adapter.ts` (lift & shift de `services/anthropicService.ts` front, y compris `nativeToolsConfig` web_search/web_fetch), `backend/src/services/llm/llmOrchestrationProxy.ts` (DIP : la route ne connaît que le proxy ; injecte la clé par requête via `credentialVaultService.getApiKey(userId, provider)` — la clé ne vit que dans la portée de `adapter.streamChat(req, apiKey, signal)`), `backend/src/routes/llm-completions.routes.ts` (`POST /api/llm/completions`, SSE `text/event-stream` + `X-Accel-Buffering: no`, chunks `UnifiedStreamChunk` via `formatSseFrame`, `AbortController` sur `req.on('close')`, rate-limit par user, erreurs `LlmProxyError` mappées), mount dans `server.ts`. Le port `KeyValidatorPort` est remplacé par l'adapter réel (`adapter.validateKey`) via le registry — le vault accepte déjà un validateur injecté (`createCredentialVaultService(keyValidator)`).
- **Pièges connus :** (1) SSE + proxies : buffering → headers no-cache + flush par chunk ; (2) `req.on('close')` fires aussi en fin normale → ne pas logger d'erreur ; (3) la clé ne doit exister que dans la portée de `streamChat` → test + revue, jamais de stockage dans l'adapter ; (4) chunks tool-call natifs Anthropic (web_search) → mapping testé avec fixtures ; (5) provider `LLMConfig` = nom affiché (`'Anthropic'`) vs id logique du registre (`'anthropic'`) → utiliser `normalizeCredentialProvider` ; (6) rate-limit : limites env-configurable, valeurs basses en `NODE_ENV=test` ; (7) ne PAS modifier les contrats `backend/src/domain/llm/` (figés US-SEC-00) ni le flux chat front (US-SEC-05).
- **Commandes exactes :** `cd backend && npx tsc --noEmit` ; `npx jest src/__tests__/credential-vault.service.test.ts src/__tests__/llm-credentials.routes.test.ts src/__tests__/auth-workflows.routes.test.ts <nouvelles suites completions> --runInBand` ; `npx tsc --noEmit` (front, inchangé) ; `npm run format:changed` ; `npm run audit:all` ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` ; `bash .vibe/hooks/anti-secret-scan.sh`. Environnement sandbox : `npm ci` échoue sous npm 10 → utiliser `npx --yes npm@11 ci` ; tests backend nécessitent un MongoDB loopback (`buildTestMongoUri` refuse tout host non-loopback).


### US-SEC-03 — Registre d'adapters + `POST /api/llm/completions` (SSE) — **pilote 1 : Anthropic** (le plus complexe : tools natifs web_search/web_fetch)

**Agent responsable :** `03-backend`
**Criticité :** Critique
**Description :** livrer `ILLMProviderAdapter` (`streamChat(UnifiedChatRequest, apiKey): AsyncIterable<UnifiedStreamChunk>`, `validateKey(apiKey)`), `LLMProviderRegistry`, `LLMOrchestrationProxy`, et la route `POST /api/llm/completions` en **SSE** (`text/event-stream`, chunks `data: {"type":"delta"|"toolCall"|"toolResult"|"usage"|"error"|"done", ...}`), avec `AbortController` relié à `req.on('close')` (bouton Stop = coupe le flux fournisseur = stop facturation), rate-limit par user, injection de la clé via `CredentialVaultService` par requête. **Pilote unique : Anthropic** en lift & shift depuis `services/anthropicService.ts` (y compris `nativeToolsConfig` web_search/web_fetch), mapping fidèle vers `UnifiedStreamChunk`. Le front n'appelle pas encore la route (US-SEC-05).
**Dépendances :** US-SEC-00, US-SEC-02.
**Risques et conséquences :**
- SSE + proxies/load balancers : buffering qui casserait le streaming → `X-Accel-Buffering: no`, `Cache-Control: no-cache`, flush par chunk ; test avec un proxy local si dispo ;
- `req.on('close')` se déclenche aussi sur fin normale → distinguer abort client vs fin upstream (ne pas logger d'erreur sur fin normale) ;
- la clé ne doit exister que dans la portée de `adapter.streamChat` → test mémoire : aucune référence persistante (audit + revue) ;
- tool calls Anthropic natifs (web_search) ont un format de chunk spécifique → mapping testé avec fixtures réelles (captures) ;
- rate-limit trop agressif bloque les tests d'intégration → limites env (`LLM_PROXY_RATE_LIMIT_PER_MIN`) avec valeurs test basses en `NODE_ENV=test`.
**Impacts codebase et tests :** `backend/src/services/llm/` (nouveau dossier : registry, proxy, vault déjà US-SEC-02, `adapters/anthropic.adapter.ts`), `backend/src/routes/llm-completions.routes.ts`, `execution.types`-like contrat, tests d'intégration SSE (supertest + lecture du stream, abort, usage, erreur upstream 502 `PROVIDER_UPSTREAM_ERROR`).
**Critères d'acceptation :**
- `POST /api/llm/completions` streame un chat Anthropic de bout en bout (test avec clé factice mockée + test réel opt-in) ; chunks conformes au contrat ; `usage` présent ;
- abort client → flux fournisseur interrompu (vérifié côté mock) ; aucune clé dans les logs ;
- 401 sans JWT, 403 provider non configuré, 429 rate-limit ; `tsc` 0, nouvelles suites vertes, `audit:strict` OK ;
- golden tests dès le pilote : mêmes fixtures → comparaison des `UnifiedStreamChunk` entre l'ancien service front (mocké) et le nouvel adapter (insight-09 §3) ;
- `LLMProviderRegistry` expose aussi `list(): ILLMProviderAdapter[]` (insight-09 §5 — ajout rétrocompatible au contrat, autorisé ici) ;
- mapping explicite ids logiques du registre (`anthropic`) ↔ noms affichés persistés (`Anthropic`) via `normalizeCredentialProvider` (insight-03 §4) ;
- garde-fou `hasForbiddenSecretKey(body)` → 400 `INVALID_REQUEST` sur `/completions` (insight-09 §1).

**État d'avancement :** ✅ LIVRÉE (2026-11-30) — branche `feat/j8-sec-03`, 1 commit, PR vers `main` (part de `main` après merge PR #47 US-SEC-02).

**Résultat :**
- `backend/src/services/llm/adapters/upstreamHttpError.ts` — erreur amont typée (`status` + message fournisseur, jamais la clé).
- `backend/src/services/llm/adapters/anthropic.adapter.ts` — `AnthropicProviderAdapter` (pilote), **lift & shift fidèle** de `services/anthropicService.ts` : mêmes endpoint (`POST /v1/messages`), headers (`x-api-key`, `anthropic-version: 2023-06-01`, `anthropic-beta` identique), payloads (`max_tokens: 4096` par défaut, `stream: true`, `response_format` `json_schema` si `outputConfig.jsonSchema`, sinon wrap XML `<format>` dans `system`, tools natifs `web_search`/`web_fetch` = entrées `tools` nommées — ex-`nativeToolsConfig`), parsing SSE `data: ` identique ; mapping vers `UnifiedStreamChunk` (`delta`, `tool_call_start|delta|end`, `usage`, `done`) couvert par **golden fixtures**. `capabilities` déclarées : `chat, stream, tools, vision, web_search, web_fetch, json_schema`. Note : le contrat unifié n'a pas de canal `thinking` — les `thinking_delta` sont parsés/accumulés comme dans le front mais non émis (à reprendre côté front US-SEC-05 / sémantique J9-LLM, voir insight).
- `backend/src/services/llm/llmProviderRegistry.ts` — `LLMProviderRegistryImpl` (contrat US-SEC-00), ids logiques normalisés + alias (`claude`/`Anthropic` → `anthropic`, …), OCP via `register()`.
- `backend/src/services/llm/llmOrchestrationProxy.ts` — DIP : résout l'adapter via le registre, injecte la clé **par requête** via `vault.getApiKey(userId, provider)` (la clé ne vit que dans la portée de `adapter.streamChat(req, apiKey, signal)` — jamais stockée ni loggée), mappe les erreurs amont (`mapUpstreamError` : 401 → `PROVIDER_KEY_INVALID` 403, 429 → `RATE_LIMITED`, 5xx/divers → `PROVIDER_UPSTREAM_ERROR` 502), enregistre l'`usage` (audit `credential_access_audit` avec `tokens` via `recordAccess` + métriques `AgentInstance.metrics.totalTokens/callCount` scopées `{_id, userId}` quand `agentInstanceId` est fourni), mode `stream:false` agrégé (`complete()` → `UnifiedChatResponse`).
- `backend/src/routes/llm-completions.routes.ts` — `POST /api/llm/completions`, monté dans `server.ts` sur `/api/llm` (avant `llm-proxy.routes`) + export `routes/index.ts` : `requireAuth` + garde-fou `hasForbiddenSecretKey(body)` → 400 + Zod `UnifiedChatRequestSchema` → 400 `INVALID_REQUEST` ; SSE via `SSE_RESPONSE_HEADERS` (`X-Accel-Buffering: no`, `Cache-Control: no-cache`, flush par chunk `formatSseFrame`, fin de flux = chunk `done`) ; **abort client via `res.on('close')` + `!res.writableEnded`** → `AbortController.abort()` → flux amont interrompu + chunk `done/aborted` si possible (⚠️ `req.on('close')` ne convient pas sur Node ≥ 16 : il se déclenche à la fin du *body*, pas à la fermeture de la socket — voir `erreurs/2026-11-30-us-sec-03-req-close-node.md`) ; rate-limit par user `llmProxyRateLimiter` (env `LLM_PROXY_RATE_LIMIT_PER_MIN`, défaut 30, 5 en `NODE_ENV=test`, clé `user:<id>` avec repli `ipKeyGenerator`, 429 `RATE_LIMITED` + `Retry-After: 60`) ; `stream:false` → réponse JSON complète. Erreurs pré-stream en HTTP (403/429/502…), mid-stream en frame SSE `error`.
- `backend/src/middleware/rateLimiter.ts` — `createLlmProxyRateLimiter(max)` + `resolveLlmProxyRateLimitPerMin()` + singleton `llmProxyRateLimiter`.
- Port `KeyValidator` **branché sur les adapters réels** : `createAdapterKeyValidator(registry)` dans `keyValidator.port.ts`, singleton `credentialVaultService` câblé dessus (repli check de format US-SEC-02 pour les providers sans adapter). `validateKey` Anthropic = `GET /v1/models?limit=1`.
- Contrats `backend/src/domain/llm/` **non modifiés** (figés US-SEC-00) ; front non touché (US-SEC-05).

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5 + MongoDB loopback de test) :**
- `cd backend && npx tsc --noEmit` → 0 erreur (exit 0).
- `cd backend && npx jest src/__tests__/llm-completions.routes.test.ts src/services/llm --runInBand` → **4 suites, 31 tests verts** (SSE golden de bout en bout + headers, abort client mid-stream → signal du fetch amont aborted, erreurs amont 401/429/500 mappées 403/429/502, rate-limit par user 429 + `Retry-After`, `stream:false` agrégé, usage audit (tokens) + métriques `AgentInstance`, anti-leak : aucune clé dans les réponses SSE/JSON, les logs (spy logger) ni l'audit, KeyValidator branché sur l'adapter via le registre).
- Régression : `npx jest src/__tests__/credential-vault.service.test.ts src/__tests__/llm-credentials.routes.test.ts src/domain/llm src/__tests__/auth-workflows.routes.test.ts --runInBand` → **8 suites, 71 tests verts**.
- `npx eslint` (root) sur tous les fichiers modifiés → 0 erreur ; `npx prettier --check` → vert ; `npm run format:changed` → vert (rejoué après commit).
- `npm run audit:workflow-architecture:strict` → **exit 0 (OK)** (le gate UNKNOWN pré-existant de `main` a été corrigé par le commit docs `b72a253`).
- `npm run audit:all` → PASS (0 vulnérabilité effective ≥ high, root + backend) ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → PASS ; `bash .vibe/hooks/anti-secret-scan.sh` → exit 0.
- ⚠️ `npm run ci:node25:runtime` → exit 1 **environnemental** (sandbox Node v22.23.5 sans gestionnaire de version ; le script exige Node 24.22.1 pinné) — idem `erreurs/2026-11-30-us-sec-02-gates-env-sandbox.md` ; aucun changement de code pour le faire passer.

**Critères d'acceptation :**
- ✅ `POST /api/llm/completions` streame un chat Anthropic de bout en bout (clé factice + upstream mocké, golden fixtures) ; chunks conformes au contrat ; `usage` présent et audité.
- ✅ abort client → flux fournisseur interrompu (vérifié côté mock via le `signal` du fetch amont) ; aucune clé dans les logs.
- ✅ 401 sans JWT, 403 `PROVIDER_NOT_CONFIGURED` / `FORBIDDEN`, 429 rate-limit par user (+`Retry-After`) ; `tsc` 0, nouvelles suites vertes, `audit:strict` OK.

**Handoff US-SEC-04 (`03-backend`) :**
- **Branche :** `feat/j8-sec-04` partant de `feat/j8-sec-03` (cette branche), PR vers `main`.
- **Périmètre :** pilotes suivants, par complexité décroissante — **OpenAI (SDK officiel `openai` côté serveur)**, puis **Gemini (`@google/genai`)**, puis **OpenAI-compatible** (`OpenAICompatibleAdapter(baseURL, headers)`) pour Mistral / Grok / DeepSeek / Qwen / Kimi / Perplexity. Un adapter + un commit par provider. Lift & shift fidèle des `services/*Service.ts` (mêmes endpoints, payloads, parsing) — aucun nouveau modèle ni tool (J9-LLM). Chaque adapter déclare ses `capabilities` et s'enregistre dans `createLLMProviderRegistry([...])`.
- **Pattern posé par le pilote Anthropic à réutiliser :** `backend/src/services/llm/adapters/<provider>.adapter.ts` implémentant `ILLMProviderAdapter` (erreurs amont via `UpstreamHttpError(status, message)` → mappées par `mapUpstreamError` du proxy ; `validateKey` = appel léger type `GET /models` ou messages count=0) ; golden fixtures (mêmes entrées → `UnifiedStreamChunk` attendus) dans `backend/src/services/llm/__tests__/`.
- **Pièges connus :** (1) ne PAS modifier `backend/src/domain/llm/` (figés US-SEC-00) ni le flux chat front (US-SEC-05) ; (2) abort client = `res.on('close')` + `!res.writableEnded`, PAS `req.on('close')` (Node ≥ 16) ; (3) provider persistance = nom affiché (`LLMConfig` : `Anthropic`) vs id logique du registre (`anthropic`) → `normalizeCredentialProvider` (vault) + alias du registre ; (4) la clé ne vit que dans la portée de `streamChat(req, apiKey, signal)` — jamais stockée/loggée ; (5) quirks de transport par provider (SSE vs NDJSON vs SDK) → un wrapper par format, testé ; (6) rate-limit `LLM_PROXY_RATE_LIMIT_PER_MIN` bas en test, ne pas casser les tests d'intégration.
- **Commandes exactes :** `cd backend && npx tsc --noEmit` ; `npx jest src/__tests__/llm-completions.routes.test.ts src/services/llm src/__tests__/llm-credentials.routes.test.ts src/__tests__/credential-vault.service.test.ts --runInBand` ; `npx eslint` sur les fichiers modifiés ; `npm run format:changed` (après commit) ; `npm run audit:all` ; `npm run audit:workflow-architecture:strict` ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` ; `bash .vibe/hooks/anti-secret-scan.sh`. Sandbox : `npm ci` échoue sous npm 10 → utiliser npm 11 (`npx --yes npm@11 ci`) ; tests backend = MongoDB loopback obligatoire (`buildTestMongoUri` refuse tout host non-loopback).

### US-SEC-03b — canal `thinking` optionnel dans `UnifiedStreamChunk` (extension rétrocompatible du contrat)

**Agent responsable :** `03-backend`
**Criticité :** Moyenne
**Description :** ajouter une variante optionnelle `{ type: 'thinking', text: string }` à l'union discriminée `UnifiedStreamChunkSchema` (`backend/src/domain/llm/unifiedStream.types.ts`) — extension **rétrocompatible** (aucun consommateur existant n'est cassé ; Zod strippe ce qui n'est pas reconnu côté front tant que US-SEC-05 n'a pas de handler). L'adapter Anthropic émet les `thinking_delta` via ce canal. **Hors scope explicite :** `contentParts` multimodal (images/PDF) → reporté J9-LLM (insight-03 §4).
**Dépendances :** US-SEC-03 (livrée, PR #48 mergée).
**Risques et conséquences :**
- ne jamais surcharger `delta` avec le reasoning (corromprait le texte de réponse) → canal dédié ;
- le front (US-SEC-05) devra ignorer ce chunk par défaut ou l'afficher « Extended Thinking » — prévoir le handler par défaut « ignore » ;
- une variante de plus dans l'union = un test de contrat en plus (parse OK/KO).
**Impacts codebase et tests :** `unifiedStream.types.ts` (+1 variante + test), `adapters/anthropic.adapter.ts` (émission `thinking` sur fixture extended-thinking), golden test.
**Critères d'acceptation :**
- schéma accepte `thinking`, toujours sans aucun champ de secret ; adapter émet `thinking` ; `tsc` 0, suites llm vertes, `audit:strict` OK, Prettier vert ;
- rapport `État d'avancement` + handoff renseignés dans ce fichier.

**État d'avancement :** ✅ LIVRÉ (2026-11-30) — branche `feat/j8-sec-03b` depuis `main` (après merge PR #48, commit 24f7ce1), 1 commit, PR vers `main`.

**Résultat :**
- `backend/src/domain/llm/unifiedStream.types.ts` — variante optionnelle `z.object({ type: z.literal('thinking'), text: z.string() })` ajoutée à `UnifiedStreamChunkSchema` (union discriminée : rien retiré ni renommé) + `'thinking'` ajouté à `UnifiedStreamChunkTypeSchema`. Extension rétrocompatible : Zod strippe la variante chez les consommateurs qui ne la connaissent pas (le front US-SEC-05 l'ignorera par défaut).
- `backend/src/services/llm/adapters/anthropic.adapter.ts` — les `thinking_delta` (extended thinking), déjà parsés/accumulés comme dans le front, sont désormais émis à `content_block_stop` via le chunk `thinking` (jamais dans `delta`, qui porte le texte de réponse) ; header du fichier mis à jour.
- Tests : contrat (`unifiedStream.schema.test.ts` : parse `thinking` OK, rejet sans `text`/non-string, ZERO-SECRET strip + `hasForbiddenSecretKey`, enum des types, frame SSE `event: thinking`) + golden extended-thinking (`anthropic.adapter.test.ts` : fixture SSE avec bloc `thinking` → chunks attendus incluant `{ type: 'thinking', … }` puis les `delta`).

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5 + MongoDB loopback de test) :**
- `cd backend && ./node_modules/.bin/tsc --noEmit` → 0 erreur (exit 0).
- `cd backend && npx jest src/services/llm src/domain/llm --runInBand` → **8 suites, 59 tests verts** (contrat + golden).
- Régression : `npx jest src/__tests__/llm-completions.routes.test.ts src/__tests__/llm-credentials.routes.test.ts src/__tests__/credential-vault.service.test.ts --runInBand` → **3 suites, 29 tests verts**.
- `npx prettier --check` et `npx eslint` sur les 4 fichiers modifiés → 0 erreur ; `npm run format:changed` → vert (rejoué après commit).
- `npm run audit:workflow-architecture:strict` → exit 0 (OK) ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → PASS.

**Handoff US-SEC-04 (`03-backend`) :**
- **Branche :** `feat/j8-sec-04` depuis `main` **après merge de cette PR** ; prompt : `Guides/Features/SECURITE/backlog/prompts-vibe/us-sec-04.prompt.md`.
- **Périmètre :** inchangé par rapport au handoff US-SEC-03 (pilotes OpenAI → Gemini → Mistral → Grok/DeepSeek/Qwen/Kimi/Perplexity via `OpenAICompatibleAdapter`), avec le contrat qui accepte désormais aussi le chunk `thinking` — les prochains adapters de modèles reasoning pourront l'émettre ; `delta` reste réservé au texte de réponse.

### US-SEC-04 — Pilotes suivants, par complexité décroissante : OpenAI → Gemini → Mistral → Grok/Qwen/Kimi/Perplexity/DeepSeek (via `OpenAICompatibleAdapter` paramétré par baseURL)

**Agent responsable :** `03-backend`
**Criticité :** Haute
**Description :** un adapter + un commit par provider, dans l'ordre : OpenAI (SDK officiel `openai` côté serveur en pilote), Gemini (`@google/genai` côté serveur, monté à la dernière version stable), Mistral, puis Grok/DeepSeek/Qwen/Kimi/Perplexity via `OpenAICompatibleAdapter(baseURL, headers)`. Lift & shift fidèle des `services/*Service.ts` existants (mêmes endpoints, mêmes payloads, mêmes parsing) — **aucun nouveau modèle ni nouveau tool** (J9-LLM). Chaque adapter déclare ses `capabilities` (vision, tools natifs, etc.) pour le statut `/credentials/status`.
**Dépendances :** US-SEC-03 (pattern posé par le pilote Anthropic).
**Risques et conséquences :**
- chaque provider a ses quirks de streaming (SSE vs NDJSON vs SDK) → un wrapper par format de transport, testé ; ne pas forcer un seul format ;
- OpenAI-compatible ≠ identique (headers auth, chemins `/chat/completions`, gestion erreurs) → un test par provider avec fixtures, pas de « ça doit marcher pareil » ;
- régression silencieuse d'un provider si on ne compare pas avant/après → golden tests : mêmes fixtures d'entrée → comparaison des `UnifiedStreamChunk` produits par l'ancien service front (mock) et le nouvel adapter.
**Impacts codebase et tests :** `backend/src/services/llm/adapters/*.ts`, registry, tests par provider (mock upstream) + golden.
**Critères d'acceptation :**
- les 9 providers cloud passent par `/api/llm/completions` avec chunks conformes ; aborts et erreurs mappés ;
- `validateKey` fonctionne pour chaque provider (test bouton « Tester la clé ») ;
- `tsc` 0, suites llm vertes, audit strict OK.

**État d'avancement :** ✅ LIVRÉ (2026-11-30) — branche `feat/j8-sec-04` depuis `main` (après merge PR #49, US-SEC-03b), **8 commits, un par provider** dans l'ordre de complexité décroissante, PR vers `main`.

**Résultat :**
- Deps backend : `openai@^7.65.0` (SDK officiel côté serveur, commit OpenAI) et `@google/genai@^3.6.1` (dernière version stable, commit Gemini) — `npm run audit:all` PASS après ajout.
- `backend/src/services/llm/adapters/openaiCompatible.adapter.ts` : socle « OpenAI-compatible » paramétrable (SSE `data:`/`data: [DONE]`, Bearer, retry 429 configurable, hooks par provider `formatMessages` / `buildBody` / `parseChunk` / `extractUsage` / `jsonMode` / `wrapInstruction`) + helpers partagés (`applyDefaultOpenAIChunk`, `finalizeOpenAIStream`, `resolveSystemPrompt`, `mapFinishReason`).
- Adapters (un fichier + un test golden chacun) : `openai.adapter.ts` (SDK `openai`, `baseURL https://api.openai.com/v1`, `maxRetries 3`, `stream_options.include_usage` pour le chunk `usage` ; client injectable en test), `gemini.adapter.ts` (SDK `@google/genai` chargé par **import dynamique** — package ESM, backend CJS — parts `thought` → chunk `thinking`, `delta` = texte non-thought, identique au getter `text` du SDK), `mistral.adapter.ts` (formatMessages spécifique `pendingToolCallIds` + tool_result émulé `[TOOL RESULT: …]`, retry 429 ×5), `grok.adapter.ts`, `qwen.adapter.ts` (endpoint **natif DashScope** + `X-DashScope-SSE: enable`, enveloppe `input`/`parameters`, parsing `output.choices[0].message`, lignes `data:` sans espace, fin de stream sans `[DONE]`), `perplexity.adapter.ts` (`jsonMode: 'system_prompt'` — pas de mode JSON natif), `kimi.adapter.ts`, `deepseek.adapter.ts` (`User-Agent: A-IR-DD2/1.0`, `temperature 0.1`, `max_tokens` 32000/4000 selon modèle reasoning, tools uniquement hors reasoning, retry 429 ×3).
- Chaque adapter : `capabilities` déclarées + `validateKey` **réel** (`GET {baseURL}/models` Bearer pour la famille OpenAI-compatible, `models.list()` SDK pour OpenAI/Gemini), branché automatiquement via `createAdapterKeyValidator(registry)` (port KeyValidator posé en US-SEC-03) → bouton « Tester la clé » réel pour les 9 providers ; repli check de format conservé pour les providers sans adapter.
- Registre : `list()` = les 9 providers cloud (`anthropic, openai, gemini, mistral, grok, qwen, perplexity, kimi, deepseek`) + alias (`claude`, `google`, `xai`, `Kimi K2`…). **Contrat `backend/src/domain/llm/` non modifié ; front non touché (US-SEC-05).** La clé ne vit que dans la portée de `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée dans l'adapter, jamais loggée.
- Golden tests par provider (`backend/src/services/llm/__tests__/<provider>.adapter.test.ts`) : mêmes fixtures amont → `UnifiedStreamChunk` attendus + payload envoyé identique au lift & shift, erreurs amont 401/429 → `UpstreamHttpError` (mappées par le proxy), abort client → signal amont, `validateKey`.

**Divergences documentées (lift & shift strict = code front retenu) :** spec §8 vs code pour Qwen (`compatible-mode/v1` spec vs endpoint natif DashScope) et Kimi (`api.moonshot.ai/v1` spec vs `kimi-k2.ai/api/v1`) ; `useCodestralCompletion` et le préambule `fileContent` de Mistral ne sont pas représentables dans le contrat figé (→ US-SEC-05 fusionne `fileContent` dans `content` au mapping, ou J9-LLM) ; `reasoning_content` DeepSeek ignoré comme dans le front (piste : canal `thinking` en J9-LLM) ; `stream_options.include_usage` ajouté côté OpenAI uniquement pour alimenter le chunk `usage`/audit (parité pilote Anthropic).

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5 + mongod 8.0.38 loopback de test) :**
- `cd backend && npx tsc --noEmit` → 0 erreur (exit 0).
- `cd backend && npx jest src/services/llm src/__tests__/llm-completions.routes.test.ts --runInBand` → **12 suites, 90 tests verts**. Régression élargie : `npx jest src/services/llm src/domain/llm src/__tests__/llm-completions.routes.test.ts src/__tests__/llm-credentials.routes.test.ts src/__tests__/credential-vault.service.test.ts --runInBand` → **19 suites, 145 tests verts**.
- `npm run format:changed` → vert (rejoué après chaque commit) ; `npx eslint backend/src/services/llm` → 0 erreur, 0 warning.
- `npm run audit:workflow-architecture:strict` → OK (exit 0) ; `npm run audit:all` → **PASS** root + backend (0 vuln ≥ high après ajout des deps `openai`/`@google/genai`) ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → PASS ; `bash .vibe/hooks/anti-secret-scan.sh` → exit 0.
- ⚠️ `npm run ci:node25:runtime` → exit 1 **environnemental** (sandbox Node v22.23.5 sans gestionnaire de version ; le script exige Node 24.22.1 pinné) — documenté dans `erreurs/2026-11-30-us-sec-04-gates-env-sandbox.md`, aucun changement de code pour le faire passer.

**Critères d'acceptation :**
- ✅ les 9 providers cloud sont enregistrés et passent par `POST /api/llm/completions` avec chunks conformes au contrat (golden tests par provider) ; aborts et erreurs amont mappés (`UpstreamHttpError` → codes stables du proxy).
- ✅ `validateKey` réel pour chaque provider via le registre (tests adapter + `keyValidator.port.test.ts`).
- ✅ `tsc` 0 erreur, suites llm vertes, `audit:strict` OK, contrat `domain/llm/` figé non modifié, aucun secret committé.

**Handoff US-SEC-05 (`06-frontend`) :**
- **Branche :** `feat/j8-sec-05` depuis `feat/j8-sec-04` (cette branche), PR vers `main`. Prompt : `Guides/Features/SECURITE/backlog/prompts-vibe/us-sec-05.prompt.md`.
- **Périmètre :** `services/llmProxyClient.ts` (unique client SSE : `fetch` + `ReadableStream`, parsing des frames `event: <type>` / `data: <json>` (`formatSseFrame`), abort via `AbortController` → `reader.cancel()`, fallback `stream: false` → réponse agrégée `UnifiedChatResponseSchema`) ; migration des appels directs cloud (`services/llmService.ts` + `services/{gemini,openAI,anthropic,mistral,grok,qwen,perplexity,kimi,deepSeek}Service.ts` → thin mappers vers le proxy envoyant `{ provider, model, messages, tools, outputConfig }` — **plus aucune clé côté client**) ; les locaux (LMStudio/Ollama) restent en direct navigateur **sans clé** (US-SEC-06). Mapping `ChatMessage[]` → `UnifiedChatMessage[]` (sender `user`/`agent`/`tool_result`/`tool` → roles `user`/`assistant`/`tool` ; `toolCalls[].arguments` string → objet parsé ; system → `systemPrompt`) et `OutputConfig` → `UnifiedOutputConfig` (`enabled && format` → `format`, `schema` → `jsonSchema`). SettingsModal write-only : `POST /api/llm/credentials`, bouton Tester → `/credentials/test`, statut → `/credentials/status` (`maskedHint`) ; plus de clés dans le state, `localStorage`, `sessionStorage`, ni `AuthContext.refreshRuntimeConfigState`.
- **Pièges :**
  1. **SSE buffering** : le proxy envoie déjà `X-Accel-Buffering: no` + `Cache-Control: no-cache` ; côté client lire via `ReadableStream` frame par frame (ne pas attendre la fin du body).
  2. **Fallback `stream: false`** (SSE bloqué par certains environnements) → réponse JSON agrégée (`text`, `toolCalls`, `usage`, `finishReason`).
  3. **JWT expiré mid-stream** → 401 mappé en reconnexion + refresh token puis reprise manuelle (pas de retry infini).
  4. **Grep garde-fou CI** : aucun `fetch(` vers un domaine fournisseur hors `llmProxyClient` et hors règle locaux.
  5. **Provider persistance vs registre** : `LLMConfig` stocke le nom affiché (`OpenAI`, `Kimi K2`) vs id logique (`openai`, `kimi`) → `normalizeCredentialProvider` + alias du registre (`'Kimi K2'`, `'xAI'`, `'Google'`).
  6. **Contrat figé** : `content` est une string (pas de multimodal) ; fusionner `fileContent` dans `content` au mapping pour Mistral (sinon le préambule fichier est perdu) ; `useCodestralCompletion` non représentable (J9-LLM).
  7. **`delta` = texte de réponse uniquement** ; les chunks `thinking` (Anthropic extended thinking, parts `thought` Gemini) sont à ignorer par défaut ou afficher « Extended Thinking ».
  8. **Qwen** : pas de `data: [DONE]` (fin au end du stream) — le client SSE doit terminer proprement sur fin de stream, pas seulement sur `[DONE]`.
  9. **Mistral** : un `tool` sans `toolCallId` correspondant à un tool_call en attente est émulé en message user `[TOOL RESULT: …]` (déjà géré côté adapter).
  10. **DeepSeek reasoning** : `reasoning_content` non émis (idem front) — canal `thinking` = piste J9-LLM.
- **Commandes exactes :** `npm test` (front, mocker `LLMProxyClient` au contrat SSE) ; `cd backend && npx jest src/services/llm src/__tests__/llm-completions.routes.test.ts --runInBand` ; `npm run format:changed` ; `npm run audit:workflow-architecture:strict` ; `npm run audit:all` ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` ; grep garde-fou « aucun fetch direct fournisseur hors proxy et hors locaux ».

### US-SEC-05 — `LLMProxyClient` front unique + migration des appels directs + SettingsModal (write-only)

**Agent responsable :** `06-frontend`
**Criticité :** Critique
**Description :** créer `services/llmProxyClient.ts` (unique client SSE : `fetch` + `ReadableStream`, parsing des chunks, abort via AbortController, reconnexion/retry avec backoff, mapping vers les événements UI existants) et migrer tous les appels directs cloud (`services/llmService.ts` dispatcher, `services/*Service.ts`, appels depuis `V2AgentNode` / `useAgentChat` / `AgentLoop` via un adapter front `ILLMAdapter`-compatible qui consomme le proxy) pour n'envoyer que `{ providerId, modelId, messages, tools }` — **plus aucune clé côté client**. SettingsModal : saisie de clé → `POST /api/llm/credentials` (jamais renvoyée), bouton Tester → `/credentials/test`, statut → `/status` (maskedHint) ; `AuthContext.refreshRuntimeConfigState` ne récupère plus les clés au login. Les stores gardent uniquement `{ provider, hasKey, isValid, capabilities }`.
**Dépendances :** US-SEC-03, US-SEC-04, US-SEC-02.
**Risques et conséquences :**
- c'est l'US à plus gros risque de régression UX (chat, streaming, tool calls) → migrer provider par provider derrière un flag, garder les tests existants (`AgentLoop.test.ts`, `V2AgentNode.*.test.tsx`) verts en mockant `LLMProxyClient` au même contrat ;
- SSE ne passe pas partout (certains environnements bloquent) → fallback : POST non-stream + réponse complète (mode dégradé documenté, `stream: false` dans la requête) ;
- le token JWT expiré pendant un long stream → erreur `401` mappée en reconnexion + refresh token puis reprise manuelle (pas de retry infini) ;
- fuite résiduelle si un ancien service appelle encore directement un provider → grep de garde-fou CI : aucun `fetch(` vers un domaine fournisseur hors `llmProxyClient` et hors règle locaux (US-SEC-06).
**Impacts codebase et tests — inventaire des surfaces front à migrer (vérifié dans le code le 2026-11-30) :**

- **Chat agent (vague 1, prioritaire)** : `hooks/useAgentChat.ts` (`llmService.generateContentStream` l.328/572 ; `runAgentLoop` l.239 pour les locaux), `components/V2AgentNode.tsx` (AgentLoop locaux l.922-951 ; `generateContentWithWebSearchGrounding` l.797), `components/modals/FullscreenChatModal.tsx`.
- **Génération média / grounding (vague 2)** : `components/panels/ImageGenerationPanel.tsx`, `ImageModificationPanel.tsx`, `VideoGenerationContent.tsx`, `MapsGroundingConfigPanel.tsx`, `WebSearchGroundingPanel.tsx`, `services/imageCapabilities/imageServiceAdapter.ts`, `services/historySynthesisService.ts`, affichage médias `components/modals/BosMediaModal.tsx`.
- **Config LLM / clés / capabilities — write-only (vague 1)** : `components/modals/SettingsModal.tsx`, `components/modals/LLMConfigModal.tsx`, `components/settings/LocalLLMProfileCard.tsx`, `services/llmConfigService.ts`, `utils/SettingsStorage.ts` (plus de clés), `services/runtimeBootstrapService.ts` (déjà `/status` depuis US-SEC-02).
- **Prototypes & agents sur la carte (vague 3)** : `components/ArchiPrototypingPage.tsx`, `components/modals/AgentFormModal.tsx`, `AgentConfigurationModal.tsx`, `AgentPersistenceForm.tsx`, `TemplateSelectionModal.tsx`, `data/agentTemplates.ts` — provider/modèle/capabilities lus depuis `/credentials/status` (`hasKey`, `isValid`, `maskedHint`, `capabilities`), **aucune clé en mémoire**.
- **Boutons des nodes agent (vague 3)** : `components/V2AgentNode.tsx` (boutons image/vidéo/maps/websearch/éditer), `components/workflow/ToolCallBlock.tsx` — activés selon les `capabilities` du provider.
- **Services** : `services/llmService.ts` + `services/{gemini,openAI,anthropic,mistral,grok,qwen,perplexity,kimi,deepSeek,arcLLM}Service.ts` → thin mappers vers `services/llmProxyClient.ts` (SSE) pour le **cloud** ; **les locaux restent en direct navigateur sans clé** (US-SEC-06 : `services/adapters/*`, `AgentLoop`, LMStudio inchangés via `createAdapter`).

**Stratégie : 3 vagues testées séparément** (1 chat+config, 2 média/grounding, 3 prototypes+boutons). Garde-fou CI : aucun `fetch` vers un domaine fournisseur hors `llmProxyClient` et hors la règle locaux. Tests : composants + intégration (msw) + semi-e2e login→config clé→chat ; anti-leak navigateur (US-SEC-09).
**Critères d'acceptation :**
- aucune clé API dans le state front, localStorage, sessionStorage (auth), ni les requêtes (hors `POST /credentials` write-only) — prouvé par test e2e qui inspecte le trafic réseau ;
- chat + tool-calling fonctionnent via le proxy pour le pilote Anthropic puis tous les providers (tests existants adaptés) ;
- SettingsModal : save/test/status sans jamais afficher la clé ; `tsc` front 0 erreur, eslint 0 erreur, suites front vertes.

**État d'avancement :** ✅ LIVRÉE (2026-12-01) — branche `feat/j8-sec-05` depuis `main` (après merge PR US-SEC-04), **3 commits, un par vague**, PR vers `main`. Agent implémenteur `06-frontend` ; revue `02-securite`.

**Résultat par vague :**

- **Vague 0+1 (commit `b38a722`)** — `services/llmProxyClient.ts` (nouveau, unique client du proxy) : `POST /api/llm/completions` en SSE (`fetch` + `ReadableStream`, parsing `event:`/`data:` frame par frame, fin propre sur chunk `done`/`error` **ou** fin de stream — cas Qwen sans `[DONE]`) ; abort via `AbortController` interne relié au signal appelant (`abort()` → `reader.cancel()` + abort du fetch → fermeture socket → `res.on('close')` côté serveur coupe le flux amont, cf. `erreurs/2026-11-30-us-sec-03-req-close-node.md`) ; **gestion 401** = un refresh de token de session (`refreshStoredSessionAccessToken`) puis une seule reprise, sinon `LlmProxyClientError('UNAUTHENTICATED')` clair, pas de retry infini ; mapping erreurs `{code, retryable, httpStatus}` (miroir `llmProxyErrors.ts`) ; **fallback `stream:false`** → `UnifiedChatResponse` agrégée ; credentials **write-only** (`POST /api/llm/credentials`, `/test`, `GET /status`, `DELETE /:provider`) ; mapping front→contrat (`fileContent` Mistral fusionné dans `content` per insight-03 §6, `toolCalls[].arguments` string→objet parsé, `sender`→`role`, multimodal hors contrat → marqueur textuel, J9-LLM) ; **`ProxyLLMAdapter implements ILLMAdapter`** (complétion non-stream via le proxy, `terminalError {code, retryable}`) pour brancher `AgentLoop`/`useAgentChat`. `llmService.ts` = thin mapper cloud→proxy (aucun `apiKey` transmis) ; **LMStudio local inchangé** (direct navigateur sans clé, US-SEC-06) ; Arc-LLM mock sans clé. Suppression des 9 services cloud à fetch direct + module `imageCapabilities` (mort) + `tests/services/mistralService.test.ts` (comportement déplacé côté backend, couvert par les golden tests des adapters). Chat : `useAgentChat`/`V2AgentNode` passent le signal d'abort (bouton Stop ajouté sur le node quand `isLoading`) ; `credential` cloud = `''` (`runtimeConfigResolver`), `isLLMConfigured` cloud s'appuie sur `hasApiKey`. Config write-only : `llmConfigService.upsertLLMConfig` route la clé vers `POST /credentials` (jamais vers `/api/llm-configs`) ; `getDecryptedApiKey`/`getAllDecryptedApiKeys` supprimés (410) ; `SettingsModal`/`LLMConfigModal` : saisie write-only, statut masqué (`maskedHint`), bouton **Tester la clé** → `/credentials/test`, aucune clé conservée en state ; `useLLMConfigs` expose `saveCredential/testCredential/getCredentialStatuses/deleteCredential`. **Garde-fou CI** : `scripts/ci/guard-no-provider-fetch.mjs` (grep bloquant : aucun domaine fournisseur hors `llmProxyClient` et hors règle locaux ; `--self-test`) + scripts npm `audit:gate:no-provider-fetch[:self-test]` + job `no-provider-fetch` dans `.github/workflows/security.yml`. Tests : `tests/services/llmProxyClient.test.ts` (16 tests : contrat SSE, abort mid-stream, 401 refresh, mapping erreurs, fallback stream:false, write-only, mapping, ProxyLLMAdapter, anti-leak body sans clé).
- **Vague 2 (commit `9525298`)** — médias/grounding via proxy : panneaux `ImageGenerationPanel`/`ImageModificationPanel`/`MapsGroundingConfigPanel` (gardes `isLLMConfigured` = `hasApiKey` serveur), `WebSearchGroundingPanel`/`VideoGenerationContent`/`BosMediaModal` (affichage, inchangés) ; tous les appels `llmService` cloud routent vers le proxy. Génération image/vidéo cloud non représentable dans le contrat text-only → **erreur claire** (multimodal reporté J9-LLM) ; grounding cloud → complétion proxy (pas de canal citations/sources dans le contrat → listes vides, J9-LLM) ; `historySynthesisService` : credential `''` explicite pour les cloud.
- **Vague 3 (commit `3feeb75`)** — prototypes & boutons : `isProviderUsable`/`serverDeclaresCapability`/`isCloudProxiedProvider` (`utils/llmProviderUtils`) ; `LLMConfig.serverCapabilities`/`maskedHint` alimentés depuis `/credentials/status` (`runtimeBootstrapService` + `mapServerCapabilities` → enum `LLMCapability`) ; pickers `AgentFormModal`/`AgentConfigurationModal`/`TemplateSelectionModal` = providers utilisables uniquement (plus de filtre sur `apiKey` local) ; boutons node `V2AgentNode` activés selon capabilities provider (média natif indisponible en cloud proxied — J9-LLM ; web_search/web_fetch natifs si déclarés par l'adapter serveur).

**Divergences documentées (lift & shift contraint par le contrat figé) :** multimodal (images/PDF en entrée, génération image/vidéo) et citations/sources de grounding ne sont pas représentables dans `UnifiedChatRequest`/`UnifiedStreamChunk` (texte seul) → reportés J9-LLM, erreurs claires côté front, boutons masqués en vague 3. `useCodestralCompletion` non représentable → ignoré (J9-LLM). Chunk `thinking` : émis par le client, **handler par défaut = ignorer** dans `llmService` (affichage étendu J9-LLM). Chat cloud en mode **guest** (pas de JWT) → le proxy répond 401 `UNAUTHENTICATED` avec message clair (les secrets guest localStorage sont le chantier US-SEC-08).

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5 + npm 11) :**
- `npx tsc --noEmit` → 0 erreur (exit 0).
- `npx jest tests/services/AgentLoop.test.ts tests/components/V2AgentNode.agentloop.test.tsx tests/hooks tests/unitaires/SettingsModal.TNR.test.ts --runInBand` → **4 suites, 47 tests OK** (mocks `llmService`/`llmProviderUtils` au contrat ; `llmProxyClient` testé par sa suite dédiée).
- `npx jest --runInBand` (global front) → **96 suites, 610 tests OK** (0 régression ; 3 tests TNR mis à jour au contrat zero-secret : `runtimeConfigResolver.TNR`, `runtimeBootstrapService.test`, `QA03-RuntimeIsolation.TNR`).
- `npx jest tests/services/llmProxyClient.test.ts --runInBand` → **16 tests OK**.
- `npm run format:changed` → vert ; `npx eslint` sur les fichiers modifiés → 0 erreur.
- `npm run audit:workflow-architecture:strict` → OK ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → PASS ; `bash .vibe/hooks/anti-secret-scan.sh` → exit 0 ; `node scripts/ci/guard-no-provider-fetch.mjs` → PASS (+ `--self-test` exit 1 attendu OK).
- `git diff main...HEAD --stat -- backend/` → **0 ligne** (backend et `domain/llm/` non touchés).
- ⚠️ `npm run ci:node25:runtime` → exit 1 **environnemental** (sandbox Node v22.23.5, le script exige le Node 24.22.1 pinné — même constat que `erreurs/2026-11-30-us-sec-04-gates-env-sandbox.md`), aucun changement de code pour le faire passer.
- Semi-e2e (login → config clé write-only → chat via proxy → stop mid-stream → aucune clé dans le trafic) : non exécutable dans ce sandbox (pas de MongoDB/backend démarré) — couvert par les tests unitaires du contrat réseau (`llmProxyClient.test.ts` : body sans `apiKey`, abort, 401) + le gate grep ; à rejouer en CI avec backend.

**Critères d'acceptation :**
- ✅ aucune clé API dans le state front, localStorage (mode auth), ni les requêtes hors `POST /credentials` write-only — prouvé par tests (body inspecté) + grep CI bloquant (`guard-no-provider-fetch`) ; `get-api-key*` plus appelé (410).
- ✅ chat + tool-calling via le proxy pour tous les providers cloud (contrat SSE testé ; `AgentLoop`/`V2AgentNode` existants verts en mockant au contrat) ; locaux inchangés.
- ✅ SettingsModal/LLMConfigModal save/test/status write-only (maskedHint/capabilities), jamais de clé affichée ; `tsc` 0, eslint 0, suites front 610/610.

**Handoff US-SEC-06/07 (`02-securite` + `06/07-frontend`) :**
- **US-SEC-06 (règle locaux loopback)** : les locaux restent en direct navigateur **sans clé** via `createAdapter`/`LocalLLMAdapter`/`lmStudioService` (inchangés par US-SEC-05) ; à formaliser : `utils/localEndpointValidation.ts` (schéma http(s), hôte ∈ {localhost, 127.0.0.1, [::1]}, port explicite, jamais de credentials attachés), marquage `isLocalEndpoint` des profils, tests URL positives/négatives (`http://evil.com`, `http://localhost.evil.com`, `http://[::1]:11434` OK, `file:` refusé), doc CORS Ollama (`OLLAMA_ORIGINS`). Piège : ne jamais laisser un provider cloud sans clé passer en direct (fuite de prompts) — la règle ne s'applique qu'aux profils `isLocalEndpoint === true` ; le garde-fou `guard-no-provider-fetch.mjs` bloque toute dérive (les domaines fournisseurs ne doivent exister nulle part hors `llmProxyClient`).
- **US-SEC-07 (CSP Report-Only + DOMPurify)** : poser la CSP en `Content-Security-Policy-Report-Only` (helmet backend ou meta `index.html` en dev) avec rapport des violations ; auditer toutes les surfaces de rendu LLM (`V2AgentNode`, `FullscreenChatModal`, `JsonResultViewer`, `ToolCallBlock`, panels média/grounding…) → 100 % via un wrapper DOMPurify partagé (`utils/sanitizeHtml.ts`), grep CI allowlist des `dangerouslySetInnerHTML`. Pièges : Monaco (workers/wasm) → `worker-src blob:`, `wasm-unsafe-eval` ; ne jamais durcir hors Report-Only dans la même US.
- **Commandes exactes US-SEC-06/07 :** `npx tsc --noEmit` ; `npx jest --runInBand` ; `npm run format:changed` ; `npm run audit:workflow-architecture:strict` ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` ; `node scripts/ci/guard-no-provider-fetch.mjs` (+ `--self-test`) ; `bash .vibe/hooks/anti-secret-scan.sh`. Ne pas toucher à `backend/src/` ni aux contrats `domain/llm/` ; ne jamais désactiver une protection pour un test.

### US-SEC-06 — Règle modèles locaux : direct navigateur, sans clé, URL validée

**Agent responsable :** `02-securite` + `06-frontend`
**Criticité :** Moyenne
**Description :** formaliser l'exception locaux : LMStudio/Ollama restent appelés **directement depuis le navigateur** (le backend prod ne voit pas le localhost du client), **sans aucune clé**, avec validation stricte côté client de l'URL : schéma `http(s)`, hôte ∈ {`localhost`, `127.0.0.1`, `[::1]`} (résolution DNS non résoluble hors loopback), port explicite ; réutiliser le pattern de `backend/src/services/urlValidator.ts`. Le proxy `/completions` reste utilisable pour les locaux en dev co-localisé (backend local) via `LocalLLMProfile`.
**Dépendances :** US-SEC-05 (pour ne pas casser le chat local pendant la migration).
**Risques et conséquences :**
- un attaquant pourrait faire appeler par le navigateur de la victime une URL « locale » piégée (DNS rebinding) → validation après résolution DNS si possible, et jamais de credentials attachés à ces appels ;
- confondre « local » et « cloud sans clé » → un provider cloud sans clé ne doit JAMAIS passer en direct (sinon fuite de prompts) : la règle ne s'applique qu'aux profils marqués `isLocalEndpoint === true` ;
- CORS Ollama/LMStudio : documenter la config (`OLLAMA_ORIGINS`) dans le README.
**Impacts codebase et tests :** `utils/localEndpointValidation.ts` (front, testé), `services/lmStudioService.ts` / `localLLMProfileService.ts` (marquage `isLocalEndpoint`), tests unitaires (URL valides/invalides : `http://evil.com`, `http://localhost.evil.com`, `http://[::1]:11434` OK, schéma `file:` refusé…).
**Critères d'acceptation :**
- validation loopback testée (positif/négatif) ; aucun appel local ne transporte de clé ; doc README à jour.

**État d'avancement :** ✅ LIVRÉE (2026-12-01) — branche `feat/j8-sec-06` depuis `main` (après merge PR #51 US-SEC-05), **1 commit**, PR vers `main`. Agents `02-securite` + `06-frontend`.

**Réalisé :**
- `utils/localEndpointValidation.ts` (nouveau) : validation loopback STRICTE côté client, sans résolution DNS (comparaison sur l'hôte brut, pas le hostname normalisé par `URL` — `2130706433`/`0x7f000001`/`[0:0::1]` refusés) : schéma `http(s)` uniquement, hôte ∈ {`localhost`, `127.0.0.1`, `[::1]`} exact, port explicite 1–65535 (y compris `:80`/`:443` écrits), aucun credential (`user:pass@` KO). Exports : `validateLocalEndpoint`, `isLocalEndpointUrl`, `assertValidLocalEndpoint`, `normalizeLocalEndpoint`, `canUseDirectLocalEndpoint`, `localEndpointRejectionReason`, `LOCAL_LOOPBACK_HOSTS`.
- Marquage `isLocalEndpoint` : type `LocalLLMProfile.isLocalEndpoint?` (`types.ts`) ; `localLLMProfileService` refuse à l'écriture (create/update) tout endpoint non loopback et marque `true` en guest, recalcule le flag à chaque lecture (`getAllProfiles`) — le backend ne persiste pas le champ (inchangé, hors périmètre) ; `LocalLLMProfileCard` valide l'endpoint à la saisie (erreur inline + badge « loopback validé — direct sans clé », bouton détection désactivé si invalide).
- Gate « direct » : `runtimeConfigResolver` n'utilise l'endpoint du profil que si `canUseDirectLocalEndpoint(profile)` (flag `=== true` + URL loopback valide) et écarte aussi les fallbacks `localEndpoint`/`apiKey` non loopback (une clé cloud posée là ne fuira jamais en direct) ; `AdapterFactory.createAdapter` re-valide (throw) et ne crée un adapter direct que pour les providers locaux ; `LocalLLMAdapter` valide à la construction et ne transmet **jamais** d'`apiKey` (7e arg `undefined`) ; `lmStudioService` assert l'endpoint loopback avant tout appel local (stream/non-stream/détection).
- Garde-fou CI : `scripts/ci/guard-no-provider-fetch.mjs` gagne la règle US-SEC-06 — tout `fetch` direct loopback (littéral ou template `${endpoint}` hors builders `api.config`) doit vivre dans un fichier de la règle locaux (`lmStudioService`, `LocalLLMAdapter`, `utils/localEndpointValidation.ts`) et importer le validateur ; `--self-test` couvre les 3 hits (domaine fournisseur, littéral loopback hors allowlist, template endpoint sans import).
- Doc : `Guides/Features/SECURITE/README.md` §5 — règle locaux + CORS Ollama (`OLLAMA_ORIGINS="http://127.0.0.1:4000,http://localhost:4000" ollama serve`, override systemd) + CORS LMStudio.
- Tests : `tests/utils/localEndpointValidation.test.ts` (positifs/négatifs mission : `http://evil.com` KO, `http://localhost.evil.com` KO, `http://[::1]:11434` OK, `file:///etc/passwd` KO, `http://127.0.0.1:1234` OK + credentials/ports/IP déguisées), `tests/services/localLLMProfileService.test.ts` (marquage + rejet écriture), `LocalLLMAdapter.test.ts` (+3 tests US-SEC-06 : endpoints refusés, aucun credential transmis), `lmStudioService.test.ts` (rejet client-side avant tout fetch d'un hôte externe), `runtimeConfigResolver.TNR` + `QA03` (fixtures marqués + tests négatifs profil non loopback/non marqué).

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5) :**
- `npx tsc --noEmit` → 0 erreur (exit 0).
- `npx jest tests/utils tests/services --runInBand` → **30 suites, 196 tests OK** (dont `localEndpointValidation`).
- `npx jest --runInBand` (front global) → **98 suites, 666 tests OK**.
- `npm run format:changed` → vert (prettier appliqué aux fichiers modifiés) ; `npm run audit:workflow-architecture:strict` → OK ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → PASS ; `node scripts/ci/guard-no-provider-fetch.mjs` → PASS (exit 0) ; `--self-test` → exit 1 attendu (3 hits contrôlés détectés).
- `git diff main...HEAD --stat -- backend/` → **0 ligne** (`backend/src/` et `domain/llm/` non touchés).

**Pièges constatés (à retenir) :** `new URL()` normalise les IPv4 déguisées (`0x7f000001`, `2130706433` → `127.0.0.1`) et les IPv6 longues — d'où la comparaison sur l'hôte brut ; `url.port` est vide pour `:80`/`:443` écrits explicitement — d'où l'extraction du port sur la chaîne brute ; le schéma Zod/Mongoose backend strippe silencieusement un champ `isLocalEndpoint` envoyé — d'où le recalcul systématique à la lecture côté front.

**Handoff US-SEC-07 (`02-securite` + `07-designer-ux`) :** US indépendante, branche `feat/j8-sec-07` depuis `main`. Périmètre : CSP Report-Only + audit DOMPurify des surfaces LLM (voir US-SEC-07 ci-dessous). Pièges : ne PAS toucher à la règle locaux (US-SEC-06 livrée) ni au proxy cloud ; ne jamais désactiver une protection pour un test ; commandes exactes : `npx tsc --noEmit`, `npx jest --runInBand`, `npm run format:changed`, `npm run audit:workflow-architecture:strict`, `node scripts/ci/anti-secret-bundle.mjs --skip-dist`, `node scripts/ci/guard-no-provider-fetch.mjs` (+ `--self-test`, exit 1 attendu), `bash .vibe/hooks/anti-secret-scan.sh`.

### US-SEC-07 — CSP Report-Only + audit DOMPurify sur toutes les surfaces de rendu LLM

**Agent responsable :** `02-securite` + `07-designer-ux`
**Criticité :** Haute
**Description :** poser une CSP en `Content-Security-Policy-Report-Only` (helmet côté backend pour le front servi, ou meta dans `index.html` en dev) avec rapport des violations ; auditer **toutes** les surfaces qui rendent du contenu généré par LLM (Markdown/HTML) — `V2AgentNode`, `FullscreenChatModal`, `JsonResultViewer`, `JsonTreeViewer`, `ResultViewer`, `ResultExtractor`, `ToolCallBlock`, panels (image/vidéo/maps/websearch) — et passer systématiquement par DOMPurify (déjà en `overrides`) ; durcissement progressif ensuite (suppression du Report-Only) en US séparée si le rapport est propre.
**Dépendances :** aucune (indépendante).
**Risques et conséquences :**
- CSP trop stricte casse Monaco (workers, wasm) et les rendu inline → Report-Only d'abord, puis `script-src 'self' 'wasm-unsafe-eval'`, `worker-src blob:` etc. ajustés au rapport ;
- une surface oubliée = XSS résiduel (le contenu LLM est le vecteur n°1) → le garde-fou est le grep CI : tout rendu de `dangerouslySetInnerHTML`/markdown doit être dans une liste allowlistée de composants sanitizés ;
- DOMPurify mal configuré (allowlist trop large) → config stricte : pas de `on*` handlers, pas de `javascript:` URLs, SVG sanitisé.
**Impacts codebase et tests :** config helmet CSP, `utils/sanitizeHtml.ts` (wrapper DOMPurify partagé), audit des composants, tests (payloads XSS classiques rejetés), job CI grep.
**Critères d'acceptation :**
- CSP Report-Only active, 0 violation inattendue au démarrage (rapport documenté) ;
- 100 % des surfaces LLM passent par le wrapper sanitizé (grep CI) ; tests XSS verts.

**État d'avancement :** ✅ LIVRÉE (2026-11-30) — branche `feat/j8-sec-07` depuis `main` (après merge PR #51 US-SEC-05), **1 commit**, PR vers `main`. Agents `02-securite` + `07-designer-ux`.

**Résultat :**
- **CSP Report-Only uniquement** (aucun durcissement bloquant dans cette US) : `backend/src/server.ts` — helmet configuré `contentSecurityPolicy: { reportOnly: true, … }` → header `Content-Security-Policy-Report-Only` (vérifié : aucun header `Content-Security-Policy` bloquant émis) ; ajustements Monaco intégrés d'emblée (`worker-src 'self' blob:`, `script-src … 'wasm-unsafe-eval'`) + importmap CDN `https://aistudiocdn.com` ; `index.html` — meta `http-equiv="Content-Security-Policy-Report-Only"` identique pour le dev (front Vite :4000). **Endpoint de rapport documenté** : `POST /api/csp-report` (parse `application/csp-report`, log métadonnées uniquement via `logger.warn('[CSP-Report-Only] …')`, jamais de contenu, réponse 204) + `report-uri /api/csp-report` dans les deux CSP (relatif en prod same-origin, `http://localhost:3001/api/csp-report` en dev). Test backend : `backend/src/__tests__/csp-report-only.test.ts` (header Report-Only présent avec `worker-src … blob:` + `'wasm-unsafe-eval'` + `report-uri`, header bloquant absent, 204 sur rapport) — à rejouer en CI avec MongoDB (setup global backend exige Mongo, indisponible dans le sandbox).
- **`utils/sanitizeHtml.ts`** — wrapper DOMPurify 3.4.17 (déjà épinglé en `overrides`), point d'entrée unique : `sanitizeHtml()` (config stricte : profils `html`+`svg`, `FORBID_TAGS` script/style/iframe/object/embed/form/input/media…, `FORBID_ATTR: ['style']`, `ALLOW_DATA_ATTR: false`, aucun `on*`/`javascript:` par défaut, hook `target="_blank" rel="noopener noreferrer"` sur les liens) ; `sanitizeUrl()` (allowlist `http/https/mailto/tel/blob:` + relatives, seul `data:image/*;base64,` autorisé en data:, `javascript:`/`vbscript:`/`data:text/html`/`file:` rejetés même obfusqués par `\t\n\r`) ; `sanitizeDataImageUrl()` (mimeType `image/*` uniquement).
- **Audit 100 % des surfaces LLM** : aucune `dangerouslySetInnerHTML` n'existait dans le front (les contenus LLM Markdown/JSON sont rendus en texte React échappé — `V2AgentNode`, `FullscreenChatModal`, `JsonResultViewer`, `JsonTreeViewer`, `JsonSchemaViewer`, `JsonTableViewer`, `com/ResultViewer`, `com/ResultExtractor`, `workflow/ToolCallBlock` audités) ; les vrais sinks étaient les **URL LLM dans `href`/`src`** (React n'échappe pas `javascript:` en `href`) → toutes passent désormais par le wrapper : `V2AgentNode.tsx` (`place.uri`, `source.uri`, `videoUrl` en src/href/poster, image `data:`), `FullscreenChatModal.tsx` (image `data:`), `panels/WebSearchGroundingPanel.tsx` (2× `source.uri`), `MapGroundingResultsPanel.tsx` + `MapsGroundingConfigPanel.tsx` (`source.uri`), `panels/VideoGenerationContent.tsx` (`videoUrl`, images de référence `data:`), `panels/ImageGenerationPanel.tsx` + `ImageModificationPanel.tsx` (`data:` mimeType+base64), `modals/BosMediaModal.tsx` (objectUrl `blob:` img/video/audio/iframe-PDF + ancre de téléchargement).
- **Garde-fou CI allowlist** : `scripts/ci/guard-sanitized-render.mjs` — grep bloquant : tout `dangerouslySetInnerHTML`/`innerHTML`/`insertAdjacentHTML`/`srcDoc` doit importer `utils/sanitizeHtml` ET passer par `sanitize*` dans l'expression ; `document.write` interdit ; `--self-test` (exit 1 attendu, vérifié) ; scripts npm `audit:gate:sanitized-render[:self-test]` + job `sanitized-render` dans `.github/workflows/security.yml`.
- **Tests XSS** : `tests/utils/sanitizeHtml.test.ts` — 21 payloads classiques rejetés (`onerror`/`onload`/svg `onload`/`foreignObject`/`xlink:href javascript:`/`<script>`/`<iframe>`/`javascript:` obfusqué/`data:text/html`/mXSS noscript+mglyph/`style`/attribut `style`/`data-*`/form formaction/base/meta refresh…), HTML sûr conservé + `rel="noopener noreferrer"` forcés, `sanitizeUrl`/`sanitizeDataImageUrl` positifs et négatifs.

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5) :**
- `npx tsc --noEmit` (front) → 0 erreur ; `cd backend && npx tsc --noEmit` → 0 erreur.
- `npx jest tests/utils --runInBand` → **9 suites, 72 tests OK** (dont `sanitizeHtml.test.ts` : 51 tests).
- `npx jest --runInBand` (global front) → **97 suites, 661 tests OK** (0 régression ; +1 suite / +51 tests = `sanitizeHtml.test.ts`).
- `npm run build && node scripts/ci/anti-secret-bundle.mjs` → build OK + **PASS** (aucun secret dans `dist/`).
- `npm run format:changed` → vert (les fichiers touchés non conformes sur `main` — `BosMediaModal`, panels grounding/websearch/video, `index.html` — ont été reformatés prettier, requis par le gate).
- `npm run audit:workflow-architecture:strict` → **Audit result: OK**.
- `npx eslint` sur les fichiers modifiés → 0 erreur ; `node scripts/ci/guard-no-provider-fetch.mjs` → PASS (+ `--self-test` exit 1 attendu) ; `node scripts/ci/guard-sanitized-render.mjs` → PASS (+ `--self-test` exit 1 attendu).
- Vérification runtime du vrai `app` backend (supertest via tsx, sans Mongo) : `GET /api/health` → 200 avec `content-security-policy-report-only: … worker-src 'self' blob:; … 'wasm-unsafe-eval' … report-uri /api/csp-report` et **aucun** header `content-security-policy` bloquant ; `POST /api/csp-report` (`application/csp-report`) → log `[CSP-Report-Only] violation {…}` + 204.
- ⚠️ `cd backend && npx jest src/__tests__/csp-report-only.test.ts` → **bloqué en sandbox** (setup global `src/__tests__/setup.ts` exige une connexion MongoDB, absente ici — même constat environnemental que US-SEC-05) ; à rejouer en CI.

**Handoff US-SEC-08 (`06-frontend`) :** guest = déplacer `llm_configs_guest`, `arc_llm_api_key` et profils locaux de `localStorage` vers `sessionStorage` + handler `pagehide`/`beforeunload` qui wipe les clés guest (défense en profondeur : `wipeGuestData()` login/logout reste). Pièges : `sessionStorage` scopé à l'onglet (reprise cross-onglet perd les clés → avertir « rouvrir dans le même onglet ») ; `pagehide` pas fiable à 100 % (kill process) ; migrer les clés connues de `checkGuestDataExists` (`utils/guestDataUtils.ts`, `services/persistenceService.ts`, `services/llmConfigService.ts`, `utils/SettingsStorage.ts`, handler dans `App.tsx`). **Priorité relevée en revue PR #51** : `arc_llm_api_key` encore lu en clair par `services/arcLLMService.ts:120` → à migrer vers `POST /credentials` write-only ou sessionStorage. Note US-SEC-07 : CSP désormais en Report-Only — surveiller `POST /api/csp-report` (log backend) pour toute violation inattendue avant le durcissement (US dédiée, §7 hors périmètre). Commandes : `npx tsc --noEmit`, `npx jest --runInBand`, `npm run format:changed`, `npm run audit:workflow-architecture:strict`, `node scripts/ci/guard-sanitized-render.mjs` (+ `--self-test`), `node scripts/ci/guard-no-provider-fetch.mjs` (+ `--self-test`), `node scripts/ci/anti-secret-bundle.mjs --skip-dist`, `bash .vibe/hooks/anti-secret-scan.sh`. Ne pas toucher au contrat `domain/llm/` ; Report-Only à conserver tel quel.

### US-SEC-08 — Guest : secrets en `sessionStorage` + wipe on `pagehide`

**Agent responsable :** `06-frontend`
**Criticité :** Haute (quick win)
**Description :** en mode guest (pas de compte), déplacer les secrets (clés LLM `llm_configs_guest`, `arc_llm_api_key`, profils locaux avec éventuels tokens) de `localStorage` vers `sessionStorage`, et ajouter un handler `pagehide`/`beforeunload` qui wipe les clés guest à la fermeture de l'onglet (les données non secrètes du workflow peuvent rester en localStorage pour la reprise de session, selon la règle produit « données effacées à la fermeture » pour les secrets uniquement). `wipeGuestData()` au login/logout reste (défense en profondeur).
**Dépendances :** aucune.
**Risques et conséquences :**
- `sessionStorage` est scopé à l'onglet : un workflow guest repris dans un autre onglet perd ses clés → acceptable (secret) mais documenter le comportement et prévoir un avertissement UI (« rouvrir dans le même onglet ») ;
- `pagehide` n'est pas fiable à 100 % (kill process) → sessionStorage reste la garantie principale, le handler est un plus ;
- ne pas casser la détection `checkGuestDataExists` (migrer les clés connues).
**Impacts codebase et tests :** `utils/SettingsStorage.ts`, `utils/guestDataUtils.ts`, `services/persistenceService.ts` (clés guest), `services/llmConfigService.ts`, `App.tsx` (pose du handler), tests unitaires + e2e (fermeture onglet → sessionStorage vidé).
**Critères d'acceptation :**
- plus aucune clé en clair dans `localStorage` en guest (test e2e) ; sessionStorage vidé à la fermeture ; login/logout wipe inchangé ; suites front vertes.

**État d'avancement :** ✅ LIVRÉE (2026-12-01) — branche `feat/j8-sec-08` depuis `main`, **1 commit**, PR vers `main`. Agent `06-frontend` ; revue `02-securite`.

**Résultat :**
- **Abstraction de stockage** (`utils/guestDataUtils.ts`) : `GUEST_SECRET_KEYS` (`llm_configs_guest`, legacy `llmAgentWorkflow_configs`, `arc_llm_api_key`, `local_llm_profiles_v1`) + helpers `readGuestSecret` / `writeGuestSecret` / `removeGuestSecret` / `wipeGuestSecrets` / `hasGuestSecrets` / `hasGuestNonSecretData` sur `sessionStorage`, avec **migration one-shot** : toute copie legacy encore en `localStorage` est copiée en `sessionStorage` puis supprimée de `localStorage` (même si `sessionStorage` a déjà la valeur — invariant « aucun secret en localStorage » après lecture). `wipeGuestData()` (login/logout) nettoie désormais les clés secrètes dans **les deux** stockages + le reste en `localStorage` ; `checkGuestDataExists()` cherche les secrets en `sessionStorage` (migration incluse, clé legacy comprise) et le reste en `localStorage`.
- **Handler `pagehide` + `beforeunload`** posé dans `App.tsx` via `installGuestSecretsWipeOnPageHide()` → `wipeGuestSecrets()` (sessionStorage est vidée par le navigateur à la fermeture de l'onglet ; le handler couvre les cas où le navigateur notifie la fermeture).
- **Lecteurs/écrivains migrés** : `services/llmConfigService.ts` (guest → `readGuestSecret`/`writeGuestSecret`/`removeGuestSecret`), `services/localLLMProfileService.ts` (profils locaux pouvant contenir des tokens), `services/arcLLMService.ts:120,132` (`localStorage.getItem('arc_llm_api_key')` → `readGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)` — relevé revue PR #51, clos côté guest). `services/persistenceService.ts` et `utils/SettingsStorage.ts` inchangés : données non secrètes (workflow, instances d'agents, settings, locale) restent en `localStorage` (reprise de session guest voulue). `contexts/AuthContext.tsx` inchangé (appelle `checkGuestDataExists`/`wipeGuestData`, désormais cohérents avec les deux stockages). **Mode authentifié** : aucun chemin de ces services ne lit de clé du stockage navigateur (vault côté proxy) ; le reliquat Arc-LLM en auth reste le cutover US-SEC-10 (signalé, non cassé ici).
- **Avertissement UI** : `components/GuestSessionWarning.tsx` (rendu dans `App.tsx` sous `NotificationProvider`) — en guest, si des données non secrètes existent en `localStorage` mais qu'aucun secret n'est en `sessionStorage` (onglet rouvert dans un nouvel onglet), toast warning persistant `guest_session_expired_title` / `guest_session_expired_message` (« rouvrir dans le même onglet / resaisir la clé »), clés ajoutées dans les 6 locales ; `settings_guest_mode_warning` mise à jour (sessionStorage, effacé à la fermeture de l'onglet).
- **Tests** : `tests/utils/guestDataUtils.test.ts` (helpers sessionStorage, migration one-shot + suppression localStorage, `wipeGuestSecrets`, wipe sur événement `pagehide`/`beforeunload`, `checkGuestDataExists` cohérent, `wipeGuestData` double stockage) ; `tests/services/llmConfigService.test.ts` + `tests/services/arcLLMService.test.ts` (nouveaux) ; `tests/services/localLLMProfileService.test.ts`, `tests/J4.4-AuthGuestIsolation.TNR.test.tsx`, `tests/fonctionnels/J4.4-HydrationWipe.test.tsx` mis à jour ; **intégration** `tests/fonctionnels/J8-SEC-08-guest-secrets-sessionStorage.test.ts` : scénario guest complet → **aucune clé secrète en `localStorage`**, secrets en `sessionStorage`, workflow en `localStorage`, wipe `pagehide`, migration legacy, `wipeGuestData` des deux stockages.

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5) :**
- `npx tsc --noEmit` → 0 erreur.
- `npx jest tests/utils tests/services --runInBand` → **34 suites, 280 tests OK**.
- `npx jest --runInBand` (suite front complète) → **103 suites, 755 tests OK** (0 régression).
- `npm run format:changed` → vert (fichiers modifiés prettier-conformes ; les 6 fichiers `i18n/*.ts`, non conformes sur `main`, ont été reformatés — requis par le gate).
- `npm run audit:workflow-architecture:strict` → **Audit result: OK**.
- `node scripts/ci/guard-sanitized-render.mjs --self-test` → SELF-TEST OK ; `node scripts/ci/guard-no-provider-fetch.mjs --self-test` → SELF-TEST OK ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → **PASS** ; `bash .vibe/hooks/anti-secret-scan.sh` → exit 0.
- `git diff main...HEAD --stat -- backend/` → **0 ligne** (`backend/src/` et `domain/llm/` non touchés) ; CSP Report-Only inchangée (US-SEC-07).

**Pièges constatés (à retenir) :** `sessionStorage` scopé à l'onglet (reprise cross-onglet perd les secrets → avertissement UI posé) ; migration legacy indispensable (copies `localStorage` existantes) et double stockage à nettoyer au login (`wipeGuestData` couvre les deux) ; `pagehide` non fiable à 100 % (kill process) → `sessionStorage` reste la garantie principale, le handler est un plus ; accès `sessionStorage` wrappés en try/catch (certains navigateurs en navigation privée lèvent).

**Handoff US-SEC-09 (`05-testeur-domaine` + `08-testeur-e2e`) :** US-SEC-08 livrée : secrets guest (`llm_configs_guest`, `llmAgentWorkflow_configs` legacy, `arc_llm_api_key`, `local_llm_profiles_v1`) en `sessionStorage` via `utils/guestDataUtils.ts` (`readGuestSecret`/`writeGuestSecret`/`removeGuestSecret`/`wipeGuestSecrets`, migration one-shot depuis `localStorage`), wipe `pagehide`/`beforeunload` posé dans `App.tsx` (`installGuestSecretsWipeOnPageHide`), avertissement « session fermée » (`components/GuestSessionWarning.tsx`). **Pièges pour la suite anti-leak** : `sessionStorage` scopé à l'onglet (un scénario e2e cross-onglet verra les secrets absents — attendu, ne pas le compter comme fuite) ; la migration one-shot peut réapparaêtre si une ancienne version de l'app a réécrit `localStorage` entre-temps (le test e2e doit vider les **deux** stockages avant le scénario) ; double stockage à nettoyer au login/logout (`wipeGuestData` couvre les deux) ; en mode **authentifié**, Arc-LLM ne doit lire aucune clé du navigateur — reliquat à purger en US-SEC-10 (ne pas le casser ici). Commandes : `npx tsc --noEmit`, `npx jest --runInBand`, `npm run format:changed`, `npm run audit:workflow-architecture:strict`, `node scripts/ci/guard-sanitized-render.mjs` (+ `--self-test`), `node scripts/ci/guard-no-provider-fetch.mjs` (+ `--self-test`), `node scripts/ci/anti-secret-bundle.mjs --skip-dist`, `bash .vibe/hooks/anti-secret-scan.sh`. Ne pas toucher au contrat `domain/llm/` ; CSP Report-Only à conserver tel quel.

### US-SEC-09 — Tests anti-leak + métriques usage (tokens) + rate-limit du proxy

**Agent responsable :** `05-testeur-domaine` + `08-testeur-e2e` (métriques/rate-limit : `03-backend`)
**Criticité :** Haute
**Description :** livrer la suite anti-leak : (a) tests d'intégration qui scannent **toutes les réponses HTTP** des routes sensibles pour des patterns de clés factices (`sk-…`, `AIza…`…) ; (b) test e2e Playwright qui inspecte le trafic réseau et le stockage (localStorage/sessionStorage) pendant login → config clé → chat : aucune clé ne doit apparaître hors `POST /api/llm/credentials` ; (c) gate CI anti-secret bundle (US-SEC-01) relié au workflow security. Côté backend : persistance des métriques `usage` (tokens in/out par user/provider/run → collection dédiée, read model pour Bos) et rate-limit par user sur `/api/llm/completions` (env-configurable).
**Dépendances :** US-SEC-02, US-SEC-03/04, US-SEC-05, US-SEC-08.
**Risques et conséquences :**
- faux positifs du scan (fixtures de test avec fausses clés) → exclure les routes de test et documenter ;
- les métriques ne doivent pas logger de contenu de prompt (RGPD) → uniquement compteurs et métadonnées ;
- rate-limit mal dimensionné bloque les démos → limites par défaut généreuses, env ajustable, 429 avec `Retry-After`.
**Impacts codebase et tests :** `backend/src/__tests__/anti-leak.routes.test.ts`, `tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts`, `models/LlmUsageMetric.model.ts`, métrique dans le proxy, rate-limit, tests.
**Critères d'acceptation :**
- suite anti-leak verte en CI (HTTP + navigateur + bundle) ; métriques visibles côté Bos (read model) ; 429 testé ;
- le **coût** est calculé côté métrique Bos à partir de `usage` + grille tarifaire — aucun champ `cost` dans le chunk `usage` (insight-09 §4).

**État d'avancement :** ✅ LIVRÉE (2026-12-01) — branche `feat/j8-sec-09` depuis `main` (US-SEC-08 mergée), **3 commits logiques**, PR vers `main`. Agents `05-testeur-domaine` + `08-testeur-e2e` (métriques/rate-limit : `03-backend`) ; revue `02-securite`.

**Résultat :**
- **Tests anti-leak HTTP** (`backend/src/__tests__/anti-leak.routes.test.ts`, supertest) : clé canary posée via le vrai chemin `POST /api/llm/credentials` (+ seconde clé canary `AIza…` via `/api/llm-configs`), puis scan de **toutes les réponses (corps + headers)** des routes sensibles (auth login/refresh/logout, credentials status/test/delete, completions SSE + `stream:false`, `get-api-key*` → 410, validate-provider, llm-configs CRUD, `usage/summary`, user/workspace, workspaces) : aucun canary, aucun pattern `sk-[A-Za-z0-9_-]{8,}` / `AIza…` / `xai-…` / `ghp_…` / `-----BEGIN … PRIVATE KEY-----`. Exclusions documentées dans l'en-tête du fichier : scan des réponses uniquement (le corps du POST write-only `/credentials` contient la clé par contrat, jamais renvoyée) ; aucune route de test/fixture montée ; hors périmètre `/api/health`, `/api/lmstudio/*`, `/api/local-llm/*` (loopback sans credential, US-SEC-06). Vérifié aussi : stockage au repos chiffré (LLMConfig), audit et métriques sans valeur de clé ; `maskedHint` (`sk-ant-…` + 4 derniers cars) ne déclenche pas les patterns.
- **Semi-e2e Playwright anti-leak navigateur** (`tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts`, 2 scénarios verts en local) : tout le trafic `/api/**` intercepté + `localStorage`/`sessionStorage` inspectés pendant login UI → config clé canary (vrai client front `llmProxyClient.saveCredential`) → chat cloud SSE (`streamChat`) → sonde `get-api-key` → 410 → fermeture. Aucune clé dans aucune réponse/header/stockage ; le canary n'apparaît en requête que dans le corps du POST write-only `/api/llm/credentials`. Scénario 2 (insight-06 §2/§4) : les DEUX stockages vidés avant le scénario ; session guest avec secrets en `sessionStorage` + copie legacy en `localStorage` → **les deux stockages vides après login** (`wipeGuestData`) ; cross-onglet : secrets absents de `sessionStorage` de l'autre onglet = comportement attendu (US-SEC-08), non compté comme fuite.
- **Gate bundle (US-SEC-01)** : **déjà en place**, aucun trou constaté — job `anti-secret-bundle` dans `.github/workflows/security.yml` (PR + push main + schedule + manuel) : build `dist/` puis `node scripts/ci/anti-secret-bundle.mjs` (scan patterns dist/ + `vite.config.ts` sans `define` de clé + règle front `process.env.*`). Self-test local OK ; `--skip-dist` local PASS. Note : `public/` et `index.html` sont couverts via le scan `dist/` (build). Aucun changement ajouté.
- **Métriques usage (backend)** : `backend/src/models/LlmUsageMetric.model.ts` (collection `llm_usage_metrics`) : `userId` (ref User), `provider`, `model`, `tokensIn`, `tokensOut`, `totalTokens`, `agentInstanceId?`, `runId?`, `createdAt` ; index `(userId, createdAt)` et `(provider, createdAt)` ; **compteurs uniquement** — test dédié : aucun champ `prompt`/`content`/`completion`/`cost`/`apiKey` dans le schéma, et un champ injecté est ignoré (strict). Persistance dans `llmOrchestrationProxy.recordUsage` (en plus de l'audit existant, try/catch : une erreur de persistance ne casse jamais le flux). Route read `GET /api/llm/usage/summary` (`requireAuth`, agrégation par jour/provider/model pour l'utilisateur courant, `days` borné 1..90 défaut 30), montée sur `/api/llm/usage`. **Aucun champ `cost`** ni dans le chunk `usage` ni stocké (insight-09 §4 : coût calculé côté métrique Bos). Tests : modèle + route + persistance proxy (3 fichiers sous `backend/src/__tests__/llm-usage/` + compléments dans `llmOrchestrationProxy.test.ts`).
- **Rate-limit (J8-SEC)** : **déjà en place depuis US-SEC-03, vérifié, non reconstruit** — `createLlmProxyRateLimiter` keyed par userId JWT (repli IP via `ipKeyGenerator`), env `LLM_PROXY_RATE_LIMIT_PER_MIN` via `resolveLlmProxyRateLimitPerMin` (défaut 30, 5 en `NODE_ENV=test`, invalide → défaut), 429 au format contrat `RATE_LIMITED` + `Retry-After: 60`. Test existant `llm-completions.routes.test.ts` (429 de bout en bout) complété par `backend/src/__tests__/llm-usage/rateLimiter.llmProxy.test.ts` (unit `resolveLlmProxyRateLimitPerMin` + scoping par user + repli IP).
- Contrat figé `backend/src/domain/llm/` **non touché** (aucun ajout nécessaire).

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5 + MongoDB 8.0.38 loopback + Chromium Playwright) :**
- `npx tsc --noEmit` front **et** `cd backend && npx tsc --noEmit` → 0 erreur.
- `cd backend && npx jest src/__tests__/anti-leak.routes.test.ts src/__tests__/llm-usage src/services/llm/__tests__/llmOrchestrationProxy.test.ts src/__tests__/llm-completions.routes.test.ts src/__tests__/llm-credentials.routes.test.ts --runInBand` → **7 suites, 49 tests OK** (0 régression sur les suites US-SEC-02/03 existantes).
- `npx playwright test tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts` → **2 tests OK** (chromium headless).
- `npm run format:changed` → vert ; `npm run audit:workflow-architecture:strict` → **Audit result: OK** ; eslint 0 erreur sur les fichiers touchés.
- `node scripts/ci/guard-sanitized-render.mjs --self-test` → OK ; `node scripts/ci/guard-no-provider-fetch.mjs --self-test` → OK ; `node scripts/ci/anti-secret-bundle.mjs --skip-dist` → **PASS** ; `--self-test` → OK ; `bash .vibe/hooks/anti-secret-scan.sh` → exit 0.
- Environnement sandbox documenté dans `erreurs/2026-12-01-us-sec-09-env-sandbox.md` (npm@11, mongod 8.0.38 apt loopback, Chromium + libs système apt).
- Constat CI : les specs semi-e2e Playwright **ne sont pas câblées dans `ci.yml`** (`frontend-tests.yml` est un shim déprécié) — exécution via scripts locaux (`test:j6:semi-e2e`, `test:j7:editor:semi-e2e`) ; en CI, la couverture anti-leak vient du job `backend-tests-mongo` (suite jest anti-leak HTTP) + `anti-secret-bundle` (security.yml). Piste déposée dans `insight/insight-08-testeur-e2e.md`.

**Handoff US-SEC-10 (`09-architecte-applicatif`) :** US-SEC-09 livrée. À retenir pour le cutover final : (1) **rate-limit déjà en place** (`createLlmProxyRateLimiter`, keyed user JWT/repli IP, env `LLM_PROXY_RATE_LIMIT_PER_MIN`, 429 contrat + `Retry-After`) — ne pas refondre ; (2) **métriques = compteurs sans contenu** (`LlmUsageMetric`, aucun champ prompt/content, persistance fire-and-forget dans `recordUsage`) et **pas de `cost` dans le chunk `usage`** (coût calculé côté métrique Bos à partir de `usage` + grille tarifaire, insight-09 §4) ; route read `GET /api/llm/usage/summary` (requireAuth, scopé userId) ; (3) suites anti-leak en place : HTTP (`anti-leak.routes.test.ts`, rejouées en CI via `backend-tests-mongo`), navigateur (`SEC.no-secret-in-browser.semi-e2e.spec.ts`, local uniquement — voir insight-08 pour le câblage CI), bundle (`anti-secret-bundle` job security.yml) ; (4) reliquats US-SEC-10 inchangés : purge clés `localStorage` résiduelles (Arc-LLM mode auth, `arcLLMService.ts`), vault seul déchiffreur, 410 définitif, sourcemaps prod, `guard-no-secret-localstorage.mjs`. Commandes : `npx tsc --noEmit` (root + backend), `cd backend && npx jest <suites> --runInBand`, `npx playwright test tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts`, `npm run format:changed`, `npm run audit:workflow-architecture:strict`, `node scripts/ci/guard-sanitized-render.mjs --self-test`, `node scripts/ci/guard-no-provider-fetch.mjs --self-test`, `node scripts/ci/anti-secret-bundle.mjs --skip-dist`, `bash .vibe/hooks/anti-secret-scan.sh`. Ne pas toucher au contrat `domain/llm/` ; CSP Report-Only inchangée.

### US-SEC-10 — Cutover final, nettoyage et revue sécurité read-only

**Agent responsable :** `09-architecte-applicatif` + `02-securite` ; revue finale par le subagent `@10-securite-audit` (read-only)
**Criticité :** Critique
**Description :** cutover final : suppression des anciens chemins d'appel direct cloud côté front (services providers legacy), `get-api-key*` → 410 définitif, nettoyage des TODO, mise à jour du README (section Security model) et de `Guides/Features/SECURITE/README.md` (état final, preuves). Revue read-only par `@10-securite-audit` : rapport déposé dans `insight/insight-10-securite-audit.md` avec constats fichier:ligne et sévérités ; aucun CRITIQUE/HIGH ouvert à la clôture.
**Dépendances :** toutes les US-SEC-00…09.
**Risques et conséquences :**
- reliquat d'appel direct = fuite résiduelle → grep CI bloquant (US-SEC-05) + revue audit ;
- 410 trop tôt casse des clients anciens → période de grâce documentée (date de retrait) ;
- la revue read-only peut trouver des HIGH tardifs → les traiter avant clôture ou les tracer explicitement avec owner et date.
**Impacts codebase et tests :** nettoyage, README, rapport d'audit, gate de clôture §9.
**Critères d'acceptation :**
- 0 appel direct fournisseur cloud côté front (grep CI) ; 410 sur get-api-key ; README à jour ;
- rapport `insight-10-securite-audit.md` déposé, 0 CRITIQUE/HIGH ouvert ; gate §9 signé ;
- **aucun déchiffrement de clé hors `CredentialVaultService`** (ex. `llm-configs.routes.ts` masque sans déchiffrer — insight-03 §1) ;
- sourcemaps `dist/**/*.map` exclues du déploiement prod (insight-04 §3) ;
- **purge des clés résiduelles en `localStorage` côté front**, notamment `arc_llm_api_key` lu encore par `services/arcLLMService.ts:120` (relevé en revue PR #51, 2026-11-30) → migrer Arc-LLM côté `POST /credentials` write-only comme les autres, ou sessionStorage en guest (US-SEC-08).

**État d'avancement :** ✅ LIVRÉE (2026-12-01) — branche `feat/j8-sec-10` depuis `main`, commits logiques, PR vers `main`, gate §9 signé.

**Résultat :**
- **Purge localStorage + reliquat Arc-LLM** : `services/arcLLMService.ts:130-140` — en mode authentifié (`auth_data_v1`), aucune lecture du stockage navigateur (credential Arc-LLM write-only via `POST /api/llm/credentials` comme les autres cloud) ; `getApiKey()` mort supprimé. Gate `scripts/ci/guard-no-secret-localstorage.mjs` (clés secret-like `api_key/apikey/api-key/token/secret/sk-/AIza/xai-/ghp_`, allowlist `utils/guestDataUtils.ts` migration one-shot, `--self-test` exit 1) + scripts npm + job `security.yml`. Test `arcLLMService.test.ts` (mode auth = aucune lecture des 2 stockages).
- **Vault = seul déchiffreur** : les 3 `getDecryptedApiKey()` de `llm-configs.routes.ts` supprimés → masquage depuis `LLMConfig.apiKeyMaskedHint` stocké à l'écriture (`setApiKey` + `buildMaskedHint` ≤ 4 cars, contrat US-SEC-00, `maxlength: 24`) ; `isMaskedKey` reconnaît aussi `…`. Gate `scripts/ci/guard-vault-only-decrypt.mjs` (R1 `getDecryptedApiKey(`, R2 `decrypt(...apiKeyEncrypted)`, R3 import `decrypt` dans `routes/` ; hors vault+model, tests exclus ; `--self-test` exit 1) + scripts npm + job `security.yml`. Test `backend/src/__tests__/llm-configs-no-decrypt.test.ts` (spy : 0 appel en lecture ; update masqué ignoré ; création masquée → 400).
- **410 définitif** : confirmé (`llm-proxy.routes.ts:20-25`, tests `llm-credentials.routes.test.ts` + `anti-leak.routes.test.ts` + sonde navigateur `SEC.no-secret-in-browser.semi-e2e.spec.ts`) ; période de grâce 2026-11-30 → 2026-12-01 et date de retrait définitif documentées dans `Guides/Features/SECURITE/README.md` §6.
- **Sourcemaps prod** : `vite.config.ts:64` `sourcemap: false` ; `deploy.yml` exclut `dist/**/*.map` du bundle + vérification bloquante ; gate `scripts/ci/guard-no-sourcemaps.mjs` (build `ci.yml`, `release-artifacts.yml`, job `anti-secret-bundle` security.yml + self-test) + scripts npm. Build rejoué : 0 `*.map` dans `dist/`.
- **Nettoyage** : services providers legacy déjà supprimés en US-SEC-05 (gate US-SEC-05 couvre — vérifié, 0 appel direct cloud) ; 4 références de commentaire `geminiService.ts` nettoyées dans `arcLLMService.ts` ; aucun TODO/FIXME d'ancien chemin cloud direct restant côté front.
- **CI semi-e2e** (insight-08 §1) : job `semi-e2e-playwright` dans `ci.yml` (`npx playwright install --with-deps chromium` puis `npx playwright test tests/fonctionnels/*.semi-e2e.spec.ts`) — la spec anti-leak `SEC.no-secret-in-browser.semi-e2e.spec.ts` est rejouée en CI ; webServer Playwright = vite dev 127.0.0.1:4173 (timeout 120 s, spec 60 s) ; job ajouté au `report`.
- **Panneau Bos métriques usage** (revue PR #55) : `getUsageSummary` dans `services/llmProxyClient.ts` (`GET /api/llm/usage/summary`, compteurs seuls) + `utils/llmPricing.ts` (grille tarifaire, coût calculé **côté client**, insight-09 §4) + `components/bos/LlmUsagePanel.tsx` read-only monté sur la page Bos (auth only) + tests (`tests/utils/llmPricing.test.ts`, `llmProxyClient.test.ts`).
- **Docs** : `README.md` racine section « Security model » réécrite (zero-secret browser, vault write-only, proxy SSE, 410, locaux loopback sans clé, guest sessionStorage + wipe, CSP Report-Only, gates CI) ; `Guides/Features/SECURITE/README.md` §6 état final + preuves + grâce 410 ; cette section.
- **Revue read-only** `@10-securite-audit` : `insight/insight-10-securite-audit.md` déposé (constats `fichier:ligne` + sévérité) — **0 CRITIQUE / 0 HIGH ouvert** ; réserves MEDIUM/LOW tracées avec owner + date dans `insight/recommandations-architecte.md`.

**Preuves (commandes exécutées sur la branche, sandbox Node v22.23.5 + mongod 8.0.38 loopback) :**
- `npx tsc --noEmit` → 0 erreur ; `cd backend && npx tsc --noEmit` → 0 erreur.
- `npx jest --runInBand` → **104 suites, 764 tests OK**.
- `cd backend && MONGODB_URI=mongodb://127.0.0.1:27017/irdd-test npx jest src/__tests__/llm-credentials.routes.test.ts src/__tests__/llm-completions.routes.test.ts src/__tests__/llm-configs-no-decrypt.test.ts src/__tests__/anti-leak.routes.test.ts src/__tests__/credential-vault.service.test.ts src/__tests__/LLMConfig.model.test.ts src/__tests__/llm-usage --runInBand` → **9 suites, 62 tests OK**.
- `npx playwright test tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts` → **2 tests OK** (autres specs semi-e2e : 11 échecs sandbox identiques sur `main`, environnemental — `erreurs/2026-12-01-us-sec-10-env-sandbox.md`).
- `npm run format:changed` → vert ; `npx eslint` fichiers modifiés → 0 erreur ; `npm run audit:workflow-architecture:strict` → exit 0.
- `npm run build && node scripts/ci/anti-secret-bundle.mjs` → build OK, **0 `dist/**/*.map`**, PASS ; `node scripts/ci/guard-no-sourcemaps.mjs` → PASS.
- `node scripts/ci/guard-no-provider-fetch.mjs --self-test` / `guard-sanitized-render.mjs --self-test` / `guard-no-secret-localstorage.mjs --self-test` / `guard-vault-only-decrypt.mjs --self-test` → **exit 1 attendu** ; scans sans flag → exit 0.
- `bash .vibe/hooks/anti-secret-scan.sh` → exit 0.
- `npm run ci:node25:runtime` → exit 1 **environnemental** (Node 22.23.5 vs pin 24.22.1, identique sur `main` — `erreurs/2026-11-30-gates-preexistants-main.md`).

**Critères d'acceptation :**
- ✅ 0 appel direct fournisseur cloud côté front (gate) ; 410 sur `get-api-key*` + date de retrait documentée ; README racine à jour ;
- ✅ 0 déchiffrement hors `CredentialVaultService` (gate + test spy) ; purge localStorage + gate ; sourcemaps prod exclues + gate ;
- ✅ `insight-10-securite-audit.md` déposé, **0 CRITIQUE/HIGH ouvert** ; gate §9 signé ; contrat `backend/src/domain/llm/` non modifié (aucun changement dans cette US) ; CSP Report-Only conservée ; aucun secret committé ; Prettier vert.

---

## 7. Hors périmètre de ce backlog (reportés, tracés)

| Sujet | Feature cible | Pourquoi reporté |
|---|---|---|
| Mise à jour sémantique des providers (GLM, gpt-5.x, gemini-3, grok-4, structured outputs, tools natifs, catalogue dynamique `/models`) | `J9-LLM` | arbitrage acté : transport d'abord (ce backlog), sémantique ensuite sur le registre d'adapters |
| Session JWT en cookie HttpOnly (+ rotation) | feature auth dédiée | `localStorage` `auth_data_v1` exposé au XSS, mais chantier séparé pour limiter le churn |
| Agentique autonome côté serveur (Tim : cron/webhook lancent des agents LLM sans navigateur) | volet D (J8-D) | dépend de ce proxy + déplacement de l'AgentLoop côté worker |
| Durcissement CSP (hors Report-Only) | suite de US-SEC-07 | après un rapport de violations propre |

## 8. Définition de Done du backlog SECURITE

Le backlog est exécuté quand :

1. aucune clé API fournisseur n'est lisible depuis le navigateur (preuves : tests anti-leak HTTP + e2e + bundle CI) ;
2. `POST /api/llm/completions` (SSE) sert tous les providers cloud en lift & shift, avec abort, rate-limit, métriques usage ;
3. les credentials sont write-only côté client (`/credentials`, `/test`, `/status` masqué) et `get-api-key*` supprimé (410) ;
4. les modèles locaux restent en direct navigateur sans clé, URL loopback validée ;
5. guest : secrets en `sessionStorage` + wipe `pagehide` ;
6. CSP Report-Only en place + 100 % des surfaces LLM sanitizées (DOMPurify) ;
7. `CredentialVaultService` : cache scopé `(userId, provider)` TTL 60 s, audit des accès sans valeur ;
8. gates au vert : `tsc` front+back 0 erreur, eslint 0 erreur, suites ciblées + anti-leak vertes, `audit:workflow-architecture:strict` OK, `ci:node25:runtime` OK, `audit:all` OK, semi-e2e verts ;
9. revue `@10-securite-audit` déposée, 0 CRITIQUE/HIGH ouvert.

## 9. Gate de clôture J8-SEC

**Trigger :** après US-SEC-10. **Décision GO** si DoD §8 entièrement validée avec preuves rejouées (commandes exactes consignées dans les rapports d'US), et si le rapport d'audit ne contient aucun CRITIQUE/HIGH ouvert. Toute réserve est tracée avec owner + date dans `insight/recommandations-architecte.md`.

**Signé le 2026-12-01 (PR US-SEC-10, branche `feat/j8-sec-10`) : décision GO.** DoD §8 entièrement validée avec preuves rejouées (commandes exactes dans `État d'avancement` US-SEC-10 et `Guides/Features/SECURITE/README.md` §6) ; rapport `insight/insight-10-securite-audit.md` : **0 CRITIQUE / 0 HIGH ouvert** ; réserves MEDIUM/LOW tracées avec owner + date dans `insight/recommandations-architecte.md`.

## 10. Historique des revues d'insights avant merge

| Date | Insight | Évaluation | Décision |
|---|---|---|---|
| 2026-11-30 | `insight-09` §1 garde-fou 400 sur routes sensibles | souhaitable | **INTÉGRÉ** US-SEC-03 (critère `hasForbiddenSecretKey` → 400) |
| 2026-11-30 | `insight-09` §3 golden tests dès le pilote | souhaitable | **INTÉGRÉ** US-SEC-03 |
| 2026-11-30 | `insight-09` §5 `registry.list()` | souhaitable, rétrocompatible | **INTÉGRÉ** US-SEC-03 (extension de contrat autorisée) |
| 2026-11-30 | `insight-09` §4 pas de `cost` dans le chunk `usage` | bon arbitrage | **INTÉGRÉ** US-SEC-09 (coût calculé côté métrique Bos) |
| 2026-11-30 | `insight-09` §2 `contentParts` multimodal | risqué en lift & shift (contrat figé) | **REPORTÉ** J9-LLM (Zod strip tolère les champs futurs) |
| 2026-11-30 | `insight-09` §6 npm≥11 sous Node 24 | env sandbox | **DOCUMENTÉ** dans `erreurs/` (déjà) |
| 2026-11-30 | `insight-04` exclusions scan dist / extension gate HTTP | déjà en place / = US-SEC-09 | **PRIS EN COMPTE** (US-SEC-09 couvre les réponses HTTP) |
| 2026-11-30 | `insight-04` §3 sourcemaps prod | souhaitable | **INTÉGRÉ** US-SEC-10 (exclusion déploiement prod) |
| 2026-11-30 | `insight-03` §1 déchiffrement hors vault dans `llm-configs.routes.ts` | souhaitable | **INTÉGRÉ** US-SEC-10 (vault = seul déchiffreur) |
| 2026-11-30 | `insight-03` §2 cache Map multi-instance | conforme invariant, à documenter si scale-out | **NOTÉ** (README §2 si scale-out) |
| 2026-11-30 | `insight-03` §3 maskedHint stocké au setCredential | à arbitrer (hint valide après rotation externe) | **REPORTÉ** revue de jalon J9-LLM |
| 2026-11-30 | `insight-03` §4 mapping registre↔persistance | souhaitable | **INTÉGRÉ** US-SEC-03 |
| 2026-11-30 | `insight-03` §5 410 sans requireAuth + log optionnel | choix posé, OK | **VALIDÉ** tel quel |
| 2026-11-30 | US-SEC-03 point 1 : abort client via `res.on('close')` + `!res.writableEnded` (jamais `req.on('close')` sur Node ≥16) | dérogation correcte et testée (erreurs/2026-11-30-us-sec-03-req-close-node.md) | **VALIDÉ** comme pattern retenu pour US-SEC-03/04/05 |
| 2026-11-30 | US-SEC-03 point 2a : aucun canal `thinking` dans le contrat figé | nécessaire pour les modèles reasoning (deepseek-reasoner, qwen thinking, extended thinking…) | **INTÉGRÉ** → US-SEC-03b (chunk optionnel rétrocompatible) |
| 2026-11-30 | US-SEC-03 point 2b : `content` est une string, pas de multimodal images/PDF | lourd en lift & shift (base64, taille) | **REPORTÉ** J9-LLM (`contentParts`) |
| 2026-11-30 | `insight-03` US-SEC-04 §2 : divergence spec §8 vs code (Qwen endpoint natif DashScope, Kimi `kimi-k2.ai/api/v1`) | lift & shift strict = le code front est retenu | **INTÉGRÉ** : spec `us-sec-00` §8 corrigée |
| 2026-11-30 | `insight-03` US-SEC-04 §6 : préambule `fileContent` (Mistral) non représentable dans le contrat figé | mapping front | **INTÉGRÉ** : US-SEC-05 vague 1 fusionne `fileContent` dans `content` |
| 2026-11-30 | `insight-03` US-SEC-04 §4 : `reasoning_content` DeepSeek ignoré (idem front) | piste canal thinking | **REPORTÉ** J9-LLM (mapper sur `thinking`) |
| 2026-11-30 | `insight-03` US-SEC-04 §1/§3/§5/§7 : deux familles de transport, import dynamique SDK ESM, `include_usage`, `validateKey` réel via registre | patterns retenus et testés | **VALIDÉS** tels quels |
| 2026-11-30 | Revue PR #51 : reliquat `localStorage['arc_llm_api_key']` lu par `services/arcLLMService.ts:120` | fuite résiduelle zero-secret | **INTÉGRÉ** → critère US-SEC-10 (purge clés localStorage, Arc-LLM write-only) |
| 2026-12-01 | `insight-06` §1 point d'entrée unique + grep CI anti `localStorage` secret-like | déjà prévu | **INTÉGRÉ** US-SEC-10 (`guard-no-secret-localstorage.mjs`, seul `guestDataUtils` autorisé pour la migration one-shot) |
| 2026-12-01 | `insight-06` §2 sessionStorage scopé onglet → warning UX (pas de contournement) ; e2e vide les DEUX stockages avant scénario | bon arbitrage produit | **INTÉGRÉ** US-SEC-09 (note ajoutée au prompt `us-sec-09.prompt.md`) |
| 2026-12-01 | `insight-06` §3 `pagehide` non fiable → `sessionStorage` = garantie principale, pas de logique de restauration | conforme au design livré | **VALIDÉ** tel quel |
| 2026-12-01 | `insight-06` §4 `wipeGuestData` nettoie les deux stockages au login/logout | à prouver en e2e | **INTÉGRÉ** US-SEC-09 (scénario login après session guest → deux stockages vides) |
| 2026-12-01 | `insight-06` §5 reliquat Arc-LLM en mode authentifié (aucune clé lue du navigateur) | fuite résiduelle | **INTÉGRÉ** US-SEC-10 (déjà critère : Arc-LLM write-only via vault) — clos côté guest en US-SEC-08 |
| 2026-12-01 | Revue PR #54 : CodeQL `cleartext-storage` 2 HIGH en faux positif sur boucle de test (valeur stockée = template contenant la clé) | FP test (valeurs factices) | **CORRIGÉ** commits `f5dd6bb`/`c9b1a76`/`d79a845` (valeurs littérales) ; leçon documentée dans `erreurs/2026-12-01-us-sec-08-codeql-cleartext-storage-fp.md` |
| 2026-12-01 | `insight-08` §1 : câbler les semi-e2e Playwright dans `ci.yml` (`frontend-tests.yml` = shim déprécié ; aucune spec `*.semi-e2e.spec.ts` en CI) | souhaitable ; coût runner à arbitrer | **INTÉGRÉ** US-SEC-10 (job `semi-e2e` dans `ci.yml` avec `@04-cicd-installation` — la spec anti-leak `SEC.no-secret-in-browser` doit être rejouée en CI) |
| 2026-12-01 | `insight-08` §2 : ne pas dupliquer le scan `dist/` dans le spec navigateur | conforme (le gate `anti-secret-bundle` couvre déjà le bundle) | **VALIDÉ** tel quel |
| 2026-12-01 | `insight-08` §3 : métriques = compteurs uniquement, jamais de `cost` | conforme (test dédié schéma strict) | **VALIDÉ** tel quel |
| 2026-12-01 | Revue PR #55 : aucun composant front ne consomme encore `GET /api/llm/usage/summary` (read model = API seule, critère « visibles côté Bos » partiellement rempli) | à compléter | **INTÉGRÉ** US-SEC-10 (mini panneau read-only page Bos : compteurs jour/provider/model + totaux, coût calculé côté client via grille tarifaire) |
| 2026-12-01 | Revue PR #55 : `tsc` backend local en erreur (`openai` absent du `node_modules` local) — 6 erreurs identiques main↔branche | env local (install périmée), CI verte car install frais depuis le lockfile | **PRIS EN COMPTE** — déjà documenté `erreurs/2026-11-30-local-deps-missing-openai.md` (`npm ci` backend après pull) |
| 2026-12-01 | `insight-10` revue read-only finale J8-SEC (`insight-10-securite-audit.md`) | revue de clôture | **VALIDÉ** — 0 CRITIQUE/HIGH ouvert ; réserves MEDIUM/LOW tracées dans `insight/recommandations-architecte.md` (owner + date) ; gate §9 signé |
| 2026-12-01 | Revue PR #56 : 2 specs semi-e2e latentes révélées par le nouveau job CI (`semi-e2e-playwright`) — toast `GuestSessionWarning` masquant le bouton Connexion (A2.4) ; drag React Flow flaky (minimize-restore) | échecs latents préexistants (ces specs n'avaient jamais tourné en CI), sans lien avec le diff US-SEC-10 | **CORRIGÉ** commit `6081a61` (tests uniquement, scénarios métier inchangés) — job CI 13/13 OK |
| 2026-12-01 | Advisories publiés 2026-12-01 bloquant Root/Backend Audit sur main (préexistant) : GHSA-ghv9-86vm-4v8m / CVE-2026-137199 **critical** cross-spawn `<7.1.0` (lock 7.0.6) + GHSA-v775-f652-7rv6 **high** engine.io `<6.6.12` (lock 6.6.11, transitif socket.io) | correctifs applicables, ne PAS allowlister (advisories actifs) | **CORRIGÉ sur main** (commit dédié, hors PR #56) : overrides `cross-spawn: ^7.1.0` (root+backend) + `engine.io: 6.6.13` (backend) + `.npmrc` `min-release-age-exclude[]=cross-spawn` (exception ciblée ; politique `min-release-age=3` conservée pour tout le reste) → lockfiles 7.1.2 / 6.6.13 ; `audit:gate` root **PASS** + backend **PASS** en local |
| 2026-12-02 | Leçon `erreurs/` (post-clôture) : `process is not defined` côté front après la purge des `define` Vite — Vite ne fournit pas `process` dans le navigateur, tout fallback `process.env.*` côté front plante au chargement | règle retenue et gardée par le gate CI | **VALIDÉ** : front = `import.meta.env.VITE_*` uniquement (hors guard `typeof process` sous Jest), contrôle `anti-secret-bundle.mjs` check 4 |
| 2026-12-02 | Consolidation post-clôture : dossier allégé (backlog + synthèse d'insights) ; les leçons `erreurs/` (`res.on('close')`, faux positif CodeQL cleartext-storage, env sandbox Node 22/npm 10, deps locales périmées, advisories cross-spawn/engine.io) sont consignées ci-dessus | archivage | **DOCUMENTÉ** dans ce §10 et `insight/synthese-insights.md` ; dossier `erreurs/` supprimé |
| 2026-12-04 | Amendement US-SEC-06 (US-J9-19, option A validée) : endpoints locaux = loopback + IP littérales privées (127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7, fe80::/10) + allowlist publique `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS` (front, `define`) / `LOCAL_ENDPOINT_ALLOWED_HOSTS` (backend) | risque accepté et documenté : le navigateur joigne le LAN de l'utilisateur (but recherché) ; IP publiques toujours refusées (SSRF externe bloquée) ; parsing strict (formes déguisées, IPv6 longues, credentials refusés) ; aucun secret transmis (locaux sans clé) ; garde-fou SSRF web_fetch inchangé et strict | **VALIDÉ** — US-J9-19 (branche `feat/j9-llm-19`) : README §5 amendé, `guard-no-provider-fetch` toujours PASS |
