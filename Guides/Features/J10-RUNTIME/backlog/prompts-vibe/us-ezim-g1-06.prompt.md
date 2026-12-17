# Prompt Vibe — US-EZIM-G1-06 : stabiliser le contrat d'artefacts commun `ArtifactRef` (Gate 1)

> **GO reçu (décision 09, 2026-12-17)** : Gate 0 validé dans son périmètre ; **Gate 1 autorisé**, G1-06 en
> parallèle de G1-01. Branche : `feat/ezim-g1-06` depuis `main` (head `5287ab8`, propre).
> Agents : **`@15-architecte-bdd-j10`** (lead) + **`@16-runtime-engine`** + **`@11-codeur-fonctions`**.
> Arbitre : `@09`. Revue sécurité `@10` avant merge (routes artefacts touchées).
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-06-contrat-artefacts-commun.md`
> (lire EN ENTIER — 13 sections = CDC). Décision : `backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-06, P0 fondation).

## 0. Analyse préalable obligatoire (avant tout code)

Lire d'abord : le fichier US (13 sections), le backlog consolidation §GATE 1 + §2 + §4, `US-AGENTS/README.md`,
puis le code actuel :
- `backend/src/services/j10/runWorkspace.ts` (`resolveRunArtifactPath` — confinement, hash SHA-256, métadonnées Mongo) ;
- contrat `ArtifactRef` existant référencé dans `backend/src/domain/workflow/` (ex. `workspaceSnapshot.contract.ts`,
  champs `inputs: ArtifactRef[]` de US-J10-22) — le formaliser comme contrat partagé ;
- routes artefacts J10 : `backend/src/routes/j10Runs.routes.ts` (`listRunArtifacts`, download) ;
- ancien workspace historique `source/build/output` (workspace V1) — lecture seule d'abord, aucune migration de données ;
- pattern de miroir front/back testé byte-à-byte : `backend/src/domain/agentTurn/` ↔ `types/agentTurn/` + gate
  `guard-agent-turn-isolation` (même exigence pour le contrat artefact si partagé).

**ADR obligatoire ici** (l'US touche un contrat) : format §5 backlog (problème prouvé / décision / alternatives
rejetées / composants impactés / risques / preuve attendue / résultat / décision lot suivant) → arbitrage `@09`.

## 1. Mission

1. **Contrat `ArtifactRef` partagé front/back** (miroir testé byte-à-byte comme `agentTurn`) : champs
   `{ path: string (relatif, normalisé), sha256, mimeType?, kind?, size?, runId?, publishedAt? }` — zod,
   **additif optionnel sans défaut** (hash stable — test explicite sur releases/artefacts existants).
2. **Résolveur unique serveur** `resolveArtifactRef` utilisé par listing, download, supervision et outils ;
   relie `RunWorkspace` (par runId) et l'ancien workspace `source/build/output` (lecture seule d'abord).
3. **Routes artefacts uniformisées** sur ce résolveur ; **jamais de chemin absolu** en réponse (assert sur toutes
   les routes) ; `PATH_ESCAPE` 400 conservé ; hash SHA-256 vérifié à la lecture (`ARTIFACT_HASH_MISMATCH` 409).
4. **3 destinations explicites** : artefact temporaire (run) / publication workspace / catalogue — transitions
   explicites, publication idempotente par hash (même contenu = même ref, pas de doublon).
5. **Tests** : domaine (normalisation : refus `..`, `//`, symlink, double-encodage ; hash stable), API négatifs
   (400 `PATH_ESCAPE`, 409 hash, 404, 403, 0 chemin absolu), intégration (publier → même ref au re-publish →
   visible workspace + catalogue), E2E (run produit un artefact → affiché en Supervision avec hash → download vérifié).
6. **Livrables** : contrat + miroir + tests + routes + ADR + `insight/insight-21-ezim-g1-06-artifactref.md` +
   statut `US-AGENTS/README.md` → « en cours ».

## 2. Hors scope (ne PAS faire)

**Aucune fonctionnalité UX média** (c'est le Gate 5) ; pas de migration des données historiques ; pas de stockage
cloud avancé ; pas de TTL modifié ; pas de US G1-01/02/03/04/05 ; `V2AgentNode` inchangé ; zéro secret / pas d'URL
signée longue durée côté navigateur.

## 3. Règles de livraison (inchangées + EZIM)

- PR **ready dès le 1er push** ; `gh pr checks <N>` tous pass/skipping au head avant « livré » ; jamais de push
  direct sur main ; commits `-F` heredoc ; titre/body PR via `/tmp` heredoc quoted.
- Prettier sur chaque fichier modifié (racine, `.prettierrc.json`) ; tsc 0 ; tous les guards PASS (incl.
  `guard-j10-no-raw-fs`, `guard-agent-turn-isolation` si miroir) ; audit 0 ; lockfile dual OK ; hygiene stable ;
  tests négatifs + relecture adverse.
- Contrats : additif optionnel sans défaut zod. `returnDocument:'after'`. Revue `@10` avant merge (routes).
- G1 prouvé avec handlers `wired` + Vault résolu ; faux provider = suites de protocole uniquement. Staging/egress =
  hold point Gate 3.
- Sandbox Node 22 : `npx --yes npm@11 ci`, jest back en batches ciblés (mongodb-memory-server même appel),
  pas de daemon docker, CI = autorité (Node 24.22.1), pin inchangé.
- DoD §8 : 0 erreur console navigateur + QA manuels déclarés.

## 4. QA manuels à déclarer (DoD §8)

1. Run produit un artefact → listé en Supervision avec hash court + type ; download → hash vérifié.
2. Tenter `..%2f` / symlink / double-encodage → 400 `PATH_ESCAPE`, aucun accès hors racine.
3. Re-publier le même contenu → même `ArtifactRef` (idempotent), pas de doublon.
4. Aucune réponse API ne contient de chemin absolu serveur (grep des réponses).
