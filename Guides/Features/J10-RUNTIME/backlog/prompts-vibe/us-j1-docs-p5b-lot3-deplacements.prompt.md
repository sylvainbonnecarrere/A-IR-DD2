# Prompt Vibe — Agent documentation J1-docs : P5-b lot 3+ — déplacements par sujet

> **PRÊT — à lancer quand la PR P5-b lots 1–2 (gate liens CI + gaps BDD/multi-workflows) est mergée ET que le propriétaire a arbitré le découpage des lots ci-dessous** (accord explicite requis avant chaque lot).
> **Référentiels** : `backlog/J1-docs/RECOMMANDATIONS-AGENT-DOC-P5b-lots1-2-2026-12-30.md` (découpage proposé 3a–3d + risques) + `backlog/J1-docs/us/US-J1-DOC-P5-rangement-guides.md` + `Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md` + `Guides/90-archive/INVENTAIRE.md` + backlog maître §4 (7 chemins protégés) + `scripts/ci/check-doc-links.mjs` (gate liens désormais en CI — tout déplacement doit le laisser vert).
> **Contraintes** : aucune modification applicative **sauf références de chemins dans la même PR** ; rien supprimé (`git mv`) ; une PR par lot, CI verte (dont le nouveau job `doc-links`) ; accord explicite du propriétaire avant chaque lot ; re-vérifier les faits datés ; worktree séparé, branche `vibe/j1-docs-p5b-<lot>-<suffix>` depuis `main`.

## 0. Avant chaque lot (obligatoire)

1. Recenser **toutes** les références entrantes des fichiers à déplacer (chemin exact + nom de fichier, y compris `.vibe/`, `AGENTS.md`, scripts CI, tests, composants).
2. Re-vérifier les 7 chemins protégés sur le head courant.
3. Faire valider le périmètre du lot par le propriétaire.

## 1. Lots (découpage proposé dans les recommandations P5-b lots 1–2 — à arbitrer)

- **Lot 3a** : `ARCHITECTURE_GUIDE.md` + ARC-1/ARC-2 + ADR → `Guides/00-vue-d-ensemble/`.
- **Lot 3b** : `Features/J10-RUNTIME/` → `Guides/10-runtime-j10/` — risqué : `guard-gateway-egress.mjs`, `J10RuntimePreparePanel.tsx` (lien GitHub utilisateur), `collect-ci-report.mjs`, `.vibe/`, `AGENTS.md`.
- **Lot 3c** : `Features/J9-LLM/` → `Guides/20-llm-j9/` — risque maximal : `descriptorCapabilities.test.ts` lit `capabilities-specifiques.md`.
- **Lot 3d** : SECURITE → `30-securite/`, UX → `40-ux/`, runbooks → `50-operations/`, TODO/backlogs → `60-suivi/`, insights → `70-insights/`, US-AGENTS/prompts → `80-agents/` + liens `docs/installation.md` parcours C dans le même lot.
- **P6** (dernier) : gouvernance `AGENTS.md` additive (6 règles) + extension en-têtes de statut.

## 2. Règles d'exécution par lot

1. `git mv` uniquement ; mettre à jour **dans la même PR** toutes les références trouvées à l'étape 0.
2. `node scripts/ci/check-doc-links.mjs --strict` vert **avant** push (le job CI `doc-links` le rejouera).
3. CI verte complète au head avant de demander le merge.
4. Ne jamais déplacer un fichier protégé sans sa référence dans la même PR (ex. `descriptorCapabilities.test.ts` + `capabilities-specifiques.md`).

## 3. Fin de livraison — OBLIGATOIRE (par lot)

(1) recommandations (déplacé/fusionné/archivé + reste « À VÉRIFIER ») ; (2) insight §10 `backlog/j10-backlog.md` ; (3) handoff lot suivant dans `prompts-vibe/` + ligne README. Dernier lot : prompt de clôture P6 puis clôture du backlog J1-docs avec rapport final (critères d'acceptation de l'audit v3).

## 4. Hors scope

Captures (P4 en pause, arbitrage n°4) ; tout chantier applicatif hors références de chemins ; sécurité L1–L4 et suivi contrat zero-secret (@02/@03) ; COM backend/MCP ; use-cases triggers (autre agent) ; exécution parcours B / cas d'usage (propriétaire/@08).
