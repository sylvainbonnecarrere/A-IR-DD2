# Insight-57 — LOT L3 sécurité : Monaco ESM bundlé + CSP bloquante en prod

**Contexte :** chantier point 5 @09 (L1-L4/H6), lot L3 — une PR (#208).
Branche `vibe/sec-l3-csp` (worktree séparé, base main `dd23f4d2` post-#207).
Voir `backlog/recommandations-sec-l3-2026-12-31.md`.

## §10 — Règles notées (réutilisables)

### 1. Éliminer le dernier `eval` du graphe runtime : bundle ESM d'une lib AMD/CDN

- **Pattern** : une lib chargée par loader AMD/CDN (`new Function`/`self.eval`) est le
  seul `eval` d'une app — la CSP bloquante l'interdira. Fix définitif = **bundle ESM
  local** (`loader.config({ monaco })` + workers `?worker`), jamais d'ajout de
  `'unsafe-eval'` ni d'origine CDN dans `script-src`.
- **Exports map des packages modernes** : monaco-editor 0.58 a une exports map
  (`"./*": "./esm/vs/*.js"`) qui rend les specifiers `monaco-editor/esm/vs/...`
  **non résolubles** — vérifier avec `require.resolve` avant d'écrire les imports
  de workers ; utiliser les specifiers racine (`monaco-editor/editor/...`).
  Cause probable de l'échec #148 (5/5 tests éditeur semi-E2E KO).
- **Isolation Jest** : les imports `?worker` (vite-only) doivent vivre dans un module
  importé **uniquement par l'entry navigateur** (`index.tsx`), jamais par un composant
  — les tests jest ne chargent alors jamais le bundle ESM.
- **optimizeDeps** : exclure la lib du pre-bundle esbuild (`exclude: ['monaco-editor']`)
  — le pre-bundle casse les workers en dev.

### 2. Un route de mock CDN dans une spec E2E peut MASQUER une régression

- Servir les octets AMD depuis `node_modules` via `page.route` (pattern #149 pour le
  déterminisme réseau) **masque** le cas « loader retombé sur le CDN » : `.monaco-editor`
  apparaissait malgré une régression du chargement produit.
- **Fix** : la route doit **échoue explicitement** (503) sur toute requête CDN — le
  test devient un vrai filet « zéro requête CDN » pour le bundle local.
- Règle : un mock réseau dans une spec ne doit jamais rendre possible un fallback
  silencieux vers la ressource mockée.

### 3. CSP bloquante : périmètre et filets

- **Prod seule** (arbitrage @09) : `reportOnly = NODE_ENV !== 'production'` sur helmet ;
  dev/preview restent Report-Only (HMR/react-refresh).
- **Vérifier la topologie de serving** : un backend API-only (pas de serving SPA dans
  le repo) ne peut pas porter la CSP du document front — l'effet du flip dépend du
  serving de `frontend-dist` en prod (QA staging DoD §8).
- **Les specs E2E sur dev server ne couvrent pas la CSP bloquante prod** (Report-Only
  conservé en dev) — la QA manuelle staging reste le filet pour la prod.
- Nettoyer les artefacts de directives CSP (chaînes vides `''`) au flip.

### 4. Le build ESM d'une lib ne reproduit pas l'API AMD — greffer les namespaces

- **Cause racine de l'échec semi-E2E J7 (runs 52940633616/52943280415)** : monaco-editor
  0.58 ESM n'expose PAS `monaco.languages.typescript` (contrairement au build AMD
  `min/vs` qui le greffait via ses contributions) — l'API est en **exports nommés** du
  package (`typescript`, `json`, `css`, `html`). Le code app `monaco.languages.typescript.
  typescriptDefaults` (FunctionEditorTab.tsx:618) levait un TypeError dans `onMount` →
  React démontait l'arbre (pas d'error boundary) → `.monaco-editor` jamais visible.
- **Diagnostic** : sans navigateur local (sandbox sans listener TCP/chromium), capturer
  `page.on('console'/'pageerror')` dans la spec en CI + lire le graphe transformé via
  `vite.createServer({ server: { middlewareMode: true } })` + `transformRequest` (crawl
  complet du graphe, 0 échec) pour éliminer l'hypothèse « module graph cassé ».
- **Fix** : `Object.assign(monaco.languages, { typescript, javascript, json, css, html })`
  dans le module de setup — `monaco.languages` est un objet mutable (factory), pas un
  namespace de module (immuable). Vérifier aussi que `getMonacoEnvironment()` lit bien
  `globalThis.MonacoEnvironment` pour les workers.
