# Prompt Vibe — Agent documentation J1-docs : phase P5-b — déplacements par sujet + contrôle des liens CI

> **PRÊT — à lancer quand la PR P5-a (synthèse + archivage des 22) est mergée.**
> **Référentiels** : `backlog/J1-docs/us/US-J1-DOC-P5-rangement-guides.md` + `Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md` (§3 gaps à combler) + `backlog/J1-docs/RECOMMANDATIONS-AGENT-DOC-P5a-2026-12-30.md` + `Guides/90-archive/INVENTAIRE.md` + backlog maître `backlog/J1-docs/j1-backlog-docs-readme.md` §4 (7 chemins protégés).
> **Arbitrages actés** : P5 en 2 étapes ✅ (P5-a faite) ; archivage 22 ✅ (fait, décision synthèse+archive documentée) ; P4 captures **en pause** (arbitrage n°4) ; règle P6 n°2 ✅ application immédiate.
> **Contraintes** : aucune modification applicative **sauf mise à jour des références de chemins dans la même PR** ; rien supprimé (`git mv` uniquement) ; une PR par lot, CI verte ; accord explicite du propriétaire avant chaque lot ; re-vérifier les faits datés ; worktree séparé, branche `vibe/j1-docs-p5b-<suffix>` depuis `main`.

## 0. Lecture préalable obligatoire

1. Lire les recommandations P5-a (gaps BDD / multi-workflows) et la synthèse (§3).
2. Re-vérifier les **7 chemins protégés** sur le head courant : `scripts/ci/guard-gateway-egress.mjs`, `scripts/ci/collect-ci-report.mjs`, `tests/unitaires/descriptorCapabilities.test.ts`, `components/workflow/J10RuntimePreparePanel.tsx`, `scripts/audit-workflow-architecture.ts`, `AGENTS.md` + `.vibe/`, `backend/src/controllers/workflow.controller.ts`.
3. Recenser toutes les références entrantes des fichiers à déplacer (chemin exact + nom de fichier) AVANT tout `git mv`.

## 1. Lots proposés (une PR par lot, dans l'ordre)

- **Lot 1 — outillage liens** (@04) : script de contrôle des liens relatifs markdown + job CI (le critère d'acceptation de l'audit l'exige avant les déplacements massifs).
- **Lot 2 — gaps documentaires** : réécrire une **doc BDD vivante** (vérité : `AGENTS.md` §Invariants/Layout + `backend/src/repositories/` + `backend/src/migrations/` — ne pas reprendre la relique V1 archivée) + page `docs/fonctionnalites/multi-workflows.md`.
- **Lot 3+ — déplacements par sujet** vers la cible de l'audit : `Guides/00-vue-d-ensemble/` (ARCHITECTURE_GUIDE, ARC-1/2, ADR), `10-runtime-j10/`, `20-llm-j9/`, `30-securite/`, `40-ux/`, `50-operations/`, `60-suivi/`, `70-insights/`, `80-agents/`. **À chaque lot** : références codées mises à jour dans la même PR + contrôle des liens vert + CI verte. Attention particulière : `tests/unitaires/descriptorCapabilities.test.ts` **lit** `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` ; `scripts/ci/guard-gateway-egress.mjs` lit `runbook-j10-12-egress.md` + motif `insight-1x-*egress*.md` ; `J10RuntimePreparePanel.tsx` a un lien GitHub vers `US-AGENTS/GATE-0-VALIDATION.md` visible utilisateur.
- **Liens `docs/`** : mettre à jour les liens runbooks de `docs/installation.md` (parcours C) et tout lien `docs/` vers des fichiers déplacés, dans le même lot.
- **En-têtes de statut** : étendre aux documents vivants restants au fil des lots.

## 2. Fin de livraison — OBLIGATOIRE

Par lot : (1) recommandations (liste déplacé/fusionné/archivé + reste « À VÉRIFIER » — critère d'acceptation audit) ; (2) insight §10 `backlog/j10-backlog.md` ; (3) handoff lot suivant dans `prompts-vibe/` + ligne README. Dernier lot : prompt de clôture P6 (gouvernance `AGENTS.md` additive — 6 règles, section additive uniquement) puis clôture du backlog J1-docs.

## 3. Hors scope

Captures (P4 en pause, arbitrage n°4) ; gouvernance AGENTS.md (P6, dernier lot) ; tout chantier applicatif hors références de chemins ; sécurité L1–L4 ; COM backend/MCP ; use-cases triggers (autre agent).
