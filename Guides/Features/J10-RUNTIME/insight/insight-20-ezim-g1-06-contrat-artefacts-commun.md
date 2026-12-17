# Insight 20 — US-EZIM-G1-06 : contrat d’artefacts commun

**Date :** 2026-12-17 · **Auteur :** @15-architecte-bdd-j10 · **Gate :** 1 (fondation P0)

## Règles notées

1. **Un contrat canonique, pas deux schémas qui divergent.** `ArtifactRef` est défini avec Zod dans le backend et miroir
   byte-à-byte dans le frontend. Les alias historiques restent acceptés par `CompatibleArtifactRefSchema`, mais les
   nouvelles lectures produisent `path`/`mimeType`/`size`/`kind`/`destination`.
2. **Le hash est aussi la clé de publication.** Le chemin publié est `output/artifacts/<sha256>`, sans extension issue du
   nom source. Même contenu, même référence, y compris sous deux noms ou lors de publications concurrentes. L’index
   unique Mongo arbitre la course et le fichier est écrit par temporaire + rename atomique.
3. **Trois destinations ne signifient pas trois copies.** Le run contient l’artefact temporaire ; la publication copie
   ses octets dans le workspace ; le catalogue est la métadonnée Mongo dédupliquée qui référence ces octets. Les refs
   `workspace` et `catalog` sont distinctes par `destination`, avec le même hash et le même chemin.
4. **Fail-closed sur les chemins et les octets.** Tout `%`, `..`, `//`, chemin absolu, backslash ou symlink est refusé.
   Le SHA-256 est revérifié à la lecture serveur puis dans le navigateur. Les routes ne renvoient pas le message interne
   qui pourrait contenir le chemin fourni et le worker ne journalise plus ce chemin en erreur.
5. **Un seul résolveur, y compris pour les outils.** Listing, download, supervision et lecture des artefacts amont
   passent par `ArtifactResolver`. Le guard raw-fs couvre désormais `services/j10` **et** `services/artifacts`, avec
   seulement les deux résolveurs exemptés.
6. **Compatibilité additive et rétention inchangée.** La migration 013 crée seulement des index. Aucun backfill, TTL ou
   suppression catalogue n’est introduit. Les anciens fichiers `source/build/output` sont lus sans migration.

## Preuve locale

- Contrats, resolver, migration, routes, `runWorkspace`, release et exécution de graphe : suites backend ciblées vertes
  sur MongoDB 8.0.12 en loopback, incluant traversal, double encodage, symlink, 403/404/409, absence de chemin absolu,
  rétrocompatibilité, idempotence et concurrence.
- Miroir frontend, service runtime et composant de supervision : suites Jest ciblées vertes ; `tsc --noEmit` frontend et
  build backend verts.
- E2E Playwright réel (`J10.US-J10-19`) vert : **6/6 scénarios**. Le scénario 1 couvre run completed, artefact produit,
  download API hashé, publication 201 puis replay 200 avec refs identiques, listings workspace/catalogue, trois
  destinations visibles dans le navigateur et download navigateur dont le SHA-256 recalculé correspond à la ref.
- Guards raw-fs (normal + self-test), terminologie J10, isolation `agentTurn`, architecture stricte et runtime Node
  exécutés séparément dans la batterie finale.

## Preuve CI et retour CodeQL

- `gh pr checks 137` au head code `4ad0f73` : **33 checks réussis, 1 skip, 0 échec**. Le seul skip est le contrat LLM
  live nightly, hors périmètre de cette US. Runs : CI `50165627881`, Security `50165627863`.
- Le head initial `8c616ca` avait quatre alertes CodeQL high. `4e79bb1` a assaini les deux filtres Mongo de publication ;
  `4ad0f73` a ajouté des gardes positives de confinement avant les accès filesystem. Les jobs CodeQL
  `154699936547` et `154701729111` passent au head, sans suppression ni masquage d’alerte.
- Le job backend Mongo `154700256565` passe en 4 min 15 s et le rapport CI `154703104568` confirme le verdict global.

## Retour d’expérience E2E

**Premier échec navigateur : `ARTIFACT_HASH_MISMATCH` alors que le download API était bon.** Cause racine : le frontend
et le backend sont sur des origins différentes en E2E et `X-Artifact-Sha256` n’était pas dans
`Access-Control-Expose-Headers`. Axios recevait donc `undefined` ; le frontend refusait correctement le contenu. La
correction expose uniquement `X-Artifact-Sha256`, `X-Artifact-Destination` et `Content-Disposition`, puis le même
scénario passe sans affaiblir la vérification.

**Second échec de démarrage : lock Vite.** Le PID enregistré était un zombie laissé par un arrêt de Playwright. Seul ce
lock généré a été supprimé après vérification du PID ; aucun `--bypass-lock` n’a été utilisé et aucune configuration de
sécurité n’a été changée.

## Risques résiduels

- Le scénario E2E utilise le worker stub déterministe. Il ne prouve ni les handlers réels/Vault/provider exigés pour le
  Gate 1, ni un staging opérateur.
- Le catalogue ne possède pas de copie indépendante des octets : une suppression externe du fichier workspace rend son
  download indisponible, sans suppression silencieuse de la métadonnée.
- Six locales existent dans le dépôt et ont été mises à jour ; le chiffre de huit du cadrage reste un écart de spec à
  arbitrer, pas une raison d’inventer `it`/`nl` ou deux autres langues.
