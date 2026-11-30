# Insight — `04-cicd-installation` (US-SEC-01, J8-SEC)

Date : 2026-11-30 · Branche : `feat/j8-sec-01`

## Ce qui a été posé

- Gate CI `scripts/ci/anti-secret-bundle.mjs` (job `anti-secret-bundle` dans `.github/workflows/security.yml`) : scan de `dist/` après `npm run build` (patterns `sk-…`, `AIza…`, `xai-…`, `ghp_…`, `gho_…`, `github_pat_…`, `-----BEGIN … PRIVATE KEY-----`), check que `vite.config.ts` ne contient aucun `define` de clé, règle front « aucun `process.env.*(KEY|SECRET|TOKEN|PASSWORD)` » sur `services/ components/ hooks/ utils/ stores/ contexts/ config/ App.tsx index.tsx`, et contrôle que `.env.example` racine ne contient aucune affectation de secret non vide. `--self-test` façon `audit-gate.mjs` : faux secret `sk-…` dans un `dist/` factice → exit 1 attendu, puis nettoyage.
- Purge du `define` `process.env.API_KEY` / `GEMINI_API_KEY` dans `vite.config.ts` (gravait la clé en clair dans `dist/`) + commentaire d'avertissement ; `.env.example` racine créé avec placeholders vides pointant vers SettingsModal / `POST /api/llm/credentials`.

## Pistes d'amélioration (non bloquantes)

- **Faux positifs du scan `dist/`** : si des fixtures embarquées contiendraient volontairement des clés factices, les exclure explicitement (liste documentée dans l'en-tête du script : `tests/`, `fixtures`, `*.test.*`, `*.spec.*`, `*.snap`, `.env.example`, `*.md`). Ne jamais élargir la liste sans revue `@02-securite`.
- **Extension du gate** : le même script pourrait scanner les réponses HTTP (US-SEC-09) et les logs de build ; garder un seul binaire de gate mais des scopes séparés (`--dist`, `--skip-dist` déjà prévus).
- **Sourcemaps** : `dist/**/*.map` est scanné comme le reste du bundle — si un jour les sourcemaps de prod sont publiées, elles doivent rester exclues du déploiement (pas seulement du scan).
- **Régressions template** : si `vite.config.ts` est régénéré par un générateur, le check `define` du script attrape la réapparition d'une clé — compléter par un test lint si un template existe.
