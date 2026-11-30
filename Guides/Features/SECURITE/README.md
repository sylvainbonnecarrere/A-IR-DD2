# SECURITE — Zero-Secret Browser (BFF / proxy LLM unifié) — README de synthèse

**État :** backlog **OUVERT** (2026-11-27), jalon unique `J8-SEC`, US `US-SEC-00` → `US-SEC-10`.
**Détail des US :** `backlog/sec-zero-secret-browser-backlog.md` · **Pistes & rapports d'agents :** `insight/` · **Incidents/erreurs et résolutions :** `erreurs/`

> Méthodologie identique à `Guides/Features/REFONTE/` : `README.md` (ce fichier), `backlog/`, `erreurs/`, `insight/`.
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
AbortController sur req.on('close') · rate-limit par user · métriques usage (tokens) → read model Bos

Credentials write-only : POST /api/llm/credentials · POST /api/llm/credentials/test · GET /api/llm/credentials/status (maskedHint)
get-api-key* supprimés (410 CREDENTIALS_ENDPOINT_REMOVED)
Exception locaux (LMStudio/Ollama) : direct navigateur, SANS clé, URL loopback validée
Canaux : SSE pour le flux LLM · WebSocket existant (JWT strict, US-J7-12) pour les événements runtime — pas de 3e canal
```

Patterns SOLID imposés : SRP `CredentialVaultService` · OCP/LSP `ILLMProviderAdapter` (`streamChat`, `validateKey`) · DIP `LLMProviderRegistry` + proxy · ISP flux SSE unifié. `OpenAICompatibleAdapter(baseURL)` pour Grok/DeepSeek/Qwen/Kimi/Perplexity (+ GLM en J9-LLM).

## 3. Fonctionnement du dossier (méthodologie)

- **Backlog** (`backlog/sec-zero-secret-browser-backlog.md`) : une US = `### US-SEC-XX` avec agent responsable, criticité, dépendances, **risques et conséquences**, impacts codebase/tests, critères d'acceptation, puis `État d'avancement` renseigné à la clôture.
- **Rapport + handoff obligatoires** : à la fin de chaque US, l'agent rédige son rapport dans la section `État d'avancement` de l'US **et** un bloc `Handoff US-SEC-XX (agent suivant)` si l'agent change (périmètre, pièges, commandes exactes). Un commit par US, ordre strict.
- **Insight** : à la clôture d'une US, l'agent peut déposer `insight/insight-<agent>.md` (fichier à son nom) avec ses pistes d'amélioration.
- **Erreurs** : toute erreur rencontrée (CI, tests, merge, comportement inattendu) est déposée dans `erreurs/` par n'importe quel agent, le responsable ou l'architecte, avec contexte + résolution si connue.
- **Garde-fous actifs** : `.vibe/config.toml` (`sensitive_patterns` `.env`/`secrets`), hook `.vibe/hooks/anti-secret-scan.sh` (bloque si un pattern de clé apparaît dans les fichiers modifiés), gate CI anti-secret bundle (US-SEC-01), `npm run audit:all`, `audit:workflow-architecture:strict`.
- **Validation avant chaque US suivante** : `tsc --noEmit` front+back 0 erreur, eslint 0 erreur, suites ciblées vertes, tests anti-leak (US-SEC-09), `npm run ci:node25:runtime`.
- **Revue des insights avant chaque merge sur `main`** (décision responsable 2026-11-30) : le responsable lit tous les `insight/insight-*.md` déposés depuis le dernier merge, les évalue (intégrer / reporter / rejeter avec raison), consigne la décision dans `backlog/sec-zero-secret-browser-backlog.md` §10, et modifie le backlog **avant** le merge si un insight est retenu.
- **Checklist de revue avant merge** : checks CI verts (Hygiene Gate, audits, anti-secret bundle, tests) ; contrat figé `backend/src/domain/llm/` non modifié ; tests anti-leak verts ; `tsc` 0 erreur, eslint 0, `format:changed` vert ; rapport + handoff renseignés dans le backlog ; insights évalués ; aucun secret committé.

## 4. Hors périmètre (reportés)

Voir backlog §7 : J9-LLM (sémantique providers), cookie HttpOnly pour la session JWT, agentique serveur autonome (volet D/Tim), durcissement CSP hors Report-Only.

**Comportement transitoire (US-SEC-01, en attendant le proxy US-SEC-03/05) :** depuis la purge des `define` de `vite.config.ts`, plus aucune clé n'est gravée dans `dist/`. Tant que le proxy LLM n'est pas livré, **chaque provider cloud — Gemini compris — se configure par saisie manuelle de la clé** dans le SettingsModal (comme les autres providers) ; aucune clé n'est lue via `process.env` côté front. Gate CI associé : `scripts/ci/anti-secret-bundle.mjs` (job `anti-secret-bundle` dans `.github/workflows/security.yml`).

## 5. Exception modèles locaux (US-SEC-06) — direct navigateur, sans clé, URL loopback validée

**Règle :** LMStudio/Ollama sont appelés **directement depuis le navigateur, sans aucune clé** (le backend prod ne voit pas le localhost du client). L'URL est validée **strictement côté client** dans `utils/localEndpointValidation.ts` (pattern SSRF repris de `backend/src/services/urlValidator.ts`) :

- schéma `http(s)` uniquement (`file:`, `ws:`, `ftp:`… refusés) ;
- hôte ∈ {`localhost`, `127.0.0.1`, `[::1]`} **exactement** — pas de sous-domaine (`http://localhost.evil.com` KO), pas d'IP équivalente (`2130706433`, `0x7f000001` KO), aucune résolution DNS externe (allowlist de chaînes, pas de résolution) ;
- **port explicite** requis (1–65535) ;
- **aucun credential** dans l'URL (`user:pass@host` KO) — un appel local ne transporte jamais de clé.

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
