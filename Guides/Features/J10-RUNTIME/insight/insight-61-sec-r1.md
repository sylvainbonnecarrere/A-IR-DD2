# Insight-61 — LOT R1 (point 5-bis) : `/api/auth/me` même identité + alignements L2

**Contexte :** chantier point 5-bis, lot R1 — branche `vibe/sec-5bis-r1-2026-12-31` (base main `5634a78`). Spec : `US-AGENTS/US-J10-SEC-R1-auth-me-same-identity.md`. Revue groupée PR #212 (avis @03 #8267077361 probe reproductible + @10 #8267075184 §3.1, arbitrage @09 #8267986634).

## §10 — Règles notées (réutilisables)

### 1. Jamais de mélange identité/token : un endpoint qui renvoie `user` + `accessToken` doit les prendre de la MÊME credential

- **Pattern** : extracteur Bearer-avant-cookie (passport-jwt) + route qui lit le token « au hasard » (ici le cookie) = confusion identité/token prouvée par probe. Fix : (a) middleware `requireConsistentCredentials` — Bearer et cookie présents avec `sub` différents → **401 `AUTH_CREDENTIAL_MISMATCH`** ; (b) la route renvoie **le token de la credential qui a authentifié** (Bearer si présent — c'est lui qui a passé `requireAuth` — sinon le cookie), jamais l'autre.
- **Garde-fou client** : le front décode le payload (`sub`) du `accessToken` reçu et refuse le couple si `user.id !== sub` (repli mode guest, rien n'est stocké). Double défense : le backend 401 d'abord, le client ne stocke jamais un couple incohérent même si un jour le contrat dévie.
- **Piège de test** : tout mock de `/api/auth/me` doit fournir un JWT **décodable** (`sub` cohérent avec `user.id`) — un token factice non-JWT est désormais rejeté côté front (c'est le comportement voulu).

### 2. Rate limiter AVANT l'auth sur les routes de lecture sensibles

- `authReadRateLimiter` placé **avant** `requireAuth` sur `GET /api/auth/me` : les 401 anonymes sont comptabilisés (anti-énumération) et le test l'observe via les headers `RateLimit-*` présents sur la réponse 401 (`standardHeaders: true`).

### 3. Alignement durée JWT / durée cookie

- `JWT_EXPIRATION` défaut `24h` → **`1h`** (cohérent cookie `access_token` 1h et `.env.example`) ; refresh 7j inchangé. Un écart JWT-vs-cookie est une dette de cohérence silencieuse : un token « valide » mais hors cookie = session fantôme côté navigateur.

### 4. 422 dédié pour un type scalaire violé, sans toucher au schéma zod (hash stable)

- `apiKey` non-string → **422 `API_KEY_INVALID_TYPE`** via un mini-middleware placé **avant** `validateRequest` (le schéma zod `z.string().optional()` reste inchangé — contrat/hash de schéma stables — c'est le middleware qui attrape le type avant le 400 zod générique). Toujours **avant toute écriture**.

### 5. Purge one-shot côté navigateur = même pattern que `auth_data_v1`

- `user_settings_guest.llmConfigs` (legacy J4.4) : supprimé à la première lecture de `GuestSettingsStorage.getSettings()` et réécrit immédiatement dans localStorage — plus aucune config LLM (donc aucune clé) ne persiste en guest. Le pattern « migration one-shot à la lecture » est réutilisable pour toute clé legacy.
