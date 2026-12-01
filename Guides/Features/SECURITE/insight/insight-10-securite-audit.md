# Insight `10-securite-audit` — revue sécurité read-only finale J8-SEC (US-SEC-10)

**Portée :** revue en **lecture seule** de tout le diff J8-SEC (`d8d4e14`..`feat/j8-sec-10`, 199 fichiers, +24722/−12596) et de la codebase sur les surfaces sensibles : exposition de secrets (réponses API, logs, WebSocket, stockages navigateur, bundle `dist/`, `vite.config.ts`), déchiffrement des clés, garde-fous (CSP, DOMPurify, ownership, WS deny-by-default, rate-limit, 410).
**Méthode :** lecture du code + greps ciblés + rejouement des gates (commandes en §4). Aucun fichier modifié par cette revue (read-only).
**Date :** 2026-12-01 · **Branche :** `feat/j8-sec-10`

## 1. Bilan

| Sévérité | Ouverts | Détail |
|---|---|---|
| CRITIQUE | **0** | — |
| HIGH | **0** | — |
| MEDIUM | 1 tracé | JWT de session en `localStorage` (hors périmètre backlog §7, owner + date dans `insight/recommandations-architecte.md`) |
| LOW | 3 tracés | voir §3 |

**Gate §9 : 0 CRITIQUE / 0 HIGH ouvert → GO.**

## 2. Constats de contrôle vérifiés (fichier:ligne)

- `backend/src/routes/llm-proxy.routes.ts:20-25` — `POST /api/llm/get-api-key` et `/get-all-api-keys` → **410** `CREDENTIALS_ENDPOINT_REMOVED` (payload contrat `domain/llm/llmProxyErrors.ts`), aucun secret renvoyé. Période de grâce 2026-11-30 → 2026-12-01, retrait définitif (documenté `Guides/Features/SECURITE/README.md` §6).
- `backend/src/services/llm/credentialVault.service.ts:64` — **seul appel** à `getDecryptedApiKey()` hors modèle/définition (`backend/src/models/LLMConfig.model.ts:88`). Cache scopé `userId:provider` TTL 60 s, purge on write/delete, audit `CredentialAccessAudit` sans valeur de clé. Gate `scripts/ci/guard-vault-only-decrypt.mjs` (self-test exit 1) bloque toute dérive.
- `backend/src/routes/llm-configs.routes.ts:76,127,226` — masquage depuis `apiKeyMaskedHint` stocké à l'écriture (`LLMConfig.setApiKey`, `buildMaskedHint` ≤ 4 cars, `maxlength: 24`) : **0 déchiffrement en lecture** (test `llm-configs-no-decrypt.test.ts`, spy `getDecryptedApiKey` non appelé). Repli constant 20 `•` pour docs legacy.
- `backend/src/routes/llm-credentials.routes.ts` — toutes les routes `requireAuth` + Zod + rate limiter ; réponses write-only (`maskedHint`), jamais de clé. Test anti-leak `anti-leak.routes.test.ts` : scan de toutes les réponses (corps + headers) sur canaries `sk-…/AIza…/xai-…/ghp_…`.
- `backend/src/routes/llm-completions.routes.ts:38` — `POST /completions` : `requireAuth` + `llmProxyRateLimiter` + contrat Zod avec garde-fou `hasForbiddenSecretKey` (400 si `apiKey` injecté dans le body) ; la clé n'existe que dans la portée de `streamChat(req, apiKey, signal)`.
- `backend/src/server.ts:78-103` — helmet CSP **Report-Only** (`reportOnly: true:81`) avec `reportUri: ['/api/csp-report']` (non durcie, conforme périmètre §7) ; `express-mongo-sanitize` ; montage `/api/llm/credentials`, `/api/llm/usage`, `/api/llm/completions`, `/api/llm` (proxy/410) en `server.ts:208-215`.
- Front — aucun appel direct fournisseur cloud (`guard-no-provider-fetch.mjs` PASS, self-test exit 1) ; aucun `localStorage` secret-like hors allowlist `utils/guestDataUtils.ts` (`guard-no-secret-localstorage.mjs` PASS) ; `services/arcLLMService.ts:130-140` : en mode authentifié (`auth_data_v1`), **aucune lecture** du stockage navigateur — credential Arc-LLM write-only via le vault ; guest = `sessionStorage` + wipe `pagehide` (`utils/guestDataUtils.ts`).
- Rendu LLM sanitizé : `guard-sanitized-render.mjs` PASS (tout `dangerouslySetInnerHTML`/`innerHTML` passe par `utils/sanitizeHtml.ts`).
- Build/deploy : `vite.config.ts:64` `sourcemap: false` ; 0 `*.map` dans `dist/` après build ; `anti-secret-bundle.mjs` PASS ; exclusion + vérification bloquante dans `deploy.yml` ; gate `guard-no-sourcemaps.mjs` (ci.yml build, release-artifacts.yml, security.yml).
- WebSocket : deny-by-default, `workspace:join` avec ownership check (`backend/src/websocket/WebSocketManager.ts:209-218`), `userId` uniquement depuis le JWT vérifié.
- Métriques usage : compteurs uniquement, schéma strict sans `cost`/contenu (`backend/src/models/LlmUsageMetric.model.ts`, test dédié) ; coût calculé côté client uniquement (`utils/llmPricing.ts`, panneau Bos read-only `components/bos/LlmUsagePanel.tsx`).
- CI : jobs `no-provider-fetch`, `sanitized-render`, `no-secret-localstorage`, `vault-only-decrypt`, `anti-secret-bundle` (+ sourcemaps + self-tests) dans `security.yml` ; job `semi-e2e-playwright` dans `ci.yml` (spec anti-leak navigateur rejouée en CI).

## 3. Réserves tracées (non bloquantes)

| Sévérité | Constat | Statut |
|---|---|---|
| MEDIUM | `utils/authSessionStorage.ts:13,28` — le JWT de session persiste en `localStorage` (`auth_data_v1`), exposé au XSS. Hors périmètre J8-SEC (backlog §7 : chantier cookie HttpOnly dédié). | Tracé, owner + date dans `insight/recommandations-architecte.md` |
| LOW | `backend/src/models/CloudConnectionProfile.model.ts:353,370` et `backend/src/services/userToolRun.service.ts:298` — enveloppes chiffrées propres (hors clés LLM), déchiffrées hors vault. Hors périmètre J8-SEC (le gate `guard-vault-only-decrypt` cible volontairement `apiKeyEncrypted`/`getDecryptedApiKey`). | Tracé (recommandations-architecte.md) |
| LOW | `backend/src/routes/llm-configs.routes.ts` (route legacy) accepte encore `apiKey` en écriture (chiffrée, write-only) — conservée pour compatibilité ; le chemin canonique est `POST /api/llm/credentials`. | Tracé (désactivation envisagée post-J8-SEC) |
| LOW | `connectSrc` CSP autorise `http://localhost:*`/`http://127.0.0.1:*` (Report-Only) — requis par la règle modèles locaux US-SEC-06 (loopback sans clé, validé client) ; à réévaluer si la CSP est durcie (hors périmètre). | Tracé (lié §7 durcissement CSP) |

## 4. Preuves rejouées (read-only, branche `feat/j8-sec-10`, 2026-12-01)

```bash
npx tsc --noEmit                                  # 0 erreur
cd backend && npx tsc --noEmit                    # 0 erreur
npx jest --runInBand                              # 104 suites / 764 tests OK
cd backend && MONGODB_URI=mongodb://127.0.0.1:27017/irdd-test npx jest \
  src/__tests__/llm-credentials.routes.test.ts src/__tests__/llm-completions.routes.test.ts \
  src/__tests__/llm-configs-no-decrypt.test.ts src/__tests__/anti-leak.routes.test.ts \
  src/__tests__/credential-vault.service.test.ts src/__tests__/LLMConfig.model.test.ts \
  src/__tests__/llm-usage --runInBand             # 9 suites / 62 tests OK (mongod 8.0.38 loopback)
npx playwright test tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts   # 2 tests OK
npm run format:changed                            # vert
npm run audit:workflow-architecture:strict       # OK (exit 0)
npm run build && node scripts/ci/anti-secret-bundle.mjs   # build OK, 0 *.map, PASS
node scripts/ci/guard-no-provider-fetch.mjs --self-test    # exit 1 attendu
node scripts/ci/guard-sanitized-render.mjs --self-test     # exit 1 attendu
node scripts/ci/guard-no-secret-localstorage.mjs --self-test # exit 1 attendu
node scripts/ci/guard-vault-only-decrypt.mjs --self-test   # exit 1 attendu
bash .vibe/hooks/anti-secret-scan.sh              # exit 0
```

Note environnement : `npm run ci:node25:runtime` exit 1 (sandbox Node v22.23.5 vs pin 24.22.1 — pré-existant, documenté `erreurs/2026-11-30-gates-preexistants-main.md`, identique sur `main`) ; 11 specs semi-e2e autres que la spec SEC échouent dans le sandbox chromium **à l'identique sur `main`** (environnemental, `erreurs/2026-12-01-us-sec-10-env-sandbox.md`).

## 5. Conclusion

Aucun CRITIQUE ni HIGH ouvert. Les contrôles zero-secret (410, vault seul déchiffreur, write-only, purge localStorage, proxy SSE seul canal cloud, locaux loopback sans clé, sanitisation, gates CI, anti-leak HTTP/navigateur/bundle) sont en place et testés. **Gate §9 du backlog : GO.**
