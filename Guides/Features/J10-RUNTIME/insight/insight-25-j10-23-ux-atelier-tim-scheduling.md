# Insight-25 — UX Atelier/TIM : un seul point d'entrée par concept, presets CRON côté client, node rouge = TIM (US-J10-23)

## Ce qui a été décidé

- **Un seul point d'entrée par concept** : le segment « Historique » du
  `CanvasModeSelector` est DEVENU cliquable et porte la liste des runs
  (`historyRequested` sur `useCanvasViewStore` + `resolveCanvasDisplayMode` étendu
  d'un 3e paramètre optionnel). Le bouton dédié `j10-runs-history-toggle` est
  SUPPRIMÉ — deux points d'entrée pour le même concept (bouton + mode) créaient le
  doublon QA 2026-12-18. Le mode Historique est résolu par
  `f(viewMode, activeRunId, historyRequested)` ; les appels à 2 arguments conservent
  l'ancien comportement.
- **Suppression de run bornée au terminal** : `DELETE
  /api/j10/workflows/:workflowId/runs/:runId` refuse les runs actifs
  (`queued|running|waiting_human|blocked` → 409 `RUN_NOT_TERMINAL`) — le cancel
  existe déjà pour ça, ne jamais fusionner les deux parcours. Cascade via
  `store.deleteRunCascade` (job, events, trace, run, RunWorkspace + métadonnées
  artefacts) + audit append-only `run_deleted` ; `deploymentId` de l'audit devient
  **nullable** (un run interactif n'a pas de déploiement).
- **Presets CRON côté client, l'API garde l'expression** : la saisie simplifiée
  (« toutes les XXX minutes/heures/secondes », date/heure fixe) est GENERÉE côté
  client (`utils/j10CronPresets.ts`) vers une expression cron 5 champs + libellé
  lisible. L'API ne connaît que l'expression + timezone — pas de nouveau moteur
  CRON. Limite assumée : le cron 5 champs n'a PAS de champ secondes — le preset
  « secondes » n'est accepté que si XXX est un multiple de 60 (converti en
  minutes), sinon erreur inline explicite.
- **Charte TIM = dominante rouge, y compris sur la carte** : la page Scheduling et
  le node CRON dédiée sont rouges (`#ef4444`), comme `TimSubMenu`. Le node CRON a
  des handles source + target (sphères comme les nodes agent) — un scheduler se
  lie à d'autres nodes, les edges V2 (`sourceHandle`/`targetHandle`, #136) font
  le reste. Le snapshot de release relie les triggers par `triggerKey` (pas par
  nodeId) : « ajouter au workflow » peut recréer un nœud via
  `POST /api/workflows/:id/v2/nodes` sans casser le linkage.
- **Navigation SPA par store** : le bouton « éditer » du node navigue via
  `useAppShellStore.setCurrentPath('/tim/scheduling?edit=<key>')` (l'app n'a pas de
  routing URL réel — `currentPath` vit dans le store) ; la page Scheduling
  CONSOMME le param `edit` pour ne pas rouvrir le formulaire à chaque refresh.
- **État runtime ≠ donnée de graphe sur le node** : le node CRON fetch
  `listTriggers` pour afficher armé/désarmé + nextRunAt (la donnée du graphe ne
  porte que la config).

## Règles notées (réutilisables)

- Un concept UX = UN point d'entrée ; un doublon bouton + mode se supprime en
  branchant l'affichage sur l'état partagé (store), pas sur un `useState` local.
- Une action destructive bornée par un garde-fou d'état (`RUN_NOT_TERMINAL`) +
  audit append-only ; l'idempotence de la suppression = 404 au 2e appel.
- Presets de saisie simplifiée → génération d'expression technique côté client,
  l'API reste sur le contrat canonique (expression + timezone).
- Navigation intra-SPA : passer par le store de shell (`setCurrentPath`), jamais
  `window.location` ; les params de pré-remplissage se consomment après lecture.
- Testids de carte stables pour ne pas casser les E2E en parallèle (G1-05) :
  `canvas-mode-*`, `j10-run-history-item-*`, `j10-trigger-item-*` conservés.
- E2E UI asynchrone : un `requestSubmit()` React n'est PAS synchrone avec la
  persistance — toujours POLLER l'API (`expect.poll`) avant d'affirmer un état
  serveur, et lire le `workflowId` AFFICHÉ par l'UI (`data-workflow-id` sur la
  page / la toolbar) plutôt que de le déduire de `GET /api/workflows` (risque de
  mismatch page ≠ API — cause racine de l'échec E2E initial de la spec J10-23).
- Taint CodeQL en frontière HTTP : ne JAMAIS passer un `req.params` brut à une couche
  filesystem/service — passer la valeur ISSUE DU DOCUMENT en base (ownership-vérifié).
  Les valeurs lues en base ne sont pas des sources de taint CodeQL ; un guard
  `RegExp.test` en frontière ne coupe PAS le flux interprocédural, et les suppressions
  inline `codeql[...]` existantes ne couvrent pas un nouveau chemin de taint.
- Mutations graphe Mongo : toujours le pattern `withGraphTransaction` (commit explicite
  + repli séquentiel sur Mongo standalone). toute mutation sans ce pattern est un bug
  latent (transaction jamais commit → avortée par `endSession`, ou 500 sur standalone).
- Contrats API vs UI : les labels UI (« BOS ») ne sont PAS les ids canoniques d'API
  (`AR_001…`) ; un champ optionnel zod peut être REQUIRED dans le modèle Mongoose
  (`systemPrompt`) — vérifier les DEUX niveaux de validation.
- E2E headless : les drags de connexion React Flow ne sont pas déterministes en CI
  (aucun précédent dans le repo) — tenter le geste UI en best-effort puis replier de
  façon déterministe sur la route API de persistance (même route que le canvas).

## Propositions d'amélioration (arbitrage @09 — statut)

1. Monaco ESM bundlé pour lever le warning CSP `unsafe-eval` (Report-Only) — US-SEC (hors lot).
2. ~~Page Scheduling multi-workflow~~ — **LIVRÉ US-J10-25 (PR #154)** : sélecteur de workflow en
   header (défaut = workflow canvas), page scopée sur le workflow choisi.
3. ~~Panneau d'audit `run_deleted` lisible depuis l'UI Supervision~~ — **LIVRÉ US-J10-25 (PR #154)** :
   route de lecture bornée `GET /deployments/audit` + panneau « Audit » en mode Historique.
4. Hydratation des nœuds trigger au reload : le snapshot workspace ne recharge que les
   instances d'agents — les nœuds trigger posés sur la carte restent persistés côté
   serveur (graphe V2) mais disparaissent de l'UI après reload. Étendre le snapshot
   aux nœuds trigger (proposition §2.10 du rapport @09).
