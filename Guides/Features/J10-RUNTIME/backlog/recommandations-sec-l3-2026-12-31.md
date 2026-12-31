# Recommandations — LOT L3 sécurité : Monaco ESM bundlé + CSP bloquante en prod — 2026-12-31

**Branche :** `vibe/sec-l3-csp` · **PR :** #208 · **Chantier :** point 5 @09 L1-L4/H6 (worktree séparé `worktree-sec-l3-csp`, base main `dd23f4d2` post-#207).

## 1. Ce qui a été livré

### Monaco ESM bundlé — fin du loader AMD CDN (seul `eval` du graphe runtime)

- **Cause racine** (`erreurs/2026-12-18-qa-ux-atelier-tim-csp.md §0`) : le loader AMD de `monaco-editor` (`min/vs/loader.js`) évaluait les modules via `new Function`/`self.eval`, chargé depuis le CDN jsdelivr à l'ouverture de l'editeur — **seul `eval` du graphe runtime**.
- **Correctif** : `services/monacoSetup.ts` — `loader.config({ monaco })` (bundle ESM local) + workers `?worker` (editor, ts, json, css, html), importé **en premier dans `index.tsx`** (jamais chargé par Jest : `?worker` est vite-only, les tests éditeurs mockent `@monaco-editor/react`).
- **Specifiers compatibles avec la exports map de monaco-editor 0.58** : `monaco-editor/esm/vs/...` ne résout PAS sous cette map (vérifié par `require.resolve`) — utilisation de `monaco-editor/editor/...` et `monaco-editor/language/...`. Cause probable de l'échec #148 (5/5 tests éditeur semi-E2E KO).
- **`vite.config.ts`** : `optimizeDeps.exclude: ['monaco-editor']` — le pre-bundle esbuild casse le chargement des workers en dev (incident #148).

### CSP bloquante en PROD uniquement (arbitrage @09)

- **`server.ts`** : helmet `reportOnly = NODE_ENV !== 'production'` — bloquante en prod, Report-Only conservé en dev/test/preview (HMR / react-refresh, header posé par le plugin vite `cspReportOnlyPlugin`).
- Nettoyage des chaînes vides `''` résiduelles dans les directives (scriptSrc, scriptSrcElem, styleSrc, connectSrc).
- **Jamais `'unsafe-eval'`** ; `'wasm-unsafe-eval'` conservé (Monaco wasm).
- **`index.html` non modifié** (0 script inline source et dist — gate `guard-csp-hashes` PASS + self-test).

### Spec J7 semi-E2E transformée en vrai filet

La route jsdelivr (#149) **masquait** une régression : si le bundle ESM échouait, le loader retombait sur le CDN et la route servait l'AMD depuis node_modules → `.monaco-editor` apparaissait malgré tout. La route retourne désormais **503** : toute requête CDN = échec explicite du test.

## 2. Vérifications

- Build front OK : workers émis, `index.html` source intact. La référence jsdelivr restante dans le bundle = config défaut **inerte** du loader (overridée par `loader.config`, jamais requestée).
- Tests éditeurs **13/13** ; suite front **1371/1372** (1 flake hydratation **pré-existant**, reproductible sur main, vert au re-run).
- tsc front (2 configs) + backend clean ; guard-csp-hashes PASS + self-test ; eslint 0 warning ; prettier clean. Locks non touchés.
- **Semi-E2E J7 : à valider en CI Linux** (pas de chromium en local Windows).

## 3. Points de vigilance (DoD §8 — QA staging)

1. **Backend API-only** (aucun serving SPA/statique dans le repo) : l'effet du flip helmet sur le document front dépend de la topologie de serving de `frontend-dist` en prod — vérifier en staging que le header CSP bloquant est présent sur le document.
2. Les specs semi-E2E ciblent le **dev server** (Report-Only conservé par arbitrage) : le filet console-erreurs ne couvre pas la CSP bloquante prod — la QA manuelle staging reste nécessaire.

## 4. Suites proposées

1. **L3b (lot séparé, après L3, revue @02)** : scoping de `connect-src ws:`/`wss:` broad — le broad couvre aussi les appels directs navigateur→LLM local (`http://localhost:*`, US-SEC-06) ; à scopper proprement à part (arbitrage @09).
2. **L2** : JWT localStorage→cookie HttpOnly (handoff `us-j10-sec-l2-jwt-cookie.prompt.md`).
