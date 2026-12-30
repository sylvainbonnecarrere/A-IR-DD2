---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Recommandations — agent documentation J1-docs (P5-b lots 1–2, 2026-12-30)

## Livré (cette PR)

### Lot 1 — contrôle des liens CI (règle gouvernance P6 n°5)
- **`scripts/ci/check-doc-links.mjs`** : vérificateur de liens relatifs markdown (liens inline + images, hors code fenced, hors http/ancres/chemins absolus ; ancres non validées en v1 — documenté dans l'en-tête).
- **Job CI bloquant `doc-links`** ajouté à `.github/workflows/ci.yml` (`node scripts/ci/check-doc-links.mjs --strict`) + ajouté au `needs:` du job `report`. YAML validé.
- **Design decision documentée** : `Guides/90-archive/` **exclu par défaut** (option `--include-archive` pour diagnostic) — les documents archivés sont des snapshots figés dont les liens relatifs internes reflètent leur emplacement d'origine ; les éditer falsifierait des preuves. La synthèse vivante porte les pointeurs à jour.
- **Assainissement de l'existant** (26 liens cassés détectés au premier run) :
  - 5 liens de la synthèse P5-a corrigés (`../../docs/` → `../docs/`) ;
  - 5 liens morts pré-existants de `Guides/README.md` corrigés : `UX_FEATURES_GUIDE.md` → `UX/UX_FEATURES_GUIDE.md` (fichier réel) ; les 4 liens `../documentation/*.md` (fichiers **inexistants dans tout le dépôt**) remplacés par des ressources vivantes + note honnête ;
  - 16 liens internes aux documents **archivés** (90-archive/) : laissés tels quels par design (snapshots figés), exclus du gate.
- **Résultat** : gate strict vert sur l'arbre vivant — **396 fichiers .md, 200 liens relatifs, 0 cassé** (nouveaux fichiers inclus, vérifié après `git add`).

### Lot 2 — gaps documentaires (issus de la revue P5-a)
- **`Guides/Features/BDD/ARCHITECTURE_BDD_V2.md`** (vivant) : doc BDD V2 réécrite depuis le code — invariants (MongoDB source de vérité, zéro reliquat V1, graphe `WorkflowNodeV2`/`WorkflowEdge`), inventaire des modèles, repositories, migrations 001→015, runs durables (leases/fencing), sécurité. Remplace explicitement la relique V1 archivée (pointeur dans l'en-tête).
- **`docs/fonctionnalites/multi-workflows.md`** (11e page) : gérer plusieurs workflows (cartes, Workflow Actuel, défaut, bascule, supervision 30 j) + règle sélection ≠ déploiement + pointeur vers les docs d'époque archivés. Index `fonctionnalites/README.md` et `docs/index.md` mis à jour (10 → 11 pages).

## Vérifications

- 7 chemins protégés re-vérifiés présents et références valides sur le head `c3644ba1` avant travaux.
- Gate liens strict vert après chaque ajout (y compris fichiers nouveaux stagés).
- YAML du workflow CI parsé et valide.
- Aucune modification applicative (seuls : nouveau script CI, job CI, docs, index).

## Reste à faire — lot 3+ (déplacements par sujet) : **accord explicite du propriétaire requis avant chaque lot**

Proposition de découpage (à arbitrer) :
1. **Lot 3a** : `Guides/ARCHITECTURE_GUIDE.md` + rapports ARC-1/ARC-2 + ADR → `Guides/00-vue-d-ensemble/` (peu de références codées ; vérifier `collect-ci-report.mjs` qui cite `Features/REFONTE/README.md`).
2. **Lot 3b** : `Guides/Features/J10-RUNTIME/` → `Guides/10-runtime-j10/` — **lot à risque** : `guard-gateway-egress.mjs` (runbook egress + motif insight), `J10RuntimePreparePanel.tsx` (lien GitHub utilisateur vers GATE-0), `collect-ci-report.mjs`, `.vibe/` (17 fichiers), `AGENTS.md` (5 occurrences). À traiter en PR dédiée avec mise à jour de toutes ces références dans la même PR.
3. **Lot 3c** : `Guides/Features/J9-LLM/` → `Guides/20-llm-j9/` — **risque maximal** : `tests/unitaires/descriptorCapabilities.test.ts` **lit** `backlog/capabilities-specifiques.md` (le test échoue si le fichier bouge sans mise à jour dans la même PR).
4. **Lot 3d** : SECURITE → `30-securite/`, UX → `40-ux/`, runbooks → `50-operations/`, TODO/backlogs → `60-suivi/`, insights → `70-insights/`, US-AGENTS/prompts → `80-agents/` ; mettre à jour les liens `docs/installation.md` parcours C dans le même lot.
5. **P6** ensuite : gouvernance `AGENTS.md` additive (6 règles) + extension des en-têtes de statut.

## Points ouvert

- **P4 captures** : toujours en pause (arbitrage n°4).
- **Parcours B / 3 cas d'usage P3** : exécution propriétaire/@08 en parallèle — marqueurs « À VÉRIFIER » toujours en place.
- Suivi sécurité hors scope docs : amendement contrat §1 troncature byte-exacte + traçage `perEntryBytes` (TODO @02/@03, main `c3644ba1`).
