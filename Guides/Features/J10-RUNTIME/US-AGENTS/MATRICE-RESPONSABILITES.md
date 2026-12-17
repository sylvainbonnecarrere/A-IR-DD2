# MATRICE-RESPONSABILITES — Consolidation EZIM (détail Gates 0–1)

Agents : 02 sécurité · 03 backend · 04 cicd/installation · 05 testeur domaine · 06 frontend · 07 designer UX ·
08 testeur E2E · 09 architecte applicatif (arbitre/ADR/gates) · 10 sécurité-audit · 11 codeur fonctions ·
15 archi BDD J10 · 16 runtime engine · 17 Tim triggers · 18 canvas/supervision UI. Base : main `4e351e7`.

| Domaine / lot | US | Owner | Avec | Fichiers / modules clés | Preuve attendue |
|---|---|---|---|---|---|
| Config 3 modes + diagnostic | G0-01 | 16 | 04, 10, 08 | `backend/.env.example`, `backend/scripts/runtime/check-runtime.cjs` + `runtime-utils.cjs`, `config/environment.ts`, `scripts/ci/guard-env-example.mjs`, `ci.yml` | `runtime:check` distingue stub/prêt/non prêt ; guard vert ; `GATE-0-VALIDATION.md` rempli |
| Graphe canvas ↔ V2 | G1-01 | 18 | 06, 15, 08 | `components/WorkflowCanvas.tsx:460,1175`, `stores/useDesignStore.ts:55,638,881`, `services/workflowService.ts:407,442`, `hooks/useWorkflowData.ts` (purge), `backend/src/routes/workflows.routes.ts:596-754` | edge survit au reload (E2E) ; 0 écriture legacy ; release = graphe persisté |
| Cycle release→activation→désactivation | G1-02 | 15 | 18, 03, 06, 07 | `backend/.../j10WorkflowDeployments.routes.ts` (+`deactivate`, activate `releaseId?`), `domain/workflow/workflowDeployment.contract.ts`, `services/j10RuntimeService.ts`, `components/workflow/J10*Controls.tsx` | activer/arrêter à l'écran ; désactiver → 0 nouveau run, runs continuent ; kill switch distinct ; états Manuel/À compléter/Prêt/Actif/En pause-erreur |
| Triggers UI (CRON/webhook, armed, test) | G1-03 | 17 | 18, 07, 15, 03/06 | `domain/workflow/workflowTrigger.contract.ts` (+`armed?`), `models/WorkflowTrigger.model.ts`, `services/j10/triggerScheduler.service.ts`, `routes/j10WorkflowTriggers.routes.ts` (nouveau), `routes/j10Webhooks.routes.ts:55`, `components/Tim*` | CRON créé via UI ; désarmé → 0 run ; webhook test 202, double livraison → 1 run ; secret jamais exposé ; URL de test |
| Runtime réel visible/installable | G1-04 | 16 | 04, 10, 08 | `GET /api/j10/runtime/status` (nouveau), `services/j10RuntimeService.ts`, bandeau `WorkflowToolbar` (`automation-badge-not-wired`), panneau préparation, `ci.yml` (assert wired job Gate 1) | UI affiche Simulation/Runtime prêt/Runtime bloqué ; preuve E2E refusée si stub ; 0 secret UI/logs |
| Parcours E2E Gate 1 | G1-05 | 08 | 18, 17, 16 | `tests/fonctionnels/EZIM.Gate1.parcours.e2e.spec.ts`, `playwright.j10e2e.config.ts`, job `ci.yml` `j10-e2e-gate1-parcours`, `GATE-1-PARCOURS-E2E.md` | parcours 100 % UI vert en CI (wired + vault test étiqueté) + preuve opérateur staging (vrai provider) ; release contient l'edge |
| Contrat artefacts commun | G1-06 | 15 | 16, 11 | contrat `ArtifactRef` partagé front/back, `services/j10/runWorkspace.ts`, routes artefacts J10, ancien workspace `source/build/output` | chemins relatifs, hash SHA-256 vérifié, 0 chemin absolu, un seul résolveur, idempotence par hash |
| Gouvernance / ADR / gates | — | 09 | tous | `US-AGENTS/*`, `backlog/j10-backlog-consolidation.md`, ADR par lot | chaque lot a problème prouvé/décision/alternatives/impacts/risques/preuve/résultat (format §5 backlog) ; ≥1 insight §10 par US |
| Sécurité transversale | — | 02/10 | — | zero-secret, vault://, HMAC, CSP, guards | relecture chaque PR EZIM ; grep secrets artefacts CI |
| CI / livraison | — | 04 | — | `ci.yml`, `scripts/ci/guard-*.mjs`, lockfile dual npm | PR ready 1er push ; `gh pr checks` pass/skipping au head ; merge local main |

Règle : un agent ne sort pas de sa ligne sans ADR tranché par 09.
