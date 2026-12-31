# Insight-58 — LOT L2 sécurité : JWT localStorage → cookie HttpOnly

**Contexte :** chantier point 5 @09 (L1-L4/H6), lot L2 — une PR.
Branche `vibe/sec-l2-2026-12-31` (base main `f7c8900e` post-#208).
Voir `backlog/recommandations-sec-l2-2026-12-31.md`.

## §10 — Règles notées (réutilisables)

### 1. Zero-secret navigateur : la session authentifiée vit en cookie HttpOnly + mémoire, jamais en localStorage

- **Pattern** : `localStorage` est lisible par tout script de la page (XSS = exfiltration de token). Fix : le backend pose `access_token`/`refresh_token` en **cookies HttpOnly** (`Set-Cookie` sur login/register/refresh, `clearCookie` sur logout) ; côté front, la session de la page vit en **mémoire module** pour le header Bearer, et la persistance au rechargement passe par un appel authentifié-cookie (`GET /api/auth/me`).
- **Migration one-shot** : l'ancienne clé `auth_data_v1` n'est plus lue que pour être **purgée** à la première lecture — toute copie legacy disparaît, la session dégrade en re-login doux (jamais de relecture du secret).
- **Contrat additif** : les corps de login/register/refresh sont inchangés (tokens encore renvoyés) ; `refreshToken` du schéma zod devient optionnel **sans défaut** (hash stable) avec fallback cookie. Le middleware accepte Bearer **ou** cookie (extracteurs en chaîne) — aucun client cassé.

### 2. Pas de `cookie-parser` = pas de nouveau lock : un parser maison de 20 lignes suffit

- L'invariant « locks non touchés » interdit toute dépendance ajoutée. Le parsing du header `Cookie` pour deux cookies nommés est trivial (`split(';')` + `indexOf('=')` + `decodeURIComponent` try/catch) et s'attache à `req.cookies` via un middleware 3 lignes, compatible avec la signature de cookie-parser.

### 3. Hydratation async de la session : mocker `/api/auth/me` dans TOUTES les specs navigateur mockées

- Quand l'hydratation au boot devient un appel réseau (`GET /api/auth/me`), chaque spec semi-E2E qui mocke `**/api/**` doit avoir une branche dédiée pour cette route (200 si cookie `access_token` présent, 401 sinon) — sinon l'app démarre en guest et les parcours authentifiés cassent. Les specs E2E live remplacent `addInitScript(localStorage)` par `page.context().addCookies([...])` (HttpOnly accepté par l'API Playwright) sur l'**origine API** (et pas l'origine page).

### 4. Tests unitaires : un holder mémoire de module est invisible après `jest.resetModules()`

- Dans les suites qui font `jest.resetModules()` + ré-import dynamique du module testé, le seeding via un import statique du holder mémoire **ne fonctionne pas** (deux instances du module). Fix : récupérer l'instance fraîche via `await import(...)` dans le `beforeEach`, après le re-import.

### 5. La restauration de session async change le contrat de boot

- Auparavant synchrone (localStorage), l'hydratation est désormais un fetch : les requêtes qui partent avant sa fin sont non authentifiées. Règle : garder le gating UI sur `isLoading`/`sessionStatus` (`restoring-session`) et ne jamais lire de token d'un stockage navigateur dans un intercepteur — l'intercepteur lit le holder mémoire, point.
