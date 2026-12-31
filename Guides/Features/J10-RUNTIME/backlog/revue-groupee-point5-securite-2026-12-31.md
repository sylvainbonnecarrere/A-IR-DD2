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
