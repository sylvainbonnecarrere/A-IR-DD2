# 2026-12-07 — CI (Backend Tests With Mongo, PR #92) : `customizedFields` non persisté par le PUT instance

## Symptôme

Test de régression US-J9-14 `backend/src/__tests__/agent-instance-update-customized-fields.routes.test.ts` :
`PUT /api/agent-instances/:id` avec `customizedFields: ['model', 'capabilities']` renvoie 200 mais le
document relu en base a `customizedFields === undefined` (idem `prototypeVersion`, `llmExecutionConfig`).

## Diagnostic (cause racine)

`backend/src/models/AgentInstance.model.ts` : les trois champs existaient dans l'**interface TS**
(`IAgentInstance`, lignes 116-118) et dans les schémas Zod des routes, mais **pas dans le schéma
Mongoose**. En mode strict (défaut), `Object.assign(instance, otherUpdates)` au PUT pose des
propriétés hors schéma → `save()` les ignore silencieusement. Aucun test ne couvrait le round-trip
PUT de ces champs (livrés par #70), d'où la non-détection locale (pas de Mongo dans le sandbox,
suite rejouée seulement en CI).

Vérifié hors Mongo : `AgentInstance.schema.path('customizedFields')` était `undefined` avant le fix.

## Correctif

Ajout des trois chemins dans le schéma, à côté de `prototypeId` :

```ts
prototypeVersion: { type: String },
customizedFields: { type: [String], default: undefined },
llmExecutionConfig: Schema.Types.Mixed,
```

`default: undefined` conserve la rétrocompatibilité : les anciens documents (et les nouveaux documents
créés sans le champ) gardent `customizedFields` absent (`undefined`), comportement attendu par
`transforms.prototype-sync.test.ts`. Vérifié par script tsx hors Mongo : après `Object.assign`,
`doc.toObject().customizedFields === ["model","capabilities"]` ; document legacy → `undefined`.

## Leçon

Un champ déclaré dans l'interface + Zod mais absent du schéma Mongoose est **silencieusement ignoré**
à l'écriture (strict mode) : tout nouveau champ persistant doit être testé par un round-trip
route → `findById().lean()` en CI Mongo, pas seulement par tsc.
