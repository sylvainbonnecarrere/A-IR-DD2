# Recommandations — LOT L1 sécurité (3a + 3b)

**Date :** 2026-12-31 — **Branche :** `vibe/sec-l1-2026-12-31`
**Chantier :** point 5 @09 L1-L4/H6 — prompt maître
`backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md`, script
`launch-point5-securite-l1-l4-h6.md`. Source §4.3 validée propriétaire 29/12.

## 1. Sujet 3a — `POST /api/llm-configs` refuse `apiKey`

**Cause racine :** la route legacy acceptait `apiKey` en clair (chiffré au repos
par le modèle mais écrit via cette route), en parallèle du chemin canonique
vault `POST /api/llm/credentials` (write-only, `CredentialVaultService` = seul
déchiffreur).

**Correctif** (`backend/src/routes/llm-configs.routes.ts`) : toute présence de
`apiKey` dans le body — clé réelle **ou** valeur masquée — → **422** :

```json
{ "code": "API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT",
  "error": "apiKey refusé sur /api/llm-configs — utiliser POST /api/llm/credentials (vault write-only)" }
```

Le refus a lieu **avant toute écriture** (aucune config créée/modifiée). Le
front J8 poste déjà **sans** `apiKey` (`services/llmConfigService.ts` : la clé
part uniquement vers `/api/llm/credentials`) → **aucun impact client constaté**.

**DoD §8 — codes HTTP attendus :** `POST /api/llm-configs` avec `apiKey` →
**422** `API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT` ; sans `apiKey` → 200 inchangé.

## 2. Sujet 3b — routes endpoints locaux en auth obligatoire

**Cause racine :** `local-llm.routes.ts` et `lmstudio.routes.ts` utilisaient
`optionalAuth` (accès anonyme possible sur des routes proxy d'IP privées
loopback).

**Correctifs :**
- `router.use(optionalAuth)` → `router.use(requireAuth)` sur les deux routeurs
  (401 sans token ou token invalide, avant tout handler/proxy).
- **Fail-closed bootstrap** : nouvelle politique pure
  `backend/src/services/j10/localEndpointAuthPolicy.ts` — en mode `dedicated`
  (résolu via `J10_WORKER_MODE`, défaut `dedicated` si `NODE_ENV=production`),
  `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` est **obligatoire** ; `server.ts`
  refuse le démarrage (log + `exit(1)`) sinon. Non exigée en `embedded`.
- **`.env.example`** : variable documentée (obligatoire en `dedicated`).
- **Gate `guard-env-example.mjs`** : parité étendue à
  `LOCAL_ENDPOINTS_REQUIRE_AUTH` (même mécanisme J10_*) — PASS + self-test
  restauré (exit 1 = dérives bloquées).

**DoD §8 — codes HTTP attendus :** `GET /api/lmstudio/health`,
`GET /api/local-llm/detect-capabilities`, etc. **sans token → 401** ; token
invalide → 401 ; bootstrap `dedicated` sans la variable → **exit 1**.

## 3. Tests

- `llm-configs-no-decrypt.test.ts` : 3 tests `apiKey` réécrits (refus 422 +
  code + rien stocké ; écriture de référence via le **vault** pour préserver
  l'intention US-SEC-10 « masquage sans déchiffrement »).
- `anti-leak.routes.test.ts` : canary Gemini déplacé vers le vault (la config
  existe pour les captures GET/DELETE) + capture du **422** (clé refusée jamais
  échoée — scannée par le anti-leak).
- `lmstudio.routes.test.ts` : `requireAuth` mocké en pass-through (tests de
  proxy inchangés).
- **Nouveau** `local-endpoints-auth.test.ts` : middleware RÉEL — 401 sans token
  / token invalide sur `/api/lmstudio/*` et `/api/local-llm/*`.
- **Nouveau** `localEndpointAuthPolicy.test.ts` : 5 cas (dedicated absent/true/
  false, embedded, NODE_ENV=production).
- Vérifications locales : **12 suites / 70 tests verts** (llm-configs, anti-leak,
  lmstudio, credentials, llm-proxy, completions, user-settings…), tsc backend
  clean, build backend OK, eslint 0 warning, prettier clean, guard env PASS.

## 4. Points d'attention pour @02 / @09

1. **Impact guest 3b (à QA manuelle)** : le front `lmStudioService` accepte un
   `authToken` **optionnel** — un appel **sans token** (guest non authentifié)
   reçoit désormais **401**. Si un flux guest local-LLM via ces proxies existe,
   il faut une US séparée (front : token requis, ou usage navigateur direct
   sans proxy — hors scope L1). Signaler à @09/@02.
2. **Désync mongoose préexistante** du lock backend (constatée lors de la dette
   deps PR #204) — non touchée ici, à traiter dans une dette locks séparée.
3. Locks npm **non touchés** dans ce lot ✓. Contrats **additifs** : le refus
   3a est une restriction **intentionnnelle** documentée (code d'erreur stable),
   pas un changement de schéma zod.
4. Lot suivant : **H6(a,b)** — handoff `us-j10-sec-suite-l1-h6.prompt.md`.
