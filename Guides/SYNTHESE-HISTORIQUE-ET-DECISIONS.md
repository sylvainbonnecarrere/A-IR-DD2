---
statut: vivant
jalon: J10 (clôture — volet documentation, phase P5-a)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Synthèse historique & décisions — ce que les anciens documents apportaient, et où est la vérité aujourd'hui

> **Décision record (P5-a, 2026-12-30)** — Propriétaire : « reprendre les sujets, vérifier l'adéquation avec le projet actuel, en faire un ou quelques fichiers de synthèse à jour en gardant les informations importantes », avec autorisation de suppression ; à défaut, archivage à la discrétion de l'agent, « décision responsable et réfléchie ».
>
> **Décision retenue par l'agent documentation : synthèse + archivage (`git mv`), PAS de suppression.** Motifs : (1) la connaissance durable est distillée ci-dessous et vérifiée contre le code actuel — c'est le cœur de la demande ; (2) la suppression n'apporte rien de plus que l'archivage puisque l'historique git préserve tout dans les deux cas — sa seule différence est de retirer la **découvrabilité** des originaux, or la traçabilité des décisions fait partie de la valeur du projet (le README présente justement un projet « construit avec des agents IA sous gouvernance ») ; (3) l'invariant projet « rien n'est supprimé » a protégé la connaissance jusqu'ici ; (4) la revue des 22 a révélé des **gaps documentaires** (ex. BDD) qu'une suppression aurait masqués — ils sont listés en §3 pour être comblés délibérément en P5-b. L'archivage reste **réversible** ; si le propriétaire souhaite vider l'archive plus tard, ce sera une décision séparée, la synthèse étant en place.

## 1. Méthode

Pour chacun des 22 documents « historique ancien » (INVENTAIRE P1 : zéro référence entrante par chemin exact **et** par nom de fichier hors `Guides/` — revérifié le 2026-12-30 — et dernière modif < 2026-10-01) : sujet repris, **statut actuel vérifié dans le code**, document vivant qui porte aujourd'hui le sujet (ou gap signalé), lien vers l'original archivé.

## 2. Table de synthèse (22 sujets)

| # | Sujet (original archivé) | Époque | Statut actuel (vérifié code 2026-12-30) | Doc vivante aujourd'hui |
|---|---|---|---|---|
| 1 | Plan d'implémentation Anthropic Claude 4.x ([original](90-archive/ANTHROPIC_CLAUDE4_IMPLEMENTATION_PLAN.md)) | 12/2025 | Chantier terminé ; providers Anthropic intégrés via adaptateur dédié (`adapters/anthropic.adapter.ts`) | [Fonctionnalités LLM](../docs/fonctionnalites/llm-providers-cles-coffre.md) + `Guides/Features/J9-LLM/` |
| 2 | Rapport migration MongoDB code-first ([original](90-archive/APPROVAL_REPORT.md)) | 01/2026 | Migration faite ; MongoDB = source de vérité unique (invariant V2) ; infra Mongoose 9 livrée (`Guides/Features/INFRA-MONGOOSE-9/`) | `AGENTS.md` §Invariants + `Guides/Features/INFRA-MONGOOSE-9/` |
| 3 | Chef de projet : action requise ([original](90-archive/CHEF_DE_PROJET_ACTION.md)) | 02/2026 | Document de pilotage éphémère, soldé | — (piloter via `Guides/60-suivi/` et backlogs de jalon) |
| 4 | Code review & cleanup summary ([original](90-archive/CODE_REVIEW_CLEANUP_SUMMARY.md)) | 03/2026 | Revue ponctuelle soldée ; les gates CI actuelles (`audit:all`, `audit:workflow-architecture:strict`) portent le nettoyage continu | `CONTRIBUTING.md` §Gates |
| 5 | Architecture rules — agent orchestration ([original](90-archive/Features/ARCHITECTURE/ARCHITECTURE_RULES.md)) | 03/2026 | Règles V1 ; les invariants V2 actuels sont dans `AGENTS.md` | `AGENTS.md` §Invariants + `Guides/00-vue-d-ensemble/ARCHITECTURE_GUIDE.md` |
| 6 | **Architecture base de données MongoDB** ([original](90-archive/Features/BDD/ARCHITECTURE_BASE_DONNEES.md)) | 03/2026 | ⚠️ **Doc V1** (décrit state frontend/localStorage) **en contradiction avec les invariants V2** — ne pas utiliser comme référence. **Gap** : pas de doc BDD vivante à date | **Gap à combler en P5-b** ; vérité actuelle : `AGENTS.md` §Layout/Invariants + `backend/src/repositories/` + `backend/src/migrations/` |
| 7 | Architecture média et persistance workflow ([original](90-archive/Features/MEDIAS/ARCHITECTURE_MEDIA_ET_PERSISTANCE.md)) | 06/2026 | Modèle actuel : journal + `MediaReference` (read model workflow-scopé), workspaces de run | `Guides/Features/MEDIAS/README.md` (vivant) + [docs médias](../docs/fonctionnalites/medias-memoire-sauvegarde.md) |
| 8 | Menu robots ([original](90-archive/Features/MENUS/MENU_ROBOTS.md)) | 03/2026 | Menu latéral actuel = `components/IconSidebar.tsx` (+ renommage Jalon 4) | Code `components/IconSidebar.tsx` + `Guides/40-ux/` |
| 9 | Architecture multi-LLM locaux ([original](90-archive/Features/MULTILLM_LOCAL/ARCHITECTURE_MULTILLM_LOCAL.md)) | 03/2026 | Modèles locaux = appel direct navigateur **sans clé**, URL loopback validées ; refusés en mode autonome (`LOCAL_MODEL_NOT_ALLOWED`) | [Fonctionnalités LLM](../docs/fonctionnalites/llm-providers-cles-coffre.md) + `Guides/Features/J9-LLM/` |
| 10 | Plan multi-LLM local ([original](90-archive/Features/MULTILLM_LOCAL/MULTILLM_LOCAL.md)) | 03/2026 | Idem #9 — plan d'implémentation soldé | Idem #9 |
| 11 | Multi-workflow system guide ([original](90-archive/Features/MULTIPLE_WORKFLOWS/MULTI_WORKFLOW_SYSTEM.md)) | 03/2026 | Fonctionnalité **vivante** (page Gérer vos workflows, Workflow Actuel, plusieurs workflows) mais doc d'époque | [docs/fonctionnalites](../docs/fonctionnalites/README.md) + US J10 (Gestion) ; **gap** : page dédiée à écrire en P5-b |
| 12 | Multi-workflows README/plan ([original](90-archive/Features/MULTIPLE_WORKFLOWS/README.md)) | 03/2026 | Idem #11 | Idem #11 |
| 13 | Guide fonctionnel tools ([original](90-archive/Features/TOOLS/GUIDE_FONCTIONNEL_TOOLS.md)) | 05/2026 | Outils actuels : 11 fonctions natives + sandbox Docker ; runtime autonome limité à `web_fetch` | [Fonctions personnalisées](../docs/fonctionnalites/fonctions-personnalisees.md) + `Guides/Features/TOOLS/` (docs vivants conservés) |
| 14 | Plan technique web_fetch natif ([original](90-archive/Features/TOOLS/NATIVE_WEB_FETCH/PLAN_IMPLEMENTATION_TECHNIQUE_WEB_FETCH_NATIVE.md)) | 05/2026 | `web_fetch` natif **livré** (allowlist + anti-rebinding) ; durcissement H6 en revue @02 séparée | [Fonctions personnalisées](../docs/fonctionnalites/fonctions-personnalisees.md) + `backend/python/native/web_fetch_py.py` |
| 15 | Proposition stockage média workspace/outputRoot ([original](90-archive/INSIGHTS/PROPOSITION_STOCKAGE_MEDIA_WORKSPACE_OUTPUTROOT.md)) | 03/2026 | Proposition intégrée au modèle journal + MediaReference (voir #7) | `Guides/Features/MEDIAS/README.md` |
| 16–18 | RAG PageIndex : analyse / exemples / sources ([originaux](90-archive/RAG_SYSTEMS/PageIndex/)) | 03/2026 | **POC documentaire non livré** : aucun code RAG serveur actuel (vérifié `backend/src/services` & `domain`, aucun `\bRAG\b`) | **Gap assumé** : si le RAG reprend, écrire une doc vivante dédiée ; sinon rien à porter |
| 19 | RAG plan POC ([original](90-archive/RAG_SYSTEMS/RAG_PLAN_1_POC.md)) | 02/2026 | Idem #16–18 | Idem |
| 20 | RAG préambule ([original](90-archive/RAG_SYSTEMS/RAG_PREAMBULE.md)) | 07/2026 | Idem #16–18 | Idem |
| 21 | Synthèse RLM ([original](90-archive/RLM/SYNTHESE_RLM.md)) | 01/2026 | **Aucune occurrence RLM dans le code actuel** (vérifié backend + components) — piste abandonnée | Rien à porter ; original archivé pour la trace |
| 22 | Synthèse traductions (audit & complétion) ([original](90-archive/TRADUCTIONS/SYNTHESE_COMPLETE.md)) | 02/2026 | i18n actuel = **6 langues** (de, en, es, fr, pt, ua — vérifié `i18n/`) ; l'audit de l'époque est périmé | `i18n/` + [README](../README.fr.md) ; factuel « 5 langues » corrigé dans `Guides/README.md` (cette PR) |

## 3. Gaps documentaires créés ou confirmés par cette revue (à combler en P5-b, pas masqués)

1. **BDD** : le seul doc BDD était une relique V1 contradictoire → **à réécrire** (vérité : `AGENTS.md` + `backend/src/repositories/` + `backend/src/migrations/`). Dossier `Guides/Features/BDD/` vidé par l'archivage.
2. **Multi-workflows** : fonctionnalité vivante sans page dédiée à jour → page `docs/fonctionnalites/` à créer.
3. **Dossiers vidés** par l'archivage : `Features/ARCHITECTURE/`, `Features/BDD/`, `Features/MENUS/`, `Features/MULTILLM_LOCAL/`, `Features/MULTIPLE_WORKFLOWS/` (git ne suit pas les dossiers vides — ils disparaissent, c'est voulu) ; leurs sujets vivants sont portés par `AGENTS.md`, `Guides/00-vue-d-ensemble/ARCHITECTURE_GUIDE.md`, `Guides/Features/J9-LLM/`, `Guides/40-ux/`, `docs/`.
4. **RAG / RLM** : pistes non livrées — trace conservée en archive, rien à porter tant qu'elles ne redémarrent pas.

## 4. Réversibilité

Chaque original est déplacé par `git mv` dans `Guides/90-archive/` (structure relative préservée) avec en-tête `statut: historique` ajouté : historique git intact, restauration possible par `git mv` inverse. La présente synthèse est le point d'entrée vivant ; les originaux sont la profondeur.
