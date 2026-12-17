# ADR-001 — `ArtifactRef`, contrat commun des artefacts

**Date :** 2026-12-17 · **US :** EZIM-G1-06 · **Statut :** décision de cadrage acceptée, implémentation soumise en PR draft

## Contexte

Le runtime J10 disposait d’un `RunWorkspace` isolé par `runId`, tandis que l’ancien workspace exposait les racines
`source/`, `build/` et `output/`. Les lectures et listings n’avaient pas de contrat commun : les références historiques
`relativePath`/`contentType`/`sizeBytes` coexistaient avec les métadonnées Mongo du run, sans publication explicite ni
déduplication.

## Décision

`ArtifactRef` est le contrat canonique partagé par le backend et le frontend pour le listing, le download, la supervision
et les entrées d’outils. Un `ArtifactResolver` serveur unique confine les chemins et vérifie les SHA-256. Les trois
destinations sont distinguées par `destination: run | workspace | catalog`.

```text
artefact temporaire du run                 publication explicite
destination = run                          POST /api/j10/runs/:runId/artifacts/publish
        │                                           │
        │                                   copie atomique vérifiée
        │                                           │
        │                         ┌─────────────────┴─────────────────┐
        │                         ▼                                   ▼
        │              destination = workspace               destination = catalog
        │              octets dans output/artifacts/         métadonnée Mongo dédupliquée
        │              <sha256>                              pointant vers ces octets
        └──────────────── listés et téléchargés via ArtifactResolver ───────────────┘
```

Le catalogue ne fait pas une seconde copie des octets et ne supprime rien. La publication crée ou réutilise le fichier
workspace puis son entrée de catalogue ; ces deux vues ont des références distinctes mais le même `path` et le même
`sha256`.

## Contrat

Le schéma Zod canonique est dans `backend/src/domain/workflow/artifactRef.contract.ts`, copié byte-à-byte dans
`types/workflow/artifactRef.contract.ts` ; un test de parité interdit toute divergence.

```ts
{
  path: string;                 // relatif normalisé, 1..1024 caractères
  sha256: string;               // 64 caractères hexadécimaux
  kind: string;
  mimeType?: string;
  size?: number;
  runId?: string;               // ObjectId MongoDB
  publishedAt?: string;         // date ISO
  destination?: 'run' | 'workspace' | 'catalog';
}
```

`destination` reste optionnel dans le schéma pour ne pas casser les releases et artefacts déjà persistés. Toutes les
nouvelles lectures du résolveur la renseignent. `CompatibleArtifactRefSchema` accepte aussi l’ancienne forme
`relativePath`/`contentType`/`sizeBytes` et les réponses API conservent ces alias en additif. Les conversions canoniques
ne changent pas le hash de release d’une référence historique valide.

## Résolution et API

| Destination | Listing | Download | Origine des octets |
|---|---|---|---|
| `run` | `GET /api/j10/runs/:runId/artifacts` | `GET /api/j10/runs/:runId/artifacts/content` | `RunWorkspace` du run |
| `workspace` | `GET /api/j10/workspaces/:workflowId/artifacts?destination=workspace` | même route `/content` | ancien workspace `source/build/output` |
| `catalog` | `GET /api/j10/workspaces/:workflowId/artifacts?destination=catalog` | même route `/content` | publication workspace référencée par Mongo |

Les routes de run et de workspace appellent toutes `ArtifactResolver`. Le worker résout également les artefacts amont par
ce service avec le hash attendu. Les downloads répondent avec `X-Artifact-Sha256` et `X-Artifact-Destination` ; CORS
n’expose que ces headers d’artefacts et `Content-Disposition`. Le frontend revérifie le header puis le digest Web Crypto
avant de créer le download navigateur.

## Publication, idempotence et concurrence

1. Lire l’artefact du run via le résolveur et vérifier son hash persisté ainsi que le hash fourni s’il est présent.
2. Choisir déterministiquement `output/artifacts/<sha256>`, sans extension dérivée du nom source.
3. Écrire dans un fichier temporaire unique puis renommer atomiquement ; relire et revérifier le contenu.
4. Insérer l’entrée `ArtifactPublication`. L’index unique `(ownerUserId, workflowId, sha256)` déduplique le contenu ;
   l’index `(ownerUserId, workflowId, path)` protège aussi le chemin.
5. En cas de course, recharger le document gagnant. Le même contenu publié sous deux noms ou depuis deux runs retourne
   donc la même référence, sans doublon. `replayed: false` donne HTTP 201, `replayed: true` donne HTTP 200.

Aucune publication implicite n’a lieu lors d’un run ou d’un listing.

## Sécurité et erreurs

- Refus des chemins absolus, de `..`, `.`, `//`, des backslashes, NUL, slash final et de tout encodage `%`.
- Confinement par racine résolue + séparateur, `lstat` de chaque composant et refus des symlinks.
- Taille maximale de 50 Mio par artefact, lecture en mémoire bornée par ce contrôle.
- SHA-256 revérifié à chaque lecture ; toute altération est refusée, jamais servie silencieusement.
- Ownership du run ou du workflow obligatoire ; réponses 400 `PATH_ESCAPE`, 404 `ARTIFACT_NOT_FOUND` ou
  `WORKSPACE_NOT_FOUND`, 409 `ARTIFACT_HASH_MISMATCH`, 413 `ARTIFACT_TOO_LARGE`, 403 selon la ressource.
- Les réponses d’erreur et les logs d’artefacts ne contiennent ni chemin absolu ni message contenant le chemin fourni.
- Le guard `guard-j10-no-raw-fs.mjs` interdit tout accès FS hors `runWorkspace.ts` et `artifactResolver.ts`.

## Persistance, compatibilité et rétention

La migration 013 synchronise uniquement les index de la nouvelle collection `artifact_publications`. Elle ne backfille,
ne modifie et ne supprime aucun document historique. L’ancien workspace reste lisible en lecture seule ; aucune migration
des fichiers `source/build/output` n’est effectuée. La procédure est dans `runbook-j10-artifacts.md`.

La rétention existante est inchangée : les artefacts temporaires suivent la suppression du run. Aucun TTL ni suppression
en cascade du catalogue n’a été ajouté. Si les octets workspace sont supprimés hors du runtime, l’entrée de catalogue
n’est pas supprimée silencieusement mais son download échoue.

## Conséquences et limites

- Les artefacts historiques restent lisibles grâce aux alias compatibles ; les nouveaux consommateurs utilisent `path`,
  `mimeType`, `size` et `destination`.
- Toute dérive du contrat front/back fait échouer le test de parité.
- Ce lot n’ajoute ni média UX ni gestion de rétention et ne valide pas à lui seul le Gate 1.
- Le dépôt contient six locales (`fr`, `en`, `de`, `es`, `pt`, `ua`), toutes mises à jour. Les « 8 locales » du cadrage
  ne correspondent pas à l’inventaire réel ; aucune locale fictive n’a été créée.
- La preuve E2E locale utilise le worker stub déterministe. Elle ne remplace pas la preuve Gate 1 avec handlers réels,
  Vault et provider, ni la CI au head de la PR.
