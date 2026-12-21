# Insight-33 — US-J10-27 : migration « orphaned » des instances legacy sans prototype

## Contexte

US-J10-26 (PR #155) a rendu `prototypeId` requis à la création d'instance (zod de la route)
et bloquant toute issue de snapshot excluant un nœud (422 `RUN_GRAPH_INVALID` /
`RELEASE_GRAPH_INVALID`). Restent les instances **legacy** créées avant #155 sans
`prototypeId` : exclues du snapshot, elles bloquaient runs/releases de façon opaque sur le
canvas. insight-30 §A4 a consigné la faisabilité d'une migration additive (~1 US) ; Gate 1
étant validé, US-J10-27 l'exécute.

## Règles notées (réutilisables)

1. **Une migration de données est additive + idempotente + testée standalone, jamais
   silencieuse** :
   - additive : un seul `$set` sur un champ nouveau (`snapshotStatus`), aucune suppression,
     aucune donnée inventée (on ne fabrique pas de `prototypeId`) ;
   - idempotente : rejouable — les documents déjà marqués ne sont pas réécrits (summary
     `marked: 0`, état identique après 2 exécutions, prouvé par test) ;
   - validate-first sans transaction (standalone ≠ replica set) : lecture des candidats puis
     écriture document par document, pattern de la migration 009.
2. **Marqueur additif `snapshotStatus: 'ok' | 'orphaned'` (défaut `undefined`)** sur
   `AgentInstance` : absent = intact (ne pas polluer les docs legacy). `prototypeId` reste
   **OPTIONNEL en base** — la migration marque les docs orphelins au lieu d'y ajouter une
   référence ; le `required: true` Mongoose n'est PAS activé (la garantie « requis » reste
   portée par la zod de la route). Le passage en `required` ne sera repris que si une
   migration couvre 100 % des docs avec une vraie référence, pas un simple marquage.
3. **L'explicitation remonte jusqu'au canvas** : le champ traverse
   `transformAgentInstanceForFrontend` (spread `...rest`, aucun changement requis) →
   `mapPersistedInstanceToAgentInstance` (front) → `data.agentInstance.snapshotStatus`. Un
   nœud agent lié à une instance orpheline s'affiche **cassé** (bordure rouge pointillée +
   badge, testid `j10-agent-node-orphaned-<nodeId>`) avec CTA « rattacher un prototype » —
   jamais supprimé silencieusement à l'hydratation (US-J10-24 conserve l'état cassé au
   reload, testé).
4. **CTA = flow from-prototype existant** : le picker réutilise
   `useAgentInstanceCreation.addAgentToWorkflow` (création d'instance + node V2). Le nœud
   orphelin reste en place jusqu'à suppression explicite par l'utilisateur — la réparation
   n'est jamais implicite.
5. **Libellé d'issue explicite** : `releaseSnapshotBuilder.buildAgentNode` distingue
   l'instance orpheline (`snapshotStatus='orphaned'` + `prototypeId` absent/invalide) du cas
   générique « has no prototypeId » — l'issue reste bloquante (422) dans les deux cas, avec
   le mot `prototypeId` présent pour la non-régression #155. Garde aussi
   `instanceof mongoose.Types.ObjectId` : un `prototypeId` invalide ne fait plus planter
   `toHexString`.

## Fichiers (US-J10-27)

- `backend/src/migrations/015_agent_instance_orphaned_marker.ts` — migration + CLI
  (`npm run migrate:agent-instance-orphaned`)
- `backend/src/models/AgentInstance.model.ts` — champ additif `snapshotStatus`
- `backend/src/services/j10/releaseSnapshotBuilder.ts` — libellé orphelin + garde ObjectId
- Front : `types.ts`, `services/agentContractAdapters.ts`,
  `components/workflow/J10OrphanedAgentNode.tsx` (nouveau), `components/V2AgentNode.tsx`,
  `i18n/{fr,en,de,es,pt,ua}.ts`
- Tests : migration (5, Mongo standalone), egress workspace (1), route orpheline 422
  (suite j10-26), composant (5), adaptateur (2), fusion/hydratation (1)
