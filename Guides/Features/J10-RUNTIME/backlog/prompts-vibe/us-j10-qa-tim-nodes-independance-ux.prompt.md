# Prompt Vibe — US-QA-TIM : indépendance trigger/node + UX des nodes TIM (bloquant avant point 5 sécurité)

> **PRÊT — à lancer sur main `2f68525`, AVANT `us-j10-sec-l1-l4-h6-chantier-securite.prompt.md`** (les points QA TIM sont bloquants pour une livraison minimale avant J5/J6 — décision @09).
> Branche `vibe/j10-qa-tim-nodes-<suffix>`, worktree séparé. Agents : @06/@18 (front) + @03 (backend si besoin) + @09 (verdict). Revue @09 + merge sur autorisation @09.

## 0. Signal QA (2026-12-30) — 6 points, causes racines déjà analysées

### 1. CRITIQUE — supprimer un node TIM sur la carte supprime le prototype (trigger)
`components/workflow/J10TriggerNode.tsx:109-120` : `handleConfirmDelete` appelle `j10RuntimeService.deleteTrigger(workflowId, triggerKey)` (supprime le **trigger** = le prototype visible sur Scheduling/Triggers) puis `deleteNode(id)` local.
**Fix :** la suppression depuis la carte ne retire QUE le node du graphe V2 persisté — `DELETE /api/workflows/:id/v2/nodes/:nodeId` (`backend/src/routes/workflows.routes.ts:656`, pattern `hooks/useNodePersistenceActions.ts:33 handleDeleteNode`) — **jamais** `deleteTrigger`. Le trigger reste sur les pages TIM et ré-ajoutable.
**Test :** supprimer le node → `GET /api/j10/workflows/:id/triggers` contient toujours le trigger + page Scheduling l'affiche toujours ; ré-ajout possible.

### 2. Nom d'instance à la création — modale « Ajouter au workflow »
`components/workflow/J10TriggersPanel.tsx` `addToWorkflow` + `services/j10TriggerNode.ts` (`buildJ10TriggerV2Node`/`syncJ10TriggerNode`) : le node prend le nom du prototype.
**Fix :** au clic « Ajouter au workflow », **modale demandant le nom de l'instance** (défaut = nom du trigger + suffixe numérique) ; `data.name` = nom d'instance (champ additif optionnel, **sans défaut zod** — hash stable). Sur la carte, afficher le **nom d'instance** (`J10TriggerNode` `displayName` = `data.name` prioritaire), pas le nom du prototype. Prototype (pages TIM) et instance (carte) différenciés.

### 3. Page Scheduling — bloc d'un scheduler
`components/TimSchedulingPage.tsx:647-652` : badge « Déployé / Non déployé » à remplacer par :
- « **Déployé sur la carte : N** » (nb de nodes du graphe V2 portant ce `triggerKey` — `GET /api/workflows/:id/v2/graph`) ;
- « **Armés : N** » (parmi ces instances, combien ont le trigger `armed`) ;
- et dans le **header de la page**, le **statut en cours du workflow** (atelier / inactif / en cours de publication / publié / publié en erreur — via le déploiement, `lifecycleState`, cf. `services/j10RuntimeService.ts:173`).

### 4. Dimensions du node TIM sur la carte
`J10TriggerNode` root : `min-w-[220px] max-w-[280px] p-4` → **même largeur et même taille de typo que les blocs agents** (`components/V2AgentNode.tsx`), **hauteur = moitié** des blocs agents. Nom affiché = nom d'instance (point 2).

### 5. Header du node TIM — fond noir pleine largeur + plein écran
`J10TriggerNode.tsx:152` : `rounded bg-black px-2 py-1` = boîte noire en retrait (laide, ne va pas aux bords). **Fix :** dessiné comme le header des nodes agents mais **fond noir pleine largeur** (coins hauts arrondis uniquement, full-bleed). **+ icône « Ouvrir en plein écran »** dans ce header — pattern existant `components/V2AgentNode.tsx:869-872` (`setFullscreenChatNodeId` via `useRuntimeStore`) — indispensable pour J6 (liens, déclenchements, logs en mode agrandi).

### 6. Erreurs « Tester » et « Armer » sur un node scheduler
`handleTest` → `POST …/triggers/:key/test` et `handleArmToggle` → `POST …/arm` : le backend renvoie **422 `DEPLOYMENT_NOT_ACTIVE`** si pas de déploiement actif (`j10WorkflowTriggers.routes.ts` `changeArmed` ~:583 et handler test ~:691).
**Fix UX (règle backend conservée) :** (a) masquer/désactiver « Tester » sur les nodes **cron** (test = webhook uniquement) ; (b) toute erreur arm/test → **toast explicite actionnable** (« Publiez/activez le workflow avant d'armer ce trigger »), jamais d'erreur console nue.

## 1. Contraintes

- PR ready-for-review dès le 1er push ; **CI verte au head** avant merge ; merge sur autorisation @09 uniquement ; pas de push direct main.
- Dette Prettier soldée (#197) : tout fichier touché doit passer `prettier --check` et le ratchet hygiene (0 warning).
- Contrats additifs uniquement (champ optionnel **sans défaut zod**, hash stable) ; zero-secret absolu ; i18n **6 locales** (fr,en,de,es,pt,ua) pour tout nouveau libellé.
- Tests : composants jest (node, panel, page Scheduling) + E2E impactés à rejouer (`EZIM.G1.triggers.e2e.spec.ts`, `EZIM.UX.j10-23.e2e.spec.ts`, `EZIM.Jalon5.replay-global` WF-07/08/13) ; non-régression gates CI.
- DoD §8 : QA manuelle avec codes HTTP (ex. suppression node → trigger toujours listé 200 ; arm sans déploiement → 422 `DEPLOYMENT_NOT_ACTIVE` + toast).

## 2. Hors scope

Point 5 sécurité (L1–L4 + H6 — chantier suivant), J11-MEDIAS, COM backend/MCP, captures P4, lots doc 3b/3c.

## 3. Fin de livraison — OBLIGATOIRE

1. `Guides/Features/J10-RUNTIME/backlog/recommandations-qa-tim-nodes-<date>.md` (causes racines des 6 points).
2. ≥1 insight `Guides/Features/J10-RUNTIME/insight/insight-<n>-qa-tim-nodes.md` + ligne §10.
3. Handoff `backlog/prompts-vibe/<suite>.prompt.md` + ligne README prompts.
4. TODO `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` : cocher ce chantier avec n° de PR.
