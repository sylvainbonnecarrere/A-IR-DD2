# US-EZIM-G0-01 — Standardiser les trois modes runtime (Gate 0)

**Référence décision :** `../backlog/j10-backlog-consolidation.md` §GATE 0 (EZIM-G0-01, owner 16, P0 bloquante).
Base code vérifiée : main `4e351e7`.

## 1. Décision et objectif

- **Problème réel prouvé** (AUDIT-E §5.3 ; vérifié au head) : `backend/.env.example` ne contient **aucune
  variable `J10_*`**, alors que le code lit `J10_EFFECT_HANDLERS` (`backend/src/services/j10/effectHandlersWiring.ts` ;
  activation refusée 422 `RUNTIME_NOT_WIRED` si non `wired` — `j10WorkflowDeployments.routes.ts:362,455`),
  `J10_WORKER_MODE` (`backend/src/services/j10/workerMode.ts`), `J10_WORKER_ID` (`backend/src/scripts/j10WorkerMain.ts:54`),
  `J10_STORAGE_ROOT` (`backend/src/config/environment.ts:75`). Le mode dans lequel tourne le runtime est donc implicite.
- **Objectif mesurable** : une installation suit les **trois modes sans lire le code** :
  1. **démonstration/simulation** (handlers stub, fail-closed : activation → 422 `RUNTIME_NOT_WIRED`, run prod sur stub → `failed`/`security`) ;
  2. **local réel cloud + Credential Vault** (`J10_EFFECT_HANDLERS=wired`, worker embedded) ;
  3. **production** (`J10_WORKER_MODE=dedicated` + process `worker:j10`, egress contrôlé, Mongo ≥ 7.0) ;
  plus une **commande de diagnostic** (`runtime:check`) qui distingue runtime stub / prêt / non prêt.
- **Ce que l'US ne fait pas** : aucune nouvelle fonctionnalité runtime ; aucun changement de default ;
  ne présente jamais un run simulé comme preuve de production ; la preuve réseau egress complète reste au Gate 3.

## 2. Agent responsable

- **Owner principal** : `@16-runtime-engine-specialist`.
- **Contributeurs** : `@04-cicd-installation` (CI, guard, runbooks), `@10-securite-audit` (relecture zero-secret),
  `@08-testeur-e2e` (preuve de sortie Gate 0), `@09-architecte-applicatif` (ADR si un default change).
- **Fichiers sous responsabilité** : `backend/.env.example`, `backend/scripts/runtime/check-runtime.cjs` +
  `runtime-utils.cjs`, `backend/src/config/environment.ts` (commentaires des defaults, pas de changement de valeur),
  `backend/package.json` (scripts), `scripts/ci/guard-env-example.mjs` (nouveau), `.github/workflows/ci.yml`,
  `Guides/Features/J10-RUNTIME/README.md`, `runbook-j10-03.md` §7.1, `runbook-j10-12-egress.md`, `US-AGENTS/GATE-0-VALIDATION.md`.

## 3. Analyse d'impact

- **Domaine** : aucun. **Contrats** : aucun (docs + outillage).
- **Persistance MongoDB** : lecture seule (version serveur, migration 010).
- **API** : aucune route modifiée.
- **Stores/UI** : aucun (le bandeau `runtimeWired` / `automation-badge-not-wired` existe déjà — US-J10-21).
- **Sécurité** : `.env.example` = placeholders uniquement (`change-me-…`) ; guard interdit toute valeur ressemblant
  à un secret (`sk-`, `-----BEGIN`) dans `.env.example` ; guard vérifie que chaque `process.env.J10_*` du backend est
  documenté dans `.env.example`.
- **Compatibilité** : 100 % additif.
- **Configuration/installation** : cœur de l'US — tableau variables × 3 modes × comportement × commande de preuve.
- **Documentation** : `runtime:check` / `runtime:scan` et leurs limites documentées (scan = images sandbox, pas preuve de config applicative).
- **Tests** : guard self-test, `runtime:check --json` schema, parsing env inchangé.

## 4. Dépendances

- US prérequises : aucune (première US du jalon EZIM). Gates prérequis : aucun.
- Composants réutilisés : `check-runtime.cjs`/`runtime-utils.cjs` (`inspectDockerState`, `runCommand`), `workerMode.ts`,
  `effectHandlersWiring.ts`, `environment.ts`, pattern guards `scripts/ci/guard-*.mjs` (self-test exit 1).
- Dépendances externes autorisées : aucune.

## 5. Contrats et spécification fonctionnelle

- **Entrées** : `backend/.env` optionnel ; variables documentées :
  - `J10_EFFECT_HANDLERS` : absent/`stub` (démo, fail-closed) ou `wired` (réel) ;
  - `J10_WORKER_MODE` : `embedded` (défaut hors prod) | `dedicated` (prod, process `worker:j10`) ;
  - `J10_WORKER_ID` : optionnel (défaut généré) ;
  - `J10_STORAGE_ROOT` : racine `RunWorkspace` (défaut `backend/storage/j10`).
- **Sorties** : `runtime:check` (+ `--json`) rapporte `mode` (démo/local/prod), `effectHandlers` (stub|wired),
  `workerMode`, `storageRoot` (résolu, writable), `mongo` (version, ≥ 7.0 attendu en prod), `migration010` (bool),
  docker/trivy si dispo. Exit 0 si cohérent avec le mode déclaré, 1 sinon (ex. `dedicated` sans `wired` → exit 1 avec message).
- **États / transitions** : aucun état persistant ; lecture seule.
- **Invariants** : aucun secret dans `.env.example` ; defaults inchangés ; fail-closed conservé (stub prod → échec explicite).
- **Ownership** : `.env.example` modifiable uniquement avec guard vert.
- **Idempotence/concurrence** : scripts read-only, rejouables.
- **Rétention/versionnement** : doc versionnée avec le dépôt.
- **Payloads API** : aucun.

## 6. Erreurs et politique de dégradation

| Cas | Détection | Code HTTP métier | État persistant | Action UI | Retryable | Journalisation |
|---|---|---|---|---|---|---|
| `J10_*` dans le code mais absent de `.env.example` | guard CI grep | — (CI échoue) | aucun | — | non | log guard + variable |
| Valeur `.env.example` ressemblant à un secret | guard pattern | — (CI échoue) | aucun | — | non | log guard |
| Config incohérente (dedicated sans wired) | `runtime:check` compare | exit 1 | aucun | rapport CLI | oui après correction | warn structuré |
| Mongo < 7.0 ou migration 010 absente (mode prod) | check lit version + index | exit 1 | aucun | runbook | oui | warn |
| `J10_STORAGE_ROOT` non writable | sonde écriture/suppression | exit 1 | aucun | runbook | oui | error path résolu |
| Docker/trivy absent hors CI | `inspectDockerState` | exit 0 dégradé | aucun | — | oui | info |

Jamais de succès si une sonde échoue en mode prod déclaré ; aucun broad catch silencieux.

## 7. UX et texte utilisateur

- Parcours débutant : README → « Trois modes runtime » → copier-coller `.env.example` adapté → `runtime:check`.
- Expert : `runtime:check --json` intégrable à un healthcheck.
- États visibles : rapport lisible (mode + wiring + worker + storage + mongo + migration).
- Messages : ex. « Mode production déclaré mais `J10_EFFECT_HANDLERS != wired` → activation bloquée (422 `RUNTIME_NOT_WIRED`) ».
- i18n : aucune clé CLI ; si un écran affiche le mode (US-EZIM-G1-04), clés dans les 8 locales `i18n/*.ts`.
- Backend indisponible : N/A (CLI ne contacte pas l'API).

## 8. Plan d'implémentation

1. **Config** (`@16`+`@04`) : bloc `J10_*` commenté par mode dans `backend/.env.example`.
2. **Diagnostic** (`@16`) : `runtime:check` rapporte les 3 modes + `--json` + exit codes ; `environment.ts` commenté.
3. **Guard CI** (`@04`) : `guard-env-example.mjs` + self-test + job `ci.yml`.
4. **Docs** (`@04`+`@09`) : section 3 modes, limites de `runtime:scan`, liens runbooks.
5. **Preuve Gate 0** (`@08`) : remplir `GATE-0-VALIDATION.md` (3 modes, captures nettoyées).
6. **Tests** (`@05`) : guard, check --json, parsing env.

## 9. Tests obligatoires

- Unitaires : parsing `workerMode.ts`/`effectHandlersWiring.ts` inchangé (valeurs invalides → défaut sûr).
- Guard : exit 0 au head ; exit 1 si variable supprimée (self-test).
- `runtime:check --json` : champs `mode/effectHandlers/workerMode/storageRoot/mongo/migration010` présents ; exit code attendu.
- Non-régression : batch tests config backend ; hygiene ; prettier fichiers modifiés.
- Adverse : `.env.example` vidé → guard exit 1 ; secret-like dans `.env.example` → guard exit 1.

## 10. Livrables attendus

- `backend/.env.example` (bloc `J10_*`, 3 modes), `check-runtime.cjs`/`runtime-utils.cjs` (rapport 3 modes + `--json`),
  `scripts/ci/guard-env-example.mjs` + job `ci.yml`, docs 3 modes + limites `runtime:scan`,
  `US-AGENTS/GATE-0-VALIDATION.md` rempli, tests, ADR si default change (sinon note « aucun default changé »), insight §10.

## 11. Définition de fini

- [ ] `.env.example` couvre 100 % des `process.env.J10_*` (guard vert + self-test).
- [ ] `runtime:check` distingue stub/prêt/non prêt, exit 1 sur config prod incohérente.
- [ ] Une installation suit les 3 modes sans lire le code (relecture opérateur).
- [ ] Aucun secret dans commandes/logs ; aucun default changé sans ADR ; aucune route/contrat/store modifiés.
- [ ] `GATE-0-VALIDATION.md` rempli (3 modes prouvés) → **Gate 0 VALIDÉ** par 09.
- [ ] CI verte au head PR ; PR ready 1er push ; DoD §8.

## 12. Preuve de livraison

- `grep -o 'process.env.J10_[A-Z_]*' -r backend/src | sort -u` vs `grep 'J10_' backend/.env.example` → 1:1.
- `npm --prefix backend run runtime:check -- --json` (sortie jointe) ; `node scripts/ci/guard-env-example.mjs` exit 0.
- `gh pr checks <N>` pass/skipping au head. `GATE-0-VALIDATION.md` : verdict 3 modes.
- Passage US suivante : G0-01 merge → Gate 0 validé → lancer `US-EZIM-G1-01`.

## 13. Risques et rollback

- **Risque** : opérateur copie `.env.example` tel quel et croit être en prod → mitigé : démo par défaut + `runtime:check` explicite.
- **Risque sécurité** : placeholder pris pour un secret → placeholders `change-me-…` + guard anti-secret.
- **Rollback** : 100 % docs/scripts → revert du commit, aucun état persistant.
- **Détection** : guard CI + `runtime:check` local ; drift = guard rouge.
