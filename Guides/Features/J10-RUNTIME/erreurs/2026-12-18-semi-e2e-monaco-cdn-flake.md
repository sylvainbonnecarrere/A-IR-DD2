# Incident 2026-12-18 — flake Semi-E2E « Monaco non visible » (J7.Editor.RealBrowser.semi-e2e.spec.ts:1016)

## Symptôme
- Job CI `Semi-E2E Playwright` KO sur PR #147 (run `50287824644`, head `517ccbd4`) :
  `J7.Editor.RealBrowser.semi-e2e.spec.ts:1016` — `expect(locator('.monaco-editor')).toBeVisible()` timeout 30 s, « element(s) not found ». 1 failed / 12 passed.
- Run précédent du même job sur head `025e3024` (run `50284146105`) : **success**. Delta entre les deux heads = 1 fichier backend (`triggerScheduler.service.ts`) + 1 insight → **aucun fichier frontend changé**.
- Rerun du job seul refusé par GitHub (`job 155110134426 cannot be rerun`).
- Référence main `af0acf2` (run `50202693500`) : 13/13 OK, tests éditeur en 6–12 s.

## Cause racine
- `@monaco-editor/react` (v4.7) charge Monaco par défaut depuis le CDN : `paths.vs = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.55.1/min/vs'` (voir `node_modules/@monaco-editor/loader/lib/es/config/index.js`). Aucun `loader.config(...)` dans le code app.
- Le rendu de `.monaco-editor` dépend donc de l'egress réseau du runner vers jsdelivr. `playwright.config.ts` : `expect.timeout: 30 s`, `retries: 0` → un CDN lent bloque le run.
- Ce n'est PAS un régression de code : preuve par les deltas de runs ci-dessus.

## Tentative produit rejetée
- PR #148 « Monaco en local » (`loader.config({ monaco })` + workers `?worker` + `optimizeDeps.exclude`) : **5/5 tests éditeur KO de façon déterministe** (runs `50294002910`, `50295442887`) — le rendu local casse dans le navigateur semi-E2E (le pre-bundle esbuild ne convient pas ici). Branche revertie sur main, PR #148 fermée. **Le code applicatif reste sur le CDN** (CSP `script-src 'self'` n'autorise de toute façon pas le CDN : passage same-origin à prévoir avec US-SEC, hors scope ici).

## Correctif retenu (test-only)
- Branche `fix/semi-e2e-monaco-cdn-local-f45792` : dans la spec J7, `page.route('https://cdn.jsdelivr.net/npm/monaco-editor@*/min/vs/**')` → `route.fulfill({ path: node_modules/monaco-editor/min/vs/<rel> })` : mêmes octets AMD servis depuis le disque, chargement déterministe sans réseau.
- Aucun fichier applicatif modifié ; le produit garde le CDN en dev/prod.

## Règles notées
- Un semi-E2E navigateur ne doit dépendre d'aucun CDN externe : le servir localement via `page.route` + `node_modules` (mêmes octets) rend le test déterministe.
- Ne pas « fixer » un flake réseau en changeant le chargement produit sans preuve navigateur locale (le sandbox n'a pas de chromium) : la tentative #148 a fait passer 1 flake à 5 échecs déterministes.
- `retries: 0` + `expect.timeout: 30 s` rendent tout flake réseau bloquant : privilégier l'élimination de la dépendance réseau plutôt que d'augmenter les timeouts.
