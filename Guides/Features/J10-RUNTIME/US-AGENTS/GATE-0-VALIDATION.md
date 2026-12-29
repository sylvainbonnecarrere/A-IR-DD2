# GATE-0-VALIDATION — Preuve de sortie du Gate 0 (configuration et vérité d'exécution)

**Gate 0 = VALIDÉ** quand ce fichier prouve les modes 1–2 en CI et valide le
contrat/documentation/diagnostic du mode 3. L'installation egress et la preuve
réseau staging restent volontairement des critères du Gate 3.
Règle de sortie (backlog EZIM) : *un opérateur identifie immédiatement le mode actif et peut refuser de lancer la
preuve Gate 1 si les handlers ou le Vault ne sont pas réellement câblés.* US : `US-EZIM-G0-01-...`. Base : main `4e351e7`.

Aucun secret dans ce rapport (masquer `ENCRYPTION_KEY`, `JWT_SECRET`, credentials vault, payloads webhook).
Le faux provider HTTP en CI est étiqueté « protocole » et ne vaut pas preuve de production.

## Mode 1 — DÉMONSTRATION / SIMULATION (fail-closed)

- Config : `J10_EFFECT_HANDLERS` absent ou `stub` ; worker embedded.
- Commandes :
  1. `npm --prefix backend run runtime:check -- --json` → `effectHandlers: "stub"`, `mode: "demo"`, exit 0 (cohérent démo).
  2. Backend démarré + connecté : `GET /api/j10/runtime/status` (US G1-04) → `label: "Simulation"`.
  3. Tenter `POST /api/j10/workflows/<id>/deployments/activate` → attendre **422 `RUNTIME_NOT_WIRED`**.
- Attendu : activation refusée 422 ; run forcé sur stub → `failed` (classe `security`), jamais `completed`.
- Résultat : ☑ conforme (CI) ☐ non conforme — preuves (US-EZIM-G0-01, branche `feat/ezim-g0-01`) :
  - job `j10-gate0-validation`, step « Mode démo — runtime:check stub cohérent, exit 0 » :
    `runtime:check --json` → `app.mode:"demo"`, `app.effectHandlers:"stub"`, `app.coherent:true`, exit 0 ;
  - test `j10-gate0-activate-guard.test.ts` (même job) : `POST .../deployments/activate` → **422 `RUNTIME_NOT_WIRED`** ;
  - job `j10-env-example-gate` : parité `J10_*` ↔ `.env.example` + zéro secret, PASS ;
  - `gh run view 50144454831 --log` (run CI vert au head `9d61f79`, job `J10 Gate 0 Validation`) — head : `9d61f79`
  - capture bandeau `automation-badge-not-wired` : ⏳ à remplir par l'opérateur.

## Mode 2 — LOCAL RÉEL (handlers wired + Credential Vault résolu)

- Config : `J10_EFFECT_HANDLERS=wired`, `J10_WORKER_MODE=embedded`, `J10_STORAGE_ROOT` writable, Mongo ≥ 6.0 (stack locale épinglée `mongo:6.0` ; ≥ 7.0 recommandé, et **requis en production** — seuil appliqué par mode depuis le 2026-12-29, cf. `erreurs/2026-12-29-runtime-bloque-mongo-version-seuil-local.md`), migration 010.
- Credential : vault de test (CI) ou **vrai provider** (poste opérateur) — référence vault uniquement dans les logs.
- Commandes :
  1. `runtime:check -- --json` → `effectHandlers: "wired"`, `mongo >= 7.0`, `migration010: true`.
  2. `GET /api/j10/runtime/status` → `label: "Runtime prêt"`.
  3. Publier (UI, G1-02) → 201 + `contentHash` 64 hex ; activer (UI) → 200 `status:"active"`, `runtimeWired:true`.
  4. Tester (bouton Lancer) → run `completed`, trace **sans `[j10-stub]`**.
- CI : job `j10-gate0-validation` (faux provider HTTP **étiqueté protocole**) — `gh run view <id> --log`.
- Opérateur : rejouer avec vrai provider cloud + credential Vault réel.
- Résultat : ☑ conforme (CI) ☐ conforme (opérateur, vrai provider) ☐ non conforme — preuves (US-EZIM-G0-01) :
  - job `j10-gate0-validation`, step « Mode local réel — wired + Mongo 8.0 + migration 010, exit 0 » :
    `J10_EFFECT_HANDLERS=wired runtime:check --json` → `app.mode:"local"`, `app.effectHandlers:"wired"`,
    `app.mongo.status:"ok"`, `mongo.version >= 7.0`, `migration010:true`, exit 0 ;
  - step « Mode prod incohérent » : `J10_WORKER_MODE=dedicated` sans `wired` → exit 1, problème `RUNTIME_NOT_WIRED` ;
  - test `j10-gate0-activate-guard.test.ts` : activation **200** `status:"active"` quand `wired` ;
  - run `completed` sans `[j10-stub]` avec vrais handlers câblés : job `j10-e2e-real-llm`
    (faux provider HTTP **étiqueté protocole**, `j10-21-real-llm.e2e.spec.ts`) ;
  - `gh run view 50144454831 --log` (mêmes run/job, steps « Mode démo », « Mode prod incohérent »,
    « Mode local réel — wired + Mongo 8.0 + migration 010 » et tests 422/200 tous verts).

## Mode 3 — PRODUCTION (contrat de configuration Gate 0)

- Config attendue : `J10_WORKER_MODE=dedicated` + process `worker:j10`,
  `J10_EFFECT_HANDLERS=wired`, Mongo ≥ 7.0, egress documenté et requis.
- Preuves Gate 0 :
  1. configuration exposée dans `.env.example` ;
  2. `runtime:check` reconnaît `mode: "prod"` ;
  3. mode `dedicated` sans `wired` échoue explicitement ;
  4. le process worker dédié et son snapshot de santé sont déjà implémentés et
     testés en CI.
- Preuves reportées au Gate 3 :
  - démarrer le worker dédié sur staging ;
  - observer une fraîcheur snapshot `< 15 min` ;
  - installer et vérifier l'egress avec les deux commandes séparées ;
  - rejouer le runbook réseau et le smoke réel.
- Résultat Gate 0 : ☑ conforme au périmètre — configuration, diagnostic et
  fail-closed prouvés au head `9d61f79`. La preuve staging reste un hold point
  explicite du Gate 3, pas un blocage du Gate 1.

## Verdict Gate 0

- 09 architecte applicatif : ☑ VALIDÉ — Gate 0 clôturé dans son périmètre.
- Réserve non bloquante pour G1 : la preuve staging/egress/worker longue durée
  est obligatoire au Gate 3.
- Gate 0 validé → lancer `US-EZIM-G1-01` et `US-EZIM-G1-06` en parallèle.
