---
statut: vivant
jalon: J10 (clôture — volet documentation, phase P1)
dernière-revue: 2026-12-30
propriétaire: @12
---

# INVENTAIRE — Guides/ (phase P1, US-J1-DOC-P1)

**Généré le 2026-12-30 par script** (lecture git + grep), à **revoir humainement** (@12 + @10) avant toute action en P5.
**Méthode :** pour chaque `.md` de `Guides/` : sujet = 1er titre Markdown ; date = dernier commit git touchant le fichier ; références entrantes = occurrences du chemin exact dans les fichiers suivis (`.ts/.tsx/.md/.json/.mjs/.cjs/.toml/.yaml/.yml`).
**Heuristique statut/action (proposition, non arbitrée) :** référencé → vivant/garder ; non référencé et dernière modif < 2026-10-01 → historique/archiver (proposition) ; non référencé et récent → à revue.
**Limites :** pas de détection automatique de doublons de contenu ; les références par nom de fichier seul (sans chemin) ne sont pas comptées ; la revue humaine reste obligatoire.

## Tableau d'inventaire (299 fichiers)

| chemin | sujet | dernière modif git | réf. entrantes | statut (proposition) | action (proposition) |
|---|---|---|---|---|---|
| `Guides/ANTHROPIC_CLAUDE4_IMPLEMENTATION_PLAN.md` | 📋 PLAN D'IMPLÉMENTATION - ANTHROPIC CLAUDE 4.x | 2025-12-02 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/APPROVAL_REPORT.md` | 🎯 Rapport Final - Migration MongoDB Code-First | 2026-01-17 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/ARCHITECTURE_GUIDE.md` | Guide Architecture SOLID & LLM - A-IR-DD2 | 2026-07-02 | 5 | vivant (référencé) | garder |
| `Guides/CHEF_DE_PROJET_ACTION.md` | 🎯 CHEF DE PROJET: ACTION REQUISE | 2026-02-20 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/CODE_REVIEW_CLEANUP_SUMMARY.md` | Code Review & Cleanup Summary | 2026-03-04 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/ARCHITECTURE/ARCHITECTURE_RULES.md` | Architecture Rules — Agent Orchestration Platform | 2026-03-25 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/BDD/ARCHITECTURE_BASE_DONNEES.md` | Architecture Base de Données MongoDB - Guide Complet | 2026-07-02 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/HISTORY_SYNTHESIS/README.md` | HISTORY SYNTHESIS - Regles De Synthese Invisible | 2026-05-13 | 1 | vivant (référencé) | garder |
| `Guides/Features/INFRA-MONGOOSE-9/README.md` | INFRA-MONGOOSE-9 — Jalon infra : migration Mongoose 8 →  | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/INFRA-MONGOOSE-9/backlog/infra-mongoose-9-backlog.md` | Backlog — INFRA-MONGOOSE-9 (jalon infra, 2026-12-08) | 2026-12-09 | 1 | vivant (référencé) | garder |
| `Guides/Features/INFRA-MONGOOSE-9/backlog/prompts-vibe/README.md` | Prompts Vibe — INFRA-MONGOOSE-9 | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/INFRA-MONGOOSE-9/backlog/prompts-vibe/us-infra-01.prompt.md` | Prompt Vibe — US-INFRA-01 : Migration Mongoose 8 → 9.13. | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/INFRA-MONGOOSE-9/erreurs/2026-12-09-warning-mongoose-option-new-depreciee.md` | Erreur / warning 2026-12-09 — `[MONGOOSE] Warning: the 'ne | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/INFRA-MONGOOSE-9/insight/insight-us-infra-01-mongoose-9.md` | Insight US-INFRA-01 — Migration Mongoose 8 → 9.13.3 (202 | 2026-12-09 | 1 | vivant (référencé) | garder |
| `Guides/Features/INFRA-MONGOOSE-9/runbook-mongoose-9.md` | Runbook — Migration Mongoose 8 → 9.13.3 (US-INFRA-01) | 2026-12-09 | 3 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/ADR-001-artifactref-contrat-commun.md` | ADR-001 — `ArtifactRef`, contrat commun des artefacts | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/J10-audit-etats-header-snapshots-monitoring-airdd2.md` | Document d'Audit — Refonte des États, du Header, des Toas | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/RAPPORT-ARC-1-ARCHITECTURE-RUNTIME.md` | Rapport ARC-1 — Audit de l'orientation J10-RUNTIME | 2026-12-08 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/RAPPORT-ARC-2-ARCHITECTURE-RUNTIME.md` | Rapport ARC-2 — Audit de l'orientation J10-RUNTIME | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/README.md` | J10-RUNTIME — Runtime serveur de workflows (recadré par R | 2026-12-18 | 5 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/REVUE-02-CONTRAT-P8.md` | REVUE @02 — Proposition de contrat P8 zero-secret JSON I/O | 2026-12-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md` | CONTRAT ZERO-SECRET — Aperçu JSON I/O (Jalon 4, US-J10-E1 | 2026-12-30 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-0-VALIDATION.md` | GATE-0-VALIDATION — Preuve de sortie du Gate 0 (configurat | 2026-12-29 | 3 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-1-PARCOURS-E2E.md` | GATE-1-PARCOURS-E2E — Scénario de preuve obligatoire du G | 2026-12-21 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-JALON-1-VALIDATION.md` | GATE — Jalon 1 « Socle transverse (charte, header & toast | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-JALON-2-VALIDATION.md` | GATE — Jalon 2 « Cycle de vie (6 états), sauvegarde et b | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-JALON-3-VALIDATION.md` | GATE — Jalon 3 « Snapshots unifiés (`Historique` dans le | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-JALON-4-VALIDATION.md` | GATE — Jalon 4 « BOS → Monitoring Live (2 onglets) » � | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/GATES-2-5-CADRE.md` | GATES-2-5-CADRE — Cadre contraint des gates futurs (pas d' | 2026-12-22 | 5 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/MATRICE-RESPONSABILITES.md` | MATRICE-RESPONSABILITES — Consolidation EZIM (détail Gate | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/README.md` | US-AGENTS — Détail opérationnel de la consolidation EZIM | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G0-01-standardiser-trois-modes.md` | Confirmation : **GO conditionnel** | 2026-12-17 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-01-unifier-graphe-canvas-persistance-v2.md` | US-EZIM-G1-01 — Unifier le graphe canvas et la persistance | 2026-12-17 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-02-cycle-release-activation-desactivation.md` | US-EZIM-G1-02 — Exposer le cycle release → activation � | 2026-12-18 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-03-trigger-cron-configurable-ui.md` | US-EZIM-G1-03 — Rendre le trigger CRON configurable par l' | 2026-12-18 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-04-runtime-reel-installable.md` | US-EZIM-G1-04 — Rendre le runtime réel explicitement inst | 2026-12-29 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-05-parcours-e2e-verite-ci.md` | US-EZIM-G1-05 — Tester le parcours E2E de vérité en CI ( | 2026-12-17 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-06-contrat-artefacts-commun.md` | US-EZIM-G1-06 — Stabiliser le contrat d'artefacts commun ( | 2026-12-17 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E01-cycle-vie-6-etats.md` | US-J10-E01 — Contrat `WorkflowLifecycleState` (6 états) + | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E02-ui-cycle-vie.md` | US-J10-E02 — UI du cycle de vie : diodes 6 états + menu d | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E03-workflow-actuel-tim-scheduling.md` | US-J10-E03 — Bandeau « Workflow Actuel » lecture seule + | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E04-toaster-unifie.md` | US-J10-E04 — Toaster unifié (audit v3 §2.2, §7) — Jal | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E05-sauvegarde-bouton-S.md` | US-J10-E05 — Bouton flottant `S`, auto-save 1–5 s et `fl | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E06-snapshots-unifies.md` | US-J10-E06 — Unification des snapshots (`published` / `man | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E07-monitoring-live.md` | US-J10-E07 — BOS → Monitoring Live : structure 2 onglets | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E09-header-epure-carte.md` | US-J10-E09 — Header épuré de la Carte des Workflows (aud | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E10-menu-lateral-entries.md` | US-J10-E10 — Menu latéral : retrait des entrées sans pag | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E11-gestion-cartes.md` | US-J10-E11 — Gérer ses workflows : `vN` (P6), note mode i | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E12-historique-dans-le-flux.md` | US-J10-E12 — Panneau `Historique` rendu dans le flux (audi | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/US-AGENTS/US-J10-E13-monitoring-nodes-io.md` | US-J10-E13 — Monitoring Live onglet 2 : détails par node  | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/audit-etats-header-snapshots-monitoring-airdd2-v3.md` | Document d'Audit Consolidé (v3) — Refonte des États, du  | 2026-12-29 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/audit-livraison/AUDIT-A-ROADMAP-apres-J10.md` | Feuille de route après J10 — A-IR-DD2 (v2, 15 décembre 2 | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/audit-livraison/AUDIT-B-ROADMAP-apres-J10.md` | NOTE DE CADRAGE ARCHITECTURALE | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/audit-livraison/AUDIT-C-ROADMAP-apres-J10.md` | NOTE DE CADRAGE ARCHITECTURAL | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/audit-livraison/AUDIT-D-ROADMAP-apres-J10.md` | Audit Architecture, UX & Roadmap Stratégique — A-IR-DD2 ( | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/audit-livraison/AUDIT-E-ARCHI-ROADMAP-apres-J10.md` | AUDIT-E — Vision architecturale après J10 | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/README.md` | J1-docs — Dossier de travail « documentation & README »  | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/j1-backlog-docs-readme.md` | J1-DOCS — Backlog documentation & README (volet « vitrine | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/us/US-J1-DOC-P0-licence-vitrine-hotfix.md` | US-J1-DOC-P0 — Hotfix vitrine : LICENSE + README honnête  | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/us/US-J1-DOC-P1-inventaire-plan.md` | US-J1-DOC-P1 — Inventaire de `Guides/` + plan de phases +  | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/us/US-J1-DOC-P2-readme-doc-entree.md` | US-J1-DOC-P2 — README vitrine + documents d'entrée (phase | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/us/US-J1-DOC-P3-docs-utilisateur.md` | US-J1-DOC-P3 — Documentation utilisateur `docs/` (phase P3 | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/us/US-J1-DOC-P4-captures.md` | US-J1-DOC-P4 — Captures d'écran + `npm run docs:screensho | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/us/US-J1-DOC-P5-rangement-guides.md` | US-J1-DOC-P5 — Rangement de `Guides/` + chemins protégés | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/J1-docs/us/US-J1-DOC-P6-gouvernance.md` | US-J1-DOC-P6 — Gouvernance documentaire : règles dans `AG | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/j10-backlog-cloture-gains-faisabilite-partie1.md` | J10 — Clôture : analyse des gains et plan de faisabilité | 2026-12-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/j10-backlog-consolidation.md` | J10-EZIM — Consolidation après J10 | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/j10-backlog-etats-monitoring.md` | J10 — Backlog « États, header, toasts, snapshots, Monito | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/j10-backlog.md` | Backlog J10-RUNTIME — recadré par RAPPORT-ARC-1 (2026-12- | 2026-12-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/j10-plan-etats-monitoring.md` | J10 — Plan de livraison « États, header, toasts, snapsho | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/j10-plan.md` | J10-RUNTIME — plan révisé selon RAPPORT-ARC-1 (2026-12-0 | 2026-12-08 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/backlog/jalon4-docs-impact-preparation.md` | Jalon 4 — Préparation de l'impact documentation (J1-docs) | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/README.md` | Prompts Vibe — J10-RUNTIME (recadré RAPPORT-ARC-1, 2026-1 | 2026-12-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/rapport-us-j10-23-architecte.prompt.md` | Prompt Vibe — US-J10-23 : rapport de livraison à l'archit | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/review-ux-qa-page-par-page.prompt.md` | Prompt Vibe — Revue UX/QA page par page (session d'intervi | 2026-12-22 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g0-01.prompt.md` | Prompt Vibe — US-EZIM-G0-01 : standardiser les trois modes | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g1-01-completion.prompt.md` | Prompt Vibe — US-EZIM-G1-01 : terminer et prouver la persi | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g1-01.prompt.md` | Prompt Vibe — US-EZIM-G1-01 : unifier le graphe canvas et  | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g1-02.prompt.md` | Prompt Vibe — US-EZIM-G1-02 : cycle release → activation | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g1-03.prompt.md` | Prompt Vibe — US-EZIM-G1-03 : trigger CRON configurable (+ | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g1-04.prompt.md` | Prompt Vibe — US-EZIM-G1-04 : runtime réel installable et | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g1-05.prompt.md` | Prompt Vibe — US-EZIM-G1-05 : parcours E2E de vérité en  | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g1-06.prompt.md` | Prompt Vibe — US-EZIM-G1-06 : stabiliser le contrat d'arte | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g2-01-supervision-run-historique-fidele.prompt.md` | Prompt Vibe — US-EZIM-G2-01 : Supervision fidèle d'un run | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g2-02-replay-identique-release.prompt.md` | Prompt Vibe — US-EZIM-G2-02 : rejouer à l'identique depui | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g2-03-waiting-human-stepid.prompt.md` | Prompt Vibe — US-EZIM-G2-03 : `waitinghuman` utilisable pa | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g2-04-poste-de-pilotage-gestion.prompt.md` | Prompt Vibe — US-EZIM-G2-04 : page Gestion = poste de pilo | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-g2-05-preuve-sortie-gate2.prompt.md` | Prompt Vibe — US-EZIM-G2-05 : preuve de sortie Gate 2 —  | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-jalon3-snapshots-historique-flux.prompt.md` | Prompt Vibe — Validation GATE JALON 2 actée + Jalon 3 : s | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-jalon4-monitoring-live.prompt.md` | Prompt Vibe — Jalon 4 : BOS → Monitoring Live (2 onglets | 2026-12-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-ezim-jalon5-e08-replay-global-wf01-13.prompt.md` | Prompt Vibe — « Jalon 5 » = phase E5 (replay global WF-0 | 2026-12-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j1-docs-reprise-apres-jalons.prompt.md` | Prompt Vibe — Agent 2 (documentation J1-docs) : reprise AP | 2026-12-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-00.prompt.md` | Prompt Vibe — US-J10-00 : Phase 0 — terminologie produit | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-01.prompt.md` | Prompt Vibe — US-J10-01 : Phase 1 — domaine pur : Workfl | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-02.prompt.md` | Prompt Vibe — US-J10-02 : Phase 1 — state machine partag | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-03.prompt.md` | Prompt Vibe — US-J10-03 : Phase 2 — persistance + queue  | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-04.prompt.md` | Prompt Vibe — US-J10-04 : Phase 2 — RunWorkspace isolé  | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-05.prompt.md` | Prompt Vibe — US-J10-05 : Phase 3 — moteur serveur inter | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-06.prompt.md` | Prompt Vibe — US-J10-06 : Phase 3 — replay/relecture + a | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-07.prompt.md` | Prompt Vibe — US-J10-07 : Phase 4 — activation transacti | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-08.prompt.md` | Prompt Vibe — US-J10-08 : Phase 5 — Tim — scheduler Mo | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-09.prompt.md` | Prompt Vibe — US-J10-09 : Phase 6 — UX canvas, vues Atel | 2026-12-10 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-10.prompt.md` | Prompt Vibe — US-J10-10 : Phase 6 — overlay runtime hors | 2026-12-10 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-11.prompt.md` | Prompt Vibe — US-J10-11 : Phase 7 — worker dédié prod  | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-12.prompt.md` | Prompt Vibe — US-J10-12 : Phase 7 — egress sandbox durci | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-13.prompt.md` | Prompt Vibe — US-J10-13 : Correctif US-J10-02 — state ma | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-14.prompt.md` | Prompt Vibe — US-J10-14 : Correctif US-J10-01 — contrats | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-15.prompt.md` | Prompt Vibe — US-J10-15 : Persistance V2 des liens du grap | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-16.prompt.md` | Prompt Vibe — US-J10-16 : Sémantique d'exécution du grap | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-17.prompt.md` | Prompt Vibe — US-J10-17 : Résilience / concurrence du wor | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-19.prompt.md` | Prompt Vibe — US-J10-19 : Batterie E2E Playwright Phase 3  | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-21.prompt.md` | Prompt Vibe — US-J10-21 : Dernier US de J10 — runtime R� | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-22.prompt.md` | Prompt Vibe — US-J10-22 : nettoyage UX en-tête Atelier/Su | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-23-ux-atelier-tim-scheduling.prompt.md` | Prompt Vibe — US-J10-23 : UX Atelier/TIM — historique de | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-24-hydratation-graphe-v2-reload.prompt.md` | Prompt Vibe — US-J10-24 : hydratation complète du graphe  | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-25-supervision-audit-scheduling-multiwf.prompt.md` | Prompt Vibe — US-J10-25 : audit `rundeleted` visible en Su | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-26-snapshot-guardrails-bloquants.prompt.md` | Prompt Vibe — US-J10-26 : plus de faux-succès — issues  | 2026-12-19 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-27-migration-orphaned.prompt.md` | Prompt Vibe — US-J10-27 : migration « orphaned » des ins | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-28-reattach-in-place.prompt.md` | Prompt Vibe — US-J10-28 : reattach-in-place des instances  | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-29-worker-durcissement-errorclass-sensitive.md` | Prompt Vibe — US-J10-29 : durcissement du worker J10 — e | 2026-12-22 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/backlog/terminologie.md` | Terminologie produit J10-RUNTIME — contrats écrits (US-J1 | 2026-12-08 | 3 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/backlog/ux-corrections-carte-gestion-com-tim-2026-12-29.md` | Corrections UX — carte workflow, Gérer ses workflows, pag | 2026-12-29 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/erreurs/2026-12-11-e2e-cancel-race-500.md` | Incident 2026-12-11 — course cancel/worker : `POST /cancel | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/2026-12-11-job-ci-j10-worker-dedicated-smoke-sigterm-143.md` | Incident CI 2026-12-11 — job `j10-worker-dedicated` (runti | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/2026-12-11-qa-j10-run-wf-errors-400-422.md` | QA 2026-12-11 — erreurs j10 sur ancien workflow (rapport ` | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/2026-12-17-runtime-scan-cve-2026-150246-trivy-db-lag.md` | Incident 2026-12-17 — Runtime Scan en échec (cron) : CVE- | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/2026-12-18-qa-ux-atelier-tim-csp.md` | QA 2026-12-18 — remarques UX Atelier/TIM + avertissement C | 2026-12-18 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/erreurs/2026-12-18-semi-e2e-monaco-cdn-flake.md` | Incident 2026-12-18 — flake Semi-E2E « Monaco non visible | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/2026-12-29-runtime-bloque-mongo-version-seuil-local.md` | Plan & suivi — « Runtime bloqué — Mongo < 7.0 (6.0.27) | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/2026-22-11-ciwarnings.md` | Backend | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/erreurs-j10-02.md` | lancement de l'application | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/erreurs/j10-archi-report-qa.md` | (sans titre) | 2026-12-11 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/erreurs/j10-run-wf-errors.md` | (sans titre) | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-00-terminologie-contrats.md` | insight-00 — US-J10-00 : pourquoi un gate grep pour la ter | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-01-contrats-purs-release-run.md` | insight-01 — US-J10-01 : hash de contenu 100 % pur et immu | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-02-agent-turn-state-machine.md` | insight-02 — US-J10-02 : state machine de tour agentique 1 | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-03-correctifs-contrats-us-j10-14.md` | insight-03 — US-J10-14 : correctifs contrats domaine US-J1 | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-04-queue-durable-leases-worker-j10-03.md` | insight-04 — US-J10-03 : queue durable Mongo à leases + r | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-05-run-workspace-path-safety.md` | Insight-05 — RunWorkspace isolé par runId + résolveur de | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-06-persistance-v2-liens-brouillon-j10-15.md` | Insight-06 — Persistance V2 des liens du graphe + brouillo | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-07-real-effect-handlers-vertical-slice-j10-05.md` | Insight 07 — Adaptateurs d'effets réels et tranche vertic | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-08-garde-fous-web-fetch-run-j10-06.md` | Insight 08 — Garde-fous webfetch au niveau run, annulation | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-09-activation-transactionnelle-releases-j10-07.md` | Insight 09 — Activation transactionnelle, releases immuabl | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-10-batterie-e2e-playwright-phase3.md` | Insight-10 — Batterie E2E Playwright phase 3 (US-J10-19) | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-10-triggers-scheduler-webhooks-j10-08.md` | Insight US-J10-08 (Phase 5 — Tim) — scheduler Mongo, web | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-11-semantique-execution-graphe-us-j10-16.md` | Insight US-J10-16 — Sémantique d'exécution du graphe (mu | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-12-resilience-concurrence-worker-us-j10-17.md` | Insight US-J10-17 — Résilience / concurrence du worker J1 | 2026-12-10 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-13-vues-atelier-supervision-us-j10-09.md` | Insight 13 — Vues Atelier / Supervision : séparer la vue  | 2026-12-10 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-14-human-input-overlay-us-j10-10.md` | Insight 14 — waitinghuman bout-en-bout : endpoint typé pa | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-15-worker-dedie-metriques-alertes-charge-us-j10-11.md` | Insight 15 — Worker dédié prod, métriques multi-process | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-16-egress-l3l4-gateway-us-j10-12.md` | Insight-16 — Egress sandbox durci L3/L4 côté hôte gatew | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-17-runtime-reel-us-j10-21.md` | insight-17 — Runtime RÉEL en production (US-J10-21, 6 cri | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-18-ux-header-contrat-c1-us-j10-22.md` | insight-18 — Nettoyage UX en-tête Atelier/Supervision + c | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-19-ezim-g0-01-trois-modes-runtime.md` | Insight 19 — US-EZIM-G0-01 : standardiser les trois modes  | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-20-ezim-g1-06-contrat-artefacts-commun.md` | Insight 20 — US-EZIM-G1-06 : contrat d’artefacts commun | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-21-ezim-g1-01-edges-store.md` | Insight 21 — US-EZIM-G1-01 : unifier le graphe canvas et l | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-22-ezim-g1-04-runtime-reel-installable.md` | Insight 22 — US-EZIM-G1-04 : rendre le runtime réel expli | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-23-ezim-g1-02-deploy-cycle-ui.md` | Insight-23 — Cycle release → activation → désactivati | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-24-ezim-g1-03-triggers-configurables.md` | Insight-24 — Triggers CRON/webhook configurables et `armed | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-25-j10-23-ux-atelier-tim-scheduling.md` | Insight-25 — UX Atelier/TIM : un seul point d'entrée par  | 2026-12-18 | 2 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/insight/insight-26-j10-24-hydratation-graphe-v2-reload.md` | Insight-26 — US-J10-24 : au reload, la topologie vient du  | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-27-ezim-g1-05-anomalies-parcours-ci.md` | Insight-27 — Anomalies repérées pendant US-EZIM-G1-05 (p | 2026-12-19 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/insight/insight-28-j10-25-audit-lecture-multiworkflow.md` | Insight-28 — US-J10-25 : journal d'audit en lecture borné | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-29-j10-25-recommandations-anomalies-archite.md` | Insight-29 — US-J10-25 : recommandations et anomalies dét | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-30-j10-26-snapshot-guardrails.md` | Insight-30 — US-J10-26 : guardrails anti-faux-succès (sna | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-31-ezim-g2-01-supervision-run-historique.md` | Insight-31 — Gate 2 / G2-01 : supervision fidèle d'un run | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-32-ezim-g2-01-ci-retour-experience.md` | Insight-32 — G2-01 : correction infra CI E2E (auth MongoDB | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-33-ezim-g2-02-replay-release-figee.md` | Insight-33 — Gate 2 / G2-02 : replay « à l'identique »  | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-34-j10-27-retour-tests-recommandations.md` | Insight-34 — US-J10-27 : retour d'expérience tests Mongo/ | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-35-j10-27-orphaned-migration.md` | Insight-33 — US-J10-27 : migration « orphaned » des inst | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-36-j10-28-reattach-in-place.md` | Insight-36 — US-J10-28 : reattach-in-place des instances o | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-37-ezim-g2-03-waiting-human-stepid.md` | Insight-37 — Gate 2 / G2-03 : waitinghuman utilisable par  | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-38-ezim-g2-04-poste-pilotage.md` | Insight-38 — Gate 2 / G2-04 : page Gestion = poste de pilo | 2026-12-21 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-39-ezim-g2-05-preuve-gate2.md` | Insight-39 — Gate 2 / G2-05 : preuve de sortie — identif | 2026-12-22 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-40-j10-29-worker-hardening.md` | Insight-40 — US-J10-29 : durcissement du worker J10 (error | 2026-12-22 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-41-jalon2-e02-menu-publication.md` | Insight-41 — US-J10-E02 : menu de publication — pattern  | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-42-jalon2-e05-sauvegarde-bouton-s.md` | Insight-42 — US-J10-E05 : auth E2E via addInitScript + bas | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-43-jalon2-e11-cartes-gestion.md` | Insight-43 — US-J10-E11 : cartes Gérer ses workflows —  | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-44-ux-c5-c7-snapshot-header-trigger.md` | Insight-44 — UX corrections C5/C7 : snapshot Atelier = rel | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-45-lot-ux-h-e2e-causes-racines.md` | Insight-45 — Lot UX H1-H5 + correctifs E2E : causes racine | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-46-e06-snapshots-unifies.md` | Insight-46 — US-J10-E06 : snapshots unifiés (`published`/ | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-47-e12-historique-dans-le-flux.md` | Insight-47 — US-J10-E12 : panneau Historique dans le flux  | 2026-12-29 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-audit externe-j1-02.md` | (sans titre) | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-audit-externe-j10-02-triage.md` | Triage de l'audit externe (`insight-audit externe-j1-02.md`) | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-us-j10-13-correctif-state-machine.md` | Insight US-J10-13 — correctif state machine AgentTurnState | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/insight/insight-vibe-01-proposition-armed-triggers.md` | Insight Vibe-01 — Proposition d'évolution (écrite par la | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/preuves/EZIM-G1-03/README.md` | Preuves — US-EZIM-G1-03 (triggers configurables) | 2026-12-18 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/rapport-ux-corrections-2026-12-29.md` | Rapport — Corrections UX (carte workflow, Gérer ses workf | 2026-12-29 | 3 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/runbook-j10-03.md` | Runbook US-J10-03 — Phase 2 : persistance + queue durable  | 2026-12-11 | 1 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/runbook-j10-12-egress.md` | Runbook US-J10-12 — Barrière egress L3/L4 côté hôte ga | 2026-12-11 | 4 | vivant (référencé) | garder |
| `Guides/Features/J10-RUNTIME/runbook-j10-15.md` | Runbook US-J10-15 — Persistance V2 des liens du graphe + b | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J10-RUNTIME/runbook-j10-artifacts.md` | Runbook — publication d’artefacts J10 et migration 013 | 2026-12-17 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J11-MEDIAS/README.md` | J11-MEDIAS — Médias natifs & voix en cloud proxied | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` | Backlog J11-MEDIAS (créé 2026-12-08 — specs prêtes dans | 2026-12-08 | 1 | vivant (référencé) | garder |
| `Guides/Features/J9-LLM/README.md` | J9-LLM — Catalogue de modèles central & mise à jour sém | 2026-12-02 | 16 | vivant (référencé) | garder |
| `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` | Capabilities spécifiques non encore gérées — J9-LLM (li | 2026-12-07 | 7 | vivant (référencé) | garder |
| `Guides/Features/J9-LLM/backlog/j9-llm-backlog.md` | Backlog J9-LLM — Catalogue de modèles central & sémantiq | 2026-12-09 | 4 | vivant (référencé) | garder |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/README.md` | Prompts Vibe — J9-LLM | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/cloture-j9-documentaliste.prompt.md` | Prompt Vibe — Clôture documentaire de J9-LLM (agent docum | 2026-12-08 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-00.prompt.md` | Prompt Vibe — US-J9-00 : Quick wins structurels bloquants  | 2026-12-02 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-01.prompt.md` | Prompt Vibe — US-J9-01 : Contrat pivot `ModelDescriptor` + | 2026-12-02 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-02.prompt.md` | Prompt Vibe — US-J9-02 : `ModelCatalogService` hybride + ` | 2026-12-02 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-03.prompt.md` | Prompt Vibe — US-J9-03 : Extension rétrocompatible du con | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-04.prompt.md` | Prompt Vibe — US-J9-04 : Normalisation `normalizeRequest`  | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-05.prompt.md` | Prompt Vibe — US-J9-05 : Vague 1 adapters Anthropic + Open | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-06.prompt.md` | Prompt Vibe — US-J9-06 : Vague 2 adapters — Google Gemin | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-07.prompt.md` | Prompt Vibe — US-J9-07 : Vague 3 adapters — GLM (Zhipu n | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-08.prompt.md` | Prompt Vibe — US-J9-08 : UI polymorphe `<LLMConfigForm />` | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-09.prompt.md` | Prompt Vibe — US-J9-09 : Prototype vs instance — detach- | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-10.prompt.md` | Prompt Vibe — US-J9-10 : Migration des écrans depuis le c | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-11.prompt.md` | Prompt Vibe — US-J9-11 : Paramètres LLM sans capabilities | 2026-12-04 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-12.prompt.md` | Prompt Vibe — US-J9-12 : Fondation capabilities — extens | 2026-12-04 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-13.prompt.md` | Prompt Vibe — US-J9-13 : Prototype — catalogue dynamique | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-14.prompt.md` | Prompt Vibe — US-J9-14 : Instance d'agent — héritage pr | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-15.prompt.md` | Prompt Vibe — US-J9-15 : Bloc agent du canvas — boutons  | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-16.prompt.md` | Prompt Vibe — US-J9-16 : Plafond tokens/coût par instance | 2026-12-04 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-17.prompt.md` | Prompt Vibe — US-J9-17 : Backfill des agents/prototypes ex | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-18.prompt.md` | Prompt Vibe — US-J9-18 : 401 GET /api/runs — anti-spam p | 2026-12-04 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-19.prompt.md` | Prompt Vibe — US-J9-19 : LLM locaux LAN — assouplissemen | 2026-12-04 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-20.prompt.md` | Prompt Vibe — US-J9-20 : Provider Amazon Bedrock (modèle  | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-21.prompt.md` | Prompt Vibe — US-J9-21 : Provider désactivé — verrouil | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-22.prompt.md` | Prompt Vibe — US-J9-22 : Design — modales prototype éla | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-23.prompt.md` | Prompt Vibe — US-J9-23 : Registre curaté — enrichisseme | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/prompts-vibe/us-j9-24.prompt.md` | Prompt Vibe — US-J9-24 : Passe robustesse capabilities — | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/proposition-capabilities-hors-settings.md` | Proposition v4 — Capabilities hors des paramètres LLM + p | 2026-12-04 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/backlog/proposition-corrections-qa-wave4.md` | Proposition — corrections QA vague 4 (2026-12-07) + dével | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/erreurs/2026-12-08-catalogue-modeles-vide-si-backend-down.md` | 2026-12-08 — Catalogue de modèles LLM vide dans les formu | 2026-12-09 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/erreurs/2026-12-11-qa-releve-main-modeles-modale-instance.md` | QA 2026-12-11 — Relevé sur main (J10 en cours) : modèles | 2026-12-11 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/erreurs/README.md` | J9-LLM — erreurs / incidents | 2026-12-02 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/README.md` | J9-LLM — insights des agents | 2026-12-02 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-02-securite.md` | J9-LLM / insight-02 — Audit sandbox Docker US-J9-00 (rése | 2026-12-02 | 2 | vivant (référencé) | garder |
| `Guides/Features/J9-LLM/insight/insight-03-contrat-roundtrip.md` | J9-LLM / insight — US-J9-03 : extension rétrocompatible d | 2026-12-03 | 1 | vivant (référencé) | garder |
| `Guides/Features/J9-LLM/insight/insight-09-model-descriptor.md` | J9-LLM / insight — US-J9-01 : contrat pivot `ModelDescript | 2026-12-02 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-13-normalization.md` | J9-LLM / insight — US-J9-04 : normalisation `normalizeRequ | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-14-vague1-adapters.md` | J9-LLM / insight — US-J9-05 : vague 1 adapters Anthropic + | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-15-vague2-adapters.md` | J9-LLM / insight — US-J9-06 : vague 2 adapters Gemini 3 (t | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-16-vague3-adapters.md` | J9-LLM / insight — US-J9-07 : vague 3 adapters — GLM (Zh | 2026-12-03 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-17-j9-10-migration-ecrans.md` | Insight 17 — US-J9-10 : migration des écrans depuis le ca | 2026-12-04 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-19-process-livraison-ci-insights.md` | insight-19 — Process de livraison des agents Vibe (rédig� | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-20-backfill-capabilities.md` | insight-20 — Backfill `capabilities` (US-J9-17, 2026-12-07 | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-20-j9-20-bedrock-ergo.md` | insight-20 — US-J9-20 : Provider Amazon Bedrock (Ergo) — | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-21-codeql-taint-rename-review-rule.md` | insight-21 — Règle de revue : renommage de paramètre pou | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-22-registre-curate-fraicheur-verifiedAt.md` | insight-22 — Fraîcheur du registre curaté (`verifiedAt`) | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-23-j9-21-provider-desactive-verrouillage.md` | insight-23 — Provider désactivé : verrouillage cohérent | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-23-j9-23-registre-mistral-xai.md` | insight-23 — Registre curaté Mistral (Voxtral) + xAI (Gro | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-24-j9-22-modales-relancer.md` | insight-24 — Modales élargies + « Relancer » réservé  | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/insight/insight-24-j9-24-robustesse-capabilities.md` | insight-24 — Passe robustesse capabilities (US-J9-24, 2026 | 2026-12-07 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/J9-LLM/runbook-migrations.md` | Runbook — migrations J9-LLM (déploiement) | 2026-12-07 | 2 | vivant (référencé) | garder |
| `Guides/Features/MEDIAS/ARCHITECTURE_MEDIA_ET_PERSISTANCE.md` | Architecture Media et Persistance Workflow | 2026-06-01 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/MEDIAS/README.md` | MEDIAS - README | 2026-06-01 | 2 | vivant (référencé) | garder |
| `Guides/Features/MENUS/MENU_ROBOTS.md` | (sans titre) | 2026-03-25 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/MULTILLM_LOCAL/ARCHITECTURE_MULTILLM_LOCAL.md` | Architecture Multi-LLM Locaux — Documentation Technique Co | 2026-03-25 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/MULTILLM_LOCAL/MULTILLM_LOCAL.md` | Plan d'Architecture et d'Implémentation : Gestion Multi-LLM | 2026-03-25 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/MULTIPLE_WORKFLOWS/MULTI_WORKFLOW_SYSTEM.md` | Multi-Workflow System — Guide Complet | 2026-03-25 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/MULTIPLE_WORKFLOWS/README.md` | MULTIPLE WORKFLOWS FEATURE - Complete Implementation Plan | 2026-03-25 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/REFONTE/README.md` | Refonte V1 → V2 — README de synthèse (architecture & fo | 2026-11-30 | 38 | vivant (référencé) | garder |
| `Guides/Features/REFONTE/backlog/v1-v2-refonte-backlog.md` | Backlog de refonte V1 -> V2 | 2026-11-30 | 5 | vivant (référencé) | garder |
| `Guides/Features/REFONTE/backlog/v1-v2-revue-code.md` | Revue de code post-clôture — feature refonte V1 → V2 (` | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/REFONTE/erreurs/rapport-hygiene-code-2026-11-21.md` | Rapport d'hygiène du code — constats, correctifs appliqu� | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/REFONTE/erreurs/resolution-audit-gate.md` | Résolution des 2 erreurs CI `npm audit --audit-level=high`  | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/REFONTE/erreurs/secUpdate.md` | (sans titre) | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/REFONTE/insight/insight-04-cicd-installation.md` | Insight post-feature v2 — agent `04-cicd-installation` (CI | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/REFONTE/insight/insight-06-frontend.md` | Insight post-feature v2 — agent `06-frontend` (campagne `a | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/REFONTE/insight/rapport-feature.md` | Rapport général de la feature — Refonte V1→V2 et jalon | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/REFONTE/insight/recommandations-architecte.md` | Insight — Recommandations et idées de perfectionnement à | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/SECURITE/README.md` | SECURITE — Zero-Secret Browser (BFF / proxy LLM unifié) � | 2026-12-04 | 11 | vivant (référencé) | garder |
| `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` | Backlog J8-SEC — « Zero-Secret Browser » (BFF / proxy LL | 2026-12-04 | 6 | vivant (référencé) | garder |
| `Guides/Features/SECURITE/backlog/us-sec-00-spec-contrats-llm-proxy.md` | US-SEC-00 — Spec détaillée des contrats du proxy LLM (Ze | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/SECURITE/backlog/us-sec-02-spec-vault-credentials.md` | US-SEC-02 — Spec : CredentialVaultService + API credential | 2026-11-30 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/SECURITE/erreurs/2026-12-04-audit-dompurify-mongoose-advisories.md` | 2026-12-04 — Advisories npm bloquant le gate `audit:all` s | 2026-12-04 | 1 | vivant (référencé) | garder |
| `Guides/Features/SECURITE/insight/recommandations-architecte.md` | SECURITE / insight — recommandations architecte (réserves | 2026-12-02 | 1 | vivant (référencé) | garder |
| `Guides/Features/SECURITE/insight/synthese-insights.md` | SECURITE / synthèse des insights J8-SEC (post-clôture, 202 | 2026-12-02 | 0 | à revue (non référencé, récent) | garder ou archiver (revue humaine) |
| `Guides/Features/TOOLS/GUIDE_ARCHITECTURE_FONCTIONS_ET_OUTILS.md` | Guide architecture fonctions et outils | 2026-05-13 | 2 | vivant (référencé) | garder |
| `Guides/Features/TOOLS/GUIDE_FONCTIONNEL_TOOLS.md` | (sans titre) | 2026-05-29 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/TOOLS/NATIVE_WEB_FETCH/PLAN_IMPLEMENTATION_TECHNIQUE_WEB_FETCH_NATIVE.md` | Plan d'implementation technique - refonte native `webfetchpy | 2026-05-29 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/Features/TOOLS/README.md` | TOOLS - README | 2026-05-13 | 1 | vivant (référencé) | garder |
| `Guides/Features/WORKFLOWLINKS/README.md` | WORKFLOWLINKS - Commandes de run, confirmations et suivi run | 2026-11-30 | 7 | vivant (référencé) | garder |
| `Guides/INSIGHTS/PROPOSITION_STOCKAGE_MEDIA_WORKSPACE_OUTPUTROOT.md` | Proposition - Projection du stockage media workflow-scope ve | 2026-03-19 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/INSIGHTS/V2-STATE-INSIGHTS/PLAN-FEATURES.md` | PLAN-FEATURES — plan général A-IR-DD2 (2026-12-02) | 2026-12-09 | 6 | vivant (référencé) | garder |
| `Guides/INSIGHTS/V2-STATE-INSIGHTS/Retour-plan-feature.md` | Retours validés de maniere générale pour Guides\INSIGHTS\ | 2026-12-08 | 6 | vivant (référencé) | garder |
| `Guides/INSIGHTS/V2-STATE-INSIGHTS/analyse-retours-archis-2026-12-02.md` | Analyse des retours archis — `archis.md` (02/12/2026) —  | 2026-12-02 | 2 | vivant (référencé) | garder |
| `Guides/QA_WORKFLOW_DEBUGGING.md` | 🔍 QA TEST GUIDE: Debugging Empty Workflow UI | 2026-07-02 | 1 | vivant (référencé) | garder |
| `Guides/RAG_SYSTEMS/COMPARATIFS_VECTORDB.md` | (sans titre) | 2026-01-23 | 2 | vivant (référencé) | garder |
| `Guides/RAG_SYSTEMS/PageIndex/ANALYSE.md` | (sans titre) | 2026-03-04 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/RAG_SYSTEMS/PageIndex/EXAMPLES.md` | Initialisation du client | 2026-03-04 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/RAG_SYSTEMS/PageIndex/SOURCES.md` | (sans titre) | 2026-03-02 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/RAG_SYSTEMS/RAG_PLAN_1_POC.md` | (sans titre) | 2026-02-18 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/RAG_SYSTEMS/RAG_PREAMBULE.md` | RAGPREAMBULE : Bienvenue dans A-IR-DD2 | 2026-07-02 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/README.md` | Guides A-IR-DD2 | 2026-12-04 | 4 | vivant (référencé) | garder |
| `Guides/RLM/SYNTHESE_RLM.md` | (sans titre) | 2026-01-23 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/SECURITY_AUDIT.md` | 🔒 RAPPORT D'AUDIT CYBERSÉCURITÉ | 2026-12-22 | 2 | vivant (référencé) | garder |
| `Guides/SESSION_SUMMARY_2026-02-19.md` | 📝 SESSION SUMMARY: Phase 2.3 Frontend Diagnostic Investig | 2026-02-20 | 1 | vivant (référencé) | garder |
| `Guides/TODO/J10-RUNTIME-archi-qa-todo.md` | TODO — J10-RUNTIME — critiques archi + QA (rapport `J10- | 2026-12-11 | 6 | vivant (référencé) | garder |
| `Guides/TODO/J10-RUNTIME-reste-a-faire.md` | J10-RUNTIME — Synthèse des insights et reste à faire (po | 2026-12-29 | 7 | vivant (référencé) | garder |
| `Guides/TRADUCTIONS/SYNTHESE_COMPLETE.md` | ✅ SYNTHÈSE COMPLÈTE - Audit & Complétion Traductions | 2026-02-17 | 0 | historique (non référencé, ancien) | archiver (proposition) |
| `Guides/UX/APP_DESIGN.md` | Guide de Design pour l'Application Workflow Agentique | 2026-12-29 | 13 | vivant (référencé) | garder |
| `Guides/UX/ELEMENTS.md` | Charte graphique — éléments UX | 2026-12-02 | 6 | vivant (référencé) | garder |
| `Guides/UX/UX_FEATURES_GUIDE.md` | Guide UX et Fonctionnalités - A-IR-DD2 | 2026-03-10 | 1 | vivant (référencé) | garder |
| `Guides/UX/revue-qa-page-par-page-2026-12-21.md` | Revue UX/QA page par page — 2026-12-21 | 2026-12-22 | 3 | vivant (référencé) | garder |

## Synthèse chiffrée (2026-12-30)

- **299 fichiers `.md`** sous `Guides/`.
- **60 référencés** par chemin exact dans le code/docs (→ vivants, à garder).
- **22 historiques anciens** (non référencés, dernière modif < 2026-10-01) → propositions d'archivage.
- **~217 récents non référencés** (insights, US, comptes rendus récents) → **revue humaine obligatoire** avant toute action.

## Plan de phases P3–P5 (estimation relative, pas en jours)

| Phase | Effort | Contenu | Risques principaux | Mitigation |
|---|---|---|---|---|
| P3 — `docs/` utilisateur | M–L | installation 3 parcours, 10 pages fonctionnalites, glossaire, 3 cas d'usage, `monitoring-live.md` (note impact Jalon 4) | parcours B non reproductible sans exécution réelle ; affirmations non vérifiables | exécution sur installation propre (@08/propriétaire), durée notée ; « À VÉRIFIER » sinon |
| P4 — captures + `docs:screenshots` | M | 14 captures + script Playwright manuel | données sensibles visibles sur captures ; dépend de P3 (cibles) | revue @02 systématique ; job manuel hors CI bloquante |
| P5 — rangement `Guides/` | L | index, archivage `90-archive/`, déplacements par sujet, 7 chemins protégés, références mortes `Guides/WIP/*`, contrôle des liens en CI | casser une référence codée (ex. `descriptorCapabilities.test.ts` **lit** un `.md`) | stratégie en 2 étapes (a) index+archivage, (b) déplacements ; mise à jour des références **dans la même PR** ; script de contrôle des liens |
| P6 — gouvernance `AGENTS.md` | S | 6 règles additives + en-têtes de statut | conflit avec instructions projet existantes | section additive uniquement, revue @09 |

## Questions au propriétaire (5 max — arbitrage requis avant P3–P5)

1. **P5 en deux étapes** : (a) index + archivage seul, puis (b) déplacements par sujet — valider ce découpage ? (recommandé vu les 7 chemins protégés)
2. **Archivage P5-a** : archiver directement les 22 documents « historique ancien » détectés, ou exiger une revue humaine fichier par fichier d'abord ?
3. **README P2** : anglais d'abord + version française `README.fr.md` (proposition de l'audit) — valider ?
4. **Captures P4** : les produis-tu manuellement (liste priorisée de 14) ou prioriser le script `npm run docs:screenshots` (@08) ?
5. **Règle P6 n°2** (insight §10 « évalué » → archivé au jalon suivant) : valider pour application immédiate ?
