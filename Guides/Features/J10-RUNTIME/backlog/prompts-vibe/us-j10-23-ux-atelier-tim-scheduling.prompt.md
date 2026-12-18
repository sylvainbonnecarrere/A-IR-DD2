# Prompt Vibe — US-J10-23 : UX Atelier/TIM — historique des runs, page Scheduling, node CRON rouge (post-G1-03)

> **PRÊT — lancer depuis le dernier `origin/main`** (main post-#150 : G1-01 #136, G1-02 #140, G1-03 #147, G1-04 #144, G1-06 #137, fix semi-E2E #149, fix QA select/kill-switch #150 tous mergés).
> Les deux bugs QA « select 422 » et « kill switch 409/libellé » sont déjà corrigés par #150 — ne pas les retraiter.
> Lancer **avant G1-05** (le parcours E2E consomme les testids de la carte : garder `canvas-mode-*`, `j10-run-history-item-*`, `j10-trigger-item-*` stables), ou en parallèle en se coordonnant sur ces testids.
> **Source des exigences (contrat) :** `Guides/Features/J10-RUNTIME/erreurs/2026-12-18-qa-ux-atelier-tim-csp.md` (QA opérateur 2026-12-18 : 4 points UX + la faiblesse CSP documentée hors scope).
> Agents : **`@18-canvas-supervision-ui`** (lead) + **`@07-designer-ux`** + **`@06-frontend`** + **`@03-backend`** (DELETE run) +
> **`@17-tim-triggers-specialist`** (page Scheduling + presets CRON) + **`@15-architecte-bdd-j10`** (contrat delete run) + **`@08-testeur-e2e`** + **`@05-testeur-domaine`**.
> Arbitrage : `@09` ; revue sécurité `@10` sur la route DELETE (ownership, pas de fuite).
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/j10-23-ux-<suffix>`, 6 locales existantes (`fr/en/de/es/pt/ua`), preuves négatives, CI verte au head (`gh pr checks <N>`), ≥1 insight, DoD §8.

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/j10-23-ux-<suffix> origin/main` (`<suffix>` = `git config --global vibe.branch-suffix`).
2. Lire la QA doc (contrat), puis re-vérifier au head réel :
   - bouton doublon « historique des runs » : `components/workflow/J10AtelierRunControls.tsx:303` (`j10-runs-history-toggle`) + panneau `:321` (`j10-runs-history-panel`, `max-h-96 overflow-auto`) + lignes `:335` (`runs.map`, un seul bouton de sélection, aucune suppression) ;
   - sélecteur de mode : `components/workflow/CanvasModeSelector.tsx` (Atelier / En direct / Historique, `data-testid="canvas-mode-selector"`, `data-mode`) monté dans `WorkflowToolbar.tsx:190` ;
   - bouton « Trigger J10 » : `WorkflowToolbar.tsx:199` (`j10-triggers-toggle`) + dropdown `J10TriggersPanel` `:241` ;
   - node trigger existant : `components/workflow/J10TriggerNode.tsx` (livré #147) + entrée palette `components/workflow/NodePalette.tsx` + service `services/j10TriggerNode.ts` ;
   - routes runs : `backend/src/routes/j10Runs.routes.ts` — **aucun DELETE** au 2026-12-18 ; store `workflowRuntimeStore` (méthodes run existantes) ; client `services/j10RuntimeService.ts` ;
   - TIM existant : `components/TimSubMenu.tsx` (IconSidebar), `components/TimEventsPage.tsx` (route lazy via `RobotPageRouter.tsx:43-45,353`) — page V1, **aucune page Scheduling** ;
   - triggers : routes `backend/src/routes/j10WorkflowTriggers.routes.ts` (#147), modèle `WorkflowTrigger`, contrat `workflowTrigger.contract.ts` (`armed?`), `triggerScheduler.service.ts`.
3. **Point CSP (hors scope code, documenté)** : le warning console « Evaluating a string as JavaScript … unsafe-eval » vient du loader AMD de `monaco-editor` (`min/vs/loader.js` `new Function`) chargé au CDN à l'ouverture de l'éditeur — Report-Only, non bloquant, AUCUN `unsafe-eval` ne doit être ajouté à la CSP. Fix définitif (Monaco ESM bundlé) reporté à US-SEC. Ne pas toucher à la CSP dans cette US.

## 1. Historique des runs : supprimer le bouton doublon, liste taille fixe + scroll + suppression

1. **Supprimer** le bouton `j10-runs-history-toggle` de `J10AtelierRunControls.tsx` ; la liste des runs s'affiche quand le mode affiché est **Historique** (`resolveCanvasDisplayMode(viewMode, activeRunId)` — le sélecteur `CanvasModeSelector` pilote déjà ce mode ; brancher l'affichage du panneau runs sur ce mode, pas sur un état local `historyOpen`).
2. Liste : **taille fixe + scroller** (ex. `h-64 overflow-y-auto` sur la liste, panneau de largeur fixe) ; testids conservés `j10-runs-history-panel`, `j10-run-history-item-<runId>`.
3. **Suppression d'un run** : bouton 🗑 à droite de chaque ligne (`data-testid="j10-run-delete-<runId>"`), confirmation, puis :
   - backend : `DELETE /api/j10/workflows/:workflowId/runs/:runId` dans `j10Runs.routes.ts` (requireAuth + rateLimiter + ownership 403/404 `WORKFLOW_NOT_FOUND`/`RUN_NOT_FOUND`) ; **409 `RUN_NOT_TERMINAL`** si le run est `queued|running|waiting_human|blocked` (jamais de suppression d'un run actif — le cancel existe déjà) ; sinon suppression + audit (`action: 'run_deleted'`, auteur, runId, statut) + cascade selon rétention (events du run, artefacts RunWorkspace — suivre la politique existante, events TTL 30 j) ; contrat domaine dans `workflowRun.contract.ts` si pertinent (additif) ;
   - client : `deleteRun(workflowId, runId)` dans `j10RuntimeService.ts` avec `workflowIdGate` ; mapping 409/404 en messages i18n ;
   - UI : après suppression, la ligne disparaît, toast de confirmation ; si le run supprimé était le run sélectionné en Supervision, revenir en Atelier.
4. Tests : routes (200 + 404/403/409 non-terminal + audit + idempotence 404 au 2e appel), client (gate sentinelle), composant (bouton par ligne, liste scrollable, mode Historique ouvre la liste sans bouton dédié). E2E non-régression `J10.US-J10-19` et semi-E2E restent verts (testids stables).

## 2. Retirer « Trigger J10 » de la carte + page TIM « Scheduling » (charte ROUGE)

1. **Supprimer** le bouton `j10-triggers-toggle` et le dropdown `J10TriggersPanel` de `WorkflowToolbar.tsx` (le panneau migre vers la page Scheduling).
2. **Nouvelle page TIM « Scheduling »** : `components/TimSchedulingPage.tsx`, route lazy dans `RobotPageRouter.tsx` (pattern `LazyTimEventsPage`), entrée **« Scheduling »** dans `TimSubMenu.tsx`. **Charte TIM = dominante rouge** (boutons/badges/blocs en rouge, ex. `border-red-600/60 text-red-300 hover:bg-red-950/60` — cohérent avec la charte existante, à vérifier dans TimEventsPage/TimSubMenu).
3. Page Scheduling :
   - **header avec bouton « Créer un scheduler »** (`data-testid="j10-scheduler-create"`) ouvrant le formulaire de création (modale ou panneau) ;
   - **schedulers affichés par bloc** (`data-testid="j10-scheduler-block-<triggerKey>"`) : nom, expression CRON lisible + expression brute, **déployé ou non sur le workflow** (et lequel), **nombre de runs**, **lien webhook** si kind=webhook (URL copiable, jamais le secret), **activité** (armé/désarmé, dernier run, prochain lancement `nextRunAt`), boutons : **modifier** (ouvre le formulaire pré-rempli), **supprimer**, **« ajouter au workflow »** (crée le nœud trigger sur le graphe V2 du workflow courant via les routes existantes + persiste), armer/désarmer (routes #147), test (route #147) ;
   - liste vide : état explicite + CTA « Créer un scheduler ».
4. **Formulaire création/modification** (`data-testid="j10-scheduler-form"`) :
   - **nom obligatoire** (champ `name`, zod `min(1).max(120)` côté client + contrat) ;
   - **saisie CRON simplifiée** : menu clair à presets — « toutes les XXX secondes », « toutes les XXX minutes », « toutes les XXX heures », « date/heure fixe » (datetime-local) — avec champ numérique XXX ; l'expression cron est **générée** (ex. `*/15 * * * * *` n'existe pas en cron 5 champs — utiliser la lib de scheduling existante du scheduler ou mapping explicite : secondes → cron 6 champs si supporté, sinon preset minutes) et **affichée lisible** (« toutes les 15 minutes ») à côté de l'expression brute ; validation : preset + valeur > 0, timezone affichée.
5. Backend : le contrat `WorkflowTrigger` gagne `name` (additif optionnel sans défaut, hors hash si possible — vérifier `contentHash`) ; migration légère si champ requis en base (validate-first) ; routes #147 mises à jour (création accepte `name`, `schedule` presets côté client uniquement — l'API garde l'expression cron + timezone) ; tests contrat (hash stable) + routes.

## 3. Node CRON dédié ROUGE sur la carte (décision @09 : option node dédié)

1. Restyler `J10TriggerNode.tsx` en **rouge TIM** (bordure/fond/icône rouges), **handles de connexion** (source/target) comme les nodes d'agent — liens possibles vers d'autres nodes, persistés via les edges V2 (#136 : `sourceHandle`/`targetHandle` déjà persistés) ;
2. Node affiche : nom du trigger, cron lisible, badge armé/désarmé, prochain lancement ; boutons : **éditer** (ouvre le formulaire Scheduling pré-rempli), **armer/désarmer**, **tester** (`data-testid="j10-trigger-node-<key>"`, `j10-trigger-node-edit-<key>`, `j10-trigger-node-arm-<key>`, `j10-trigger-node-test-<key>`) ;
3. La palette garde l'entrée « Trigger » (crée le node sur la carte + persiste le `kind:'trigger'` via les routes V2 #147) ;
4. Non-régression : `WorkflowCanvas.edges-store` et graphes existants (trigger sans nom → nom affiché = triggerKey).

## 4. Tests obligatoires

- Backend : DELETE run (200/403/404/409 + audit + non-régression cancel), contrat trigger `name` (hash stable), routes triggers avec `name`.
- Front : composant liste runs (bouton delete par ligne, scroll fixe, ouverture via mode Historique sans bouton dédié), page Scheduling (blocs, header CTA, formulaire presets → expression générée, deployed badge), node CRON rouge (rendu, handles, boutons), store/service.
- E2E (`tests/fonctionnels/EZIM.UX.j10-23.e2e.spec.ts`) : créer un scheduler via la page Scheduling → bloc créé → « ajouter au workflow » → node CRON rouge visible sur la carte → lier à un node agent (edge persistée, reload OK) → supprimer un run depuis l'historique (mode Historique) → ligne disparue + 404 au 2e DELETE. Handlers wired + vault de test comme les E2E existantes.
- Non-régression : `J10.US-J10-19`, `EZIM.G1.triggers`, semi-E2E (13/13), guards, hygiene.

## 5. Documents et livraison

- Insight au prochain numéro (25 — 24 pris par G1-03) : règles notées (ex. « un seul point d'entrée par concept » — le mode Historique porte la liste des runs ; presets CRON côté client, l'API garde l'expression ; node rouge = TIM, sphère de connexion comme les agents).
- Mettre à jour la QA doc `erreurs/2026-12-18-qa-ux-atelier-tim-csp.md` (résolutions cochées) + README prompts + §10 à la revue.
- PR ready dès le 1er push ; avant « livré » : `gh pr checks <N>` au head tous pass/skipping, tests/E2E exécutés, prettier/tsc/builds verts, 0 erreur console navigateur (le warning CSP monaco AMD est documenté et toléré en Report-Only).

## 6. Hors scope

Pas de changement du moteur de run, pas de nouveau moteur CRON, pas de modification de `V2AgentNode`, pas de migration React Flow, pas de changement de la CSP (point 0 documenté, US-SEC), pas de multi-workflow sur la page Scheduling (workflow courant), pas de preuve Gate 1 (G1-05 séparée).
