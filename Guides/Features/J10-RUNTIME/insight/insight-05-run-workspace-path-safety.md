# Insight-05 — RunWorkspace isolé par runId + résolveur de chemins d'artefacts (US-J10-04)

## Ce qui a été décidé

- **Un seul résolveur** (`resolveRunArtifactPath(runId, relativePath)` dans
  `backend/src/services/j10/runWorkspace.ts`) pour TOUTES les écritures/lectures
  d'artefacts (API + worker + effets `run_tool`/sandbox). Toute écriture hors de
  ce résolveur est un bug d'architecture, pas un détail.
- **Containment par préfixe résolu** : `path.resolve(runDir, p)` puis
  `resolved === runDir || resolved.startsWith(runDir + path.sep)`. Jamais de
  `startsWith` sur une chaîne non résolue (sinon `/runs/abc` contiendrait
  `/runs/abcdef`).
- **Double forme contrôlée** : le chemin est testé brut ET après
  `decodeURIComponent` — `..%2f` est donc rejeté même si une couche amont
  décode tardivement ; un pourcentage malformé (`%zz`) est rejeté aussi.
- **Symlinks rejetés par `lstat` composant par composant** entre la racine du
  run et la cible (fichier OU répertoire intermédiaire) — un symlink posé dans
  `output/` ne permet ni lecture ni écriture hors du run.
- **`runId` validé** (ObjectId 24 hex) avant toute construction de chemin :
  anti-injection sur l'identifiant lui-même.
- **Erreur typée `PATH_ESCAPE`** (`RunWorkspacePathEscapeError`) : HTTP 400 côté
  API, résultat d'erreur outil borné côté worker — jamais de 500.
- **Métadonnées en Mongo** (`run_artifacts`, index `runId`, unique
  `(runId, relativePath)`) : nom relatif, taille, sha256, contentType,
  createdAt. Le front ne reçoit QUE des références relatives — jamais de chemin
  absolu serveur (zero-leak J8-SEC).
- **Rétention** : pas de TTL sur les artefacts — ils sont supprimés AVEC le run
  (`deleteRunCascade` → `RunWorkspace.deleteRun`, répertoire + métadonnées) ;
  les events gardent leur TTL 30 j (décision 2026-12-08).

## Pièges évités / leçons

- `fs.mkdir(path.join(runDir, ...SUBDIRS))` créait UN chemin imbriqué
  `input/scratch/output/checkpoint` au lieu des 4 sous-répertoires — détecté par
  smoke test local, corrigé (`Promise.all` de `mkdir` par sous-répertoire).
- La vérification d'intégrité à la lecture (re-hash sha256) transforme une
  altération disque en `PATH_ESCAPE` typé plutôt qu'en contenu servi silencieux.
- Le stub `run_tool` écrit `output/run_tool/<toolCallId>.json` via le résolveur :
  un `toolCallId` malveillant (`../../evil`) est rejeté par le résolveur et
  borné en `status: 'error'` — le run ne crash pas, aucune écriture hors run.

## Pour la suite (US-J10-05+)

- Les vrais adaptateurs d'effets (LLM/outils/sandbox) devront écrire
  exclusivement via `RunWorkspace` ; la revue devra refuser tout `fs.*` direct
  dans les handlers d'effets.
- La suppression de run (endpoint + rétention automatique) appellera
  `WorkflowRuntimeStore.deleteRunCascade`.
