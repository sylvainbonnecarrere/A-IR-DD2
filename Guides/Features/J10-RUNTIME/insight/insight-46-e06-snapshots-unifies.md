# Insight-46 — US-J10-E06 : snapshots unifiés (`published`/`manual`/`pre_restore`/`run`)

**Contexte :** Jalon 3, commit `03ae2cef` + `2bb03f9b` (branche `vibe/jalon3-e06-e12-snapshots`). Gate Jalon 3 validée par @09 (arbitrages J/K/L actés).

## Règles notées (réutilisables)

### Contrat additif sans casse de hash

1. **Champs de métadonnée sur la RELEASE (pas sur le snapshot)** : `origin`, `label`, `hiddenFromHistory`, `isActivePublished`, `referencedByActiveRun` sont ajoutés au schéma Zod `WorkflowReleaseSchema` en **optionnel SANS défaut zod**. Le `contentHash` ne porte que sur `release.snapshot` — les releases existantes (sans ces champs) sont re-parsées à l'identique, leur hash est **inchangé**. C'est la règle d'or des contrats additifs (arbitrage F Jalon 2).
2. **Valeur par défaut sémantique via resolveur** (`resolveSnapshotOrigin`) plutôt qu'un `.default()` zod — un défaut zod modifierait le parse des anciennes données.

### Snapshots de run vs releases

3. **Les snapshots de run ne sont PAS des `WorkflowRelease`** : à la création d'un run interactif, le `draftSnapshot` est figé dans `run.draftSnapshot` + `draftSnapshotHash` (stocké dans le run, pas dans la collection releases). Pour les masquer de l'Historique, il suffit que la liste `/releases` n'en contienne pas — les runs ne sont pas des releases. Le masquage `hiddenFromHistory` s'applique aux releases `origin: 'run'` créées par la rétention glissante, pas aux snapshots de run stockés dans les runs.
4. **Rétention glissante (arbitrage J)** : 10 entrées sur `pre_restore` et `run` — implémentée par `applySlidingRetention` qui `updateMany` `hiddenFromHistory: true` sur les plus anciennes au-delà de 10. `published`/`manual` conservés sans limite.

### Restauration réversible (WF-10)

5. **Toujours créer le snapshot `pre_restore` AVANT d'écraser le graphe** : la route `POST /releases/:releaseId/restore` appelle `restoreSnapshotToAtelier` qui (1) crée un snapshot `pre_restore` du graphe courant, (2) remplace le graphe V2 par le snapshot cible. Sans le pre_restore, la restauration est irréversible.
6. **Remplacement du graphe V2** : supprimer `WorkflowEdge` puis `WorkflowNodeV2`, recréer depuis le snapshot en mappant les `nodeId` originaux → nouveaux ObjectId. Les nœuds `agent` recréent/réutilisent l'`AgentInstance` liée au `prototypeId`+`prototypeVersion`.

### Suppressions protégées

7. **Version active non supprimable** : `isActivePublished: true` → 409 `RELEASE_ACTIVE_PUBLISHED`. Le marquage se fait à l'**activation** (`deployments/activate`) dans la transaction : l'ancienne release active est désactivée, la nouvelle marquée `isActivePublished` + `origin: 'published'` si absent.
8. **Snapshot référencé par un run actif** → `hiddenFromHistory: true` uniquement, purge physique différée après clôture du run (arbitrage L — **déclencheur worker de clôture de run à confirmer avec @16**, non implémenté à ce stade : le masquage est fait, la purge différée reste un point ouvert).

## Fichiers (US)

- `backend/src/domain/workflow/workflowRelease.contract.ts` — `SnapshotOriginSchema`, champs additif sur `WorkflowReleaseSchema`, `resolveSnapshotOrigin`.
- `backend/src/models/WorkflowRelease.model.ts` — persistence des métadonnées additif.
- `backend/src/routes/j10WorkflowDeployments.routes.ts` — `createReleaseBodySchema` (origin/label), `GET /releases` filtré, `POST .../restore`, `DELETE .../:releaseId`, rétention glissante, marquage `isActivePublished` à l'activation.
- `backend/src/services/j10/snapshotRestore.service.ts` — `restoreSnapshotToAtelier` (pre_restore + remplacement graphe V2).
- `components/workflow/J10SnapshotsPanel.tsx` — panneau snapshots (vN, origines, marque version inline, restaurer/supprimer).
- `services/j10RuntimeService.ts` — types + `restoreRelease`/`deleteRelease`/`listReleases(includeHidden)`.
