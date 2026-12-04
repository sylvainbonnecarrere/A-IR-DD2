# 2026-12-04 — QA : violations CSP inline persistantes + csp-report ERR_CONNECTION_REFUSED

## Symptôme QA (après pull de main ec38f5e)

```
Executing inline script violates ... 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'.
Either ... a hash ('sha256-ut6vP4936M784DHlawNHSN1+tnihLZV+DYPjnvvnkYU=') ... (index):4
... hash ('sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk=') ... (index):19
localhost:3001/api/csp-report:1  Failed to load resource: net::ERR_CONNECTION_REFUSED
```

## Diagnostic (cause racine)

Les deux hashes cités par le navigateur sont **exactement ceux autorisés** par le header
corrigé (#75 + fix du jour) : `ut6v…` = importmap de `index.html` (recalculé à l'identique),
`Z2/iFzh…` = preamble react-refresh injecté en dev. **Mais la directive citée dans
l'erreur ne contient AUCUN hash** → le header réellement servi est l'**ancien** (pré-#75).
Deux causes opérationnelles, prouvées :

1. **Processus stale** : la config Vite (dont `CSP_REPORT_ONLY` avec les hashes) est chargée
   **au démarrage du serveur**. Un `vite dev` lancé avant le pull sert indéfiniment
   l'ancien header. Idem en prod : `npm start` exécute `backend/dist/src/server.js`
   **compilé** — sans `npm run build` après le pull, c'est l'ancien helmet (sans hashes)
   qui est servi.
2. **`ERR_CONNECTION_REFUSED` sur `localhost:3001/api/csp-report`** : le backend n'était pas
   en écoute (processus tué/non relancé, ou crash) au moment du chargement de la page —
   le report-uri absolu/relatif vers :3001 échoue alors que le front répond.

## Correctif code (branche fix/qa-2026-12-04-csp-dynamic-hashes)

- `backend/src/server.ts` : hashes des scripts inline **calculés depuis index.html au
  démarrage** (plus de hash codé en dur côté serveur → plus de dérive possible) ;
  `REACT_REFRESH_PREAMBLE_HASH` conservé (dev uniquement).
- `vite.config.ts` : inchangé (déjà dynamique).
- **Nouveau gate CI `guard-csp-hashes.mjs`** (job `csp-hashes` dans security.yml + self-test) :
  bloque toute régression (hash codé en dur périmé, preamble divergent entre
  vite.config.ts et server.ts, report-uri non relatif).

## Procédure exacte de redéploiement QA (à exécuter dans l'ordre)

```bash
# 1. tuer TOUS les processus node (vite dev + backend)
pkill -f "vite" ; pkill -f "node.*server" ; pkill -f tsx   # ou fermer les terminaux
# 2. récupérer main
git pull --ff-only origin main
# 3. deps (lockfiles modifiés par #80)
npm ci                       # racine
cd backend && npm ci && npm run build && cd ..   # backend : build OBLIGATOIRE (npm start = dist compilé)
# 4. Mongo up
cd backend/docker && docker-compose --env-file ../.env up -d && cd ../..
# 5. redémarrer
npm run dev                  # front :4000  (header CSP avec hashes, proxy /api -> :3001)
cd backend && npm run dev    # back :3001   (helmet CSP avec hashes calculés depuis index.html)
```

Smoke attendu : `curl -sI http://127.0.0.1:4000/ | grep -i content-security` → le header
contient `'sha256-ut6v…'` et `'sha256-Z2/iFzh…'` ; console navigateur sans violation inline ;
`POST /api/csp-report` joignable (204/200, plus de CONNECTION_REFUSED).

## Mise à jour 2026-12-04 (v2) — analyse définitive après retour QA

Le QA voyait encore les violations alors que `curl :4000` montrait le header AVEC hashes :

- **Cause 1 (header figé au démarrage)** : `server.headers`/`preview.headers` posaient le CSP une
  fois au démarrage du process Vite. Un serveur lancé avant un pull/édition de `index.html` sert
  indéfiniment l'ancien header (report-uri absolu `:3001` + aucun hash) → violations `ut6v…`/`Z2…`
  (hash calculés par le navigateur sur le script servi) + `csp-report NotSameOrigin`. Le header
  `7r3…` vu au curl venait d'un index.html local modifié après le démarrage du serveur.
  **Fix** : le header est désormais posé par **middleware à chaque réponse** (`cspReportOnlyPlugin`
  dans vite.config.ts), hash recalculé depuis index.html avec cache mtime — le hash correspond
  toujours aux octets servis. Vérifié en live : header = `ut6v…`+`Z2…` = hashes exacts des scripts
  inline servis. Côté prod (helmet), `server.ts` préfère désormais `dist/index.html` (fichier
  réellement servi) à la source.
- **Cause 2 (warning React Flow 002 persistant)** : le prop `onError` de `<ReactFlow>` est posé via
  `useDirectStoreUpdater` = `useEffect` → installé APRÈS le premier rendu ; or l'erreur 002 part
  pendant le rendu de montage (double `useMemo` StrictMode React 19, `shallow(prevKeys,keys)===true`
  dans @reactflow/core 11.11.4 — dernière version 11.x, pas de patch). Le prop ne peut donc pas
  l'attraper. **Fix** : `React.StrictMode` retiré de `index.tsx` (check dev-only, aucun impact prod ;
  le filtre `onError` '002' reste en place dans WorkflowCanvas pour tout déclenchement post-montage).

## Procédure QA (inchangée, mais le redémarrage des process reste INDISPENSABLE)

Tuer tous les process node → `git pull` → `npm ci` (root + backend) → `npm --prefix backend run build`
→ Mongo up → `npm run dev` (front :4000) + `cd backend && npm run dev` (:3001).
Smoke : `curl -sI http://127.0.0.1:4000/` → UN SEUL header CSP contenant `'sha256-ut6v…'` ET
`'sha256-Z2/iFzh…'` ; console navigateur sans violation inline ni warning React Flow 002 ;
`POST /api/csp-report` via le proxy Vite (same-origin :4000), plus de NotSameOrigin/REFUSED.

## Mise à jour 2026-12-04 (v3) — cause architecturale du hash `7r3…` et fix définitif

Le hash `7r3BI0vJ…` vu dans le header QA ≠ `ut6vP…` du script servi venait d'un **`index.html`
reformaté localement** (un `npm run format` / prettier --write . reformate le HTML, même un espace
change le hash sha256 de l'importmap inline). Tant que la source servie et le fichier hashé
pouvaient diverger (édition locale, page 304 en cache navigateur avec header frais, dist non
rebuildé), la violation persistait.

Fix définitif livré :

- **`index.html` ajouté à `.prettierignore`** : plus aucun `npm run format` ne le reformate →
  le hash de l'importmap (`ut6v…`) est stable. Toute édition volontaire = commit dédié.
- **Middlewares CSP (dev + preview)** : `Cache-Control: no-cache` sur les documents HTML → plus
  de page 304 périmée servie avec un header CSP courant (mismatch garanti sinon).
- Rappel des invariants déjà en place (#82/#86) : dev hashe la **source** servie telle quelle ;
  preview/prod hashent **`dist/index.html`** (fichier réellement servi) ; un seul header CSP.

Procédure QA : arbre propre (`git status` — aucun `index.html` modifié localement), tuer les
process node, pull, `npm ci`, rebuild front si preview/prod (`npm run build`), rebuild backend,
restart. La console doit être vierge de toute violation inline après rechargement.
