# Insight 09 — Activation transactionnelle, releases immuables et kill switch (US-J10-07)

> Date : 2026-12-09. Auteur : `@03-backend` + `@01-architecte-applicatif` (implémentation
> US-J10-07). Branche : `feat/j10-07`. Portée : Phase 4 — publication de releases immuables
> depuis le graphe V2 persisté, activation atomique, swap `active→active` journalisé,
> kill switch explicite, budgets par release appliqués au run.

## 1. Ce qui a été livré

| Composant | Fichier | Rôle |
|---|---|---|
| Modèle d'audit | `backend/src/models/WorkflowDeploymentAudit.model.ts` | Journal append-only des actions de déploiement (`activate`, `swap`, `kill_switch_on`, `kill_switch_clear` + raison tracée) |
| Helper transaction | `backend/src/services/j10/j10Transaction.ts` | `withJ10Transaction` : vraie transaction Mongo sur replica set/shardé, **validate-first** sur standalone (CI) |
| Constructeur de snapshot | `backend/src/services/j10/releaseSnapshotBuilder.ts` | Graphe V2 persisté (`WorkflowNodeV2` + `WorkflowEdge` + `AgentInstance` + `UserTool`) → `ReleaseSnapshot` + issues de validation |
| Store | `backend/src/services/j10/workflowRuntimeStore.ts` | `createRelease`/`saveDeployment` avec `session` optionnelle, `appendDeploymentAudit`, `listDeploymentAudit` |
| Routes | `backend/src/routes/j10WorkflowDeployments.routes.ts` | `POST/GET .../releases`, `POST .../deployments/activate|swap|kill-switch|kill-switch/clear`, `GET .../deployments` |
| Budget par release | `backend/src/routes/j10WorkflowRuns.routes.ts` | Run avec `releaseId` → budget du snapshot de release (sauf budget explicite) ; release inconnue → 404 |
| Tests | `backend/src/routes/__tests__/j10Deployments.routes.test.ts` | 21 tests HTTP Mongo : 201 hash stable/round-trip, 422 graphe invalide, activation 200/409/404/422 (modèle local, release invalide)/403, kill switch préservé, swap journalisé + rollback, kill switch on/clear tracé, budget release → run |

## 2. Leçons et règles notées

### 2.1. Standalone ≠ pas de transaction : validate-first comme sémantique, pas comme pis-aller

Les builders de contrat (`buildDeploymentActivation`, `buildDeploymentReleaseSwap`,
`clearKillSwitch`) lancent **avant toute écriture** : sur Mongo standalone (CI,
mongodb-memory-server), l'activation est donc déjà atomique au sens « tout ou rien côté
validation ». Sur replica set, le même bloc est rejoué dans `session.withTransaction`.
Règle : ne jamais écrire puis compenser — toujours valider d'abord, écrire ensuite, et
n wrapped la persistance dans une transaction que quand la topologie la supporte
(`ReplicaSet*`/`Sharded` uniquement).

### 2.2. La state machine du déploiement passe par `inactive`

`not_configured -> active` est **interdit** par le contrat (§4.2 : `not_configured ->
inactive -> active`). La route persiste l'étape intermédiaire `inactive` dans la même
transaction avant l'activation — ne jamais « sauter » d'état.

### 2.3. Mongoose `minimize` et le `contentHash` : un champ requis sans défaut zod ne round-trip pas vide

`snapshot.timeouts` est requis et **sans** défaut zod : un `timeouts: {}` est retiré par
Mongoose (minimize des Mixed vides) et le hash re-vérifié au rechargement ne correspond
plus. Les champs avec défaut zod (`config: {}`, `capabilities: []`, `webFetchAllowlist: []`)
round-tripent parce que le parse ré-applique le défaut. Règle : **le builder de snapshot ne
produit jamais d'objet vide pour un champ requis sans défaut** — `DEFAULT_RELEASE_TIMEOUTS`
est concret (`stepTimeoutMs: 30_000, runTimeoutMs: 600_000`). Contrat figé consommé tel quel :
aucune modification de `workflowRelease.contract.ts`.

### 2.4. Immuabilité = nouvelle release, jamais d'update

Aucune route PUT/PATCH sur les releases. Deux publications du même graphe produisent le
**même `contentHash`** et des `version` strictement croissantes (index unique
`(workflowId, version)`, conflit 11000 → 409). Le rollback n'est pas une mutation : c'est un
swap journalisé vers l'ancienne release (ou une nouvelle activation après `inactive`).

### 2.5. Kill switch : aucun reset implicite, clear explicite et tracé

Activation et swap **préservent** le kill switch (règle insight-03 (b)). Seul
`POST .../kill-switch/clear` le repasse à `false`, avec **raison obligatoire** tracée dans
`WorkflowDeploymentAudit`. `deploymentAcceptsNewTriggers` (contrat) pilote les futurs
triggers Tim (US-J10-08) : `status === 'active'` + kill switch off + `activeReleaseId`.

### 2.6. Budgets figés dans la release = budget du run

À la création d'un run avec `releaseId`, le budget appliqué est celui du snapshot de la
release (sauf budget explicite dans le body) — `budget_exceeded` à la création reste 422 ;
l'arrêt en cours d'exécution relève de US-J9-16 (worker). Le run porte son budget figé
(contrat `WorkflowRun.budget`).
