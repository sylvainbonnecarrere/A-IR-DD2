# US-AGENTS — Détail opérationnel de la consolidation EZIM (Gates 0 et 1)

**Décision de direction :** `../backlog/j10-backlog-consolidation.md` (backlog J10-EZIM, 2026-12-17, décideur 09),
issue de `../audit-livraison/AUDIT-E-ARCHI-ROADMAP-apres-J10.md` (Option B) après revue des audits A–D.
Cadrage : `../RAPPORT-ARC-1-ARCHITECTURE-RUNTIME.md` + `../RAPPORT-ARC-2-ARCHITECTURE-RUNTIME.md`,
`Guides/60-suivi/J10-RUNTIME-reste-a-faire.md`, profils `.vibe/prompts/15-*`…`18-*`.

Ce dossier détaille **uniquement les Gates 0 et 1** en US exécutables (un fichier par US, 13 sections
obligatoires). Les Gates 2–5 ne sont publiés que sous forme de **cadre contraint** (`GATES-2-5-CADRE.md`) :
« aucun lot N+1 n'est détaillé en US tant que le gate N n'est pas prouvé » (règle 5 du backlog EZIM).

Base code du cadrage : main `4e351e7` ; base réellement utilisée pour G1-06 : main `bd34e3d` (head constaté dans le dépôt).
Process de livraison de cette session : branche + PR draft dès le 1er push, CI verte constatée au head
(`gh pr checks <N>`) avant merge local main, jamais de push direct de code sur main,
≥1 insight évalué au §10 par US livrée, DoD §8 (0 erreur console navigateur).

## Index des US et ordre d'exécution

| Ordre | Fichier US | Gate | Owner (backlog EZIM) | Avec | Statut |
|---:|---|---|---|---|---|
| 1 | `US-EZIM-G0-01-standardiser-trois-modes.md` | 0 | 16 | 04, 10, 08 | ✅ livré #134 (`2e13c72`) — Gate 0 validé ; mode 3 opérationnel réservé au Gate 3 |
| 2 | `US-EZIM-G1-01-unifier-graphe-canvas-persistance-v2.md` | 1 | 18 | 06, 15, 08 | ✅ **livrée — PR #136 mergée `187f040`** (head `6b190ff`, CI verte sauf FP CodeQL advanced-security en attente de dismissal manuel ; insight-21) — débloque G1-02 + G1-04 |
| 3 | `US-EZIM-G1-02-cycle-release-activation-desactivation.md` | 1 | 15 | 18, 03, 06, 07 | ✅ **livrée — PR #140 mergée `3d1a5e6`** (head `7b31673`, 35 pass/skipping 0 fail ; insight-23) — **G1-03 débloqué** |
| 4 | `US-EZIM-G1-03-trigger-cron-configurable-ui.md` | 1 | 17 | 18, 07, 15, 03/06 | ✅ **livrée — PR #147 mergée `0b31872`** (head `cc77dcb`, 35 pass/skipping 0 fail ; insight-24 = insight-vibe-01) — **G1-05 débloqué** |
| 5 | `US-EZIM-G1-04-runtime-reel-installable.md` | 1 | 16 | 04, 10, 08 | ✅ **livrée — PR #144 mergée `e05665d`** (head `08f0b50`, 35 pass/skipping 0 fail, job `j10-e2e-gate1-parcours` assert wired ; insight-22) |
| 6 | `US-EZIM-G1-06-contrat-artefacts-commun.md` | 1 | 15 | 16, 11 | ✅ **livrée — PR #137 mergée `d8aa2f1`** (head `b6ab055`, 34 pass/skipping 0 fail ; ADR-001 + insight-20) — ne valide pas le Gate 1 à elle seule |
| 7 | `US-EZIM-G1-05-parcours-e2e-verite-ci.md` | 1 | 08 | 18, 17, 16 | ✅ **livrée — PR #153 mergée `6b981c2`** (head `e23592a`, 34 pass/1 skipping/0 fail, job `j10-e2e-gate1-parcours` PASS 5m8s run `50379583202`, parcours étapes 1-10 ✅ CI 100 % UI ; insight-27 ; fix arête canvas A5) — spec `EZIM.Gate1.parcours.e2e.spec.ts` (projet `chromium-gate1-parcours`) + job `j10-e2e-gate1-parcours` branché sur le parcours UI 100 % (wired + faux provider « protocole » `J10_E2E_FAKE_LLM_BASE_URL`) + fix canvas : arête vers nœud agent résolue `node-<instanceId>` → id nœud V2 (`useEdgePersistenceActions`, plus de 422) |

**Gate 0 VALIDÉ** : modes 1–2 exécutés ; mode 3 défini, diagnostiqué et fail-closed.
La preuve staging/egress reste un critère Gate 3.
**Gate 1 VALIDÉ** : `GATE-1-PARCOURS-E2E.md` rempli (job CI `j10-e2e-gate1-parcours` vert, wired + Vault,
preuve opérateur staging avec vrai provider, verdict 09) → alors seulement le détail des Gates 2–5.

## Synthèses

- `MATRICE-RESPONSABILITES.md` — domaine × agent × fichiers × preuve attendue.
- `GATE-0-VALIDATION.md` — procédure + preuves des 3 modes runtime.
- `GATE-1-PARCOURS-E2E.md` — scénario de preuve obligatoire du Gate 1 (UI uniquement).
- `GATES-2-5-CADRE.md` — objectifs contraints, critères d'entrée/sortie, risques (pas d'US).

## Non-négociables (rappel, contraignent chaque US)

Pas de second moteur · MongoDB source de vérité · `useDesignStore` source unique du graphe en édition ·
0 écriture des legacy `Workflow.nodes/edges` · run autonome = release/snapshot figé, jamais le brouillon ·
Atelier = brouillon+tests, Supervision = release exacte du run · désactivation normale ≠ kill switch ·
`Workflow.isActive` = sélection, `WorkflowDeployment.status` = automatisation · `RunWorkspace` isolé par
runId, `ArtifactRef` contrat commun · Socket.IO signale, Mongo/REST autorité · 0 logique runtime dans
`V2AgentNode` · `browser-loopback` interdit en autonome · Gate 1 prouvé avec handlers `wired` + Vault résolu
(faux provider HTTP = tests de protocole uniquement) · pas de migration React Flow / Nango / MCP global /
Firecracker / refonte V2AgentNode sans défaut mesuré.
