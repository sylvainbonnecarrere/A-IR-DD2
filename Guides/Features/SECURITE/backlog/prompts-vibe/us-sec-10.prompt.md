# PROMPT VIBE — US-SEC-10 : cutover final, nettoyage, revue sécurité read-only `@10-securite-audit` et gate de clôture J8-SEC

> Nouvelle session Vibe sur A-IR-DD2. **US-SEC-10 = dernière US de J8-SEC** (dépend de US-SEC-00…09 toutes mergées sur `main`).
> Branche : `feat/j8-sec-10` depuis `main`. Commits logiques, une PR vers `main`. **Gate de clôture §9 du backlog à signer en fin de PR.**

Agents : `@09-architecte-applicatif` + `@02-securite` ; revue finale read-only par le subagent **`@10-securite-audit`**.

## Contexte à lire

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md` + `backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-10**, DoD §8, gate §9, §10 ; handoffs déposés par US-SEC-08/09
3. `backlog/us-sec-00-spec-contrats-llm-proxy.md`, `us-sec-02-spec-vault-credentials.md` (contrat credentials : `buildMaskedHint` ≤ 4 caractères)
4. Points de cutover connus :
   - `services/arcLLMService.ts` — reliquat `arc_llm_api_key` (revue PR #51) : après US-SEC-08 la clé guest est en `sessionStorage` ; en **authentifié**, Arc-LLM doit passer par le vault (`POST /api/llm/credentials` write-only) comme les autres providers cloud, jamais de lecture navigateur
   - `backend/src/routes/llm-configs.routes.ts` lignes ~78/137/242 : `config.getDecryptedApiKey()` appelé **juste pour masquer** → remplacer par l'indice masqué stocké à l'écriture (vault) — **le vault devient le seul déchiffreur** (insight-03 §1)
   - `backend/src/routes/llm-proxy.routes.ts` : 410 `CREDENTIALS_ENDPOINT_REMOVED` déjà en place sur `get-api-key*` (US-SEC-02) — vérifier tests + documenter la date de retrait
   - `vite.config.ts` `build` : poser `sourcemap: false` explicite ; `.github/workflows/deploy.yml` (~ligne 333 `cp -R dist/.`) : exclure `dist/**/*.map` du déploiement prod (insight-04 §3) + contrôle CI (anti-secret-bundle ou release-artifacts) si un `.map` apparaît
   - `scripts/ci/guard-no-provider-fetch.mjs` (US-SEC-05) : déjà bloquant sur tout appel direct fournisseur cloud côté front

## Mission

1. **Purge des clés résiduelles en `localStorage` côté front** + nouveau garde-fou `scripts/ci/guard-no-secret-localstorage.mjs` : interdire `localStorage.setItem/getItem` avec un nom de clé « secret-like » (`api_key`, `apikey`, `api-key`, `token`, `secret`, `sk-`, `AIza`, `xai-`, `ghp_`) hors allowlist documentée ; `--self-test` (exit 1 attendu) + script npm + job `security.yml`. Vérifier que `arc_llm_api_key` n'est plus jamais lu en `localStorage`.
2. **Vault = seul déchiffreur** : supprimer les 3 appels `getDecryptedApiKey()` de `llm-configs.routes.ts` (utiliser l'indice masqué/longueur stockée à l'écriture via le vault) + nouveau garde-fou `scripts/ci/guard-vault-only-decrypt.mjs` : `getDecryptedApiKey` / appels de déchiffrement interdits hors `credentialVault.service.ts` (et tests) ; `--self-test` + npm script + job `security.yml`.
3. **410 définitif** : confirmer `get-api-key*` → 410 avec payload contrat ; ajouter dans `Guides/Features/SECURITE/README.md` la période de grâce / date de retrait.
4. **Sourcemaps prod** : `sourcemap: false` explicite dans `vite.config.ts` + exclusion `dist/**/*.map` dans `deploy.yml` + contrôle (build + release-artifacts) qui échoue si un `.map` est présent.
5. **Nettoyage** : TODO/FIXME référençant les anciens chemins d'appel direct cloud côté front ; code mort des services providers legacy front si non supprimé en US-SEC-05 (le gate US-SEC-05 couvre déjà — vérifier) ; ne rien casser.
6. **Docs** : section « Security model » dans le `README.md` racine (zero-secret browser, vault write-only, proxy SSE, 410, modèles locaux loopback sans clé, guest sessionStorage + wipe, CSP Report-Only, gates CI) ; état final + preuves dans `Guides/Features/SECURITE/README.md` ; backlog : `État d'avancement` US-SEC-10 + clôture + ligne §10 pour l'évaluation de `insight-10`.
7. **Revue read-only finale** : invoquer `@10-securite-audit` (lecture seule) sur tout le diff J8-SEC + la codebase ; il dépose `Guides/Features/SECURITE/insight/insight-10-securite-audit.md` avec constats `fichier:ligne` + sévérité (CRITIQUE/HIGH/MEDIUM/LOW). Traiter tout CRITIQUE/HIGH avant clôture, ou tracer explicitement avec owner + date dans `insight/recommandations-architecte.md` (gate §9 : **0 CRITIQUE/HIGH ouvert**).
8. **Job CI semi-e2e Playwright** (insight-08 §1, avec `@04-cicd-installation`) : ajouter un job dans `.github/workflows/ci.yml` qui exécute `npx playwright install --with-deps chromium` puis `npx playwright test tests/fonctionnels/*.semi-e2e.spec.ts` — la spec anti-leak `tests/fonctionnels/SEC.no-secret-in-browser.semi-e2e.spec.ts` (US-SEC-09) doit être rejouée automatiquement en CI, pas seulement en local. Vérifier le webServer Playwright (build/dev Vite) et les timeouts.
9. **Mini panneau read-only métriques usage sur la page Bos** (revue PR #55) : consommer `GET /api/llm/usage/summary` (US-SEC-09, requireAuth, scopé userId) — compteurs par jour/provider/model + totaux ; le **coût est calculé côté client** à partir de `usage` + grille tarifaire (insight-09 §4 : jamais de `cost` stocké ni dans le chunk `usage`). Composant read-only simple, tests du mapping.

## Règles strictes

- Contrats `backend/src/domain/llm/` figés (ajouts rétrocompatibles uniquement, justifiés). Jamais de secret commité. Prettier vert. Pas de protection désactivée.
- `@10-securite-audit` est **read-only** (`disabled_tools` edit/write) : il ne corrige rien, il rapporte.
- Ne pas durcir la CSP (Report-Only conservé — US dédiée hors périmètre §7).

## Validation (à coller dans le rapport)

```bash
npx tsc --noEmit
cd backend && npx tsc --noEmit
npx jest --runInBand                                  # front complet
cd backend && npx jest src/__tests__/llm-credentials.routes.test.ts src/__tests__/llm-completions.routes.test.ts --runInBand   # Mongo requis, sinon CI
npm run format:changed
npm run audit:workflow-architecture:strict
npm run build && node scripts/ci/anti-secret-bundle.mjs
node scripts/ci/guard-no-provider-fetch.mjs --self-test
node scripts/ci/guard-sanitized-render.mjs --self-test
node scripts/ci/guard-no-secret-localstorage.mjs --self-test
node scripts/ci/guard-vault-only-decrypt.mjs --self-test
bash .vibe/hooks/anti-secret-scan.sh
```

## Livrables

1. Code + gates + docs sur `feat/j8-sec-10`, PR vers `main`, **gate §9 signé** (DoD §8 rejoué avec commandes exactes dans le rapport).
2. `insight/insight-10-securite-audit.md` déposé, 0 CRITIQUE/HIGH ouvert ; backlog §10 à jour ; `erreurs/` si pertinent.
