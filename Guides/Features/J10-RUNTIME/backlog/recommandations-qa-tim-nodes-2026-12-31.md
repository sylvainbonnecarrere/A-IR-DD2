# Recommandations — US-QA-TIM : indépendance trigger/node + UX des nodes TIM

**Date :** 2026-12-31 — ** Branche :** `vibe/j10-qa-tim-nodes-independance`
**Prompt :** `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-qa-tim-nodes-independance-ux.prompt.md`
**Demande :** @09 (TODO priorité, bloquant avant le point 5 sécurité L1-L4/H6).

## Causes racines des 6 points

### Point 1 (CRITIQUE) — suppression d'un node TIM supprimait le prototype

- **Cause racine :** `J10TriggerNode.tsx handleConfirmDelete` appelait
  `j10RuntimeService.deleteTrigger(workflowId, triggerKey)` (suppression du
  prototype sur les pages TIM) **puis** le `deleteNode` local du design store —
  la suppression V2 canonique (`DELETE /api/workflows/:id/v2/nodes/:nodeId`,
  cascade edges serveur) n'était JAMAIS appelée : le node persisté restait sur
  le serveur et le prototype disparaissait des pages TIM.
- **Correctif :** la suppression depuis la carte appelle uniquement
  `WorkflowNodeService.deleteNode(id, { isAuthenticated, token }, workflowId)`
  (pattern `useNodePersistenceActions.handleDeleteNode`) + `deleteNode(id)` du
  design store, **jamais `deleteTrigger`**. Le trigger reste géré sur les pages
  TIM (`J10TriggersPanel.deleteTrigger` et `TimSchedulingPage.deleteScheduler`
  sont inchangés — seules la suppression **depuis la carte** change).
- **Message de confirmation** réécrit : « Retirer du workflow — le trigger reste
  disponible sur les pages TIM » (i18n 6 locales).
- **Test :** `tests/components/J10TriggerNode.test.tsx` — invariant
  `deleteTrigger` **jamais appelé**, `WorkflowNodeService.deleteNode` appelé
  avec `(nodeId, { token }, workflowId)`.

### Point 2 — nom d'instance à la création

- **Cause racine :** `buildJ10TriggerV2Node` posait `data.name = trigger.name`
  (nom du prototype) et `syncJ10TriggerNode` **réécrivait** le node en
  réappliquant `trigger.name` — le nom d'instance ne pouvait pas exister et
  serait de toute façon écrasé à la resynchronisation.
- **Correctif :** modale « Ajouter au workflow » dans `J10TriggersPanel`
  (`addToWorkflow` → étape 1 : calcul du nom par défaut = nom du trigger +
  suffixe numérique via `WorkflowNodeService.getNodesByWorkflow` ; étape 2 :
  `confirmAddToWorkflow`). `buildJ10TriggerV2Node` accepte un 4e paramètre
  optionnel `instanceName` (additif, `data.name` = champ optionnel lu par
  `ReactFlowAgentNodeData` — **aucun changement backend** : `nodeData` =
  `z.record(z.string(), z.unknown()).optional()`, hash stable). `syncJ10TriggerNode`
  préserve `existing?.data?.name`.
- **Affichage carte :** `displayName = data.name ?? trigger?.name ?? triggerKey`
  (priorité nom d'instance) — déjà en place, couvert par les tests.

### Point 3 — page Scheduling : compteurs carte + statut workflow

- **Cause racine :** le badge « Déployé / Non déployé » reflétait l'état de
  release (`trigger.deployed`), pas l'état UX demandé (instances sur la carte) ;
  le header de page n'affichait aucun statut de workflow.
- **Correctif :** `TimSchedulingPage.refresh()` lit en parallèle
  `listTriggers` + `WorkflowNodeService.getNodesByWorkflow` (graphe V2) +
  `j10RuntimeService.getDeployment` (lifecycleState). Badges par bloc :
  `j10-scheduler-deployed-on-canvas-<key>` (« Déployé sur la carte : N », N =
  nodes V2 portant ce `triggerKey`) et `j10-scheduler-armed-count-<key>`
  (« Armés : N » — l'armement étant porté par le trigger backend, toutes les
  instances suivent son état : `trigger.armed ? N : 0`). Header de page :
  `j10-scheduling-workflow-status` (diode + libellé `LIFECYCLE_UI`, modèle
  Publication confirmé). L'ancien testid `j10-scheduler-deployed-<key>` est
  **retiré** (aucune spec E2E ne le référence — vérifié par grep ; le test
  unitaire `TimSchedulingPage.test.tsx` est adapté).
- **Nota :** les testids `j10-scheduler-last-run-<key>` /
  `j10-scheduler-next-run-<key>` (attendus par `EZIM.G1.triggers`) sont
  **conservés**.

### Points 4 + 5 — dimensions et header du node TIM

- **Cause racine :** root `min-w-[220px] max-w-[280px] p-4` (largeur différente
  des blocs agents `min-w-80`) et header en boîte arrondie en retrait
  (`rounded bg-black px-2 py-1`), sans action plein écran.
- **Correctif :** root `min-w-80` (même largeur que `V2AgentNode`), padding
  compact `p-3` (hauteur ~moitié d'un bloc agent, contenu court) ; titre en
  `font-semibold`. Header **full-bleed** : `-mx-3 -mt-3 rounded-t-lg bg-black`
  (coins hauts arrondis uniquement, plus de boîte en retrait) + bouton
  « Ouvrir en plein écran » (`j10-trigger-node-fullscreen-<key>`) appelant
  `useRuntimeStore.setFullscreenChatNodeId(id)` (pattern
  `V2AgentNode.handleFullscreen`).

### Point 6 — erreurs « Tester »/« Armer » sur node scheduler

- **Cause racine :** le bouton Tester était affiché sur TOUS les nodes (le test
  d'un scheduler cron renvoie 422 `DEPLOYMENT_NOT_ACTIVE`) et `handleTest`/
  `handleArmToggle` ignoraient le résultat d'erreur (console nue, aucun toast).
- **Correctif :** (a) bouton Tester **masqué sur les nodes cron**
  (`triggerKind === 'webhook'` uniquement — test = webhook) ; (b) toute erreur
  arm/test → toast rouge actionnable via `useNotificationsOptional` :
  `DEPLOYMENT_NOT_ACTIVE` → « Publiez/activez le workflow avant d'armer ce
  trigger », sinon message générique. Règle backend conservée (422).
- **Tests :** masquage cron + présence webhook + toast sur erreur
  (`tests/components/J10TriggerNode.test.tsx`).

## Fichiers modifiés

- `components/workflow/J10TriggerNode.tsx` (points 1, 4, 5, 6)
- `components/workflow/J10TriggersPanel.tsx` (point 2 — modale nom d'instance)
- `components/TimSchedulingPage.tsx` (point 3)
- `services/j10TriggerNode.ts` (point 2 — `instanceName` + preserve sync)
- `i18n/{fr,en,de,es,pt,ua}.ts` (15 nouvelles clés × 6 locales)
- Tests : `tests/components/J10TriggerNode.test.tsx`,
  `tests/components/J10TriggersPanel.test.tsx`,
  `tests/components/TimSchedulingPage.test.tsx`,
  `tests/services/j10TriggerNode.test.ts` (nouveau)

## Vérifications

- `tsc --noEmit` (tsconfig.json + tsconfig.test.json) : clean.
- eslint : 0 erreur, 0 warning sur les fichiers modifiés.
- prettier : formaté.
- jest local : suites ciblées vertes (node 12/12, panel 9/9, Scheduling,
  service) + suite complète non-régression (résultat CI Linux fait foi pour
  les E2E Playwright — Windows local inutilisable).
- **E2E à rejouer en CI :** `EZIM.G1.triggers`, `EZIM.UX.j10-23`,
  `EZIM.Jalon5.replay-global` (WF-07/08/13). Points d'attention :
  - le bouton « Tester » du **node** cron a disparu (test = webhook) — les
    specs qui testaient un node cron via le node doivent utiliser l'API ou un
    webhook ;
  - « Ajouter au workflow » ouvre désormais une **modale** de nom d'instance :
    les specs qui cliquaient puis attendaient le node doivent confirmer la
    modale (`j10-instance-name-confirm`) ;
  - suppression node carte : le prototype TIM est désormais **conservé** — les
    specs qui supprimaient le node puis attendaient la disparition du trigger
    des pages TIM doivent être adaptées (intention : indépendance node/prototype).

## Risques restants / suites proposées

1. **Point 5 sécurité (L1-L4 + H6)** : débloqué par cette livraison — lancer
   `us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` ensuite.
2. **Armement par instance** : l'armement reste porté par le trigger backend
  (toutes les instances d'un même triggerKey suivent son état). Si @09 veut un
  armement **par instance** (data.enabled du node), c'est un contrat additif
  backend séparé — non demandé dans ce lot.
3. ** QA manuelle DoD §8** : à faire avec les codes HTTP (delete node → 204,
  trigger toujours listé ; arm node sans publication → 422 + toast).
