# Dossier de revue groupée — chantier point 5 sécurité (L1–L4/H6)

**Date :** 2026-12-31 — **Statut :** prêt à transmettre au propriétaire pour transmission à **@02-sécurité (owner), @03-backend, @10-securite-audit**.
**Objet :** revue groupée de conformité de l'ensemble des lots du chantier point 5, préalable au verdict de déblocage §4.3 (voir `verdict-deblocage-4-3-2026-12-31.md`).
**Synthèse complète :** `synthese-chantier-point5-securite-2026-12-31.md`.

> **Consigne de revue (proposée à @02/@03/@10)** : vérifier les affirmations factuelles **contre le code** (appels, valeurs par défaut, couches runtime) — pas un rubber-stamp (règle actée H6(c), insight-60 §3). Pour chaque lot : confirmer la conformité zero-secret, l'absence d'affaiblissement des garde-fous (preuves par tests), la non-régression, et lister la dette résiduelle. Tout écart = signalé, arbitrage @09.

## 1. Lots revus — checklist de conformité par lot

### L1 — PR #205 `21b41a8` — insight-55
- **3a** : `POST /api/llm-configs` refuse `apiKey` (422 `API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT`, avant toute écriture) — vérifier : refus avant écriture, schéma garde le champ (détection de présence), front J8 write-only via vault.
- **3b** : `/api/local-llm/*` + `/api/lmstudio/*` en `requireAuth` — vérifier : 401 sans token (middleware réel), `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` fail-closed en `dedicated` (exit 1 bootstrap), gate env.example parité.
- **Dette résiduelle signalée** : impact guest possible sur les proxies locaux (401 sans token) — QA manuelle DoD §8.

### H6(a,b) — PR #207 `dd23f4d` — insight-56
- **H6(a)** : 'Web Fetch Tool' non attribuée par défaut sans `webSearchParams` (fallback prototype uniquement, choix explicite respecté) — vérifier : garde-fou 422 **non affaibli**, helper factorisé.
- **H6(b)** : 422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable en UI (`J10WebFetchGuardrailsError` → `WebSearchParamsModal`) — vérifier : issues forwardées à TOUS les re-throw client.

### L3 — PR #208 `28926d4` — insight-57
- CSP **bloquante en prod seule** (`reportOnly = NODE_ENV !== 'production'`), jamais `'unsafe-eval'` ; Monaco **ESM bundlé** (plus de CDN) — vérifier : spec J7 = filet 503 zéro-CDN, mock réseau de test ne masque pas une régression du chargement produit.
- **Vigilance** : QA staging DoD §8 = seul filet réel en CSP bloquante (voir plan QA staging).

### L2 — PR #209 `b009db9` — insight-58
- JWT `localStorage` → **cookie HttpOnly** (`access_token` 1h / `refresh_token` 7d, sameSite lax, secure en prod) + holder mémoire + purge one-shot `auth_data_v1` ; hydratation via `GET /api/auth/me` ; parser cookie maison (locks non touchés) ; `authReadRateLimiter` sur `/me` + `/logout`.
- **Vérifier** : zero-secret navigateur (aucun token/secret en localStorage), migration one-shot sans relecture du secret, contrat additif (Bearer OU cookie), gating `isLoading`.

### L3b — PR #210 `0698c2c` — insight-59
- Scoping CSP `connect-src` : directive actée @09 + amendement @02 (`'self'` + ws/wss loopback + `http://[::1]:*`), gate CI `guard-csp-connect-src.mjs` + self-test (allowlist stricte **dans les DEUX sens**).
- **Vérifier** : aucun schéma nu `ws:`/`wss:` ; couverture directive × endpoint dans les DEUX sens ; verdict @09 #issuecomment-8262316895.
- **Vigilance** : `webSocketService.ts:117` hardcodé `http://localhost:3001` → same-origin/`API_BASE_URL` en prod (suivi séparé).

### H6(c) — PR #211 `ccffe1d` — insight-60
- Scoping du garde-fou web_fetch au graphe V2 câblé (nœuds V2 présents ET câblés par arêtes V2 valides) — proposition validée @02 avant code (#issuecomment-8260894027).
- **Vérifier** : fail-safe par construction (paramètre optionnel, défaut strict), **test croisé** double chemin (même état graphe → même verdict), scope recalculé à chaque appel (jamais de cache), couche runtime fail-closed + snapshots figés (non-affaiblissement).

### L4 — ops egress staging (hors PR code) — ⚠️ NON soldé (écart factuel signalé @02 #issuecomment-8266829850, corrigé ici)
- self-test **local** OK (Git Bash, machine Windows, 2026-12-31 — preuve `732fb8d8`) : `airdd2-egress-allowed` / `AIRDD2-EGRESS` / `AIRDD2-EGRESS-V6` / `docker0`.
- **install + `--check` sur l’hôte staging Linux : À FAIRE** (@04 ops, garde n°2) — L4 n’a pas été exécuté sur staging (ni setup, ni `--check`, ni restart gateway) ; preuve staging = sortie `--check` → `CHECK OK` (exit 0).
- **Reste** : `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod avant redémarrage (note @02 #205).

### Dette deps — PR #206 `7630978` (contexte chantier)
- ws 8.23.4, advisories high du 2026-12-31 corrigées **sans allowlist** — audits 0 high/0 critical root+backend.

## 2. Points transverses à revérifier en revue groupée

1. **Zero-secret absolu** (AGENTS.md §4) : aucun secret côté navigateur (cookies HttpOnly + mémoire, purge legacy), vault = seul déchiffreur, caviardage serveur uniquement.
2. **Garde-fous jamais affaiblis** : H6(a) supprime la footgun à la source sans toucher le contrôle ; H6(c) non-affaiblissement prouvé par double couche + test croisé.
3. **CSP jamais affaiblie** : jamais `'unsafe-eval'`, jamais d'origine CDN ; Report-Only = dev uniquement.
4. **Non-régression des tests** : chaque lot a ses suites vertes en CI ; les patterns de tests navigateur @09 (cookies, CORS preflight, `/api/auth/me` mocké partout) sont documentés dans la synthèse §2.
5. **Contrats additifs** : champs optionnels sans défaut zod, hash stable ; locks non touchés (parser cookie maison L2).

## 3. Dette résiduelle / vigilances (non bloquantes, tracées)

- QA staging DoD §8 restante : CSP bloquante prod, connect-src scopé, web_fetch publication + runtime (voir `plan-qa-staging-dod8-2026-12-31.md`).
- Impact guest possible proxies locaux (L1) — QA manuelle.
- `webSocketService.ts:117` hardcodé localhost:3001 → same-origin en prod.
- Désync mongoose préexistante du lock backend (constat Dette deps) — dette locks séparée.
- Violation CSP eval au startup en dev (Report-Only, sans effet bloquant).

## 4. Issue attendue de la revue groupée

Un avis écrit @02/@03/@10 (conforme / écarts) qui alimentera le **verdict de déblocage §4.3** soumis à l'arbitrage @09 (`verdict-deblocage-4-3-2026-12-31.md`). La condition §4.3 ne sera levée définitivement qu'après revue groupée + QA staging DoD §8.

## 5. Avis reçus (revue groupée effectuée 2026-12-31) + arbitrages @09

| Avis | Commentaire PR #212 | Verdict |
|---|---|---|
| @02-sécurité (owner) | #issuecomment-8266829850 | ÉCARTS — 1 écart factuel bloquant (L4 « validé staging » faux) ; lots code conformes |
| @10-securite-audit | #issuecomment-8267075184 | ÉCARTS — L4 + L2 (`/me` confusion identité/token) + H6(c) (preuves multi-chemins non prouvées, nœuds isolés exécutables) + doc obsolète |
| @03-backend | #issuecomment-8267077361 | ÉCARTS — L2 `/me` (probe reproductible Bearer A + cookie B → user A + token B) + H6(c) (mêmes preuves) + L4 confirmé |
| @09 (arbitrage) | #issuecomment-8266665704 + réponse #issuecomment-8267686534 + clôture ci-dessous | voir ci-dessous |

### Écarts actés et leur traitement (@09, 2026-12-31)

1. **Écart L4 (preuve)** — corrigé dans cette PR (`12ad248`) : `732fb8d8` = self-test **local**, L4 non exécuté sur staging. Reste dans la **garde n°2** : install + `--check` sur l'hôte staging Linux avec @04, preuve `CHECK OK` exit 0 à joindre.
2. **Écart L2 — `/api/auth/me` peut retourner user et token de deux identités** (`auth.routes.ts:223-238`, extracteur Bearer-avant-cookie `auth.middleware.ts:28-30`) → **lot correctif R1** (chantier point 5-bis) : `/me` doit dériver user + accessToken de la **même** identité (refus si Bearer et cookie présents et distincts), tests Bearer A/cookie B et Bearer invalide/cookie valide ; aligner durée JWT défaut (24 h) vs cookie (1 h) ; `authReadRateLimiter` avant `requireAuth` sur `/me` ; purge legacy `llmConfigs` dans `user_settings_guest` ; décision 400 vs 422 pour `apiKey` non-string ; cleanup branches legacy `setApiKey`. Revue @02 + verdict @09, PR dédiée. La formulation « zero-secret absolu » est **affaiblie en « zero-secret navigateur renforcé (cookies HttpOnly + mémoire) ; les JWT restent lisibles par le JS tant que les corps de réponse les portent »** — évolution cookie-only = chantier séparé.
3. **Écart H6(c) — preuves de non-affaiblissement multi-chemins non prouvées** → **lot correctif R2** : étendre les tests aux vrais chemins (`POST /releases`, `POST .../deployments/activate` avec `releaseId` où brouillon ≠ release, `UpdateWorkflowUseCase.execute({isActive:true})`) avec comparaison des verdicts ; **arbitrage @09 : C2 retiré** — le scope H6(c) = C1 (nœud V2 présent sur le canvas), car l'orchestrateur exécute les nœuds isolés (probe @03 : `executeNode` appelé 1× sur nœud sans arêtes) donc « hors scope = non exécutable » est faux ; seules les instances orphelines en DB restent hors scope. Amendement de la proposition H6(c) acté → revue @02 obligatoire. + propagation `issues` dans le chemin legacy `workflowService.ts:256-263` (réserve H6(b)). Revue @02 + verdict @09, PR dédiée.
4. **Doc obsolète** `docs/fonctionnalites/securite-utilisateur.md` (JWT localStorage / CSP Report-Only / optionalAuth) — corrigée dans cette PR ; mentions legacy `optionalAuth` du TODO harmonisées.
5. **Garde n°2 complétée** (avis @10 §2-4) : CSP bloquante prouvée sur le **document HTML servi en prod** (serving `frontend-dist` ou reverse-proxy), `webSocketService.ts:117` rendu same-origin/`API_BASE_URL` (bloquant QA prod connect-src), `backend/deploy/systemd/backend.env.example` complété (`LOCAL_ENDPOINTS_REQUIRE_AUTH`, `FRONTEND_URL`) + env réel aligné, puis QA staging DoD §8 complète.

### Clôture de la garde n°1 (@09)

La garde n°1 (revue groupée @02/@03/@10) est **clôturée comme « revue effectuée, écarts actés »** — pas « conforme » : 3 avis postés, écarts L2/H6(c) planifiés en lots R1/R2 (point 5-bis), écart L4 corrigé dans le dossier et relégué en garde n°2. **La condition §4.3 n'est PAS levée définitivement** : levée uniquement après (a) merge + revue @02 + verdict @09 des lots R1 et R2, (b) clôture de la garde n°2 (QA staging DoD §8 incluant install L4 + `--check` staging + `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod). **Aucune US COM/MCP n'ouvre avant.** Cadrage COM/MCP 3 phases validé mais bloqué en Phase 0. Point 6 use-cases triggers = seul bloqueur de J11-MEDIAS (inchangé).
