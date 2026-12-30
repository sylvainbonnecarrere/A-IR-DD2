# SECURITE / synthèse des insights J8-SEC (post-clôture, 2026-12-02)

Jalon **J8-SEC clôturé** (2026-12-01, gate §9 du backlog signé GO, 0 CRITIQUE/HIGH). Ce fichier est
l'unique synthèse des insights déposés pendant le chantier ; chaque décision est consignée dans le
`## 10. Historique des revues d'insights` du backlog
(`backlog/sec-zero-secret-browser-backlog.md`). Les fichiers `insight-*.md` individuels et le
dossier `erreurs/` ont été supprimés après consolidation (leurs leçons figurent au §10).

**Tracker vivant des réserves ouvertes :** `insight/recommandations-architecte.md` (réserves
MEDIUM/LOW de la revue `@10-securite-audit` US-SEC-10, avec owner + date — dont le JWT de session
en `localStorage`, hors périmètre J8-SEC).

## insight-03-backend (US-SEC-02/03/04)

- **Décision :** vault = seul déchiffreur intégré en US-SEC-10 ; `maskedHint` stocké à l'écriture ;
  mapping registre↔persistance intégré en US-SEC-03 ; 410 sans `requireAuth` validé tel quel ;
  divergences spec↔code (Qwen, Kimi), `fileContent` Mistral et canal `thinking` arbitrés
  (US-SEC-03b/05 ou reportés J9-LLM).
- **Où c'est parti :** US-SEC-03, US-SEC-03b, US-SEC-04, US-SEC-05, US-SEC-10 ; multimodal
  `contentParts` et `reasoning_content` DeepSeek reportés à `J9-LLM`.

## insight-04-cicd-installation (US-SEC-01)

- **Décision :** exclusions du scan `dist/` et extension du gate HTTP prises en compte (US-SEC-09
  couvre les réponses HTTP) ; sourcemaps prod exclues du déploiement en US-SEC-10.
- **Où c'est parti :** `scripts/ci/anti-secret-bundle.mjs`, job `anti-secret-bundle`
  (`.github/workflows/security.yml`), `vite.config.ts` `sourcemap: false`, gates
  `guard-no-sourcemaps.mjs`.

## insight-06-frontend (US-SEC-08)

- **Décision :** point d'entrée unique `guestDataUtils` + grep CI `guard-no-secret-localstorage.mjs`
  intégrés en US-SEC-10 ; `sessionStorage` = garantie principale (pas de logique de restauration) ;
  `wipeGuestData` nettoie les deux stockages au login/logout, prouvé en e2e US-SEC-09 ; reliquat
  Arc-LLM en mode authentifié passé en write-only via le vault en US-SEC-10.
- **Où c'est parti :** US-SEC-08, US-SEC-09, US-SEC-10.

## insight-08-testeur-e2e (US-SEC-09)

- **Décision :** semi-e2e Playwright câblés dans `ci.yml` (job `semi-e2e-playwright`) en US-SEC-10,
  avec `@04-cicd-installation` — la spec anti-leak `SEC.no-secret-in-browser` est rejouée en CI ;
  pas de duplication du scan `dist/` dans le spec navigateur (gate bundle déjà couvrant) ; métriques
  = compteurs uniquement, jamais de `cost`.
- **Où c'est parti :** US-SEC-10, job `semi-e2e-playwright` dans `ci.yml`.

## insight-09-architecte-applicatif (US-SEC-00)

- **Décision :** garde-fou 400 `hasForbiddenSecretKey`, golden tests dès le pilote et
  `registry.list()` intégrés en US-SEC-03 ; pas de `cost` dans le chunk `usage` (coût calculé côté
  métrique Bos) ; `contentParts` multimodal reporté J9-LLM ; env npm≥11/Node 24 documenté.
- **Où c'est parti :** US-SEC-03, US-SEC-09, US-SEC-10 ; J9-LLM pour le multimodal.

## insight-10-securite-audit (US-SEC-10)

- **Décision :** revue read-only finale validée — 0 CRITIQUE / 0 HIGH ouvert, gate §9 signé GO ;
  les réserves MEDIUM/LOW restent tracées avec owner + date dans
  `insight/recommandations-architecte.md`.
- **Où c'est parti :** gate §9 du backlog, `insight/recommandations-architecte.md`.

## Leçons des erreurs du chantier (dossier `erreurs/`, supprimé)

Consignées au §10 du backlog : pattern retenu `res.on('close')` + `!res.writableEnded` pour
détecter l'abort client (jamais `req.on('close')` sur Node ≥ 16) ; faux positif CodeQL
`cleartext-storage` en test (valeurs littérales, jamais de template teinté) ; environnement sandbox
Node 22/npm 10 (`npm ci` exige npm ≥ 11, `ci:node25:runtime` exige Node 24.22.1 pinné) ;
`node_modules` local périmé après `git pull` (relancer `npm ci`) ; advisories cross-spawn /
engine.io corrigés sur `main` par overrides (jamais d'allowlist sur un advisory actif) ; front =
`import.meta.env.VITE_*` uniquement (jamais `process.env.*` hors guard Jest).
