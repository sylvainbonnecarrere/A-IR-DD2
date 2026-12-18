# Prompt Vibe — US-J10-24 : hydratation complète du graphe V2 au reload (nœuds trigger/event/action) — À LANCER AVANT G1-05

> **PRÊT — lancer depuis le dernier `origin/main`** (main post-#151 : US-J10-23 livrée — page Scheduling + node CRON rouge + historique runs).
> **Pourquoi avant G1-05** : le parcours Gate 1 (`Guides/Features/J10-RUNTIME/US-AGENTS/GATE-1-PARCOURS-E2E.md`, étape 3-4 : « recharger → identique, edge présente UI + `GET /v2/graph` ») assert l'identité UI après reload. Or un **gap confirmé** (rapport @09 §2.10, vérifié en revue) : `hooks/useWorkspaceHydrationOrchestrator.ts` `applyWorkspaceSnapshot` construit les `v2Nodes` UNIQUEMENT depuis `workspace.agentInstances` (`mapPersistedInstanceToV2Node`) — les nœuds **trigger** posés sur la carte (persistés serveur dans `WorkflowNodeV2`, `nodeType: 'trigger'`) disparaissent de l'UI après reload.
> **Source du constat** : rapport `backlog/prompts-vibe/rapport-us-j10-23-architecte.prompt.md` §2.10 + `insight/insight-25-...md` proposition 4 (arbitrage @09 : étendre l'hydratation — validé).
> Agents : **`@18-canvas-supervision-ui`** (lead) + **`@06-frontend`** + **`@03-backend`** (si extension snapshot) + **`@08-testeur-e2e`** + **`@05-testeur-domaine`**.
> Arbitrage `@09`, revue sécurité `@10` si nouvelle route de lecture. Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/j10-24-hydratation-<suffix>`, 6 locales existantes, CI verte au head (`gh pr checks <N>`), ≥1 insight, DoD §8.

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/j10-24-hydratation-<suffix> origin/main` (`<suffix>` = `git config --global vibe.branch-suffix`).
2. Lire le rapport §2.10 et re-vérifier au head réel :
   - `hooks/useWorkspaceHydrationOrchestrator.ts` (~lignes 228-270) : `v2Nodes = rawInstances.map(... mapPersistedInstanceToV2Node ...)` ; `edges: workspace.edges` (legacy) — aucun nœud V2 non-agent ;
   - lecture canonique existante : `GET /api/workflows/:id/v2/graph` (`services/workflowService.ts` `WorkflowNodeService.getNodesByWorkflow`, payload `nodes`/`edges` V2 avec `nodeType`, `nodeData`, `sourceNodeId/targetNodeId`) ;
   - `stores/useDesignStore.ts` `hydrateFromServer({ agents, agentInstances, nodes, edges })` accepte déjà des `nodes?: V2WorkflowNode[]` ;
   - node CRON : `components/workflow/J10TriggerNode.tsx` + `services/workflowNodeReactFlowAdapter.ts` `projectWorkflowNodeToReactFlowNode` (type `trigger`, `nodeData.triggerKey/schedule/timezone/name`) ;
   - persistance création node trigger : `POST /api/workflows/:id/v2/nodes` (US-J10-15, `withGraphTransaction`).
3. Ne PAS toucher : CSP/Monaco (US-SEC), cron 5 champs (preset « secondes » = multiple de 60, décision acceptée), page Scheduling multi-workflow (US-J10-25), panneau audit UI (US-J10-25).

## 1. Fix — hydrater le graphe V2 complet au rechargement (solution préférée : lecture canonique V2)

**Choix d'architecture (à confirmer par @09 si déviation)** : pour un utilisateur authentifié, au chargement du canvas, lire **`GET /api/workflows/:id/v2/graph`** (nodes + edges V2) et hydrater `useDesignStore` avec, en complément de l'hydratation snapshot existante (prototypes/instances/messages) :

1. `useDesignStore` **reste la source unique du graphe en édition** — 0 écriture sur les champs legacy `Workflow.nodes/edges` ; React Flow n'est qu'une vue (règle EZIM).
2. Fusionner sans doublons : les nœuds agent hydratés depuis les instances (snapshot) et depuis le graphe V2 (`nodeType: 'agent'`, `instanceId`) doivent coïncider (clé = id du nœud V2 / `instanceId`) — dédoublonner par id, le graphe V2 étant la vérité de persistance pour la topologie.
3. Les nœuds `trigger`/`event`/`action` (avec `nodeData`) doivent apparaître sur la carte après reload, **avec leurs edges V2** (`sourceNodeId/targetNodeId`, handles) — le node CRON rouge (`J10TriggerNode`) rendu via l'adapter existant.
4. Alternative recevable si la lecture V2 complète pose problème de perf : étendre le **workspace snapshot** côté serveur pour inclure les nœuds V2 non-agent + edges V2 (additif, contrat snapshot étendu en optionnel sans default zod). Dans ce cas, ne JAMAIS réécrire `Workflow.nodes/edges` legacy.
5. `canvasState` (zoom/pan) continue de venir du workflow — inchangé.

## 2. Tests obligatoires

1. Unitaires : orchestrateur d'hydratation (snapshot + graphe V2 fusionnés, dédoublonnage, nœud trigger présent), adapter `projectWorkflowNodeToReactFlowNode` pour `trigger` (déjà couvert #151 — non-régression).
2. Composant : `CanvasModeSelector`/`WorkflowCanvas` — après `hydrateFromServer` avec un nœud trigger + edge, le node est rendu (`data-testid` du node trigger conservé, ex. `j10-trigger-node-<key>`).
3. E2E (nouveau spec ou extension de `EZIM.UX.j10-23.e2e.spec.ts`) : **recharger la page → le node CRON et son edge sont toujours présents dans l'UI** (`expect.poll` sur l'API `GET /v2/graph` + assertion DOM du node après reload) — couvre GATE-1-PARCOURS-E2E étape 3-4 côté trigger.
4. Non-régression : `EZIM.G1.triggers.e2e.spec.ts`, `J10.US-J10-19.e2e.spec.ts`, semi-E2E, tests composants existants — testids stables (`canvas-mode-*`, `j10-run-history-item-*`, `j10-trigger-item-*`).

## 3. Documents et livraison

1. Mettre à jour `rapport-us-j10-23-architecte.prompt.md` §2.10 → « résolu par US-J10-24 (PR #N) » ; doc `erreurs/` si incident.
2. `insight/` : ≥1 insight (ex. règle « au reload, la topologie vient du graphe V2 canonique, le snapshot ne porte que l'état runtime des agents »).
3. README prompts + §10 du backlog à jour côté revue (pas forcément côté agent).
4. PR ready-for-review au 1er push, CI verte au head avant merge (`gh pr checks <N>` : tous pass/skipping).

## 4. Hors scope

- CSP/Monaco ESM (US-SEC) ; cron 6 champs ; page Scheduling multi-workflow ; panneau d'audit `run_deleted` en UI (US-J10-25) ; toute écriture legacy `Workflow.nodes/edges` ; toute logique runtime dans `V2AgentNode`.
