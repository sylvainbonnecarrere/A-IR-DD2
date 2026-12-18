# Prompt Vibe — US-J10-23 : rapport de livraison à l'architecte (@09)

> **POUR @09 (arbitrage architecture)** — US-J10-23 livrée, PR ready-for-review.
> PR : https://github.com/sylvainbonnecarrere/A-IR-DD2/pull/151
> Branche : `vibe/j10-23-ux-2f568d` (re-vérifier le head et `gh pr checks 151` au lancement).
> Contrat : `Guides/Features/J10-RUNTIME/erreurs/2026-12-18-qa-ux-atelier-tim-csp.md` (points 1–4 résolus, point CSP/Monaco hors scope US-SEC).
> Insight : `Guides/Features/J10-RUNTIME/insight/insight-25-j10-23-ux-atelier-tim-scheduling.md`.
> Lead `@18` + `@07` + `@06` + `@03` + `@17` + `@15` + `@08` + `@05` ; revue sécurité `@10` sur la route DELETE.

## 1. Ce qui a été livré (3 sections du contrat)

1. **Historique des runs** : bouton doublon `j10-runs-history-toggle` supprimé ; liste pilotée par le mode
   Historique (`CanvasModeSelector` cliquable + `historyRequested` sur `useCanvasViewStore`,
   `resolveCanvasDisplayMode` étendu d'un 3e paramètre optionnel) ; liste taille fixe + scroller ;
   suppression par ligne → `DELETE /api/j10/workflows/:workflowId/runs/:runId`
   (409 `RUN_NOT_TERMINAL` si actif, audit `run_deleted`, cascade `deleteRunCascade`, 404 au 2e appel).
2. **Page TIM « Scheduling » (charte rouge)** : « Trigger J10 » retiré de la carte (`WorkflowToolbar`) ;
   nouvelle page `TimSchedulingPage` (route lazy `tim-scheduling`) avec header « Créer un scheduler »,
   blocs par trigger (déployé/release, `runCount`, webhook copiable, armé/lastRunAt/nextRunAt),
   boutons modifier/supprimer/ajouter au workflow/armer/test ; formulaire à presets CRON
   (`utils/j10CronPresets.ts`) avec nom obligatoire (zod 120).
3. **Node CRON dédié rouge** (`J10TriggerNode`) : handles source + target, nom (repli triggerKey),
   cron lisible, badge armé/désarmé, prochain lancement, boutons éditer (→ `/tim/scheduling?edit=<key>`
   via `useAppShellStore`), armer/désarmer, tester.

## 2. Points soumis à arbitration @09

1. **Route DELETE run placée dans `j10WorkflowRuns.routes.ts`** (et non `j10Runs.routes.ts` comme le
   prompt la mentionnait) : c'est le routeur monté sur `/api/j10` qui porte `/workflows/:workflowId/runs` —
   l'URL finale est identique au contrat. Confirmer ou demander un déplacement.
2. **Audit `run_deleted` avec `deploymentId` nullable** (`WorkflowDeploymentAudit.model.ts`) : un run
   interactif n'a pas de déploiement. Impact : modèle d'audit append-only modifié (additif).
3. **Routes `PATCH`/`DELETE /workflows/:workflowId/triggers/:triggerKey` ajoutées** : le prompt ne
   prévoyait que la création avec `name`, mais les boutons modifier/supprimer de la page Scheduling en
   ont besoin. Ownership + validation CRON/timezone + resync du nœud V2 + cascade arêtes.
4. **Preset « toutes les XXX secondes » borné** : le cron API est 5 champs (pas de précision seconde) —
   accepté seulement si XXX multiple de 60 (converti en minutes), sinon erreur inline. Arbitrer :
   limitation documentée vs extension du contrat cron 6 champs (hors scope « pas de nouveau moteur CRON »).
5. **`historyRequested` ajouté au store de vue** + 3e paramètre optionnel de `resolveCanvasDisplayMode` :
   un seul point d'entrée par concept (le mode Historique porte la liste). Les appels à 2 arguments
   conservent l'ancien comportement (non-régression testée).
6. **`name` du trigger aligné max(100) → max(120)** dans contrat + route + modèle Mongoose (le prompt
   demandait zod `min(1).max(120)`).
7. **Navigation SPA par store** : le bouton « éditer » du node utilise
   `useAppShellStore.setCurrentPath('/tim/scheduling?edit=<key>')` (l'app n'a pas de routing URL) ;
   la page consomme le param `edit` après lecture.
8. **Le panneau V1 `J10TriggersPanel` reste monté sur `/tim/triggers`** (TimEventsPage) pour préserver
   la non-régression `EZIM.G1.triggers` — la page Scheduling devient le point d'entrée Scheduling,
   mais le panneau V1 n'a pas été démonté. Confirmer ce choix de transition.

## 3. État CI au moment du rapport

Itérations CI sur la PR (causes racines corrigées en branche) :

1. **Hygiene Gate R4** : prettier manquant sur `tests/services/j10RuntimeService.j10-23.test.ts` → corrigé.
2. **J10 E2E Phase 3 (1er échec)** : course dans la spec nouvelle — `requestSubmit()` React asynchrone vs
   requête de liste immédiate, et workflowId déduit de `GET /api/workflows` au lieu de celui affiché par
   l'UI → corrigé (polling API + `data-workflow-id` lu depuis le DOM page/toolbar).
3. **J10 E2E Phase 3 (2e échec)** : le clic sidebar sur l'icône BOS ouvre un SOUS-MENU (pas la carte) et
   l'aria-label traduit est « Bos » → corrigé (`page.goto('/')` atterrit sur la route par défaut
   `/bos/dashboard`).
4. **CodeQL (agrégat)** : 2 alertes high `js/path-injection` `runWorkspace.ts:309/315` (`fs.lstat`/`fs.rm`)
   — cause racine : la route DELETE run est le PREMIER appel de production passant un `runId` tainté vers
   `store.deleteRunCascade` → `RunWorkspace.deleteRun` (sur main, `deleteRun` n'était appelé que par les
   tests). Le safeParse Zod n'est pas modellé comme assainisseur par CodeQL → corrigé par un test RegExp
   ancré 24-hex à la frontière de la route (double validation + coupure du flux de taint interprocédural).
   Les valeurs étaient déjà confinées (ObjectId 24 hex + préfixe `runs/` + symlinks rejetés) — FP de
   structure, pas de vulnérabilité réelle.

À re-vérifier au lancement : `gh pr checks 151` — viser 0 échec au head, y compris le job
`J10 E2E Playwright Phase 3` qui rejoue `EZIM.UX.j10-23.e2e.spec.ts` et l'agrégat CodeQL.
Rappel : le warning CSP `unsafe-eval` Monaco AMD est documenté Report-Only, hors scope (US-SEC).

## 4. Questions pour @09

- Valider les arbitrages §2.1 à §2.8 (en particulier §2.2 audit nullable et §2.3 routes trigger nouvelles).
- Confirmer la coordination G1-05 : les testids carte `canvas-mode-*`, `j10-run-history-item-*`,
  `j10-trigger-item-*` sont conservés stables — le parcours E2E Gate 1 peut en dépendre.
- Confirmer que la limitation « secondes » (§2.4) est acceptée en l'état pour cette US.
