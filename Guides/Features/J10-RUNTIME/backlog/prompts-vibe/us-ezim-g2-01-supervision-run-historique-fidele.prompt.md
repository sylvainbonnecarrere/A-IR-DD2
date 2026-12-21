# Prompt Vibe — US-EZIM-G2-01 : Supervision fidèle d'un run historique (release exacte + I/O par nœud) — Gate 2

> **PRÊT — lancer depuis le dernier `origin/main`** (Gate 1 **VALIDÉ** le 2026-12-18, head `b65d6d7` — cadrage Gate 2 débloqué dans `Guides/Features/J10-RUNTIME/US-AGENTS/GATES-2-5-CADRE.md`).
> **Contrat** : `GATES-2-5-CADRE.md` §GATE 2, US **G2-01**. Sortie attendue : un run historique montre sa **release exacte** (figée, hash) et le détail par nœud (entrées, sorties, artefacts `ArtifactRef` G1-06, coût/tokens, durée, erreur), avec badge « release active » vs « release historique ».
> Agents : **`@18-canvas-supervision-ui`** (lead) + **`@15-architecte-bdd-j10`** + **`@08-testeur-e2e`** + **`@07-designer-ux`**.
> Arbitrage `@09`. Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/g2-01-supervision-<suffix>`, 6 locales, CI verte au head, ≥1 insight, DoD §8.
> **Interdits (Gate 2)** : 2e source de vérité (Mongo + `useDesignStore` restent les seules) ; logique runtime dans `V2AgentNode` ; payloads complets dans les logs ; aucun overlay absolu ajouté dans la carte (règle A2 insight-29 — sections repliables dans le flux).

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/g2-01-supervision-<suffix> origin/main`.
2. Lire le cadre Gate 2 et vérifier au head réel :
   - modèle run : `backend/src/models/WorkflowRun.model.ts` (`releaseId` nullable, draftRevision) ; contrat `workflowRun.contract.ts` ;
   - lecture trace : `GET /api/j10/runs/:runId/trace` (`backend/src/routes/j10Runs.routes.ts` ~:189 — events, transcript aplati, clés d'idempotence) et `GET .../artifacts` (~:119) ;
   - releases : `GET /api/j10/workflows/:workflowId/releases/:releaseId` (snapshot figé + hash, G1-02 #140) ;
   - UI Supervision : `components/workflow/J10AtelierRunControls.tsx` (overlay run actif + historique), `J10AuditPanel`, store `useJ10RunOverlayStore` (`activeRunId`) ;
   - artefacts : contrat `ArtifactRef` (G1-06 #137, resolver anti-traversal) + `components` artefacts existants (US-J10-19).

## 1. Release exacte du run sélectionné

1. Backend (additif si besoin) : exposer sur `GET /api/j10/runs/:runId` (ou endpoint dédié) la **release figée** du run : `releaseId`, `releaseHash`, `snapshot` (lecture seule, whitelist sérialisée, jamais de secret — `webhookSecretRef` retiré par le sanitizer existant).
2. Front : dans la Supervision d'un run historique, badge explicite « release <hash court> (historique) » vs « release active » quand `run.releaseId` = release active du déploiement (`GET /deployments` existant). Jamais de confusion sélection/activation.

## 2. Détail par nœud du run (depuis la trace)

1. Lire `GET /api/j10/runs/:runId/trace` : agréger par `nodeId` les events (entrées/sorties si présentes, durée, coût/tokens si présents, erreur). Contrat de lecture additif (champs optionnels, pas de default zod).
2. UI : dans le panneau du run (section repliable dans le flux — règle A2), bloc par nœud du graphe V2 de la release : nom, état, I/O résumés, artefacts `ArtifactRef` cliquables (résolver existant), durée, erreur lisible (i18n ×6).
3. Ne JAMAIS charger de payload complet en log ; ne JAMAIS ré-exécuter depuis la trace (lecture seule).

## 3. Tests obligatoires

- Routes : 200 avec release figée + whitelist (test `webhookSecretRef`/`vault://` absent), 403/404 ownership, run sans release (interactif) → champ null explicite.
- Composant : badge release historique vs active ; bloc par nœud avec erreur ; artefacts cliquables.
- E2E : scénario « publier → activer → run CRON → ouvrir le run en Supervision → voir release hash + nœud + erreur éventuelle » (réutiliser le parcours Gate 1, projet `chromium-gate1-parcours` ou spec dédiée) — non-régression `j10-e2e-gate1-parcours`.

## 4. Documents et livraison

1. `GATES-2-5-CADRE.md` : G2-01 cochée livrée (PR #N) ; ≥1 insight ; README prompts + §10 côté revue.
2. PR ready au 1er push, CI verte au head avant merge.

## 5. Hors scope

- G2-02 (rejouer à l'identique), G2-03 (`waiting_human` par stepId), G2-04 (poste de pilotage), G2-05 (preuve < 1 min) ; pinned/injected/breakpoint (reportés) ; US-J10-27 ; US-SEC ; Gates 3-5.
