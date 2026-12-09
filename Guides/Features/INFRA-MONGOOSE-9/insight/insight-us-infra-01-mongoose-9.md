# Insight US-INFRA-01 — Migration Mongoose 8 → 9.13.3 (2026-12-09)

**Branche** : `feat/infra-mongoose-9` (main + PR #111 dependabot mergée).
**Résultat** : `tsc` 0, audit-gate root+backend PASS (0 GHSA cible), dual-npm PASS,
guards PASS.

## §1 — Le virtual `id` existe encore au runtime mais plus dans les types

Mongoose 9 retire `id` des typings de `Document` (d'où ~380 erreurs `TS2339` sur
`user.id`/`workflow.id`…), pourtant le virtual est **toujours créé au runtime**
(vérifié sur mongoose 9.13.3 : `new Model().id === _id.toHexString()`,
`schema.virtuals` contient `id`). Correctif retenu : re-déclarer `id: string` sur les
interfaces de modèles concernées (`IUser`, `IWorkflow`, `IAgentInstance`,
`IAgentPrototype`) — zéro réécriture de code métier, et conforme au ratchet hygiène
(une augmentation de module sur le `Document` générique aurait imposé de recopier ses
type params `any`, ce qui aurait fait échouer le gate). Leçon : face à une breaking
"typing-only", vérifier d'abord le runtime avant de toucher à N sites d'appel.

## §2 — Les callbacks de middleware sont supprimés (pas seulement dépréciés)

`pre('save', async function (next) { … next(); })` compile encore mal mais échoue :
sous mongoose 9, `next` n'est plus appelable (`TS2349`/`TS2722`). Les 2 hooks concernés
(`User.model.ts` hash de mot de passe, `MediaReference.model.ts` validation du contrat)
ont été réécrits en hooks `async` sans `next`, avec `throw new Error(...)` à la place de
`next(err)`. Leçon : grep `function(next` / `next(` sur tous les schémas à chaque major.

## §3 — `Model.create()` est strictement typé en mongoose 9

Les fixtures de test qui passaient sous mongoose 8 cassent : enums élargis en `string`
(`sourceMode`, `mediaStorage`, `event`…) et `null` pour un `ObjectId` optionnel. Correctif
minimal côté tests : `as const` sur les littéraux d'enum, `null` → `undefined`. Côté
`CreateWorkflowInstanceUseCase`, le type structurel des modèles reçus passe de
`documents: unknown[]` à `documents: any[]` pour accepter la signature `create` de
mongoose 9 tout en gardant les mocks `jest.fn()` des tests.

## §4 — Le lockfile dual-npm se regagne sous npm 10, pas sous npm 11

Après le merge de la PR dependabot (lock écrit par npm 11), `npm install` sous npm 10.9.9
a réécrit 63 lignes du lockfile backend (hoisting des deps imbriquées de mongoose) —
exactement la leçon 69bee5a. `npm ci --dry-run` passe ensuite sous npm 10 ET npm 11,
racine + backend. Leçon : ne jamais livrer un lockfile régénéré uniquement sous npm 11.
