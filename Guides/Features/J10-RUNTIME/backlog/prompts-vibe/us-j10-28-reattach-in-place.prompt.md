# Prompt Vibe — US-J10-28 : reattach-in-place des instances orphelines + autres insights soldables (pour l'équipe G2-01)

> **PRÊT — lancer depuis le dernier `origin/main`** (G2-01 #156 `0e884b7`, G2-02 #157 `a4e9f3d`, US-J10-27 #158 `756c81c` toutes mergées).
> **Destinataires** : équipe de G2-01 — **`@18-canvas-supervision-ui`** (lead) + **`@15-architecte-bdd-j10`** + **`@03-backend`** + **`@08-testeur-e2e`**. Arbitrage `@09`.
> **Source (contrat)** : `insight/insight-34-j10-27-retour-tests-recommandations.md` recommandation « reattach in place » (consignée TODO post-#158) + insight-35 (règles migration J10-27). US-J10-27 a livré le marquage `snapshotStatus:'orphaned'` + le nœud cassé + un CTA qui crée une **nouvelle** instance (l'orphelin reste, le graphe reste en 422 `RUN_GRAPH_INVALID`/`RELEASE_GRAPH_INVALID` jusqu'à suppression explicite de l'ancien nœud — friction UX réelle).
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/j10-28-reattach-<suffix>`, 6 locales, CI verte au head (`gh pr checks <N>`), ≥1 insight, DoD §8. Testids stables (`j10-agent-node-orphaned-<nodeId>` conservé) ; pas d'overlay absolu (insight-29 A2) ; configs Playwright en pass-through env (insight-32).

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/j10-28-reattach-<suffix> origin/main`.
2. Lire insight-34 (reco reattach) + insight-35 (règles) et vérifier au head réel :
   - `backend/src/migrations/015_agent_instance_orphaned_marker.ts` + modèle `AgentInstance` (`snapshotStatus`) ;
   - routes instances V2 dans `backend/src/routes/workflows.routes.ts` (`POST /:id/v2/instances`, `from-prototype`, PUT existants ~:673-758) — pattern ownership + zod + `withGraphTransaction` ;
   - `backend/src/services/j10/releaseSnapshotBuilder.ts` `buildAgentNode` (issue « orphaned » bloquante, mot `prototypeId` requis par non-régression #155/#158) ;
   - front : `components/workflow/J10OrphanedAgentNode.tsx` (CTA actuel → `useAgentInstanceCreation.addAgentToWorkflow`, crée une NOUVELLE instance) ; flux de `snapshotStatus` : `transformAgentInstanceForFrontend` → `mapPersistedInstanceToAgentInstance` → `data.agentInstance.snapshotStatus` ; hydratation US-J10-24.

## 1. Reattach-in-place (cœur de l'US)

1. **Nouvelle route** `PUT /api/workflows/:workflowId/v2/instances/:instanceId/prototype` (requireAuth + rateLimiter `workflowGraphMutationRateLimiter` + ownership workflow ET instance) : body `{ prototypeId }` (zod ObjectId) → vérifier le prototype existe et appartient à l'utilisateur (404 sinon) → résoudre `prototypeVersion` depuis `prototype.updatedAt` → `$set` sur l'**instance existante** : `prototypeId`, `prototypeVersion`, `snapshotStatus: 'ok'` (champ additif, contrat additif sans default zod) → 200 `{ instance }` sérialisée via la whitelist existante. Jamais de suppression/recréation de nœud ; `withGraphTransaction` si le nœud V2 doit aussi être mis à jour (il garde le même id).
2. **Débloquage du graphe** : après reattach, `buildAgentNode` ne produit plus d'issue (prototypeId présent) → création de run/release repasse à 201. Test route explicite : workflow avec instance orpheline → run 422 avant → reattach → run 201.
3. **UI** : sur le nœud orphelin (`J10OrphanedAgentNode`), le CTA « Rattacher un prototype » fait désormais le **reattach-in-place** (picker prototype existant → PUT → refresh instance/node) ; le nœud redevient normal (plus de badge cassé) sans suppression ; l'ancien flow from-prototype (nouvelle instance) reste disponible ailleurs si pertinent, mais n'est plus le seul chemin. Toast + i18n ×6. En cas d'instance déjà réparée → 409 `INSTANCE_NOT_ORPHANED` explicite.
4. Audit : logguer l'action (append-only si le modèle d'audit couvre les instances — sinon log structuré uniquement).

## 2. Autres insights à solder dans la même PR (uniquement si trivial, sinon reporter)

1. **insight-34 (règles infra tests)** : dans les NOUVEAUX tests — seed raw ⇒ `deleteMany({})` explicite en `beforeEach` ; `executionId` uniques ; imports statiques (pas d'`import()` dynamique sous Jest CJS).
2. **insight-32 rec 3** : revue `playwright.config.ts` + `playwright.live.config.ts` — aucun override hardcodé d'env sensibles (handlers/LLM/Mongo/storage) ; pass-through `...process.env` uniquement. Config-only, tests non-E2E.
3. **insight-28 prop 1** (pagination journal d'audit par curseur `occurredAt`) : UNIQUEMENT si ça tient en additif petit sur `GET /deployments/audit` (`cursor` optionnel) ; sinon reporter en US dédiée.

## 3. Tests obligatoires

- Routes : 200 reattach (champs posés, `snapshotStatus:'ok'`), 404 prototype inconnu/autre user, 400 ObjectId invalide (sanitizer CodeQL explicite), 409 déjà réparée, 403/404 ownership, run 422→201 autour du reattach ; idempotence du reattach (2e appel 409).
- Composant : nœud orphelin → CTA → reattach → nœud normal, badge retiré, testid conservé ; états d'erreur.
- E2E : scénario « instance legacy orpheline (seed migration 015) → nœud cassé visible → reattach via UI → run 201 » ; non-régression `j10-e2e-gate1-parcours`, Phase 3, `EZIM.UX.j10-23`.
- Migration 015 non-régression (idempotence conservée).

## 4. Documents et livraison

1. insight-34 marqué « reattach-in-place livré par US-J10-28 (PR #N) » ; ≥1 insight ; README prompts + §10 côté revue ; TODO mis à jour (reco soldée).
2. PR ready au 1er push, CI verte au head avant merge.

## 5. Hors scope

- G2-03 (`waiting_human` stepId), G2-04, G2-05 ; image Docker provisioning CI (insight-27 A4 — chantier ops séparé) ; split specs stub/wired Phase 3 (insight-32 rec 2 — chantier séparé) ; US-SEC (Monaco/CSP) ; Gates 3-5 ; `required:true` Mongoose sur `prototypeId` (tant qu'aucune migration ne couvre 100 % des docs avec vraie référence — insight-35 règle 2) ; suppression automatique de nœuds orphelins (interdit — jamais silencieux).
