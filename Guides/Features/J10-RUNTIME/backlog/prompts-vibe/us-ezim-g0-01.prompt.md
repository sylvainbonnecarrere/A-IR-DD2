# Prompt Vibe — US-EZIM-G0-01 : standardiser les trois modes runtime (Gate 0 EZIM)

> **GO conditionnel reçu (2026-12-17)** : Gate 0 UNIQUEMENT — **aucun code Gate 1** avant validation
> consignée dans `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-0-VALIDATION.md`.
> Branche : `feat/ezim-g0-01` depuis `main` (head `af09b26`, propre).
> Agents : **`@16-runtime-engine-specialist`** (lead) + **`@04-cicd-installation`** + **`@10-securite-audit`**
> (revue zero-secret avant merge) + **`@08-testeur-e2e`** (job de preuve CI). Arbitre : `@09`.
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G0-01-standardiser-trois-modes.md`
> (lire EN ENTIER — ses 13 sections sont le CDC). Décision : `backlog/j10-backlog-consolidation.md` §GATE 0
> (EZIM-G0-01, P0 bloquante) + §2 règles + §4 décisions tranchées.

## 0. Analyse préalable obligatoire (avant tout code)

Lire d'abord, dans cet ordre :
1. `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G0-01-standardiser-trois-modes.md` (13 sections) ;
2. `backlog/j10-backlog-consolidation.md` §GATE 0 / §2 / §4 ;
3. `audit-livraison/AUDIT-E-ARCHI-ROADMAP-apres-J10.md` §4.2/§4.4 limites + §5.3 ;
4. Le code actuel : `backend/.env.example` (aucun `J10_*` aujourd'hui), `backend/src/config/environment.ts:75`
   (`J10_STORAGE_ROOT`), `backend/src/services/j10/workerMode.ts` (`J10_WORKER_MODE`),
   `backend/src/services/j10/effectHandlersWiring.ts` (`J10_EFFECT_HANDLERS`),
   `backend/src/scripts/j10WorkerMain.ts:54` (`J10_WORKER_ID`), `backend/src/routes/j10WorkflowDeployments.routes.ts:362,455`
   (422 `RUNTIME_NOT_WIRED`), `backend/scripts/runtime/check-runtime.cjs` + `runtime-utils.cjs`,
   le pattern des guards dans `.github/workflows/ci.yml` (ex. `guard-gateway-egress` ~lignes 553-557 : step `run` +
   step self-test inversé), `backend/README.md` (sections Commandes/Documentation), `backend/package.json` (scripts `runtime:*`).

**Règle d'arrêt** : si l'analyse fait découvrir qu'un **contrat ou un default doit changer**, STOP — écrire un ADR
court (format §5 du backlog consolidation : problème/décision/alternatives/impacts/risques/preuve) et
signaler à `@09` ; sinon aucun changement de contrat ni de default n'est attendu dans cette US.

## 1. Mission (fichiers précis)

1. **`backend/.env.example`** : bloc `J10_*` documenté, organisé par **3 modes** (démo/simulation · local réel
   cloud+Vault · production worker dédié+egress) : `J10_EFFECT_HANDLERS` (absent/`stub` vs `wired` + conséquence
   422 `RUNTIME_NOT_WIRED`), `J10_WORKER_MODE` (`embedded` défaut hors prod / `dedicated` prod + process
   `worker:j10`), `J10_WORKER_ID` (optionnel), `J10_STORAGE_ROOT` (défaut `backend/storage/j10`, droits requis).
   Placeholders `change-me-…` uniquement — **zéro secret**, aucune valeur ressemblant à une clé.
2. **`backend/scripts/runtime/check-runtime.cjs` + `runtime-utils.cjs`** : étendre `runtime:check` (et `--json`)
   pour rapporter la **configuration applicative** en plus des images existantes : `mode` (démo/local/prod
   déduit des env), `effectHandlers` (stub|wired), `workerMode`, `storageRoot` (résolu + sonde d'écriture),
   `mongo` (version + `migration010` si `MONGODB_URI` dispo — ping court, sinon `unknown`, non bloquant hors prod),
   docker/trivy. Exit 0 si cohérent avec le mode déclaré, **exit 1 sinon** (ex. `J10_WORKER_MODE=dedicated` sans
   `wired`). Comportement images existant conservé (rétrocompatible).
3. **`backend/src/config/environment.ts`** : commentaires documentant les defaults — **aucune valeur changée**.
4. **Nouveau guard `scripts/ci/guard-env-example.mjs`** : (a) chaque `process.env.J10_[A-Z_]*` trouvé dans
   `backend/src` doit apparaître dans `backend/.env.example` ; (b) `.env.example` ne doit contenir aucune valeur
   ressemblant à un secret (`sk-`, `-----BEGIN`, etc.) ; self-test (`--self-test` → exit 1 sur fixture fautive).
   Câbler dans `.github/workflows/ci.yml` selon le pattern guard existant (step `run` + step self-test inversé).
5. **Docs** : section « Trois modes runtime » dans `Guides/Features/J10-RUNTIME/README.md` et `backend/README.md`
   (tableau variables × modes × comportement × commande de preuve), limites de `runtime:scan` (images sandbox,
   PAS preuve de config applicative), liens `runbook-j10-03.md` §7.1 et `runbook-j10-12-egress.md`.
6. **Job CI `j10-gate0-validation`** dans `ci.yml` (service `mongo:8.0`, build backend) : (a) sans `wired` →
   `POST .../deployments/activate` attendu **422 `RUNTIME_NOT_WIRED`** ; (b) `J10_EFFECT_HANDLERS=wired` + credential
   vault de test + faux provider HTTP local **étiqueté « protocole »** dans le rapport → activate 200, run manuel
   `completed`, trace **sans `[j10-stub]`**.
7. **`US-AGENTS/GATE-0-VALIDATION.md`** : remplir les sections prouvables en CI (commandes exactes + sorties
   attendues + lien `gh run view <id> --log`) ; les sections **mode prod / opérateur staging restent marquées
   « ⏳ à remplir par l'opérateur »** — ne jamais inventer une preuve.
8. **Tests** : `backend/src/__tests__/runtime-check-report.test.ts` (schéma `--json`, exit codes, mongo absent non
   bloquant hors prod) ; self-test du guard ; parsing env (`workerMode.ts`, `effectHandlersWiring.ts`) inchangé.
9. **Insight** : `insight/insight-19-ezim-g0-01-trois-modes-runtime.md` (règles notées : parité env↔code via guard,
   fail-closed stub conservé, `runtime:scan` ≠ preuve de config applicative, 3 modes = démo par défaut).
10. **`US-AGENTS/README.md`** : statut `US-EZIM-G0-01` → « en cours ».

## 2. Hors scope (ne PAS faire)

Aucun code Gate 1 (edges canvas, UI release/activate/deactivate, route `deactivate`, triggers UI/armed, statut
runtime UI, parcours E2E G1-05, contrat ArtifactRef G1-06). Pas de changement de default. Pas de `V2AgentNode`.
Pas de modification des routes J10 existantes. `runtime.yml` inchangé. `.env` réel jamais commité.

## 3. Règles de livraison (inchangées + EZIM)

- Branche `feat/ezim-g0-01` depuis main ; **PR ready for review dès le 1er push** (jamais draft) ; `gh pr checks <N>`
  tous pass/skipping au head avant de déclarer « livré » ; **jamais de push direct sur main** ; commits via
  `git commit -F <fichier heredoc>` ; titre/body de PR via fichiers `/tmp` en heredoc quoted.
- Prettier sur **chaque fichier modifié** (`npx prettier --write <fichiers>` depuis la racine ; config
  `.prettierrc.json` tabWidth 2 — le gate `format:changed` checke le fichier entier modifié ; `runtime-utils.cjs`
  est déjà conforme depuis #132, ne pas le dégrader).
- `tsc` 0 (back si touché), **tous les guards PASS** (y compris le nouveau), audit 0 root+backend, lockfile dual
  npm ci OK, hygiene stable. Tests négatifs systématiques + relecture adverse non-auteur.
- Zéro secret dans `.env.example`, logs, captures, rapports (masquer `ENCRYPTION_KEY`, `JWT_SECRET`, refs vault).
- `returnDocument: 'after'`, jamais `new:`. Contrats: additif optionnel sans défaut zod (ici aucun changement de
  contrat prévu). Sandbox Node 22 : `npx --yes npm@11 ci` (jamais npm 10 qui wipe `node_modules` en échec) ; jest
  back en **batches ciblés** avec mongodb-memory-server lancé **dans le même appel** (runner `.mjs` dans
  `backend/`, URI passée en env) ; pas de daemon docker (check sans docker = dégradé propre) ; la CI (Node
  24.22.1) fait autorité — ne pas toucher au pin.
- ≥1 insight. DoD §8 : déclarer les QA manuels (3 configs × `runtime:check` + sorties attendues).

## 4. QA manuels à déclarer (DoD §8)

1. Mode démo : `runtime:check` → `stub` ; `POST .../deployments/activate` → **422 `RUNTIME_NOT_WIRED`** ;
   run forcé sur stub → `failed` (classe `security`), jamais `completed`.
2. Mode local réel (`wired`) : `runtime:check -- --json` → `effectHandlers:"wired"`, `mongo>=7.0`,
   `migration010:true` ; activate 200 ; run `completed` sans `[j10-stub]` (CI: provider test étiqueté protocole ;
   opérateur: vrai provider + Vault réel).
3. Mode prod (opérateur, staging) : `worker:j10` + snapshot métriques < 15 min via `GET /api/j10/admin/metrics` ;
   egress `sudo backend/docker/gateway-egress-setup.sh` **puis** `sudo ... --check` (deux commandes séparées).
   → consignés dans `GATE-0-VALIDATION.md` (verdict Gate 0 donné par `@09`).
