# Prompt Vibe — US-EZIM-G2-04 : page Gestion = poste de pilotage (sélection ≠ activation, déploiement + kill switch visibles) — Gate 2

> **PRÊT — lancer depuis le dernier `origin/main`** (G2-01 #156, G2-02 #157, G2-03 #160 mergées ; Gate 1 VALIDÉ).
> **Contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/GATES-2-5-CADRE.md` §GATE 2, US **G2-04** : transformer la page Gestion en poste de pilotage **sans confondre sélection et activation** — `Workflow.isActive` = sélection UI (fix #150), `WorkflowDeployment.status` = automatisation, kill switch libellé « Arrêt d'urgence » (#150). Sortie : revue UX + tests composants.
> **État actuel à vérifier au head** : `components/BosWorkflowManagementPage.tsx` (~:319) n'affiche que `isActive === currentWorkflowId` (sélection) — pas l'état du déploiement. Lectures existantes : `GET /api/j10/workflows/:id/deployments` (statut, activeReleaseId, `killSwitch` booléen, `acceptsNewTriggers`, `runtimeWired`), `GET .../deployments/audit` (#154, borné), routes activate/deactivate/kill-switch (#140/#150).
> Agents : **`@07-designer-ux`** (lead) + **`@18-canvas-supervision-ui`** + **`@03-backend`** (si lecture agrégée nécessaire) + **`@08-testeur-e2e`**.
> Arbitrage `@09`. Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/g2-04-pilotage-<suffix>`, 6 locales, CI verte au head, ≥1 insight, DoD §8. Pas d'overlay absolu (insight-29 A2). Contrats additifs uniquement.

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/g2-04-pilotage-<suffix> origin/main`.
2. Lire le cadre Gate 2 (G2-04) et vérifier au head réel : `BosWorkflowManagementPage.tsx`, `services/j10RuntimeService.ts` (listDeployments/killSwitch), `WorkflowAutomationBadge.tsx`, `J10DeploymentControls.tsx` (référence d'UI existante), contrat `workflowDeployment.contract.ts`.

## 1. Poste de pilotage par workflow

1. Sur chaque ligne/carte workflow de la page Gestion, distinguer explicitement **deux états indépendants** :
   - « sélectionné » (isActive / currentWorkflowId) — badge neutre, libellé « workflow courant » ;
   - « automatisation » : `deployment.status` (`active`/`inactive`/`paused_error`…) + release active (hash court) + **kill switch** (« Arrêt d'urgence » actif/inactif, #150) — badge coloré, libellé explicite « automatisation active (release vN) » / « arrêt d'urgence actif ».
2. Actions disponibles depuis la page (sans aller sur la carte) : activer/désactiver (déjà `#140`), déclencher/clear le kill switch (`#150`) — réutiliser les appels existants, mapping d'erreurs i18n ; **jamais de kill switch implicite** (la désactivation n'active pas le kill switch — règle EZIM).
3. Lecture agrégée si besoin (additive) : `GET /api/j10/workflows/deployments/summary` (liste des déploiements de l'utilisateur, whitelist, borné) pour éviter N appels — sinon N appels existants acceptés si la page est déjà paginée.

## 2. Règles d'affichage à entériner

- Sélection ≠ activation : deux badges séparés, jamais un seul état confondu.
- Kill switch = « Arrêt d'urgence » (libellé #150), distinct de « Arrêter l'automatisation » (deactivate).
- Un workflow sans déploiement → « automatisation inactive » (pas d'erreur).

## 3. Tests obligatoires

- Composant : les deux badges indépendants ; kill switch affiché « Arrêt d'urgence » ; actions activées/désactivées selon les états ; 403/409 mappés en messages i18n.
- Route summary (si créée) : 200 whitelist borné, 401/403, pas de secret.
- E2E non-régression : parcours Gate 1 + Phase 3 verts ; testids existants stables.

## 4. Documents et livraison

1. `GATES-2-5-CADRE.md` : G2-04 cochée livrée (PR #N) ; ≥1 insight ; README prompts + §10 côté revue.
2. PR ready au 1er push, CI verte au head avant merge.

## 5. Hors scope

- G2-01/02/03 (livrées), G2-05 (preuve < 1 min, séparée) ; US-SEC ; Gates 3-5 ; changement de sémantique `isActive`/`Deployment.status` (figé par décision EZIM) ; kill switch = arrêt d'urgence uniquement (pas de nouveau mode).
