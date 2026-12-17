# Runbook — publication d’artefacts J10 et migration 013

**US :** EZIM-G1-06 · **ADR :** `ADR-001-artifactref-contrat-commun.md`

## Prérequis

- MongoDB accessible avec le `MONGODB_URI` de `backend/.env` ou de l’environnement.
- Sauvegarde opérationnelle habituelle avant toute opération sur une base partagée.
- Backend arrêté ou déploiement contrôlé pendant la création des index sur une base volumineuse.

## Appliquer la migration

```bash
cd backend
npm run migrate:artifact-publication-indexes
```

La commande exécute `013_artifact_publication_indexes.ts up` et synchronise les index de
`artifact_publications` :

- `uq_artifact_publication_owner_workflow_hash` : un contenu par owner/workflow ;
- `uq_artifact_publication_owner_workflow_path` : un chemin publié par owner/workflow ;
- `idx_artifact_publication_owner_workflow_published` : listing trié par date.

Elle est **idempotente** et peut être rejouée. Elle ne copie aucun artefact, ne backfille aucune donnée historique et ne
supprime aucun document. Seule la direction `up` est supportée.

## Vérifier

Dans `mongosh`, sur la base configurée :

```js
db.artifact_publications.getIndexes()
```

Les trois index ci-dessus doivent être présents, les deux premiers avec `unique: true`. Vérifier aussi qu’aucun backfill
n’est attendu : les anciens fichiers `source/build/output` sont découverts en lecture par `ArtifactResolver`.

## Exploitation

- Listing run : `GET /api/j10/runs/:runId/artifacts`.
- Publication explicite : `POST /api/j10/runs/:runId/artifacts/publish` avec `{ path, sha256 }`.
- Listings workspace/catalogue : `GET /api/j10/workspaces/:workflowId/artifacts?destination=workspace|catalog`.
- Download : route `/content` correspondante avec `path`, `sha256` et, hors run, `destination`.

Un 201 indique une première publication ; un 200 avec `replayed: true` indique une déduplication. Un 409
`ARTIFACT_HASH_MISMATCH` conserve l’artefact et impose de rechercher l’altération avant toute republication.

## Rollback

Revenir à la version applicative précédente désactive les nouvelles routes et la publication. Il n’existe pas de
`down` automatique : ne pas supprimer la collection, les index ou les publications dans le cadre du revert. Aucune
donnée historique n’ayant été migrée, le rollback ne nécessite aucune restauration de fichiers `source/build/output`.
Toute suppression ultérieure des nouvelles données est une opération distincte, explicite et soumise à approbation.
