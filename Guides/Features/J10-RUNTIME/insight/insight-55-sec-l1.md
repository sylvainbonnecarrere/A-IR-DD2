# Insight-55 — LOT L1 sécurité : refus `apiKey` sur llm-configs + auth routes locales

**Contexte :** chantier point 5 @09 (L1-L4/H6), lot L1 = 3a + 3b, une PR.
Branche `vibe/sec-l1-2026-12-31`. Voir `backlog/recommandations-sec-l1-2026-12-31.md`.

## §10 — Règles notées (réutilisables)

### 1. Refuser un champ legacy : code d'erreur stable, refusal AVANT écriture

- 3a : `apiKey` refusé sur `POST /api/llm-configs` → **422**
  `API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT`, **avant toute écriture** (rien
  n'est créé/modifié). Le schéma zod garde le champ (pour détecter la présence)
  — ne pas le retirer du schéma sinon zod le strip silencieusement et le refus
  devient impossible à détecter.
- **Tests de migration** : les tests qui posaient la clé via l'ancienne route
  basculent sur le **chemin canonique** (vault `setCredential` / POST
  `/api/llm/credentials`) pour préserver leur intention (masquage sans
  déchiffrement, anti-leak), + assertions explicites du refus 422.
- **Front déjà conforme** : vérifier par grep que le client ne poste pas le
  champ refusé (`llmConfigService` : write-only via `/credentials` ✓).

### 2. optionalAuth → requireAuth : mocker le middleware dans les tests de route

- 3b : routes endpoints locaux en `requireAuth`. Les tests de route existants
  (sans token) cassent → **mocker `requireAuth` en pass-through** (user factice)
  dans le fichier de tests de proxy, et couvrir le **401 avec le middleware
  RÉEL** dans un fichier dédié sans mock (`local-endpoints-auth.test.ts`).
- Pattern : `app.use(passport.initialize())` + import du middleware (enregistre
  la strategy JWT) ; token invalide → 401 sans toucher Mongo.

### 3. Variable env obligatoire en mode dedicated : fail-closed au bootstrap

- Politique pure testable (`assertLocalEndpointsAuthEnv(env)`) + appel au
  bootstrap `server.ts` : log + `process.exit(1)` si `dedicated` sans
  `LOCAL_ENDPOINTS_REQUIRE_AUTH=true`. `resolveJ10WorkerMode` résout aussi
  `dedicated` depuis `NODE_ENV=production` — tester ce cas.
- **Gate env.example** : étendre `ENV_ACCESS_RE` pour couvrir la nouvelle
  variable (`LOCAL_ENDPOINTS_REQUIRE_AUTH`) + documenter dans `.env.example`.
  **Piège d'édition** : ne pas générer de regex avec du shell/Python — un `\b`
  Python produit un backspace brut (0x08) et casse la gate en silence ; utiliser
  l'outil edit et re-vérifier `--self-test` (exit 1 = dérives bloquées).

### Leçons

- DoD §8 documenté avec codes HTTP exacts (422 + code, 401, exit 1) — faciliter
  la QA manuelle @09 et la revue @02.
- Signaler les impacts clients possibles (guest local-LLM 401) dans les
  recommandations plutôt que de les corriger hors scope du lot.
