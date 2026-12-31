# Insight-53 — US-QA-TIM : indépendance trigger/node + UX des nodes TIM

**Contexte :** TODO @09 (chantier bloquant avant le point 5 sécurité L1-L4/H6,
décision @09 du 2026-12-30). Branche `vibe/j10-qa-tim-nodes-independance`, 6
points implémentés avec tests composants + service. Voir aussi
`backlog/recommandations-qa-tim-nodes-2026-12-31.md` (causes racines détaillées).

## §10 — Règles notées (réutilisables)

### 1. Suppression node ≠ suppression prototype : la règle d'or

- **Invariant critique :** sur la carte du workflow, supprimer un node TIM ne
  doit JAMAIS appeler `deleteTrigger` (prototype pages TIM). Seule la suppression
  V2 canonique `WorkflowNodeService.deleteNode` (`DELETE /v2/nodes/:nodeId`,
  cascade edges serveur) + le `deleteNode` du design store. Le prototype reste
  sur les pages TIM et ré-ajoutable.
- **Pattern :** réutiliser le service de persistation canonique
  (`WorkflowNodeService`) plutôt qu'un appel métier dédié — c'est lui qui porte
  la cascade serveur et le scoping workflow. Le test d'invariant
  (`deleteTrigger` jamais appelé) est moins cher qu'un test E2E et attrape la
  régression à chaque refactor.
- **Message de confirmation** : dire ce qui est supprimé ET ce qui est
  conservé (« le trigger reste disponible sur les pages TIM ») — l'ambiguïté
  « Supprimer » était la cause UX du bug.

### 2. Nom d'instance : additif sans défaut zod + preserve à la sync

- `data.name` (nom d'instance) est un champ **optionnel additif** sur
  `ReactFlowAgentNodeData` : le backend `nodeData = z.record(z.string(),
  z.unknown()).optional()` l'accepte sans changement (hash stable — contrats
  additifs uniquement).
- **Piège de la resynchronisation :** `syncJ10TriggerNode` reconstruisait le
  node depuis le trigger et **perdait** `data.name`. Règle : toute fonction de
  rebuild/sync qui part de l'entité prototype doit préserver les champs
  d'instance (`existing?.data?.name`) — test unitaire dédié.
- **Suffixe numérique par défaut** : compter les instances du même `triggerKey`
  via `WorkflowNodeService.getNodesByWorkflow` (graphe V2 canonique) pour
  proposer « Nom 2 », « Nom 3 »… en repli silencieux si la lecture échoue.

### 3. Compteurs « carte » : lire le graphe V2, pas l'état de release

- Le badge « Déployé » basé sur `trigger.deployed` (release active) ne reflétait
  pas l'UX validée. Pour « Déployé sur la carte : N », la source de vérité =
  `GET /api/workflows/:id/v2/graph` (`WorkflowNodeService.getNodesByWorkflow`),
  filtré sur `data.triggerKey`.
- **Lecture parallèle résiliente :** `refresh()` charge triggers + graphe +
  deployment en `Promise.all` ; un échec de graphe/deployment ne bloque pas la
  liste des triggers (`.catch(() => [])` ciblé).
- **Armement = état du trigger backend** : « Armés : N » = `trigger.armed ? N :
  0` (toutes les instances d'un même triggerKey suivent l'état du trigger).
  Un armement **par instance** serait un contrat additif backend séparé (non
  fait dans ce lot).

### 4. Header full-bleed + plein écran : pattern V2AgentNode réutilisable

- Header node full-bleed sans restructurer le root : root en `p-3`, header en
  `-mx-3 -mt-3 rounded-t-lg bg-black px-3` (coins hauts arrondis uniquement).
- `setFullscreenChatNodeId` depuis `useRuntimeStore` avec appel optionnel
  `?.()` **dans** le callback (pas de fallback `?? (() => undefined)` en
  dépendance de `useCallback` → eslint `exhaustive-deps` warning).

### 5. Erreurs runtime : toast actionnable, jamais console nue

- `J10Result` erreur : tester `code === 'DEPLOYMENT_NOT_ACTIVE'` (422) pour
  un message spécifique (« Publiez/activez le workflow avant… »), message
  générique sinon. Pattern de cast requis dans ce repo :
  `result as Extract<typeof result, { ok: false }>` (le narrowing de la
  discriminated union n'est pas actif avec la config TS du repo).
- **Tester = webhook uniquement** : masquer le bouton sur les nodes cron
  (`triggerKind === 'webhook'`) plutôt que d'afficher une erreur 422 prévisible.

### Leçons

- Les tests composants existants (`J10TriggerNode.test.tsx`,
  `J10TriggersPanel.test.tsx`, `TimSchedulingPage.test.tsx`) ont été **adaptés**
  plutôt que recréés — les mocks `mock*` au hoisting jest fonctionnent tels
  quels pour les nouveaux services (`WorkflowNodeService`,
  `NotificationContext`).
- Test asynchrone : attendre le **libellé du bouton** (état trigger chargé)
  avant de cliquer, pas seulement la diode (rendue dès le fallback `enabled`).
- E2E impactés à rejouer en CI Linux : `EZIM.G1.triggers`, `EZIM.UX.j10-23`,
  `EZIM.Jalon5.replay-global` (WF-07/08/13) — la modale de nom d'instance
  ajoute une étape de confirmation dans les parcours « Ajouter au workflow ».
