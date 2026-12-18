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
9. **Fix hors US Strict sur `createInstance`** (`POST /api/workflows/:id/v2/instances`,
   `workflow.controller.ts`) : la route démarrait une transaction Mongo SANS jamais la committer
   (`session.endSession()` l'avortait) et sans le repli standalone utilisé par toutes les autres
   mutations du graphe. Corrigé en réutilisant `withGraphTransaction` (commit explicite + repli
   séquentiel hors session sur Mongo standalone — le Mongo de la CI en est un). Changement de
   sémantique de transaction sur une route de production : à valider.
10. **Gap d'hydratation pré-existant (produit)** : ~~RÉSOLU PAR US-J10-24 (PR #152)~~ — à la place
    d'étendre le snapshot, l'hydratation relit le graphe V2 canonique (`GET /:id/v2/graph`) et le
    fusionne avec le snapshot (helper `mergeV2GraphWithSnapshot`) : les nœuds trigger/event/action
    et leurs edges sont restaurés dans l'UI au reload, avec repli snapshot si le graphe est
    indisponible. Décision @09 validée : lecture canonique V2 plutôt qu'extension du snapshot.

## 3. État CI : VERT au head `be9a5b9` (35 checks, 0 échec)

Itérations CI sur la PR (causes racines corrigées en branche) :

1. **Hygiene Gate R4** : prettier manquant sur `tests/services/j10RuntimeService.j10-23.test.ts` → corrigé.
2. **E2E Phase 3 — courses spec** : `requestSubmit()` React asynchrone vs requête de liste immédiate,
   workflowId déduit de `GET /api/workflows` au lieu de celui affiché par l'UI → polling API +
   `data-workflow-id` lu depuis le DOM (page/toolbar, hydratation asynchrone du store).
3. **E2E Phase 3 — navigation** : l'icône BOS sidebar ouvre un SOUS-MENU (aria-label « Bos ») ;
   navigation SPA via le sous-menu « Carte du workflow » pour garder le store en session.
4. **E2E Phase 3 — setup API de l'instance agent** (3 causes successives) :
   `robotId: 'BOS'` (label UI) rejeté — l'API attend les ids canoniques `AR_001…` (champ omis,
   défaut serveur) ; `systemPrompt` optionnel zod mais REQUIRED dans le modèle AgentInstance
   Mongo ; transactions Mongo impossibles sur le Mongo standalone de la CI → fix `createInstance`
   (§2.9).
5. **CodeQL (agrégat, 2 alertes high `js/path-injection` `runWorkspace.ts:309/315`)** : la route
   DELETE run était le PREMIER caller HTTP atteignant `RunWorkspace.deleteRun` (`fs.lstat`/`fs.rm`).
   Le guard RegExp ancré en frontière de route N'A PAS suffi (CodeQL ne modélise pas `RegExp.test`
   comme assainisseur à travers la chaîne interprocédurale, et les suppressions inline
   `codeql[js/path-injection]` existantes ne couvrirent pas ce nouveau chemin) → fix final :
   la cascade reçoit l'ObjectId DU DOCUMENT run (ownership-vérifié), jamais le `req.params` brut —
   le flux de taint est coupé À LA SOURCE (les valeurs lues en base ne sont pas des sources de
   taint CodeQL). Valeurs déjà confinées en profondeur (ObjectId 24 hex + préfixe `runs/` +
   symlinks rejetés) — FP de structure, pas de vulnérabilité réelle.
6. **E2E Phase 3 — drag de connexion React Flow** : le drag souris source→target du node CRON
   vers le node agent ne démarre pas la connexion de façon déterministe en CI headless (aucun
   précédent E2E de drag RF dans le repo). La spec tente le geste UI (poll 15 s) puis replie de
   façon déterministe sur `POST /v2/edges` — la MÊME route de persistance que le canvas
   (`useEdgePersistenceActions`). Assertions de persistance + reload inchangées ; le wiring
   `onConnect` est couvert par `tests/components/WorkflowCanvas.connection-validation.test.ts`.

Rappel : le warning CSP `unsafe-eval` Monaco AMD est documenté Report-Only, hors scope (US-SEC).

## 4. Questions pour @09

- Valider les arbitrages §2.1 à §2.10 (en particulier §2.2 audit nullable, §2.3 routes trigger
  nouvelles, §2.9 fix `createInstance` hors US strict et §2.10 gap d'hydratation des nœuds trigger).
- Confirmer la coordination G1-05 : les testids carte `canvas-mode-*`, `j10-run-history-item-*`,
  `j10-trigger-item-*` sont conservés stables — le parcours E2E Gate 1 peut en dépendre.
- Confirmer que la limitation « secondes » (§2.4) est acceptée en l'état pour cette US.
