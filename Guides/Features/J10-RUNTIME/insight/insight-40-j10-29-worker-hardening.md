# Insight-40 — US-J10-29 : durcissement du worker J10 (errorClass enum + faux positifs sensitive data)

## Contexte

insight-39 §Anomalies (revue G2-05) a vérifié deux bugs runtime J10 :
1. `step:failed` persistait `errorClass: 'provider'`/`'tool'` **hors enum du contrat**
   (`runEventErrorClassSchema`), via un cast `as never` dans `GenericWorkflowWorker` →
   `Invalid WorkflowRunEvent` zod → tout run en erreur LLM du worker échouait au lieu de
   passer proprement en `failed`.
2. Le scan « sensitive data » (patterns secrets + **haute entropie** ≥ 32 car. / ≥ 4,5
   bits/car.) rejetait des **longs messages d'erreur système** → `appendRunEvent` throw →
   la transition du run en `failed` était bloquée.

US-J10-29 solde ces deux anomalies.

## Règles notées (réutilisables)

1. **errorClass d'un event de run est TOUJOURS dans l'enum contrat.** Mapping UNIQUE
   turn error class → enum, partagé par `step:failed`, `run:failed` ET `queue.fail`
   (`ERROR_CLASS_BY_TURN_ERROR` dans `GenericWorkflowWorker`) : `provider`/`tool` →
   `'unknown'`, `protocol` → `'protocol'`. Les valeurs d'enum contrat sont exportées
   (`RUN_EVENT_ERROR_CLASS_VALUES`, `RunEventErrorClass`) — identiques à
   `WORKFLOW_QUEUE_JOB_ERROR_CLASS_VALUES`. **Plus aucun cast `as never`.**
   Ne PAS étendre l'enum avec `provider`/`tool` : mapper vers l'existant préserve la
   sémantique (run:failed utilisait déjà ce mapping) et limite la surface de contrat.
2. **Un event interne ne doit JAMAIS bloquer une transition de run.** Garde-fou dans
   `WorkflowRuntimeStore.appendRunEvent` : si `buildWorkflowRunEvent` throw, fallback
   VALIDÉ avant persistance (errorClass hors enum → `'unknown'`, message système à
   entropie → masqué/tronqué) + log structuré. Si le fallback ne corrige rien (vrai
   secret, clé payload inconnue) → le rejet est PROPAGÉ.
3. **Messages système runtime assainis, jamais rejetés** :
   `sanitizeRuntimeSystemMessage` (contrat pur) = rédaction des VRAIS patterns secrets
   sur la chaîne COMPLÈTE (avant troncature, pour éviter les secrets coupés) →
   troncature 2000 car. (borne `runEventMessageField`) → si l'heuristique haute entropie
   déclenche encore un faux positif, message MASQUÉ avec empreinte sha256 (le worker log
   le hash de l'original). Le placeholder ne contient pas de majuscule → ne re-declenche
   pas l'heuristique. Message vide/blanc → libellé sûr.
4. **Le scan secrets n'est JAMAIS affaibli globalement.** Les deux niveaux de scan
   (zod `WorkflowRunEventSchema.superRefine` + validateur Mongoose `WorkflowRunEvent`)
   restent INCHANGÉS et scannent TOUT ce qui est persisté. Le store fallback ne maquille
   JAMAIS un vrai secret (pattern) : il propage le rejet (non-régression US-J10-14,
   prouvée par tests). La rédaction proactive des secrets dans les messages runtime se
   fait côté worker, en amont du scan.
5. **Pattern de test worker de bout en bout** (réutilisable) : faux provider HTTP local
   + hook `J10_E2E_FAKE_LLM_BASE_URL` « protocole » + `createRealEffectHandlersFactory`
   + release avec graphe exécutable trigger→agent (pattern `j10-16`, PAS le snapshot
   golden qui n'est pas exécutable) + workspace tmpdir injecté dans le worker
   (`options.workspace`, sinon artefacts dans `backend/storage/j10/`).
   Preuve de non-régression : le test échoue sur le code d'avant fix.

## Fichiers (US-J10-29)

- `backend/src/domain/workflow/workflowRun.contract.ts` — enum exporté +
  `sanitizeRuntimeSystemMessage` (pur, `sha256Hex` du package domaine)
- `backend/src/services/j10/GenericWorkflowWorker.ts` — mapping unique + messages assainis
- `backend/src/services/j10/workflowRuntimeStore.ts` — garde-fou `appendRunEvent`
- Tests : `backend/src/services/j10/__tests__/j10-29-worker-hardening.test.ts` (9 tests,
  dont le bout en bout faux provider HTTP 500)
