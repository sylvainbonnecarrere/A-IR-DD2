# Insight-36 — US-J10-28 : reattach-in-place des instances orphelines

## Ce qui a été décidé

- **Nouvelle route `PUT /api/workflows/:id/v2/instances/:instanceId/prototype`** :
  reattach-in-place d'une instance ORPHELINE (`snapshotStatus:'orphaned'`) — pose
  `prototypeId` + `prototypeVersion` (résolu depuis `prototype.updatedAt`) +
  `snapshotStatus:'ok'` sur l'instance EXISTANTE. Jamais de suppression/recréation de nœud.
  - 200 `{ instance }` ; 400 ObjectId invalide ; 404 prototype/instance/workflow ;
    403 ownership ; 409 `INSTANCE_NOT_ORPHANED` si déjà réparée (idempotence).
- **Débloquage du graphe** : après reattach, `buildAgentNode` ne produit plus d'issue
  (prototypeId valide présent) → création de run/release repasse à 201.
- **Front** : le CTA « Rattacher un prototype » de `J10OrphanedAgentNode` appelle désormais
  `PersistenceService.reattachInstancePrototype` (au lieu de `addAgentToWorkflow` qui créait
  une NOUVELLE instance). Le nœud redevient normal (`snapshotStatus:'ok'`) sans suppression.
  Spinner « Rattachement… » + erreur affichée dans le nœud. i18n ×6.
- **Règle architecturale** : la réparation d'une instance orpheline est une MISE À JOUR
  de l'instance existante, jamais une création. L'ancien flow from-prototype (nouvelle
  instance) reste disponible ailleurs mais n'est plus le seul chemin de rattachement.

## Insights soldables traités dans la même PR

- **insight-34 (règles infra tests)** : les nouveaux tests backend suivent les règles —
  `deleteMany({})` explicite en `beforeEach` pour les collections seedées en raw,
  `executionId` uniques, imports statiques (pas d'`import()` dynamique sous Jest CJS).
- **insight-32 rec 3** : revue `playwright.config.ts` + `playwright.live.config.ts` —
  déjà en pass-through `...process.env` uniquement, aucun override hardcodé d'env sensibles.
  Seule `playwright.j10e2e.config.ts` avait le problème (corrigé en insight-32).
- **insight-28 prop 1** (pagination cursor de l'audit) : NON traité — nécessite des
  changements store + route + front, pas « trivial ». Reporté en US dédiée.

## Fichiers

- Backend : `controllers/workflow.controller.ts` (`reattachInstancePrototype`),
  `routes/workflows.routes.ts` (route PUT), test `j10-28-reattach-instance.routes.test.ts`
- Front : `services/persistenceService.ts` (`reattachInstancePrototype`),
  `components/V2AgentNode.tsx` (handler reattach), `components/workflow/J10OrphanedAgentNode.tsx`
  (props reattaching/reattachError), i18n ×6
- Docs : insight-34 marqué livré, TODO mis à jour
