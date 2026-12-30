# SECURITE — Zero-Secret Browser (BFF / proxy LLM unifié) — README de synthèse

**État :** backlog **CLÔTURÉ** (2026-12-01) — jalon unique `J8-SEC`, US `US-SEC-00` → `US-SEC-10` toutes livrées ; gate de clôture §9 signé (PR US-SEC-10), 0 CRITIQUE/HIGH ouvert (voir `insight/synthese-insights.md`).
**Détail des US :** `backlog/sec-zero-secret-browser-backlog.md` (source de vérité) · **Synthèse des insights :** `insight/synthese-insights.md` · **Réserves ouvertes (tracker vivant) :** `insight/recommandations-architecte.md`

> Post-clôture (2026-12-02) : dossier allégé — backlog + synthèse d'insights uniquement (les prompts Vibe consommés, les erreurs journalisées et les insights individuels ont été consolidés dans le §10 du backlog et la synthèse).
> Ne citer que des descriptions de commits, jamais des SHAs si l'historique est réécrit.

## 1. Objectif et arbitrage acté

Supprimer la **carence grave** : les clés API fournisseurs sont aujourd'hui déchiffrées et envoyées au navigateur (`POST /api/llm/get-api-key` → `llm-proxy.routes.ts:87-93`), et une clé peut même être gravée en clair dans le bundle via `vite.config.ts` `define` (`process.env.API_KEY`/`GEMINI_API_KEY`). Un XSS via contenu LLM rendu en Markdown/HTML peut alors exfiltrer les clés.

**Arbitrage retenu (revue `09-architecte-applicatif` de la proposition du conseiller expert, validée par le responsable) :**
- **J8-SEC (ce dossier)** : proxy LLM unifié côté backend (**BFF**) en **lift & shift** — comportement des providers inchangé — exécuté **par pilotes du plus complexe au plus simple** (pilote 1 = Anthropic, le plus complexe avec ses tools natifs).
- **J9-LLM (feature suivante)** : mise à jour sémantique des providers (GLM, gpt-5.x/gemini-3/grok-4, structured outputs, tools natifs, catalogue dynamique `/models`) — rendue incrémentale grâce au registre d'adapters posé ici.

## 2. Architecture cible (résumé)

```text
Navigateur (AUCUN secret) : JWT session + { provider, model, messages, tools, outputConfig }
        │  SSE ◄── POST /api/llm/completions
        ▼
Backend : LLMOrchestrationProxy → LLMProviderRegistry → ILLMProviderAdapter (1/provider, lift & shift)
        │                              ▲ apiKey injectée par requête
        ▼                              │
CredentialVaultService → déchiffre LLMConfig (Mongo, AES-256-GCM), cache scopé (userId, provider) TTL 60 s,
audit des accès (jamais la valeur de la clé)
AbortController sur res.on('close') · rate-limit par user · métriques usage (tokens) → read model Bos

Credentials write-only : POST /api/llm/credentials · POST /api/llm/credentials/test · GET /api/llm/credentials/status (maskedHint)
get-api-key* supprimés (410 CREDENTIALS_ENDPOINT_REMOVED)
Exception locaux (LMStudio/Ollama) : direct navigateur, SANS clé, URL loopback validée
Canaux : SSE pour le flux LLM · WebSocket existant (JWT strict, US-J7-12) pour les événements runtime — pas de 3e canal
```

Patterns SOLID imposés : SRP `CredentialVaultService` · OCP/LSP `ILLMProviderAdapter` (`streamChat`, `validateKey`) · DIP `LLMProviderRegistry` + proxy · ISP flux SSE unifié. `OpenAICompatibleAdapter(baseURL)` pour Grok/DeepSeek/Qwen/Kimi/Perplexity (+ GLM en J9-LLM).

## 3. Fonctionnement du dossier (méthodologie)

- **Backlog** (`backlog/sec-zero-secret-browser-backlog.md`) : une US = `### US-SEC-XX` avec agent responsable, criticité, dépendances, **risques et conséquences**, impacts codebase/tests, critères d'acceptation, puis `État d'avancement` renseigné à la clôture.
- **Rapport + handoff obligatoires** : à la fin de chaque US, l'agent rédige son rapport dans la section `État d'avancement` de l'US **et** un bloc `Handoff US-SEC-XX (agent suivant)` si l'agent change (périmètre, pièges, commandes exactes). Un commit par US, ordre strict.
- **Insight** : à la clôture d'une US, l'agent pouvait déposer `insight/insight-<agent>.md` avec ses pistes ; depuis la clôture (2026-12-02), les insights sont consolidés dans `insight/synthese-insights.md` et leurs décisions au §10 du backlog.
- **Erreurs** : toute erreur rencontrée pendant le chantier était déposée dans `erreurs/` ; depuis la clôture (2026-12-02), les leçons sont consignées au §10 du backlog et dans la synthèse (dossier supprimé).
- **Garde-fous actifs** : `.vibe/config.toml` (`sensitive_patterns` `.env`/`secrets`), hook `.vibe/hooks/anti-secret-scan.sh` (bloque si un pattern de clé apparaît dans les fichiers modifiés), gate CI anti-secret bundle (US-SEC-01), `npm run audit:all`, `audit:workflow-architecture:strict`.
- **Validation avant chaque US suivante** : `tsc --noEmit` front+back 0 erreur, eslint 0 erreur, suites ciblées vertes, tests anti-leak (US-SEC-09), `npm run ci:node25:runtime`.
- **Revue des insights avant chaque merge sur `main`** (décision responsable 2026-11-30) : le responsable lit tous les `insight/insight-*.md` déposés depuis le dernier merge, les évalue (intégrer / reporter / rejeter avec raison), consigne la décision dans `backlog/sec-zero-secret-browser-backlog.md` §10, et modifie le backlog **avant** le merge si un insight est retenu.
- **Checklist de revue avant merge** : checks CI verts (Hygiene Gate, audits, anti-secret bundle, tests) ; contrat figé `backend/src/domain/llm/` non modifié ; tests anti-leak verts ; `tsc` 0 erreur, eslint 0, `format:changed` vert ; rapport + handoff renseignés dans le backlog ; insights évalués ; aucun secret committé.

## 4. Hors périmètre (reportés)

Voir backlog §7 : J9-LLM (sémantique providers), cookie HttpOnly pour la session JWT, agentique serveur autonome (volet D/Tim), durcissement CSP hors Report-Only.

**Comportement transitoire (US-SEC-01, en attendant le proxy US-SEC-03/05) :** depuis la purge des `define` de `vite.config.ts`, plus aucune clé n'est gravée dans `dist/`. Tant que le proxy LLM n'est pas livré, **chaque provider cloud — Gemini compris — se configure par saisie manuelle de la clé** dans le SettingsModal (comme les autres providers) ; aucune clé n'est lue via `process.env` côté front. Gate CI associé : `scripts/ci/anti-secret-bundle.mjs` (job `anti-secret-bundle` dans `.github/workflows/security.yml`).

## 5. Exception modèles locaux (US-SEC-06) — direct navigateur, sans clé, URL locale validée

**Règle :** LMStudio/Ollama sont appelés **directement depuis le navigateur, sans aucune clé** (le backend prod ne voit pas le localhost du client). L'URL est validée **strictement côté client** dans `utils/localEndpointValidation.ts` (pattern SSRF repris de `backend/src/services/urlValidator.ts`) :

- schéma `http(s)` uniquement (`file:`, `ws:`, `ftp:`… refusés) ;
- hôte = `localhost` OU **IP littérale privée/loopback** (`127/8`, `10/8`, `172.16/12`, `192.168/16`, `169.254/16`, `::1`, `fc00::/7`, `fe80::/10`) OU hostname de l'allowlist publique `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS` — **exactement** : pas de sous-domaine (`http://localhost.evil.com` KO), pas d'IP déguisée (`2130706433`, `0x7f000001`, `0177.0.0.1` KO), pas de forme IPv6 longue (`[0:0:0:0:0:0:0:1]` KO), aucune résolution DNS externe côté client (allowlist de chaînes, pas de résolution → pas de DNS rebinding) ;
- **port explicite** requis (1–65535) ;
- **aucun credential** dans l'URL (`user:pass@host` KO) — un appel local ne transporte jamais de clé.

**Amendement 2026-12-04 (US-J9-19, option A validée) :** assouplissement contrôlé de la règle initiale « loopback uniquement » (livrée 2026-12-01) après régression QA §3b (`http://192.168.56.1:1234` — Ollama/LMStudio sur une autre machine du LAN — refusé). Le navigateur peut désormais joindre le **LAN de l'utilisateur** (but recherché : NAS/serveur Ollama) via des IP **littérales** privées/loopback ; les IP **publiques** restent refusées (SSRF externe bloquée, `8.8.8.8` KO). Allowlist optionnelle de hostnames nommés via la variable **publique** `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS` (ex. `ollama.lan,lmstudio.lan`, servie par `define` dans `vite.config.ts`, documentée dans `.env.example` — jamais un secret) ; backend : même politique via `LOCAL_ENDPOINT_ALLOWED_HOSTS` (`backend/src/services/urlValidator.ts` + `backend/src/utils/localEndpointPolicy.ts`). Aucun secret n'est transmis : les appels locaux restent sans clé. Le garde-fou SSRF du web_fetch (`validateUrl`/`validateFinalRedirects`) reste strict : toutes les IP littérales y sont bloquées.

**Marquage :** les profils locaux portent `isLocalEndpoint === true` (recalculé à chaque lecture dans `localLLMProfileService.getAllProfiles` ; refusé à l'écriture si l'endpoint n'est pas loopback). **Seuls ces profils peuvent passer en direct** : `runtimeConfigResolver` n'utilise l'endpoint du profil que si `canUseDirectLocalEndpoint(profile)` ; `AdapterFactory.createAdapter` et `LocalLLMAdapter` re-valident l'URL (throw si invalide) ; `LocalLLMAdapter` ne transmet **jamais** d'`apiKey` à l'appel local. Un provider **cloud** sans clé ne passe **jamais** en direct (fuite de prompts) — `createAdapter` ne renvoie un adapter direct que pour les providers locaux, et le gate `scripts/ci/guard-no-provider-fetch.mjs` bloque toute dérive (domaines fournisseurs hors `llmProxyClient` + règle US-SEC-06 : tout `fetch` direct loopback doit passer par `utils/localEndpointValidation` dans un fichier de la règle locaux).

**CORS Ollama (`OLLAMA_ORIGINS`) :** Ollama restreint les origines autorisées ; pour appeler `http://localhost:11434` depuis le front (dev : `http://127.0.0.1:4000`), définir :

```bash
# macOS / Linux (lancement manuel)
OLLAMA_ORIGINS="http://127.0.0.1:4000,http://localhost:4000" ollama serve

# Linux systemd
sudo systemctl edit ollama
#   [Service]
#   Environment="OLLAMA_ORIGINS=http://127.0.0.1:4000,http://localhost:4000"
sudo systemctl restart ollama
```

**LMStudio :** activer CORS dans les réglages du serveur local (Settings → Server → *Enable CORS*), en restreignant l'origine au front si l'option existe. En prod, ne lister que l'origine réelle du front (pas `*`).

**En dev co-localisé**, le proxy backend `/api/lmstudio/*` reste utilisable pour les locaux via `LocalLLMProfile` ; en prod (backend distant), le direct navigateur loopback est le seul chemin — d'où la validation client impérative.


## 6. État final J8-SEC — clôture US-SEC-10 (2026-12-01)

**Résultat :** zero-secret browser en place. Le navigateur ne reçoit, ne stocke et ne manipule **aucune** clé fournisseur.

- **Vault = seul déchiffreur** (US-SEC-10, insight-03 §1) : `getDecryptedApiKey()` n'est plus appelé que par `backend/src/services/llm/credentialVault.service.ts` (méthode définie dans `models/LLMConfig.model.ts`). `llm-configs.routes.ts` masque depuis l'indice stocké à l'écriture (`LLMConfig.apiKeyMaskedHint`, `buildMaskedHint` ≤ 4 derniers cars, contrat US-SEC-00). Gate CI `scripts/ci/guard-vault-only-decrypt.mjs` (+ `--self-test`, job `security.yml`) ; test `llm-configs-no-decrypt.test.ts` (spy : 0 appel en lecture).
- **Purge localStorage** (US-SEC-10) : plus aucun accès `localStorage` avec clé secret-like côté front hors allowlist `utils/guestDataUtils.ts` (migration one-shot US-SEC-08). Reliquat `arc_llm_api_key` purgé : en mode authentifié, `services/arcLLMService.ts` ne lit **aucun** stockage navigateur (credential Arc-LLM write-only via `POST /api/llm/credentials`, comme les autres cloud). Gate CI `scripts/ci/guard-no-secret-localstorage.mjs` (+ `--self-test`, job `security.yml`).
- **410 définitif** (US-SEC-02, confirmé US-SEC-10) : `POST /api/llm/get-api-key` et `/get-all-api-keys` → `410` payload contrat `CREDENTIALS_ENDPOINT_REMOVED` (`backend/src/routes/llm-proxy.routes.ts:24-31`, `domain/llm/llmProxyErrors.ts`). **Période de grâce : 2026-11-30 (PR #47, US-SEC-02) → 2026-12-01 (clôture J8-SEC, US-SEC-10) ; retrait définitif au 2026-12-01** — les endpoints ne reviendront pas. Tests : `llm-credentials.routes.test.ts` + `anti-leak.routes.test.ts` (410 + payload scanné anti-leak) + sonde navigateur dans `SEC.no-secret-in-browser.semi-e2e.spec.ts`.
- **Sourcemaps prod** (US-SEC-10, insight-04 §3) : `vite.config.ts` `build.sourcemap: false` explicite ; `deploy.yml` exclut `dist/**/*.map` du bundle prod + vérification bloquante ; gates CI `guard-no-sourcemaps.mjs` (build `ci.yml`, `release-artifacts.yml`, job `anti-secret-bundle` security.yml + self-test).
- **CI semi-e2e** (US-SEC-10, insight-08 §1) : job `semi-e2e-playwright` dans `ci.yml` (`npx playwright install --with-deps chromium` puis `npx playwright test tests/fonctionnels/*.semi-e2e.spec.ts`) — la spec anti-leak navigateur `SEC.no-secret-in-browser.semi-e2e.spec.ts` est rejouée automatiquement en CI.
- **Métriques usage visibles côté Bos** (US-SEC-10, revue PR #55) : panneau read-only `components/bos/LlmUsagePanel.tsx` sur la page Bos, consomme `GET /api/llm/usage/summary` (compteurs jour/provider/model + totaux) ; **coût calculé côté client** via `utils/llmPricing.ts` (insight-09 §4 : jamais de `cost` stocké ni dans le chunk `usage`).

**Preuves rejouées sur la branche `feat/j8-sec-10` (2026-12-01, sandbox Node v22.23.5 + mongod 8.0.38 loopback) :**
- `npx tsc --noEmit` (root) → 0 erreur ; `cd backend && npx tsc --noEmit` → 0 erreur.
- `npx jest --runInBand` → **104 suites, 764 tests OK**.
- `cd backend && MONGODB_URI=mongodb://127.0.0.1:27017/irdd-test npx jest src/__tests__/llm-credentials.routes.test.ts src/__tests__/llm-completions.routes.test.ts src/__tests__/llm-configs-no-decrypt.test.ts src/__tests__/anti-leak.routes.test.ts src/__tests__/credential-vault.service.test.ts src/__tests__/LLMConfig.model.test.ts src/__tests__/llm-usage --runInBand` → **9 suites, 62 tests OK**.
- `npx playwright test tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts` → **2 tests OK** (les autres specs semi-e2e échouent dans le sandbox chromium à l'identique sur `main` — environnemental, leçon consignée au §10 du backlog).
- `npm run format:changed` → vert ; `npx eslint` sur les fichiers modifiés → 0 erreur ; `npm run audit:workflow-architecture:strict` → OK (exit 0).
- `npm run build` → OK, **0 fichier `dist/**/*.map`** ; `node scripts/ci/anti-secret-bundle.mjs` → PASS ; `node scripts/ci/guard-no-sourcemaps.mjs` → PASS.
- `node scripts/ci/guard-no-provider-fetch.mjs --self-test` / `guard-sanitized-render.mjs --self-test` / `guard-no-secret-localstorage.mjs --self-test` / `guard-vault-only-decrypt.mjs --self-test` → **exit 1 attendu** ; scans sans flag → exit 0.
- `bash .vibe/hooks/anti-secret-scan.sh` → exit 0 (aucun secret committé).
- `npm run ci:node25:runtime` → exit 1 **environnemental** (sandbox Node v22.23.5, le gate exige Node 24.22.1 pinné — leçon consignée au §10 du backlog, identique sur `main`).

**Revue read-only finale :** consolidée dans `insight/synthese-insights.md` — **0 CRITIQUE / 0 HIGH ouvert** ; réserves tracées avec owner + date dans `insight/recommandations-architecte.md`. Gate §9 du backlog signé.

**Post-clôture (2026-12-02) : dossier allégé — backlog + synthèse d'insights uniquement** (`backlog/sec-zero-secret-browser-backlog.md`, `insight/synthese-insights.md`, `insight/recommandations-architecte.md`).
