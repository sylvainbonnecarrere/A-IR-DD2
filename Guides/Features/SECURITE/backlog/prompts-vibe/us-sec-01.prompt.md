# PROMPT VIBE — US-SEC-01 : purge des secrets du build + gate CI anti-secret dans `dist/` (J8-SEC)

> Colle ce prompt dans une **nouvelle session Vibe** sur le projet A-IR-DD2, **en parallèle** de la session US-SEC-00 (branches distinctes : celle-ci sur `feat/j8-sec-01`).
> Branche de travail : `feat/j8-sec-01` (PR vers `main`). Un commit pour cette US.

Tu es l'orchestrateur de l'US-SEC-01. Délègue à `@04-cicd-installation`, revue sécurité par `@02-securite` (et subagent `@10-securite-audit` read-only en fin d'US).

## Contexte à lire AVANT tout code

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md`
3. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — lire **US-SEC-01** (§2 règles, §4 ancrage, §8 DoD)

## Constats vérifiés (ne pas re-démontrer, les corriger)

- `vite.config.ts:51-53` : `define` grave `process.env.API_KEY` / `process.env.GEMINI_API_KEY` **en clair dans `dist/`** si présents dans `.env` racine.
- `services/llmService.ts` / `services/geminiService.ts` : lecture de `process.env.API_KEY` côté client (Gemini « sans clé saisie »).

## Mission

1. Supprimer les `define` secrets de `vite.config.ts` + toute lecture `process.env.*KEY` côté front ; ajouter un commentaire d'avertissement dans `vite.config.ts` (« jamais de secret ici, voir US-SEC-01 »).
2. Nettoyer `.env.example` racine : aucune clé fournisseur (mettre des placeholders vides + commentaire pointant vers le SettingsModal / `POST /api/llm/credentials`).
3. Créer `scripts/ci/anti-secret-bundle.mjs` : scan de `dist/` (après `npm run build`) pour patterns `sk-[A-Za-z0-9_-]{20,}`, `AIza[0-9A-Za-z_-]{20,}`, `xai-[0-9A-Za-z_-]{20,}`, `ghp_[0-9A-Za-z]{30,}`, `-----BEGIN … PRIVATE KEY-----` ; check aussi que `vite.config.ts` ne contient aucun `define` de clé ; `--self-test` façon `scripts/ci/audit-gate.mjs` (crée un faux secret temporaire dans un fichier de dist factice → attend exit 1 → nettoie). Exclusions documentées : chemins `tests/`, `fixtures`, `*.test.*`, `*.spec.*`, `*.snap`, `.env.example`.
4. Ajouter le job au workflow `.github/workflows/security.yml` (build front + `node scripts/ci/anti-secret-bundle.mjs`) + règle CI : échec si `process.env.*_KEY` référencé dans le code front (grep sur `services/ components/ hooks/ utils/ stores/ contexts/ App.tsx`).
5. Comportement transitoire documenté : tant que le proxy (US-SEC-03/05) n'est pas livré, Gemini se configure comme les autres providers (saisie manuelle de la clé) — à noter dans le README SECURITE §hors périmètre si besoin.

## Règles strictes

- Ne PAS toucher à `backend/src/routes/llm-proxy.routes.ts` ni aux services LLM front (US-SEC-02/03/05). Ne pas committer de secret (hook anti-secret actif).
- Ne jamais désactiver une protection pour faire passer un test.
- Un commit pour l'US, branche `feat/j8-sec-01`, PR vers `main`.

## Validation (à exécuter et coller dans le rapport)

```bash
npm run build                                   # dist/ produit
node scripts/ci/anti-secret-bundle.mjs          # exit 0
node scripts/ci/anti-secret-bundle.mjs --self-test   # exit 1 attendu sur faux positif contrôlé
npx tsc --noEmit                                # 0 erreur (front)
npm test -- --runInBand                         # suites front vertes (aucune régression liée au define)
npm run audit:workflow-architecture:strict
npm run audit:all
```

## Livrables à la clôture de l'US

1. Code + script + job CI commités, PR ouverte.
2. Backlog : renseigner `État d'avancement` de **US-SEC-01** (preuves, validations, revue `@02-securite` / `@10-securite-audit`) + bloc **`Handoff`** pour l'US suivante prévue sur cette branche (US-SEC-02 si enchaîné, sinon note de reprise).
3. Optionnel : `Guides/Features/SECURITE/insight/insight-04-cicd-installation.md`.
4. Toute erreur → `Guides/Features/SECURITE/erreurs/`.
