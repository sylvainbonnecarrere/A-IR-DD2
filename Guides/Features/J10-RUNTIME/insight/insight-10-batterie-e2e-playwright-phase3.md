# Insight-10 — Batterie E2E Playwright phase 3 (US-J10-19)

Date : 2026-12-09. Source : livraison US-J10-19 (branche `vibe/j10-19-d3f40e`).

## Ce qui est livré

- `tests/fonctionnels/J10.US-J10-19.e2e.spec.ts` : 6 scénarios contre le backend réel
  (run manuel 201/200/completed + transcript navigateur + scan anti-chemin-absolu ;
  allowlist web_fetch 400/201 + replay 409 ; cancel 200/409 + non-reprise ; replay 201
  sans ré-exécution ; releases 201/200/409/422 + swap journalisé + kill switch ; 401/403).
- `playwright.j10e2e.config.ts` : webServer backend **buildé** (`npm --prefix backend run
  build` + migration 010 + `node backend/dist/src/server.js`) + frontend vite ; readiness
  `/api/health` au démarrage, `/api/health/ready` dans un `beforeAll` de la spec.
- Job CI `j10-e2e-playwright` : service **mongo:8.0**, `npm ci` front + backend,
  `npx playwright test -c playwright.j10e2e.config.ts`, ajouté au `report.needs`.

## Règles notées

1. **Un glob de test est un contrat de CI** : la spec E2E utilise le suffixe
   `*.e2e.spec.ts` précisément pour ne PAS être reprise par le job semi-e2e existant
   (`*.semi-e2e.spec.ts`, front mocké sans backend). Tout nouveau job Playwright doit
   choisir un `testMatch` disjoint ou assumer ses prérequis (Mongo, build).
2. **webServer `reuseExistingServer: false` pour le backend buildé** : hériter d'un serveur
   local lancé avec une autre env (sans Mongo) produirait des échecs non reproductibles ;
   le frontend garde `reuseExistingServer: true` (stateless).
3. **Readiness en deux temps** : `/api/health` (listen) pour le webServer, puis
   `/api/health/ready` (Mongo + workers) dans la spec — le port ouvert ne signifie pas
   que le worker J10 embedded tourne.
4. **Le stub d'effets borné borne aussi la couverture E2E** : aucun effet `web_fetch` n'est
   produit par le serveur tant que les handlers réels ne sont pas câblés dans `server.ts` ;
   le 422 `WEB_FETCH_NOT_ALLOWED` du replay reste couvert niveau route
   (`j10Runs-phase3.routes.test.ts`). Ne pas « simuler » cette couverture en E2E par un seed
   Mongo direct depuis la spec front (ajouterait une dépendance + un couplage schéma).
5. **Utilisateur frais par test** : le rate limiter 60 req/min/user des routes J10 rend
   un utilisateur partagé par plusieurs scénarios fragile ; `POST /api/auth/register` est
   le moyen le plus simple d'isoler (données + rate limit).
6. **Scan anti-fuite par marqueurs** (`/home/`, `/Users/`, `/workspace/`, `/tmp/`, lettre
   de lecteur + `relativePath` non absolu / sans `..`) : couvre ARC-1 §14 #25/#12 sans
   dépendre de la valeur de `J10_STORAGE_ROOT` de l'environnement.
