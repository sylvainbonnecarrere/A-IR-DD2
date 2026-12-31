# Recommandations — LOT L2 sécurité : JWT localStorage → cookie HttpOnly — 2026-12-31

**Branche :** `vibe/sec-l2-2026-12-31` · **Chantier :** point 5 @09 L1-L4/H6 (base main `f7c8900e` post-#208).

## 1. Ce qui a été livré

### Backend — les tokens partent en cookies HttpOnly, jamais dans un stockage navigateur

- **Nouveau `backend/src/utils/cookies.ts`** (parser maison minimal — **aucune nouvelle dépendance, locks non touchés**) : `cookieParserLite` (attache `req.cookies`), `setAuthCookies` / `clearAuthCookies` / `getAuthCookie`. Cookies `access_token` (1h) et `refresh_token` (7d) : `httpOnly: true`, `sameSite: 'lax'`, `secure` en production, `path: '/'`.
- **`server.ts`** : `app.use(cookieParserLite)` avant les routes.
- **`auth.middleware.ts`** : extracteur passport-jwt en chaîne — `Authorization: Bearer` **d'abord**, puis cookie `access_token` en fallback. Aucun comportement cassé pour les clients API.
- **`auth.routes.ts`** :
  - `POST /api/auth/login` et `/register` : `Set-Cookie` HttpOnly **en plus du body** (contrat body inchangé — additif) ;
  - `POST /api/auth/refresh` : `refreshToken` devient **optionnel sans défaut zod** (hash de schéma stable), fallback sur le cookie `refresh_token` — le navigateur n'a plus besoin de lire le refresh token ;
  - `POST /api/auth/logout` : `clearAuthCookies` ;
  - **nouveau `GET /api/auth/me`** (`requireAuth`) : restaure la session depuis le cookie et renvoie `{ user, accessToken }` pour alimenter le Bearer en mémoire côté front.

### Front — holder mémoire + restauration par cookie

- **`utils/authSessionStorage.ts`** : réécrit — la session vit en **mémoire module** uniquement ; `AUTH_STORAGE_KEY` (`auth_data_v1`) n'est plus lu que pour la **migration one-shot** (toute copie legacy localStorage est purgée à la première lecture — zero-secret absolu). `write()` n'écrit plus jamais dans un stockage navigateur.
- **`utils/authSessionService.ts`** : `requestAccessTokenRefresh(refreshToken?)` envoie `withCredentials: true` (le cookie HttpOnly suffit, body en fallback) ; le refresh met à jour le holder mémoire et émet les mêmes événements.
- **`contexts/AuthContext.tsx`** : hydratation au boot = `GET /api/auth/me` avec `credentials: 'include'` (re-login doux sinon → mode guest) ; login/register en `credentials: 'include'` ; logout appelle `POST /api/auth/logout` (best-effort) pour supprimer les cookies côté serveur, puis le wipe local existant (guest `sessionStorage` + wipe on `pagehide` **préservés**).
- **`utils/apiClient.ts`** : `withCredentials: true` sur l'instance axios (le backend accepte le cookie en fallback du Bearer).
- **`contexts/types/auth.types.ts`** : `StoredAuthData.refreshToken` devient optionnel (après rechargement, seul le cookie le porte).

### Specs migrées

- **E2E live** (8 specs EZIM + `EZIM.G1.triggers` + `J10.US-J10-19`) : `initAuth` n'injecte plus de `localStorage` via `addInitScript` — pose des **cookies HttpOnly** (`page.context().addCookies`) sur l'origine API ; la session est restaurée via `/api/auth/me`.
- **Semi-E2E mockées** (`A2.4`, `minimize-restore`, `WorkflowCanvas.route-reentry`, `J7.Editor`, `SEC.no-secret-in-browser`) : branche de mock `GET /api/auth/me` (200 si cookie `access_token`, sinon 401) ; mocks login/refresh posent les `Set-Cookie` HttpOnly comme le vrai backend.
- **`AuthWorkspace.live.smoke`** : assertions inversées — `auth_data_v1` **absent** de localStorage après register/login, cookies présents, refresh **sans body** (cookie seul) vérifié.
- **Tests unitaires** migrés du seeding localStorage vers le holder mémoire (`authSessionStorage.write`) + mock fetch routé par URL pour `/api/auth/me`.

## 2. Vérifications

- tsc front (2 configs) + backend **clean** ; eslint 0 erreur/0 warning sur les fichiers touchés ; locks non touchés ; `index.html` non modifié.
- Suite jest front : **1372/1372 PASS** (aucune nouvelle suite en échec vs baseline — les 19 suites `tests/fonctionnels/*.spec.ts` en échec sous jest sont pré-existantes, ce sont des specs Playwright).
- Gate `guard-no-secret-localstorage.mjs` : **PASS**.
- Tests backend avec Mongo : **bloqués en local** (Mongo 27017/27018 local exige une auth, credentials fournis par la CI uniquement) — couverts par le job CI `Backend Tests With Mongo`.

## 3. Vigilances / suites

- La restauration de session est devenue **asynchrone** (`/api/auth/me` au boot) : les composants qui partent avant la fin de l'hydratation voient le mode guest — l'UI existante gate déjà sur `isLoading`/`sessionStatus`.
- `sameSite: 'lax'` + `credentials: 'include'` couvrent dev (front/back en localhost) et prod (même origine via FRONTEND_URL) ; le header Bearer reste le mécanisme primaire côté front, le cookie est la persistance.
- Lot suivant : **L4** (pare-feu egress staging, purement ops) — handoff `us-j10-sec-l4-egress-staging.prompt.md`.
