# Insight-33 — Gate 2 / G2-02 : replay « à l'identique » = toujours depuis la release figée du run

## Ce qui a été décidé

- **Run autonome (releaseId) → replay depuis la release figée, JAMAIS le brouillon** :
  `POST /api/j10/runs/:runId/replay` vérifie que la release existe (409 `RELEASE_NOT_FOUND`
  sinon — jamais de repli silencieux) et ne passe **pas** `draftSnapshot`/`draftSnapshotHash`
  au nouveau run. Le worker résout le snapshot via `releaseId` (`GenericWorkflowWorker` +
  `effectHandlersWiring` lisent `releaseId` → `store.findRelease()` en priorité).
- **Run interactif (releaseId null) → comportement US-J10-06 inchangé** : `draftSnapshot`
  figé est passé au nouveau run (C4), plan depuis la trace.
- **Bouton « Rejouer à l'identique » dans `J10RunSupervisionPanel`** : visible sur un run
  historique (release non active), absent sur release active et run interactif. Clic →
  `replayRun` → toast + badge « rejoué de <runId> (release <hash>) » + ouverture du nouveau
  run en Supervision (`setActiveRunId`).
- **i18n ×6** avec préfixe `supervisionReplay*` pour éviter les collisions avec les clés
  `replayIdentical*` existantes (toolbar Atelier).

## Règle architecturale (à retenir pour les gates suivants)

> **Un run autonome se rejoue TOUJOURS depuis la release figée qu'il porte (`releaseId`),
> jamais depuis le brouillon courant.** Si la release n'est plus disponible → 4xx explicite,
> pas de repli silencieux. Le `draftSnapshot` n'est réservé qu'aux runs interactifs.

## Risques levés

- **Repli silencieux sur le brouillon** : interdit — 409 `RELEASE_NOT_FOUND` si la release
  a été supprimée entre le run d'origine et le replay.
- **DraftSnapshot sur run autonome** : le worker priorise `draftSnapshot` sur `releaseId`
  (`effectHandlersWiring.ts`) — passer `draftSnapshot` à un run autonome exécuterait le
  mauvais graphe. Corrigé en ne le passant pas.
