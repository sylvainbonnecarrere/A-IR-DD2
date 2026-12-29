---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @09
---

# US-J1-DOC-P5 — Rangement de `Guides/` + chemins protégés + contrôle des liens en CI (phase P5)

**Référentiel obligatoire :** audit régulier v3 (29/12/2026), Partie 2 phase P5 + « Cible proposée pour l'arborescence » + tableau des dépendances de chemins.
**Branche :** `vibe/j10-docs-readme-7d377b2a`. **Prérequis :** P1 (inventaire + accord propriétaire). **Exécution en dernier** (après P2–P4).

## 1. Décision et objectif

- Créer `Guides/README.md` index tenu à jour (une ligne par dossier).
- Archiver dans `Guides/90-archive/` (avec `git mv`, historique conservé) tout document périmé identifié en P1 ; **rien n'est supprimé**.
- Déplacer par sujet vers la cible : `00-vue-d-ensemble/` (ARCHITECTURE_GUIDE, rapports ARC-1/2, ADR), `10-runtime-j10/`, `20-llm-j9/`, `30-securite/`, `40-ux/`, `50-operations/`, `60-suivi/`, `70-insights/` (un sous-dossier par jalon), `80-agents/`, `90-archive/`. Les noms J9/J10/J11 décrivent des chantiers : à terme ranger par sujet, le numéro de jalon reste dans l'en-tête de chaque document.
- **Stratégie en deux étapes si risque** : (a) index + archivage uniquement ; (b) déplacements par sujet — à arbitrer par @09 selon le coût des chemins protégés.
- Mettre à jour, **dans la même PR que chaque déplacement**, les 7 chemins protégés : `scripts/ci/guard-gateway-egress.mjs`, `scripts/ci/collect-ci-report.mjs`, `tests/unitaires/descriptorCapabilities.test.ts`, `components/workflow/J10RuntimePreparePanel.tsx`, `scripts/audit-workflow-architecture.ts`, `AGENTS.md` (5 occurrences) + `.vibe/` (17 fichiers, 19 références), `backend/src/controllers/workflow.controller.ts` (commentaires `Guides/WIP/...` à vérifier).
- Ajouter un **script de contrôle des liens relatifs** en job CI (règle de gouvernance P6 n°5).

## 2. Agents

- **Owner principal :** `@09-architecte-applicatif` (arbitrage déplacements, stratégie a/b).
- **Contributeurs :** `@10-documentaliste` (exécution des `git mv`, index, en-têtes de statut), `@04-cicd-installation` (script de contrôle des liens + job CI), `@03-backend` (vérification `workflow.controller.ts` et scripts backend), `@08-testeur-e2e`/`@05-testeur-domaine` (CI verte, test `descriptorCapabilities` non cassé).
- **Fichiers :** arborescence `Guides/`, `AGENTS.md`, `.vibe/` (références), les 4 fichiers code/scripts du tableau protégé, nouveau script CI de contrôle des liens.

## 3. Analyse d'impact

- Impact réel mais contenu : 7 dépendances de chemins codées en dur ; le test `descriptorCapabilities.test.ts` **lit** un fichier déplacé → échoue si le chemin bouge sans mise à jour.
- `git mv` préserve l'historique ; aucun contenu supprimé.

## 4. DoD

- [ ] `Guides/README.md` index à jour ; en-tête de statut sur chaque document vivant ; documents archivés dans `90-archive/` avec lien depuis leur remplaçant.
- [ ] Les 7 chemins protégés à jour **dans la même PR** que le déplacement concerné.
- [ ] Job CI de contrôle des liens relatifs vert ; aucun lien cassé.
- [ ] CI verte complète (dont `descriptorCapabilities.test.ts`) ; PR dédiée.

## 5. Plan

1. Figer la stratégie (a) puis (b) avec @09 selon l'inventaire P1.
2. Phase (a) : index + archivage + en-têtes de statut.
3. Phase (b) : déplacements par sujet, PR par lot, références mises à jour dans la même PR.
4. Script de contrôle des liens + job CI (@04) ; CI verte ; revue @09.
