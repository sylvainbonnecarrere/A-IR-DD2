# QA 2026-12-18 — remarques UX Atelier/TIM + avertissement CSP au chargement

Source : revue QA opérateur après livraison G1-03 (#147). Quatre points + une faiblesse console.

## 0. Console navigateur : « Evaluating a string as JavaScript … 'unsafe-eval' … » (CSP Report-Only)

- **Cause racine identifiée** : le loader AMD de `monaco-editor` (`node_modules/monaco-editor/min/vs/loader.js:438,485`) évalue les modules via `new Function(o)` / `self.eval(...)`. Chargé depuis le CDN jsdelivr quand l'éditeur Monaco s'ouvre (le seul `eval`/`new Function` du graphe runtime — vérifié par grep sur tout le code app et les deps embarquées ; dompurify cov build non embarqué).
- La CSP est **Report-Only** (choix US-SEC-07) : la violation est loguée, non bloquante. Aucun `unsafe-eval` ne sera ajouté à la CSP.
- **Chemin de fix définitif** : charger Monaco en ESM bundlé (pas de `new Function`) au moment du passage CSP enforce (US-SEC). Tentative #148 (`loader.config({ monaco })` + workers `?worker`) REJETÉE : 5/5 tests éditeur KO déterministes en semi-E2E (runs `50294002910`, `50295442887`) — à retenter avec debug navigateur via CI uniquement, pas en sandbox (pas de chromium). Voir `erreurs/2026-12-18-semi-e2e-monaco-cdn-flake.md`.
- **Décision** : documenté, non bloquant en Report-Only ; à traiter avec US-SEC. Le semi-E2E sert déjà le CDN localement (#149) donc le test ne dépend plus du réseau.

## 1. Doublon « historique des runs » sur la carte

- Actuel : bouton dédié `j10-runs-history-toggle` (`components/workflow/J10AtelierRunControls.tsx:303`) ouvrant le panneau `j10-runs-history-panel` (:321), EN PLUS du sélecteur de mode `CanvasModeSelector` (Atelier / En direct / Historique, `WorkflowToolbar.tsx:190`).
- **Demandé** : supprimer le bouton dédié ; la liste des runs s'affiche quand l'utilisateur clique sur le mode **Historique**.

## 2. Liste des runs : taille fixe + scroller + suppression par ligne

- Actuel : panneau `max-h-96 overflow-auto` (:324), lignes `<li>` avec un seul bouton de sélection (:335) — pas de suppression.
- **Demandé** : liste à taille fixe avec scroll ; bouton **supprimer** à droite de chaque ligne → nécessite un `DELETE /api/j10/runs/:runId` (n'existe pas au 2026-12-18 — aucun `router.delete` dans `j10Runs.routes.ts`) avec 404 `RUN_NOT_FOUND` / 403 ownership / 409 si run non terminal, audit, politique de rétention (events TTL 30 j, artefacts RunWorkspace).

## 3. Bouton « Trigger J10 » sur la carte + page TIM « Scheduling »

- Actuel : bouton `j10-triggers-toggle` dans la toolbar (`WorkflowToolbar.tsx:199`) ouvrant le dropdown `J10TriggersPanel` (:241).
- **Demandé** : retirer ce bouton de la carte ; créer la **première page réelle de TIM « Scheduling »** (charte graphique TIM, dominante **rouge**) :
  - header avec bouton **« Créer un scheduler »** ouvrant le formulaire de création ;
  - schedulers affichés **par bloc** avec boutons de modification et bouton « ajouter le CRON au workflow » ;
  - chaque bloc indique : déployé ou non sur le workflow, informations (nombre de runs, lien webhook, activité : armé/désarmé, lastRunAt, nextRunAt) ;
  - formulaires création/modification : **nom obligatoire** des triggers ; saisie CRON simplifiée (menu clair : date/heure fixe, toutes les XXX secondes, toutes les XXX minutes, toutes les XXX heures) → expression cron générée + affichage lisible.

## 4. Représentation du CRON sur la carte du workflow — DÉCISION

- **Option retenue (décision @09)** : **node trigger/CRON dédié**, dominante **rouge** (charte TIM), avec handles/sphères de connexion comme les nodes d'agent (liens vers d'autres nodes possibles), infos visibles (nom, cron lisible, armed, prochain lancement) et boutons (éditer → formulaire Scheduling, armer/désarmer, tester).
- `J10TriggerNode` existe déjà (livré par #147) : à restyler rouge + enrichir, pas à remplacer. La palette conserve l'entrée « Trigger ».
- L'option « CRON sur le node agent » est écartée : un agent n'est pas un scheduler, et un workflow peut avoir plusieurs CRON.

## Traitement

- **Points 1-4 : RÉSOLUS ET MERGÉS — PR #151 (`05f689f`)**, US-J10-23 (CI head `9243421` : 34 pass/1 skipping/0 fail ; insight-25) : bouton doublon supprimé (mode Historique cliquable, `historyRequested`), liste taille fixe + scroll + suppression par ligne (`DELETE /api/j10/workflows/:workflowId/runs/:runId`, 409 `RUN_NOT_TERMINAL`, audit `run_deleted`, cascade confinée), bouton « Trigger J10 » retiré de la carte, page TIM **Scheduling** rouge (`/tim/scheduling`, blocs + presets CRON + nom obligatoire), **node CRON rouge dédié** avec handles. Prompt : `backlog/prompts-vibe/us-j10-23-ux-atelier-tim-scheduling.prompt.md` ; rapport d'arbitrage : `backlog/prompts-vibe/rapport-us-j10-23-architecte.prompt.md`.
- **Points 5-6 : RÉSOLUS ET MERGÉS — PR #150 (`74e07ae`)** (select 422 = sélection UI ; kill switch 409 = mismatch type boolean + libellé « Arrêt d'urgence »).
- Suivi : gap d'hydratation des nœuds trigger au reload (rapport §2.10, confirmé en revue) → **US-J10-24** (`us-j10-24-hydratation-graphe-v2-reload.prompt.md`, avant G1-05) ; audit `run_deleted` en UI + Scheduling multi-workflow (insight-25 prop. 2-3) → **US-J10-25** (`us-j10-25-supervision-audit-scheduling-multiwf.prompt.md`, après G1-05).
- Le point 0 (CSP/eval Monaco) reste documenté ici + à traiter avec US-SEC (CSP enforce + Monaco ESM bundlé) — PAS dans ces US.

### Résolutions US-J10-23 (branche `vibe/j10-23-ux-*`, PR associée)

- [x] **Point 1 (doublon historique)** : bouton `j10-runs-history-toggle` supprimé de
  `J10AtelierRunControls.tsx` ; la liste des runs s'affiche quand le mode affiché est
  **Historique** (`resolveCanvasDisplayMode(viewMode, activeRunId, historyRequested)` —
  le segment « Historique » du `CanvasModeSelector` est cliquable et porte
  `historyRequested` sur `useCanvasViewStore`, plus d'état local `historyOpen`).
- [x] **Point 2 (liste + suppression)** : liste à taille fixe + scroller (`h-64
  overflow-y-auto`), bouton 🗑 par ligne (`j10-run-delete-<runId>`, confirmation) →
  `DELETE /api/j10/workflows/:workflowId/runs/:runId` (requireAuth + rateLimiter +
  ownership 403/404 `WORKFLOW_NOT_FOUND`/`RUN_NOT_FOUND`, **409 `RUN_NOT_TERMINAL`**
  si `queued|running|waiting_human|blocked`, audit append-only `run_deleted`
  (`deploymentId` nullable), cascade `store.deleteRunCascade`). Client
  `deleteRun(workflowId, runId)` + mapping 409/404 i18n ; retour Atelier si le run
  supprimé était sélectionné en Supervision.
- [x] **Point 3 (Trigger J10 de la carte + page Scheduling)** : bouton
  `j10-triggers-toggle` + dropdown `J10TriggersPanel` retirés de `WorkflowToolbar.tsx`
  (le panneau V1 reste sur `/tim/triggers` pour non-régression `EZIM.G1.triggers`) ;
  nouvelle page `components/TimSchedulingPage.tsx` (route lazy `tim-scheduling` dans
  `RobotPageRouter.tsx`, entrée « Scheduling » du menu TIM existante), **charte rouge
  dominante**, header « Créer un scheduler » (`j10-scheduler-create`), blocs
  `j10-scheduler-block-<triggerKey>` (nom, cron lisible + brute, badge déployé +
  release active, `runCount`, URL webhook copiable, armé/lastRunAt/nextRunAt), boutons
  modifier/supprimer/ajouter au workflow/armer/test. Formulaire
  `j10-scheduler-form` : nom obligatoire (zod `min(1).max(120)` client + contrat),
  presets CRON (`utils/j10CronPresets.ts`) → expression générée + lisible, timezone
  affichée. Backend : `name` aligné `max(120)` (contrat + route + modèle), routes
  `PATCH`/`DELETE /workflows/:workflowId/triggers/:triggerKey` (page modifier/supprimer),
  liste triggers enrichie `runCount` + `activeReleaseId`.
- [x] **Point 4 (node CRON dédié rouge — décision @09)** : `J10TriggerNode.tsx`
  restylé rouge TIM, handles source **et** target (sphères `NodeHandleSphere` comme les
  nodes agent, edges V2 `sourceHandle`/`targetHandle` #136), affiche nom (repli
  triggerKey), cron lisible, badge armé/désarmé, prochain lancement ; boutons éditer
  (→ `/tim/scheduling?edit=<key>`, formulaire pré-rempli), armer/désarmer, tester
  (`j10-trigger-node-edit/arm/test-<key>`). Palette « Trigger » conservée.
- E2E : `tests/fonctionnels/EZIM.UX.j10-23.e2e.spec.ts` (parcours complet) ;
  `J10.US-J10-19.e2e.spec.ts` mis à jour (clic `canvas-mode-history`).
- Insight 25 : `Guides/Features/J10-RUNTIME/insight/insight-25-j10-23-ux-atelier-tim-scheduling.md`.

## 5. « Gérer vos workflows » : impossible de choisir un autre workflow — `POST /api/workflows/:id/select` → 422

- Cause racine : `SelectWorkflowUseCase` appelait `assertCanActivate(validateActivation(...))` (garde-fous web_fetch US-J9-05 + graphe publiable) alors que `isActive` = **sélection UI** (décision EZIM), pas un déploiement.
- **Corrigé et mergé (PR #150 → `74e07ae`, CI head `05b0fb3` : 34 pass / 1 skipping / 0 fail)** : select ne bloque plus sur la validation d'activation (`selfHealStaleAgentReferences` conservé). Précision : les garde-fous web_fetch US-J9-05 restent bloquants côté déploiement — le 422 `WEB_FETCH_GUARDRAILS_MISSING` est désormais rendu par `POST /api/j10/workflows/:id/releases` et `.../deployments/activate` (`assertWebFetchGuardrails`, avant `RUNTIME_NOT_WIRED` donc actif même en stub ; +4 tests dans `j10Deployments.routes.test.ts`). Tests legacy réécrits : select → 200 même avec référence agent invalide. `PUT /api/workflows/:id` (édition) conserve son 422 — inchangé.

## 6. Bouton « kill switch » illisible + 409 au clic

- Cause racine du 409 : mismatch de forme — contrat/API `killSwitch: boolean`, type front `{ enabled: boolean }` → l'UI lisait `.enabled` sur un boolean (toujours `undefined`) → état OFF affiché même quand ON → clic → `409 KILL_SWITCH_ALREADY_ON`.
- Libellé : « kill switch » ne parle pas aux testeurs.
- **Corrigé et mergé (PR #150 → `74e07ae`, CI head `05b0fb3` : 34 pass / 1 skipping / 0 fail)** : type front `boolean` (`services/j10RuntimeService.ts`, `J10DeploymentControls`, `WorkflowAutomationBadge`), libellés renommés en clair dans les 6 locales : **« Arrêt d'urgence »** + tooltip `j10_deploy_kill_hint` (différence avec « Arrêter l'automatisation » = désactivation normale).
