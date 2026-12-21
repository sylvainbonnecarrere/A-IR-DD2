# Prompt Vibe — US-EZIM-G2-02 : rejouer à l'identique depuis la Supervision (run historique → snapshot de SA release figée, jamais le brouillon) — Gate 2

> **PRÊT — lancer depuis le dernier `origin/main`** (Gate 1 VALIDÉ `b65d6d7`, G2-01 livrée #156 `0e884b7`). Peut tourner **en parallèle de US-J10-27** (fichiers disjoints : G2-02 touche runs/trace/supervision, J10-27 touche migration instances — coordonner seulement sur `GATES-2-5-CADRE.md`, README prompts et §10).
> **Contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/GATES-2-5-CADRE.md` §GATE 2, US **G2-02**. Sortie : 201 avec `releaseId` = release figée du run rejoué ; preuve E2E.
> **État actuel à vérifier au head** : replay existe déjà — `POST /api/j10/runs/:runId/replay` (`backend/src/routes/j10Runs.routes.ts` ~:358, US-J10-06) : nouveau run depuis la **trace**, effets persistés sautés (idempotency), 201/200. Le gap G2-02 : un run **autonome/historique** (`WorkflowRun.releaseId`) doit être rejoué depuis le **snapshot de sa release figée** (jamais le brouillon courant), et l'action doit être disponible dans le panneau Supervision (G2-01, `J10RunSupervisionPanel`).
> Agents : **`@15-architecte-bdd-j10`** (lead) + **`@03-backend`** + **`@18-canvas-supervision-ui`** + **`@08-testeur-e2e`**.
> Arbitrage `@09`. Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/g2-02-replay-identique-<suffix>`, 6 locales, CI verte au head (`gh pr checks <N>`), ≥1 insight, DoD §8. Testids stables ; **aucun overlay absolu** dans la carte (règle insight-29 A2) ; configs Playwright en pass-through env uniquement (règle insight-32).

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/g2-02-replay-identique-<suffix> origin/main`.
2. Lire le cadre Gate 2 (G2-02) et vérifier au head réel :
   - `POST /api/j10/runs/:runId/replay` + usecase de replay (US-J10-06) — d'où vient le plan (trace vs snapshot) aujourd'hui ;
   - `WorkflowRun.releaseId` / `draftRevision` (`workflowRun.contract.ts`, modèle) ; releases figées : `GET /api/j10/workflows/:workflowId/releases/:releaseId` (snapshot + hash, G1-02) ;
   - `J10RunSupervisionPanel` (G2-01 #156) — où poser le bouton « Rejouer à l'identique » sur un run historique ;
   - `services/j10RuntimeService.ts` `replayRun` (~:634) ; contrat `workflowRun.contract.ts` (~:212 `RunCreationResolution`, ~:581 effets sautés).

## 1. Replay « à l'identique » = depuis la release figée du run d'origine

1. Contrat additif (champs optionnels, SANS default zod — hash stable) : `POST /api/j10/runs/:runId/replay` accepte/exige pour un run autonome (`releaseId` non null) que le nouveau run parte du **snapshot de cette release** (`releaseId` du nouveau run = `releaseId` du run d'origine, `replayOf` tracé) — jamais du brouillon courant. Pour un run interactif (draftRevision), comportement actuel (trace) conservé.
2. Backend : à la création du run replayé, si le run d'origine a un `releaseId` → résoudre le snapshot de cette release (lecture seule, hash vérifié) et l'utiliser comme plan ; les effets persistés restent sautés (idempotency, US-J10-06) ; sinon 409/422 explicite si la release n'est plus disponible (jamais de repli silencieux sur le brouillon).
3. Idempotency : `idempotencyKey` tracée et rejouable (201→200 même runId), comme aujourd'hui.

## 2. UI Supervision (G2-01)

1. Dans `J10RunSupervisionPanel`, sur un run **historique** (release non active), bouton « Rejouer à l'identique » (`data-testid="j10-run-replay-identical-<runId>"`) → `replayRun` → toast + nouveau run ouvert en Supervision ; badge « rejoué de <runId> (release <hash court>) ».
2. i18n ×6 ; section dans le flux (pas d'overlay) ; readOnly : le bouton est une action de run → **caché en Supervision read-only** (contrairement à la gestion de l'historique — règle tranchée insight-29 A1 : readOnly gate les actions de run).

## 3. Tests obligatoires

- Routes : replay d'un run autonome → 201 avec `releaseId` identique + `replayOf` ; idempotent 200 ; release supprimée/indisponible → 409/422 explicite, AUCUN run créé ; run interactif → comportement actuel (non-régression US-J10-06 tests).
- Composant : bouton présent sur run historique, absent en read-only, toast + navigation.
- E2E : scénario « publier → activer → run CRON → désactiver → modifier le brouillon → rejouer à l'identique depuis la Supervision → le nouveau run porte la release figée d'origine (hash identique), pas le brouillon modifié » — réutiliser le projet `chromium-gate1-parcours` ou spec dédiée ; non-régression `j10-e2e-gate1-parcours` + Phase 3.

## 4. Documents et livraison

1. `GATES-2-5-CADRE.md` : G2-02 cochée livrée (PR #N) ; ≥1 insight (règle : replay d'un run autonome = toujours depuis sa release figée, jamais le brouillon ; release indisponible = 4xx explicite, pas de repli silencieux) ; README prompts + §10 côté revue.
2. PR ready au 1er push, CI verte au head avant merge.

## 5. Hors scope

- G2-01 (livrée), G2-03 (`waiting_human` stepId), G2-04, G2-05 ; US-J10-27 (parallèle) ; US-SEC ; Gates 3-5 ; changement du replay interactif (US-J10-06) ; kill switch/sélection (déjà livrés).
