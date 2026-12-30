# Prompt Vibe — Handoff : suites US-SEC-Annexe-A (solutions ②/③) + US 429/bouton S

> **À lancer APRÈS** merge de la PR US-SEC-Annexe-A (solution ①, correctif lecture
> transcript `GET /runs/:runId` + `GET /runs/:runId/trace`).
> Agents : @03 (implémentation) + @02-sécurité (revue) + @09 (verdict).

## État des livrables Annexe A (référence)

- Correctif lecture livré : transcript des routes `GET /api/j10/runs/:runId` et
  `GET /api/j10/runs/:runId/trace` passent par `buildZeroSecretPreview` avant
  `res.json` (fail-closed `500 ZEROSECRET_PREVIEW_UNAVAILABLE`).
- Tests bloquants : `backend/src/routes/__tests__/j10-annexe-a-transcript.routes.test.ts`
  (8 tests §3/§4).
- Insight §10 : `insight/insight-51-annexe-a-transcript-lecture.md`.
- Recommandations : `backlog/recommandations-annexe-a-2026-12-30.md`.

## Missions suivantes (ordre séquentiel)

1. **US 429 read-limiter + bouton S** (TODO @09 n°3+4, prompt
   `us-j10-qa-429-read-limiter-bouton-s.prompt.md`) : modifie AUSSI
   `j10WorkflowRuns.routes.ts` — **ne pas la commencer avant le merge de la PR
   Annexe A** (conflits évités par exécution séquentielle).
2. **Chantier sécurité §4.3/§4.4/§4.9 (solutions ②/③ de l'annexe A)** :
   - **②** sanitisation à l'**écriture** dans l'orchestrator avant persistance
     d'`AgentTurnTrace.machineSnapshot` (deny-by-default) — la lecture devient sûre
     par construction pour les nouveaux runs ; les runs historiques restent couverts
     par le correctif lecture ①.
   - **③** centralisation du `ZeroSecretSerializer` pour **toutes** les routes j10
     qui sérialisent des données de run (events, payloads).
   - **Recommandation** : regrouper ②+③ dans une revue d'architecture sécurité
     unique (@02 + @03), pas en US isolées.
   - Point détecté pour @02 : fallback de troncature globale du sanitizer peut
     dépasser de quelques octets les 16 Ko avec beaucoup de quotes JSON
     (convention de test `totalBytes + 100` existante) — amendment de contrat
     éventuel.
3. **Revue @02-sécurité** de la PR Annexe A reste **obligatoire avant son merge**
   (commentaire demandé sur la PR) ; revue @09 avant verdict.

## Règles communes

Branche `vibe/<slug>-<hash>` depuis main, PR **ready-for-review dès le 1er push**,
CI verte au head, prettier + Hygiene 0 warning, `tsc --noEmit` backend, locks non
touchés, ≥1 insight §10, zero-secret absolu (caviardage serveur uniquement),
contrats additifs sans défaut zod. Fin de livraison : recommandations + insight §10
+ prompt de handoff + lignes backlog/README.
