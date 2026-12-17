# US-EZIM-G1-06 — Stabiliser le contrat d'artefacts commun (`ArtifactRef`) (Gate 1)

**Référence décision :** `../backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-06, owner 15, P0 de fondation).
Base code du cadrage : main `4e351e7`. Base réellement utilisée : main `bd34e3d` (head constaté dans le dépôt).

## 1. Décision et objectif

- **Problème réel prouvé** (AUDIT-E §4.5 limite ; vérifié au head) : deux mondes coexistent — le `RunWorkspace` J10
  isolé par `runId` (`input/`, `scratch/`, `output/`, `checkpoint/`, confinement `resolveRunArtifactPath`, hash SHA-256 —
  US-J10-04) et l'ancien workspace historique `source/build/output` — sans **API de publication unifiée** : les outils,
  la supervision et les futurs médias n'ont pas un contrat commun unique.
- **Objectif mesurable** : `ArtifactRef` est **le** contrat commun — relatif, hashé (SHA-256), typé (mime/kind), confiné ;
  `RunWorkspace` et l'ancien workspace `source/build/output` sont reliés par des **résolveurs explicites** ; listing et
  download passent par le **même résolveur** ; aucun chemin absolu jamais exposé (UI/API/logs) ; distinction
  artefact temporaire / publication workspace / catalogue.
- **Ce que l'US ne fait pas** : **aucune fonctionnalité UX média** (c'est le Gate 5) ; ne change pas la rétention existante ;
  ne migre pas les données historiques (résolveur en lecture seule d'abord).

## 2. Agent responsable

- **Owner principal** : `@15-architecte-bdd-j10`.
- **Contributeurs** : `@16-runtime-engine` (RunWorkspace), `@11-codeur-fonctions` (résolveurs outils), `@03-backend` (routes
  artefacts), `@06-frontend`/`@18` (consommation UI), `@02-securite` (traversal/symlink/hash), `@05`, `@08`.
- **Fichiers sous responsabilité** : `backend/src/domain/workflow/` (contrat `ArtifactRef` — ex. `workspaceSnapshot.contract.ts`
  et/ou nouveau `artifactRef.contract.ts` partagé front/back), `backend/src/services/j10/runWorkspace.ts`
  (`resolveRunArtifactPath`), `backend/src/routes/j10Runs.routes.ts` (listRunArtifacts/download existants),
  `services/` front artefacts, workspace historique (`source/build/output`), i18n si texte UI, tests, ADR.

## 3. Analyse d'impact

- **Domaine** : contrat `ArtifactRef` formalisé et **partagé front/back** (miroir testé comme `agentTurn`) : `{ path: string (relatif, normalisé), sha256, mimeType?, kind, size?, runId?, publishedAt? }` ; zod, additif optionnel sans défaut (hash stable).
- **Persistance** : métadonnées artefact déjà en Mongo (US-J10-04) ; ancien workspace : résolveur lecture seule d'abord, aucune migration de données.
- **API** : un résolveur unique côté serveur (`resolveArtifactRef`) utilisé par listing, download, supervision, outils ;
  jamais de chemin absolu en réponse (assert test) ; `PATH_ESCAPE` 400 existant conservé.
- **Stores/UI** : la supervision affiche les artefacts via `ArtifactRef` (chemins relatifs uniquement — déjà le cas J10-19 E2E).
- **Sécurité** : rejet traversal/double-encodage/symlinks (existant, rejoué), vérification SHA-256 à la lecture, taille max,
  aucun secret. Zero-secret browser : pas d'URL signée longue durée.
- **Compatibilité** : additif ; artefacts existants lisibles via le nouveau contrat (rétrocompat testée).
- **Documentation** : ADR « ArtifactRef contrat commun » ; schéma des 3 destinations (temporaire run / publication workspace / catalogue).

## 4. Dépendances

- US prérequises : aucune bloquante (fondation) ; se déroule en parallèle de G1-01…G1-05, mais **doit être mergée avant le Gate 2** (supervision) et avant tout lot J11-MEDIA.
- Composants réutilisés : `runWorkspace.ts`, routes artefacts J10, contrat `ArtifactRef` existant (référencé dans releases C1 US-J10-22).
- Dépendances externes : aucune.

## 5. Contrats et spécification fonctionnelle

- **Entrées** : chemins relatifs d'artefacts (run ou workspace historique) + hash attendu.
- **Sorties** : `ArtifactRef` normalisé ; contenu servi avec hash vérifié.
- **États** : artefact `temporaire (run)` → `publié (workspace)` → `catalogué` ; transitions explicites (pas de copie implicite).
- **Transitions** : publier = copier/hash vérifié + entrée catalogue ; jamais de suppression silencieuse (rétention existante).
- **Invariants** : (1) chemin relatif, normalisé, confiné (pas de `..`, pas de symlink, pas de double-encodage) ;
  (2) SHA-256 vérifié à la lecture ; (3) aucun chemin absolu exposé ; (4) un seul résolveur serveur pour list/download/supervision/outils.
- **Ownership** : 403 ; run artifacts = propriétaire du run.
- **Idempotence** : publication par hash (re-publier le même contenu = même ref, pas de doublon).
- **Concurrence** : hash comme clé de dédup ; writes atomiques.
- **Rétention** : inchangée (suppression en cascade avec le run pour les temporaires ; TTL catalogue existant).
- **Payloads API** : `GET .../artifacts` → `{ artifacts: ArtifactRef[] }` (relatifs, hashés) ; download → stream + hash header.

## 6. Erreurs et politique de dégradation

| Cas | Détection | Code HTTP métier | État persistant | Action UI | Retryable | Journalisation |
|---|---|---|---|---|---|---|
| Chemin invalide / traversal / symlink | `resolveRunArtifactPath` | 400 `PATH_ESCAPE` | aucun | message | non | log sans chemin absolu |
| Artefact absent | lookup | 404 `ARTIFACT_NOT_FOUND` | — | message | non | — |
| Hash incorrect | vérif SHA-256 lecture | 409 `ARTIFACT_HASH_MISMATCH` | artefact conservé (quarantaine si doute) | message « intégrité » | oui (re-publier) | event audit |
| Ownership refusée | middleware | 403 | — | message | non | audit 403 |
| Ressource absente (run/workspace) | lookup | 404 `RUN_NOT_FOUND`/`WORKSPACE_NOT_FOUND` | — | message | non | — |
| Backend indisponible / session expirée | fetch/401 | — / 401 | — | panneau + reconnexion | oui | log front |

Aucun broad catch ; hash mismatch jamais servi silencieusement.

## 7. UX et texte utilisateur

- Supervision : liste des artefacts par run en `ArtifactRef` (nom relatif, taille, hash court, type) ; téléchargement par hash vérifié.
- Aucun chemin absolu visible (masqué même en expert — tooltip « chemin relatif uniquement »).
- Distinction visible : « artefact du run » vs « publié dans le workspace » vs « catalogue ».
- i18n : 8 locales si libellés nouveaux ; testids `j10-artifact-<hash8>`.
- Backend down : panneau existant.

## 8. Plan d'implémentation

1. **Contrat** (`@15`) : `ArtifactRef` zod partagé front/back (miroir + test byte-à-byte comme `agentTurn`) ; hash stable.
2. **Résolveurs** (`@16`+`@11`) : `resolveArtifactRef` unique (run + workspace historique en lecture) ; wiring list/download/supervision/outils.
3. **Routes** (`@03`) : uniformiser `GET artifacts` + download sur le résolveur ; assert 0 chemin absolu.
4. **Client/UI** (`@06`/`@18`) : supervision consomme `ArtifactRef`.
5. **Tests** (`@05`/`@08`) : §9. 6. **Docs** : ADR + schéma 3 destinations.

## 9. Tests obligatoires

- Domaine : sérialisation `ArtifactRef`, normalisation (refus `..`, `//`, symlink, double-encodage), hash stable (champ optionnel).
- API négatifs : traversal → 400 `PATH_ESCAPE` ; hash mismatch → 409 ; 404 ; 403 ; réponse sans chemin absolu (assert sur toutes les routes artefacts).
- Intégration : publier un artefact run → ref identique re-publish (idempotence hash) → visible workspace + catalogue.
- E2E : run produit un artefact → affiché en Supervision avec hash → download vérifié.
- Non-régression : suites `runWorkspace`/artifacts existantes (US-J10-04), E2E J10-19 (assert 0 chemin absolu), guards.

## 10. Livrables attendus

- Contrat `ArtifactRef` partagé + miroir testé, résolveur unique + wiring routes, tests, ADR, README US-AGENTS, insight §10.

## 11. Définition de fini

- [x] Chemins relatifs, anti-traversal/symlink, SHA-256 vérifié à la lecture (tests).
- [x] Un seul résolveur pour listing/download/supervision/outils ; 0 chemin absolu exposé (assert).
- [x] Temporaire / publication / catalogue distincts ; idempotence par hash.
- [x] Aucune fonctionnalité UX média ajoutée dans ce lot.
- [x] CI verte au head PR ; DoD §8.

## 12. Preuve de livraison

- Implémentation locale : contrats et miroir, résolveur unique, routes run/workspace/catalogue, publication idempotente,
  supervision et download navigateur avec double vérification SHA-256.
- Tests backend/frontend ciblés et E2E Playwright réel verts sur MongoDB 8.0.12 loopback ; le détail et les limites sont
  dans `../insight/insight-20-ezim-g1-06-contrat-artefacts-commun.md`.
- ADR : `../ADR-001-artifactref-contrat-commun.md` ; migration 013 : `../runbook-j10-artifacts.md`.
- `gh pr checks 137` au head code `4ad0f73` : **33 pass, 1 skip, 0 échec** (skip : `LLM Contract Live (nightly)`).
  Runs CI `50165627881` et Security `50165627863` ; CodeQL `154699936547` / `154701729111` verts. Les six locales
  réelles sont couvertes ; l’écart « 8 locales » du cadrage est documenté dans l’ADR et l’insight.
- Passage : G1-06 merge → Gate 1 complet **uniquement avec G1-01…G1-05** → validation Gate 1 par 09.

## 13. Risques et rollback

- **Risque sécurité** : traversal via ancien workspace → résolveur unique fail-closed + tests + relecture `@02`.
- **Risque** : divergence des deux mondes (run vs historique) → ADR + résolveur unique, test de rétrocompat.
- **Rollback** : contrat additif + résolveur en lecture d'abord → rollback = revert, aucune donnée migrée.
- **Détection** : tests traversal/hash/absolu + guard-j10-no-raw-fs existant.
