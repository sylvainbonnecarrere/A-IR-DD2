# Insight-23 — Cycle release → activation → désactivation exposé dans l'UI (US-EZIM-G1-02)

## Ce qui a été décidé

- **Nouvelle route `POST /api/j10/workflows/:id/deployments/deactivate`** `{ reason? ≤ 500 }` :
  arrêt NORMAL `active→inactive`, distinct du kill switch (urgence). Réponse
  `200 { deployment, acceptsNewTriggers:false, runningRuns }` — les runs en cours
  continuent (non annulés), `activeReleaseId` conservé pour l'historique. Audit
  `deactivate` tracé (nouvelle action ajoutée au modèle append-only). Non actif →
  `409 DEPLOYMENT_NOT_ACTIVE` (idempotence).
- **`activate` accepte désormais `releaseId?`** : si absent, la release est créée
  depuis le brouillon courant (même flux que « publier » : validation → snapshot →
  hash sha256 → persistance) puis activation atomique. `expectedRevision?` →
  `409 REVISION_CONFLICT`. La création de release est mutualisée avec
  `POST /releases` via le helper `createReleaseFromDraft`.
- **Invariant « état inchangé » renforcé** : en environnement non câblé
  (`RUNTIME_NOT_WIRED`), la garde intervient AVANT toute écriture — aucune release
  n'est créée si l'activation sera refusée (testé).
- **Client** : `j10RuntimeService` gagne 6 méthodes (`createRelease`,
  `activateDeployment`, `deactivateDeployment`, `swapDeployment`, `enableKillSwitch`,
  `clearKillSwitch`), toutes passées par `workflowIdGate` (sentinelle → 0 requête).
- **UI** : `J10DeploymentControls` + `J10PublishReleaseControls` dans la barre
  workflow. Badge projeté `Manuel | À compléter | Prêt | Actif | En pause/erreur`
  (projection UI, pas un contrat de stockage). Testids `j10-activate-button`,
  `j10-deactivate-button`, `j10-publish-button`, `j10-swap-button`,
  `j10-kill-switch-toggle`, `j10-deployment-status`, `j10-releases-panel`.
- **Séparation sélection ≠ activation** : `Workflow.isActive` reste la sélection
  UI ; seul `WorkflowDeployment.status` décide de l'automatisation (inchangé).

## Règles notées (réutilisables)

- Deactivate ≠ kill switch : deux parcours UI séparés (confirmation explicite +
  raison obligatoire au clear), deux actions d'audit distinctes. Ne jamais fusionner.
- Garde fail-closed AVANT persistance : `RUNTIME_NOT_WIRED` bloque avant création
  de release quand `releaseId` est absent (sinon la « publication » fuirait alors
  que l'activation est refusée).
- Scheduler : après deactivate, `deploymentAcceptsNewTriggers` → false, les ticks
  CRON sont bloqués avec raison `deployment_not_active` (test
  `j10-08-scheduler.test.ts`) — 0 nouveau run, runs en cours continuent.
- Composants UI défensifs : toujours `Array.isArray` / optional-chaining sur les
  champs de réponse (un corps partiel ne doit jamais crasher l'arbre React —
  vu en semi-E2E navigateur).

## Propositions d'amélioration (à arbitrer)

1. E2E navigateur complet du Gate 1 (`EZIM.Gate1.parcours.e2e.spec.ts`, étapes 6–10
   de `GATE-1-PARCOURS-E2E.md`) à jouer dans le job câblé `j10-e2e-gate1-parcours`.
2. Bannière « modifié ailleurs » + « Recharger » sur 409 `REVISION_CONFLICT`
   (activate avec `expectedRevision`) — le toast seul est insuffisant pour un expert.
3. Panneau d'audit des transitions (lecture de `GET .../deployments` → `audit[]`)
   directement dans la barre Supervision.
