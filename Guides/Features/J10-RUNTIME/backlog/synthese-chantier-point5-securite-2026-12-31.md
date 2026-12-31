# Synthèse chantier point 5 sécurité (L1–L4/H6) — 2026-12-31

Rédigée par @09 après merge des lots L1 (#205), H6(a,b) (#207), L3 (#208), L2 (#209), L3b (#210 `0698c2c`), H6(c) (#211 `ccffe1d`) — main `0698c2c`.

## 1. Lots livrés et mergés

| Lot | PR | Contenu | Insight |
|---|---|---|---|
| **L1** | #205 `21b41a8` | `POST /api/llm-configs` refuse `apiKey` (422 `API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT`, avant toute écriture) ; `/api/local-llm/*` + `/api/lmstudio/*` en `requireAuth` ; `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` obligatoire en `dedicated` (fail-closed exit 1) | insight-55 |
| **H6(a,b)** | #207 `dd23f4d` | 'Web Fetch Tool' non attribuée par défaut sans `webSearchParams` (fallback prototype uniquement, choix explicite respecté, garde-fou 422 non affaibli) ; 422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable en UI (`J10WebFetchGuardrailsError` → `WebSearchParamsModal`) | insight-56 |
| **L3** | #208 `28926d4` | CSP **bloquante en prod seule** (`reportOnly = NODE_ENV !== 'production'`), jamais `'unsafe-eval'` ; Monaco **ESM bundlé** (plus de CDN jsdelivr/eval) ; spec J7 = filet 503 zéro-CDN | insight-57 |
| **L2** | #209 `b009db9` | JWT `localStorage` → **cookie HttpOnly** (`access_token` 1h / `refresh_token` 7d, sameSite lax, secure en prod) + holder mémoire front + purge one-shot `auth_data_v1` ; hydratation via `GET /api/auth/me` ; `withCredentials` ; parser cookie maison (locks non touchés) ; `authReadRateLimiter` sur `/me` + `/logout` | insight-58 + règles @09 tests |

Dette deps : #206 `7630978` (ws 8.23.4, 2 advisories high du 2026-12-31) — audits 0 high/0 critical.

## 2. Règles réutilisables notées (§10 des insights + ajouts @09)

- **Refus champ legacy** : code d'erreur stable, refus avant écriture, schéma garde le champ (sinon strip silencieux indétectable). (55)
- **Var env obligatoire en dedicated** : politique pure testable + bootstrap fail-closed + gate env.example étendue. (55)
- **Fallback ≠ choix explicite** : ne pas hériter par défaut d'une capability dont l'usage sans config bloque en aval ; garder le garde-fou intact. (56)
- **422 actionnable** : enrichir `issues[]` côté backend (noms), forwarder à TOUS les re-throw client, composant dédié, dégradation gracieuse. (56)
- **Dernier `eval` du graphe** : bundle ESM local (`loader.config({monaco})` + workers `?worker` isolés dans l'entry + `optimizeDeps.exclude`), jamais `'unsafe-eval'` ni origine CDN ; build ESM ≠ API AMD → greffer les namespaces sur l'objet mutable. Mock réseau de test = échec explicite (503), jamais fallback silencieux. CSP bloquante = prod seule, QA staging = filet réel. (57)
- **Zéro-secret navigateur** : cookie HttpOnly + mémoire, purge one-shot de la copie legacy ; parser maison si invariant « locks non touchés » ; hydratation async via `/me` (mocker dans TOUTES les specs navigateur) + gating `isLoading`. (58)
- **Règles tests navigateur @09** : `credentials:'include'`/`withCredentials` cross-origin → preflight CORS géré (helper `semiE2eCors.ts`: echo origin + `ACAC:true` + OPTIONS 204) ; cookies de test same-site que la page (`VITE_API_URL=127.0.0.1:3001` en semi-E2E, cookies posés sur `127.0.0.1:3001`) ; les jars de cookies des fixtures `request`/`context` ne sont PAS partagés → contexte neuf (`playwrightRequest.newContext`) pour les scénarios « non authentifié » ; holder mémoire invisible après `jest.resetModules()`.
- **Process @09** : `.gitignore` `session-*` piège les fichiers nommés `session-*` (renommés `launch-*`) ; CodeQL "new in PR" sur toute route touchée → rate limiter systématique sur les nouvelles routes d'auth ; rebase de PR = conflits docs keep-both + dédoublonnage des lignes §10.

## 3. Ce qui reste avant le point 6 (use-cases triggers PM/QA)

1. ~~**L3b** scoping `connect-src`~~ ✅ **soldé : PR #210 mergée `0698c2c`** — directive actée @09 + amendement @02 (`'self'` + ws/wss loopback + `http://[::1]:*`), gate CI `guard-csp-connect-src.mjs` + self-test, verdict @09 #issuecomment-8262316895 ; **QA staging DoD §8 restant** (CSP bloquante déployée, filet réel).
2. ~~**H6(c)** scoping web_fetch~~ ✅ **soldé : PR #211 mergée `ccffe1d`** — proposition validée @02 avant code (#issuecomment-8260894027), scope C1+C2 graphe V2 câblé, param optionnel fail-safe, test croisé double chemin, verdict @09 #issuecomment-8261995980.
3. **L4** egress staging — ◐ **NON soldé** : self-test **local** OK (Git Bash, machine Windows, 2026-12-31 — preuve `732fb8d8`) (`airdd2-egress-allowed` / `AIRDD2-EGRESS` / `AIRDD2-EGRESS-V6` / `docker0`) — **install + `--check` sur l’hôte staging Linux : À FAIRE** (@04 ops, garde n°2) (écart @02 #issuecomment-8266829850) ; + `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod avant redémarrage (note @02 #205).
4. **Vigilances tracées non bloquantes** : serving `frontend-dist` en prod (QA staging DoD §8 pour que la CSP bloquante s'applique au document servi) ; violation CSP eval au startup en dev (Report-Only) ; `webSocketService.ts:117` hardcodé `http://localhost:3001` → à rendre same-origin/`API_BASE_URL` en prod (suivi séparé, hors L3b — **à inclure dans la QA staging connect-src**).
5. **Fin de chantier** : revue groupée @02/@03/@10 + synthèse écrite → débloque le chantier COM/MCP (condition non négociable §4.3/§4.4/§4.9). **Livrables produits** (PR `vibe/sec-fin-chantier-synthese`) :
   - dossier de revue groupée : `revue-groupee-point5-securite-2026-12-31.md` (checklist de conformité par lot, insights 55–60 + PR) — à transmettre au propriétaire pour @02/@03/@10 ;
   - proposition de verdict de déblocage §4.3 + cadrage COM/MCP : `verdict-deblocage-4-3-2026-12-31.md` — **soumise à l'arbitrage @09** ;
   - plan QA staging DoD §8 : `plan-qa-staging-dod8-2026-12-31.md` — à planifier avec @09.
6. Puis **point 6 use-cases triggers PM/QA** (reco propriétaire attendue) — **J11-MEDIAS ne s'ouvre pas avant** (décision @09 actée).

## 5. Verdict de déblocage §4.3 — proposition (arbitrage @09)

Voir `verdict-deblocage-4-3-2026-12-31.md` : la condition « aucune US persistance backend COM / MCP tant que L1–L4 + H6 ne sont pas soldés et revus » est **proposée levée sous deux conditions de garde** — (a) revue groupée @02/@03/@10 du dossier prêt à transmettre, (b) QA staging DoD §8 restante (CSP bloquante prod, connect-src scopé, web_fetch publication + runtime). Le cadrage du chantier COM/MCP (§4.3 + §4.4 + §4.9 en chantier commun, arbitrage propriétaire 29/12) y est proposé en 3 phases.

## 6. Plan QA staging DoD §8

Voir `plan-qa-staging-dod8-2026-12-31.md` : CSP bloquante prod (topologie `frontend-dist`), connect-src scopé dans les DEUX sens (socket.io temps réel, SSE, LLM locaux `localhost`/`127.0.0.1`/`[::1]`), web_fetch publication + runtime, self-tests L4 egress, `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod.

## 4. Posture de sécurité résultante

- 0 high/0 critical (audits root+backend, gate audit PASS) ; zero-secret navigateur renforcé (aucun token/secret en localStorage, cookies HttpOnly) ; CSP bloquante en prod sans `unsafe-eval` ; routes endpoints locaux authentifiées ; clé API jamais acceptée hors vault ; garde-fous web_fetch conservés et rendus actionnables.
