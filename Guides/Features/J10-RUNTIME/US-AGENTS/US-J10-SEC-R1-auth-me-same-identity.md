# US-J10-SEC-R1 — Correctif L2 : `/api/auth/me` doit retourner user et token de la MÊME identité (+ alignements L2 issus de la revue groupée)

**Référence de décision :** revue groupée point 5, PR #212 — avis @03 #issuecomment-8267077361 (probe reproductible) + @10 #issuecomment-8267075184 §3.1 ; arbitrage @09 #issuecomment-8267986634 (lot R1 du chantier point 5-bis). Base code : main `732fb8d` (PR #212 docs-only en parallèle).

**État d'avancement :** 📋 spec prête — à lancer en session Vibe locale. Branche : `vibe/sec-5bis-r1-<suffix>`. Handoff : débloque le solde du lot L2 et la levée définitive §4.3 (avec R2 + garde n°2).

## 1. Décision et objectif

- **Problème prouvé** : `passport-jwt` extrait **Bearer avant cookie** (`backend/src/middleware/auth.middleware.ts:28-30`), donc `req.user` vient du Bearer, mais `GET /api/auth/me` renvoie le **token du cookie** tel quel quand il est présent (`backend/src/routes/auth.routes.ts:223-238`). Probe @03 : `Bearer valide A + cookie valide B` → 200 avec `user.id = A` et `accessToken = B`. Le front stocke le couple tel quel (`contexts/AuthContext.tsx:149-160,314-327`) → **confusion identité/token**.
- **Objectif mesurable** : `/me` renvoie toujours `user` et `accessToken` issus de la **même** credential. Si Bearer et cookie sont tous deux présents et portent des identités différentes → **401 `AUTH_CREDENTIAL_MISMATCH`** (jamais de mélange). Bearer invalide + cookie valide → 401 (comportement actuel de l'extracteur, documenté).
- **Alignements L2 actés** (même lot) : (a) durée JWT défaut alignée sur le cookie — `JWT_EXPIRATION` défaut 24 h (`backend/src/config/environment.ts:59`) vs cookie 1 h (`utils/cookies.ts:54-79`) → **défaut applicatif ramené à `1h`** (cohérent `.env.example:12` ; refresh 7 j inchangé) ; (b) `authReadRateLimiter` déplacé **avant** `requireAuth` sur `GET /api/auth/me` (les 401 anonymes passent aussi par le limiter) ; (c) purge one-shot legacy des `llmConfigs` dans `user_settings_guest` localStorage (`utils/SettingsStorage.ts:54-93`) ; (d) `apiKey` non-string sur `POST /api/llm-configs` → **422 `API_KEY_INVALID_TYPE`** dédié (au lieu du 400 zod générique `validation.middleware.ts:32-38`) ; (e) si trivial : cleanup des branches legacy `setApiKey` après le garde 422, sinon dette tracée.
- **Ce que l'US ne fait pas** : pas d'évolution cookie-only (chantier séparé acté), pas de changement de contrat de réponse autre que l'alignement d'erreur (d), locks non touchés.

## 2. Agent responsable

- **Owner principal** : `@03-backend` (routes/middleware auth) + `@06-frontend` (AuthContext, storage).
- **Contributeurs** : `@02-securite` (revue owner bloquante — confusion identité = sujet sécurité), `@08-testeur-e2e`, `@09` (verdict).
- **Fichiers** : `backend/src/routes/auth.routes.ts`, `backend/src/middleware/auth.middleware.ts`, `backend/src/middleware/rateLimiter.ts`, `backend/src/config/environment.ts`, `backend/src/utils/cookies.ts`, `backend/.env.example`, `backend/src/routes/llm-configs.routes.ts`, `backend/src/middleware/validation.middleware.ts`, `utils/SettingsStorage.ts`, `contexts/AuthContext.tsx`, tests associés.

## 3. Analyse d'impact

- **Domaine** : contrat auth inchangé (additif) ; seul le comportement d'erreur change (401 mismatch + 422 type dédié).
- **Persistance** : aucune migration ; purge one-shot legacy côté navigateur uniquement (pattern `auth_data_v1` déjà en place).
- **API** : `GET /api/auth/me` inchangé en 200 (couple cohérent) ; 401 `AUTH_CREDENTIAL_MISMATCH` si Bearer/cookie distincts. `POST /api/llm-configs` : 422 `API_KEY_INVALID_TYPE` pour `apiKey` non-string.
- **Config** : `JWT_EXPIRATION` défaut `24h` → `1h` (documenté ; override env possible, tracé).
- **Sécurité** : ferme la confusion identité/token ; rate limiter couvre aussi les 401 anonymes sur `/me`. Aucun secret exposé.
- **Compatibilité** : les clients Bearer purs (scripts) continuent (refresh 7 j) ; les sessions navigateur passent par cookie. Non-régression : suites auth existantes + semi-E2E (A2.4, J10.US-J10-19 test 6 contexte anon, SEC.no-secret).
- **Documentation** : `recommandations-sec-l2-2026-12-31.md` à compléter ; formulation « zero-secret absolu » → « zero-secret navigateur renforcé (JWT lisibles par le JS via les corps de réponse tant que le contrat les porte) ».

## 4. Dépendances

- Lot L2 mergé (#209 `b009db9`) — base main courante incluant #209, #210, #211.
- Revue @02 owner **bloquante** avant merge (proposition courte en commentaire PR d'abord si changement de comportement > alignements actés ici).
- Aucun blocage externe. CI : 37 checks attendus verts au head.

## 5. Contrats et spécification fonctionnelle

- `GET /api/auth/me` : authentifie via l'extracteur (Bearer prioritaire, sinon cookie). Si les deux credentials existent et `jwt.sub`/identité diffèrent → 401 `AUTH_CREDENTIAL_MISMATCH`. Sinon 200 `{ user, accessToken }` où **`accessToken` = le token de la credential qui a authentifié** (jamais l'autre).
- `POST /api/llm-configs` : `apiKey` présent et non-string → 422 `API_KEY_INVALID_TYPE` (avant toute écriture, comme le 422 existant).
- Env : `JWT_EXPIRATION` défaut `1h`.
- Rate limiting : `authReadRateLimiter` avant `requireAuth` sur `GET /api/auth/me`.

## 6. Erreurs et politique de dégradation

| Cas | HTTP | Code | Comportement |
|---|---|---|---|
| Bearer A + cookie B (identités différentes) | 401 | `AUTH_CREDENTIAL_MISMATCH` | aucun stockage du couple mixte côté front (rejeter la réponse) |
| Bearer invalide + cookie valide | 401 | `UNAUTHORIZED` | extracteur Bearer prioritaire — documenté |
| Aucun credential | 401 | `UNAUTHORIZED` (passant par le limiter) | hydratation échoue proprement, `isLoading` gate |
| `apiKey` non-string | 422 | `API_KEY_INVALID_TYPE` | avant écriture |
| `/me` OK | 200 | — | `user.id` == `sub` du `accessToken` renvoyé (assertion test) |

## 7. UX et texte utilisateur

Aucun changement d'UI. i18n : message d'erreur 401 générique existant ; ajouter la clé `AUTH_CREDENTIAL_MISMATCH` (fr/en/es/de) au cas où affichée.

## 8. Plan d'implémentation

1. Branche `vibe/sec-5bis-r1-<suffix>` depuis main courante. Proposition courte en commentaire PR (comportement 401 mismatch + alignements) → revue @02 → code.
2. Backend : `/me` même-identité + 401 mismatch ; limiter avant requireAuth sur `/me` ; `JWT_EXPIRATION` défaut `1h` ; 422 `API_KEY_INVALID_TYPE`.
3. Front : rejeter un couple `/me` incohérent (assertion `user.id === decode(accessToken).sub`, sinon 401 côté client + refresh) ; purge one-shot `llmConfigs` guest.
4. Tests : unitaires (extracteur, /me A+B, A invalide+B valide, limiter ordre), routes (422 type), front (purge guest, rejet couple mixte), non-régression suites auth + semi-E2E existantes.
5. Docs : reco L2 complétée, §10 backlog, TODO, insight (≥1) évalué §10 avant merge.

## 9. Tests obligatoires

- Unitaire backend : extracteur Bearer>cookie ; `/me` Bearer A + cookie B → 401 `AUTH_CREDENTIAL_MISMATCH` ; Bearer invalide + cookie B → 401 ; cookie seul → 200 cohérent ; assertion identité `user.id === sub(accessToken)`.
- Routes : 422 `API_KEY_INVALID_TYPE` ; 401 passant par `authReadRateLimiter` (compteur incrémenté sur 401).
- Front : purge one-shot `user_settings_guest.llmConfigs` ; rejet couple mixte.
- Non-régression : suites auth (#209), semi-E2E A2.4 + J10.US-J10-19 + SEC.no-secret, Phase 3.

## 10. Livrables attendus

- PR dédiée (1 lot = 1 PR), ready-for-review au 1er push, CI 37 pass/1 skipping/0 fail au head.
- Revue @02 (owner) + verdict @09 en commentaire PR. Merge sur « Go pour N » uniquement.
- insight (règles : jamais de mélange identité/token ; vérifier les affirmations contre le code — probes reproductibles) + lignes §10/TODO + reco.
- Contrats additifs, locks non touchés, zero-secret navigateur non dégradé.

## 11. Définition de fini

- DoD §8 (QA manuelle, codes HTTP) : `GET /api/auth/me` avec cookie seul → 200 et `user.id` == `sub` du token cookie ; avec Bearer A + cookie B → **401 `AUTH_CREDENTIAL_MISMATCH`** ; sans credential → **401** ; `POST /api/llm-configs` avec `apiKey: 123` → **422 `API_KEY_INVALID_TYPE`** ; `apiKey: "sk-..."` → **422 `API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT`** (inchangé) ; aucune erreur console navigateur en parcours login→/me.
- CI verte au head ; revue @02 + verdict @09 ; merge autorisé.

## 12. Preuve de livraison

- Run CI au head (37/1/0), commentaires PR (revue @02, verdict @09), probes curl des codes §11, captures console navigateur vides.

## 13. Risques et rollback

- **Risque** : casser des clients Bearer purs si `JWT_EXPIRATION` 1h — mitigé par refresh 7 j ; si régression constatée, rollback du seul changement de défaut (env), le reste est indépendant.
- **Rollback** : branche PR revert simple (1 lot = 1 PR) ; aucune migration donc rollback trivial.
