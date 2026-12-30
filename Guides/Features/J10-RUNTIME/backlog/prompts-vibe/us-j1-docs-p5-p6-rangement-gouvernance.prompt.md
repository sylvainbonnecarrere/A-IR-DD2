# Prompt Vibe — Agent documentation J1-docs : phases P5 puis P6 (P4 en pause)

> **PRÊT — à lancer quand la PR P3 (`docs/`) est mergée ET que le propriétaire a validé la liste des 22 historiques à archiver** (arbitrage n°2 : « valider la liste des 22, puis git mv direct »).
> **Référentiels** : `backlog/J1-docs/us/US-J1-DOC-P5-rangement-guides.md` + `US-J1-DOC-P6-gouvernance.md` + `Guides/90-archive/INVENTAIRE.md` (P1, 299 fichiers) + `backlog/J1-docs/RECOMMANDATIONS-AGENT-DOC-P3-2026-12-30.md` (points À VÉRIFIER, risques) + `backlog/j1-backlog-docs-readme.md` §4 (7 chemins protégés).
> **Arbitrages propriétaire actés (30/12/2026)** : P5 en 2 étapes ✅ (a) index+archivage (b) déplacements par sujet ; archivage 22 historiques ✅ après validation de la liste ; règle P6 n°2 ✅ application immédiate ; **P4 captures EN PAUSE** (arbitrage n°4 — ne pas lancer, réactivable sur décision propriétaire).
> **Contraintes** : aucune modification applicative **sauf** mise à jour des références de chemins dans la même PR (règle des 7 chemins protégés) ; rien supprimé (`git mv` vers `Guides/90-archive/` uniquement) ; une PR par phase/étape CI verte ; accord explicite du propriétaire avant chaque modification ; re-vérifier les faits datés ; worktree séparé, branche `vibe/j1-docs-p5-<suffix>` depuis `main`.

## 0. Lecture préalable obligatoire

1. Lire les recommandations P3 (points À VÉRIFIER + risque liens runbooks) et l'INVENTAIRE P1.
2. **faire valider par le propriétaire la liste des 22 fichiers « historique ancien »** (extraite de l'INVENTAIRE) avant tout `git mv` — c'est la condition de l'arbitrage n°2.
3. Re-vérifier les 7 chemins protégés sur le head courant (ils ont pu bouger depuis le 30/12) : `scripts/ci/guard-gateway-egress.mjs`, `scripts/ci/collect-ci-report.mjs`, `tests/unitaires/descriptorCapabilities.test.ts`, `components/workflow/J10RuntimePreparePanel.tsx`, `scripts/audit-workflow-architecture.ts`, `AGENTS.md` + `.vibe/`, `backend/src/controllers/workflow.controller.ts`.

## 1. Étape P5-a — index + archivage (PR dédiée)

- Créer/mettre à jour `Guides/README.md` (index une ligne par dossier) — en corrigeant au passage « 5 langues » → **6** (factuel confirmé revue @09 PR #187).
- `git mv` des **22 historiques validés** vers `Guides/90-archive/` (jamais de suppression), avec lien depuis le document remplaçant quand il existe.
- Appliquer l'**en-tête de statut** (statut/jalon/dernière-revue/propriétaire) sur les documents vivants du périmètre.
- Résoudre les **références mortes `Guides/WIP/*`** de `backend/src/controllers/workflow.controller.ts:9-10` (mettre à jour les `@see` ou archiver proprement — jamais de suppression).
- Mettre à jour dans **la même PR** toute référence touchée + liens `docs/installation.md` parcours C si concernés.

## 2. Étape P5-b — déplacements par sujet (PR(s) dédiées, une par lot)

- Cible : `Guides/00-vue-d-ensemble/`, `10-runtime-j10/`, `20-llm-j9/`, `30-securite/`, `40-ux/`, `50-operations/`, `60-suivi/`, `70-insights/`, `80-agents/`, `90-archive/` (arbre de l'audit v3).
- **À chaque déplacement** : mise à jour des références codées dans la même PR + passage du **script de contrôle des liens** (à créer avec @04, job CI) + CI verte. Le test `descriptorCapabilities.test.ts` **lit** `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` : ne jamais le déplacer sans mettre à jour le test dans la même PR.
- Mettre à jour les liens `docs/` vers les runbooks déplacés (parcours C installation).

## 3. Phase P6 — gouvernance (PR dédiée, additive)

- Ajouter à `AGENTS.md` les **6 règles** (section additive uniquement) : pas de nouveau fichier doc si une section existe ; insight §10 « évalué » → archivé au jalon suivant (**application immédiate validée**) ; toute US changeant un écran met à jour `docs/` + signale la capture ; décisions durables en ADR courte ; contrôle des liens en CI ; README + `docs/installation.md` revérifiés à chaque fin de jalon.
- Étendre l'en-tête de statut aux documents vivants restants.

## 4. Fin de livraison — OBLIGATOIRE

Par étape/phase : (1) recommandations `backlog/J1-docs/RECOMMANDATIONS-AGENT-DOC-P5-<date>.md` (liste des déplacé/fusionné/archivé + reste « À VÉRIFIER », critère d'acceptation de l'audit) ; (2) insight §10 `backlog/j10-backlog.md` ; (3) handoff dans `prompts-vibe/` + ligne README (P4 réactivable sur décision propriétaire n°4 ; sinon clore le backlog J1-docs).

## 5. Hors scope

Captures (P4 en pause) ; tout chantier applicatif hors mise à jour de références de chemins ; sécurité L1–L4 ; COM backend/MCP ; use-cases triggers (autre agent).
