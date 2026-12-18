# Insight 22 — US-EZIM-G1-04 : rendre le runtime réel explicitement installable et visible (Gate 1)

**Date :** 2026-12-18 · **Auteur :** @16-runtime-engine-specialist · **Gate :** 1 (P0 bloquante)

## Règles notées

1. **Un seul flag de vérité, trois couches d'affichage** : l'endpoint
   `GET /api/j10/runtime/status` lit `isJ10EffectHandlersWired()` — **la même source**
   que le garde d'activation `422 RUNTIME_NOT_WIRED` et que `runtimeWired` de
   `GET /api/j10/workflows/:id/deployments` (US-J10-21). Conséquence : le bandeau
   global, le badge par workflow (`automation-badge-not-wired`, réconcilié sur le
   store partagé quand il est frais) et le garde serveur ne peuvent jamais se
   contredire — un runtime stub n'est jamais présenté comme réel (invariant 1).
2. **Contrat de réponse whitelisté, zéro secret zéro chemin** : la réponse ne porte
   que 8 clés (`effectHandlers`, `workerMode`, `storageWritable`, `mongoVersion`,
   `runtimeReady`, `status`, `label`, `causes`). `storageRoot` n'est JAMAIS exposé
   (booléen `storageWritable` seul — la sonde `fs.access(W_OK)` ne crée ni n'écrit
   rien, contrairement au `probeStorageRoot` de `runtime:check`) ; `causes` = codes
   courts stables (`STORAGE_NOT_WRITABLE`, `MONGO_UNREACHABLE`,
   `MONGO_VERSION_UNSUPPORTED`) consommés par l'i18n. Test dédié : le corps
   sérialisé ne contient ni `config.j10.storageRoot` ni aucun secret d'env/config,
   et `Object.keys` = whitelist exacte.
3. **Sonde KO = 200 dégradé, jamais 500** : les sondes storage/Mongo ne lèvent pas
   (catch interne → `false`/`null`) ; câblé + prérequis KO → `label:'Runtime bloqué'`
   + `causes`, 200. Seul un défaut inattendu du provider de statut produit un 500
   `RUNTIME_STATUS_FAILED` (log serveur sans secret).
4. **« Runtime prêt » = wired + storage writable + Mongo ≥ 7.0** : le seuil Mongo
   reprend le prérequis Gate 0 (`runtime:check` exige ≥ 7.0, prouvé en CI sur
   Mongo 8.0) — paramétrable via `mongoMinimumMajor` pour les tests. En mode stub,
   les sondes sont quand même rapportées (le panneau « Préparer le runtime »
   montre ce qui manque avant même le câblage).
5. **La preuve Gate 1 est refusée en mode stub, par construction** : la spec
   `j10-gate1-runtime-wired.e2e.spec.ts` vit dans le glob `*.e2e.spec.ts` (hors
   suite par défaut) et n'est exécutée QUE par le job `j10-e2e-gate1-parcours`
   (config dédiée `jest.gate1.config.js`, script `test:j10:gate1`) — elle est
   **explicitement exclue** de `jest.j10e2e.config.js` (job `j10-e2e-real-llm`, qui
   ne positionne pas `wired`). Triple assert : step shell `J10_EFFECT_HANDLERS==wired`
   (« preuve refusée en mode stub » sinon), `runtime:check` coherent, puis jest
   (flag de boot + `getJ10RuntimeStatus()` à sondes RÉELLES → `runtimeReady===true`).
   Vérifié localement dans les deux sens : sans `wired` → échec explicite ; avec
   `wired` + storage + Mongo → 16/16 verts.
6. **Poll 30 s + focus, dernier statut connu marqué « périmé »** : le store
   `useJ10RuntimeStatusStore` conserve le dernier statut en cas de fetch KO
   (`freshness:'stale'`, suffixe UI) plutôt que de clignoter à vide ; invité ou
   backend down → **zéro requête** (règles du client j10) et aucun badge en invité.
   Le polling est un singleton (guard module-level) : plusieurs montages ne
   dupliquent pas les timers.

## Preuve

- Backend (Mongo réel via mongodb-memory-server, Node 22 sandbox) :
  `jest.gate1.config.js` → **16/16** (8 service + 6 routes HTTP + 2 preuve Gate 1)
  en mode `wired` ; sans `wired`, la spec de preuve échoue avec
  « preuve refusée en mode stub » (fail-closed vérifié).
- Non-régression backend : `j10-gate0-activate-guard` + `j10Deployments.routes` +
  `runtime-check-report` → **29/29**.
- Frontend : 13/13 nouveaux tests (store 5 + badge/panneau 8) ; suites liées
  existantes (j10RuntimeService, WorkflowToolbar, J10AtelierRunControls,
  RobotPageRouter.toolbar, useJ10RunOverlayStore) → **44/44**.
- `tsc --noEmit` front + back OK ; eslint OK ; prettier OK ;
  `guard-env-example` PASS ; `guard-j10-terminology` PASS ;
  `audit:workflow-architecture:strict` OK.
- Exclusions jest vérifiées par `--listTests` : spec Gate 1 absente de la config
  par défaut et de `jest.j10e2e.config.js`, présente uniquement dans
  `jest.gate1.config.js`.

## Limites / suites

- En mode `dedicated`, le process API ne positionne pas le flag de câblage
  (seul `j10WorkerMain.ts` le fait) : l'endpoint rapporte donc `Simulation` côté
  API alors que le worker dédié est câblé — direction **fail-safe** (sur-blocage,
  jamais l'inverse) et cohérente avec le garde d'activation du même process.
  Aligner le flag API en mode dedicated est une suite possible (hors scope G1-04).
- Le panneau « Préparer le runtime » lie la doc des 3 modes par URL GitHub en dur
  (pas de constante de dépôt existante côté front) — à factoriser si d'autres
  liens documentaires apparaissent.
- G1-05 branchera le parcours E2E UI complet sur le job `j10-e2e-gate1-parcours`
  créé ici (l'assert wired est déjà en place).
- L'US mentionne « 8 locales » ; le dépôt en compte 6 (`fr/en/de/es/pt/ua`) — les
  30 clés ont été ajoutées dans les 6.

## Retour d'expérience CI (run 50191948523, job `J10 No Raw FS Gate`)

**Échec constaté** : `guard-j10-no-raw-fs` (US-J10-18) rouge sur
`runtimeStatus.service.ts` (import `fs` + `fs.access`). Cause racine : la sonde de
writabilité du storage root utilisait `fs` directement dans `services/j10/`, alors
que ce scope n'autorise `fs.*` que dans le résolveur confiné `runWorkspace.ts`.
**Correctif** : la sonde devient `probeJ10StorageRootWritable()` exportée par
`runWorkspace.ts` (module qui possède déjà la connaissance du storage root) ;
`runtimeStatus.service.ts` l'importe — plus aucun `fs` dans le service. Règle
générale : toute sonde filesystem J10 vit dans le résolveur confiné, jamais dans
un service métier. Vérifié : guard PASS en local, 18/18 gate1 (dont 2 nouveaux
tests de la sonde : writable → true sans créer de fichier, inexistant → false),
27/27 non-régression runWorkspace/artifactResolver.
