# Prompt Vibe — US-EZIM-G1-01 : unifier le graphe canvas et la persistance V2 (Gate 1)

> **GO reçu (décision 09, 2026-12-17)** : Gate 0 validé dans son périmètre (modes 1–2 exécutés en CI,
> mode 3 documenté/diagnostiqué/fail-closed ; staging/egress = Gate 3). **Gate 1 autorisé**.
> Branche : `feat/ezim-g1-01` depuis `main` (head `5287ab8`, propre).
> Agents : **`@18-canvas-supervision-ui`** (lead) + **`@06-frontend`** + **`@15-architecte-bdd-j10`** +
> **`@08-testeur-e2e`**. Arbitre : `@09`. Revue sécurité `@10` avant merge (si une route backend est touchée).
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-01-unifier-graphe-canvas-persistance-v2.md`
> (lire EN ENTIER — 13 sections = CDC). Décision : `backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-01, P0).

## 0. Analyse préalable obligatoire (avant tout code)

Lire d'abord : le fichier US (13 sections), le backlog consolidation §GATE 1 + §2 règles + §4 décisions tranchées,
`US-AGENTS/README.md`, puis le code actuel :
- `components/WorkflowCanvas.tsx` — `:460` `useEdgesState([])`, `onConnect:1175-1187` (addEdge local seul),
  rendu `:1326`, `readOnly` `:1179` ;
- `stores/useDesignStore.ts` — `edges: V2WorkflowEdge[]` `:55`, `deleteEdge:638`, `hydrateFromServer:881` ;
- `services/workflowService.ts` — `createEdge:407`, `deleteEdge:442` (frontière de persistance V2) ;
- `hooks/useWorkflowData.ts:309` — hook MORT (createEdge V2 jamais branché) à purger ou réduire au service unique ;
- `hooks/useNodePersistenceActions.ts` (pattern persistance nœuds) ;
- `backend/src/routes/workflows.routes.ts` — GET graph `:607`, edges POST/PUT/DELETE `:705-738`, PUT draft `:746-754` ;
- `backend/src/domain/workflow/workspaceSnapshot.contract.ts` (contrat V2 edges/nodes).

**Règle d'arrêt** : si un contrat change (même additif) → ADR court (format §5 backlog : problème/décision/
alternatives/impacts/risques/preuve attendue) + arbitrage `@09` avant. Si une route backend change → revue `@10`.

## 1. Mission (décision architecturale du backlog, à implémenter telle quelle)

1. **`useDesignStore` = source unique du graphe en édition** : React Flow devient une **projection contrôlée**
   du store — supprimer le `useEdgesState` local du canvas ; `onConnect`/`onEdgesChange` (add/remove) passent par
   le store ET la persistance V2 (debounce 500 ms, autosave `PUT /:id/draft`).
2. **Persistance des edges** : `POST /:id/v2/edges` à la création avec `id` client (uuid) comme clé d'idempotence
   (409 `EDGE_ALREADY_EXISTS` → le front récupère l'edge existante, pas de doublon) ; `DELETE /:id/v2/edges/:edgeId`
   à la suppression ; réconciliation id temporaire → id serveur à l'acquittement.
3. **Hydratation** : au chargement/rechargement/changement de workflow, `hydrateFromServer` peuple store + canvas
   (les edges doivent survivre au reload).
4. **Invariants** : aucune écriture ni lecture des champs legacy `Workflow.nodes/edges` (guard + test) ;
   un edge temporaire n'est JAMAIS considéré sauvegardé avant acquittement serveur en authentifié ;
   le mode **guest** reste sur stockage local (pas de persistance serveur en guest) ; 2 workflows ne partagent pas leurs edges.
5. **Concurrence** : `expectedRevision` sur `PUT /draft` → 409 `REVISION_CONFLICT` → bannière « modifié ailleurs » +
   bouton « Recharger » (jamais d'écrasement silencieux).
6. **UI/UX** : indicateurs par entité `saving|saved|error|conflict` + bannière offline ; confirmation suppression ;
   pas d'ajout/suppression d'edge en Supervision (read-only conservé) ; testids stables (`canvas-edge-<id>`,
   `edge-sync-<status>`) ; i18n 8 locales (`i18n/*.ts`).
7. **Tests** : store (add/remove/dirty), composant canvas jsdom (onConnect → store + service mock), routes V2
   négatifs (400/422 invalide, 409 doublon, 403, 404, 422 `GRAPH_CYCLE` à la publication), intégration
   (connect → `GET /v2/graph` contient l'edge), **E2E navigateur** `tests/fonctionnels/EZIM.G1.edges.e2e.spec.ts`
   (2 nœuds + edge → **reload** → edge présente → publier → release contient l'edge) — config `playwright.j10e2e.config.ts`.
8. **Livrables** : code + tests + i18n + ADR si contrat touché + `insight/insight-20-ezim-g1-01-edges-persistes.md` +
   statut `US-AGENTS/README.md` → « en cours ».

## 2. Hors scope (ne PAS faire)

Pas de migration React Flow 12 ; pas de logique runtime dans `V2AgentNode` (diff vide exigé) ; pas de conditions
d'arêtes avancées en UI (contrat existe, UI expert = Gate 2) ; pas de US G1-02/03/04/05 ; pas de changement de
contrat de release ; guest inchangé.

## 3. Règles de livraison (inchangées + EZIM)

- PR **ready dès le 1er push** (jamais draft) ; `gh pr checks <N>` tous pass/skipping au head avant « livré » ;
  **jamais de push direct sur main** ; commits via `git commit -F <heredoc>` ; titre/body PR via fichiers `/tmp` heredoc quoted.
- Prettier sur chaque fichier modifié (`npx prettier --write` depuis la racine, `.prettierrc.json` — le gate
  checke le fichier entier modifié). tsc 0 front+back ; **tous les guards PASS** ; audit 0 ; lockfile dual OK ;
  hygiene stable ; tests négatifs systématiques + relecture adverse.
- Contrats : additif optionnel sans défaut zod (hash stable — test explicite). `returnDocument:'after'`, jamais `new:`.
- G1 prouvé avec handlers `wired` + Vault résolu : le faux provider HTTP reste **réservé aux suites de protocole**
  (nommé comme tel dans leurs rapports). La preuve staging/egress/worker reste un hold point Gate 3.
- Sandbox Node 22 : `npx --yes npm@11 ci` (jamais npm 10 qui wipe `node_modules`), jest back en batches ciblés
  avec mongodb-memory-server dans le MÊME appel (runner `.mjs` dans `backend/`, URI en env), pas de daemon
  docker, CI (Node 24.22.1) = autorité, ne pas toucher au pin.
- Zéro secret dans logs/captures. DoD §8 : 0 erreur console navigateur + QA manuels déclarés.

## 4. QA manuels à déclarer (DoD §8)

1. Connecter 2 nœuds → recharger la page → edge identique (UI + `GET /api/workflows/:id/v2/graph`).
2. Supprimer une edge → recharger → elle ne revient pas. Deux workflows → edges non partagées.
3. Double clic rapide sur connect → 1 seule edge (409 `EDGE_ALREADY_EXISTS` géré).
4. Backend coupé pendant l'édition → edge marquée non sauvegardée, resync au retour ; 0 erreur console.
5. Publier après édition → la release embarque exactement les edges persistées (`contentHash`).
