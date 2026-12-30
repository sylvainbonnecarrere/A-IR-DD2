# Insight-50 — US-J10-E08 : replay global WF-01…WF-13 (Jalon 5 / E5)

**Contexte :** Jalon 5, phase E5. Mission : spec replay global couvrant WF-01…WF-13
(chacun un test nommé + job CI dédié), **lecture seule du code applicatif**.
Livrables : `tests/fonctionnels/EZIM.Jalon5.replay-global.e2e.spec.ts` (13 tests),
projet Playwright `chromium-wf-replay`, job CI `j10-e2e-wf-replay-global`,
`US-AGENTS/GATE-JALON-5-VALIDATION.md` (table de couverture + verdict E5 @09).

## Règles notées (réutilisables)

### 1. Prouver un gate par un test nommé, avec fidélité assumée

- **Mapping explicite WF → test → spec détaillée** dans le dossier de gate : aucun
  gate sans preuve, les écarts de fidélité sont **documentés** plutôt que masqués.
- Un test condensé qui prouve le **contrat** (émission de requête, état résolu,
  rendu conditionnel) vaut mieux qu'un scénario lourd flaky — la spec détaillée
  du jalon garde la preuve complète quand elle existe.

### 2. États non atteignables en runtime stub → seed MongoDB

- En CI Phase 3/replay, le runtime est en **stub** (`J10_EFFECT_HANDLERS` non
  `wired`) : les états `disabled` / `published_partial` / `publish_failed` ne sont
  pas atteignables via l'API. Pattern établi : **upsert direct en MongoDB** de la
  collection `workflow_deployments` avec le `lifecycleState` voulu.
- Cela fonctionne parce que **`resolveLifecycleState` retourne le champ persisté**
  s'il existe (`backend/src/domain/workflow/workflowLifecycle.contract.ts`) :
  `persisted ?? deriveLifecycleStateFromDeploymentStatus(status)`.
- Conséquence : les tests d'états de cycle de vie en E2E stub doivent se baser sur
  des seeds, PAS sur des parcours API réels — les parcours réels vivent en mode
  **wired** (Gate 1 / Gate 2 avec faux provider LLM).

### 3. `saveManual` save inconditionnellement

- `saveManual` (hooks/useWorkflowSave.ts) appelle `performSave()` **sans vérifier
  `isDirty`** : cliquer `S` en mode manuel émet toujours le PUT de sauvegarde,
  même sur workflow propre. Conséquence pratique pour les tests : **WF-02 (save
  manuel) et WF-04 (erreur 500 → `isDirty` maintenu) sont prouvables en E2E sans
  simuler d'édition de node** — il suffit d'intercepter la route avec
  `page.route` (pattern déjà utilisé en CI pour le runtime status, WF-12).
- Le mode auto se règle via `PUT /api/user-settings` `{ preferences: { saveMode } }`
  avant l'ouverture de la page (chargé au mount par `useSaveMode`).

### 4. Leçons de session

- **Playwright local Windows inutilisable** : toute la preuve E2E repose sur la CI
  Linux ; `--list` local (`playwright test --list --project=...`) valide le
  testMatch et le compte de tests sans démarrer les webServer.
- **Exclure la spec replay de Phase 3** (`testIgnore` projet `chromium`) évite de
  doubler la durée de Phase 3 : le job dédié tourne à chaque CI, aucun signal
  non-régression n'est perdu.
- **WF-09 reportée** : le test named prouve l'**absence** du concept (graphe V2
  sans `error_trigger`, workshop sans auto-activation) — une gate reportée a quand
  même sa preuve, sous forme de non-existence assertée.
- **GitGuardian scanne TOUT l'historique de la PR** (pas seulement le head) :
  les fixtures de test secrets factices doivent être construites dynamiquement
  **dès le commit qui les introduit**, sinon un rebase/force-push est nécessaire
  pour purger l'historique (incident 44497440, Jalon 4).

## Arbitrages en attente rappelés

- **L (Jalon 3, @16)** : purge différée snapshots par worker de clôture de run.
- **Annexe A (Jalon 4, @03)** : `GET /runs/:runId` / transcript brut — PR séparée.
- **Revue @02** : amendement plafonds A1-A4 du contrat zero-secret.
