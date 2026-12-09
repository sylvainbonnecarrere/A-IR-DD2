# Insight 07 — Adaptateurs d'effets réels et tranche verticale serveur (US-J10-05)

> Date : 2026-12-09. Auteur : `@16-runtime-engine-specialist` (implémentation US-J10-05).
> Branche : `feat/j10-05`. Portée : Phase 3 — moteur serveur interactif, tranche verticale
> (1 agent, 1 outil, 1 run manuel) prescrite par l'audit externe 2026-12-08 §3.2.

## 1. Ce qui a été livré

| Composant | Fichier | Rôle |
|---|---|---|
| Adaptateurs d'effets réels | `backend/src/services/j10/realAgentTurnEffectHandlers.ts` | `callLlm` via port `LlmCallerPort` (BFF proxy, vault serveur), `runTool` = `web_fetch` sandboxé (SSRF `validateUrl`), `requestHuman`/`emitFinal` persistés |
| Routes déclenchement manuel | `backend/src/routes/j10WorkflowRuns.routes.ts` | `POST /api/j10/workflows/:id/runs` (201/200), `GET /api/j10/runs/:runId` (200) |
| Worker généralisé | `backend/src/services/j10/GenericWorkflowWorker.ts` | `EffectHandlersBundle` accepte stub ou vrais handlers |
| Tests vertical slice | `j10-05-vertical-slice.test.ts` + `j10-workflow-runs.routes.test.ts` | 16 tests (Mongo en CI) |

## 2. Leçons et règles notées

### 2.1. Port LLM injecté, jamais importé

Le domaine `agentTurn/` reste pur (zéro I/O). Les adaptateurs réels recoivent un
**port** `LlmCallerPort` (`complete(userId, req, signal)`) — typiquement
`LLMOrchestrationProxy.complete()`. La clé API reste dans la portée de l'adapter
du proxy (vault côté serveur uniquement), jamais exposée dans les handlers d'effets.

### 2.2. Tranche verticale = 1 outil autorisé

`runTool` n'accepte que `web_fetch` en Phase 3 (`allowedTool` par défaut).
Tout autre outil reçoit un `tool_result` `error`/`protocol` — jamais d'exécution.
Le SSRF guard `validateUrl` bloque les IP littérales et les schémas non-https
avant toute écriture d'artefact.

### 2.3. Déduplication externe sur `runEffectIdempotencyKey`

Insight-04 : la fenêtre crash entre exécution et persistance de la trace est
fermée par le worker qui filtre les effets déjà persistés (`persistedKeys`)
avant d'appeler `executeAgentTurnEffects`. Le test « tool exécuté 1 fois même
après crash/replay » valide ce comportement.

### 2.4. Conversion transcript J9 → UnifiedChatMessage

`transcriptToUnifiedMessages` convertit `AgentTranscriptMessage[]` (format J9 :
`toolCalls`, `toolCallId`, `name`) en `UnifiedChatMessage[]` pour le proxy BFF.
Les blocs `thinking` signés sont conservés tels quels (jamais aplatis).

### 2.5. Fail isolé par run

Une erreur LLM (`LLM_NOT_CONFIGURED`) fait échouer UN run (`failed`,
`errorClass: provider`) sans arrêter la boucle du worker — le run suivant
est traité normalement (test « fail isolé par run »).

### 2.6. Routes : 201 puis 200 même runId

`POST /api/j10/workflows/:id/runs` avec `idempotencyKey` identique → 201 à la
création, 200 + même `runId` en rejeu (index unique `(workflowId, idempotencyKey)`).
Ownership 403, rate limit 60/min/user, validation Zod des params/body.

## 3. Prochaines étapes (handoff)

1. Connecter `LLMOrchestrationProxy` comme `LlmCallerPort` réel dans `server.ts`
   (worker embedded + dedicated).
2. Front mode interactif : appeler `POST /api/j10/workflows/:id/runs` puis
   `GET /api/j10/runs/:runId` (ou SSE/socket) — sans réécrire l'UI J9.
3. Généralisation au-delà de la tranche verticale (multi-agents, multi-outils)
   après validation QA de la tranche verticale.
