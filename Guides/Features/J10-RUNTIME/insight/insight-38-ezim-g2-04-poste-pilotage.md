# Insight-38 — Gate 2 / G2-04 : page Gestion = poste de pilotage (sélection ≠ activation)

## Ce qui a été décidé

- **Composant `WorkflowPilotageControls`** (`components/workflow/WorkflowPilotageControls.tsx`) :
  poste de pilotage par workflow dans la page Gestion. Distingue deux états INDÉPENDANTS :
  - « sélectionné » : géré par le bouton de la card (`WorkflowCard`), badge neutre ;
  - « automatisation » : badge coloré avec `deployment.status`, hash court de la release
    active, et kill switch libellé **« Arrêt d'urgence »** (#150).
- **Actions depuis la card** (sans aller sur l'atelier) : Activer / Désactiver
  l'automatisation, déclencher / lever l'**Arrêt d'urgence** (raison obligatoire, auditée) —
  appels existants `j10RuntimeService` (G1-02 #140 / #150), mapping d'erreurs i18n.
- **Règles entérinées** :
  - Sélection ≠ activation : deux badges séparés, jamais confondus ;
  - Kill switch = « Arrêt d'urgence », DISTINCT de « Arrêter l'automatisation » (deactivate) ;
  - Jamais de kill switch implicite : la désactivation n'active JAMAIS l'arrêt d'urgence ;
  - Workflow sans déploiement → « Automatisation inactive » (pas d'erreur) ;
  - Invité / backend down → AUCUN badge, zéro requête j10 (pattern existant).
- **Intégration** : `WorkflowCard` utilise désormais `WorkflowPilotageControls` à la place
  du badge basique `WorkflowAutomationBadge` (un seul chargement par card :
  `getDeployment` + `listReleases` conditionnel pour le hash).
- **i18n ×6** : 3 nouvelles clés `j10_pilotage_*` (`inactive`, `active` avec `{hash}`,
  `emergency_stop`), réutilisation des clés `j10_deploy_*` existantes.

## Simplifications assumées (hors scope)

- **Pas de route summary** `GET /api/j10/workflows/deployments/summary` : N appels
  `getDeployment` par card acceptés (pattern existant de `WorkflowAutomationBadge`).
  Si la page Gestion grossit (pagination), créer la route summary en US dédiée.
- **Pas de swap de release** depuis la card : réservé à `J10DeploymentControls`
  (barre atelier, workflow courant). La card expose activate/deactivate/kill-switch.

## Tests

- Composant `WorkflowPilotageControls.test.tsx` : 12 tests (badges ×4, actions ×6,
  erreurs, invité/backend-down). Non-régression : 58 suites / 297 tests front verts.
