# Insight US-J10-13 — correctif state machine AgentTurnStateMachine (audit externe 2026-12-08)

**Date** : 2026-12-08. **Branche** : `feat/j10-13` depuis `main`. ** Périmètre** :
`backend/src/domain/agentTurn/` + miroir front **byte-à-byte** `types/agentTurn/`
(gate `guard-agent-turn-isolation` PASS avant et après). Aucune API externe au package
n'importait ces symboles (grep `agentTurn|executeAgentTurnEffects|agentToolCallKey|
AgentTranscriptMessage|executedToolCallKeys|human_input` hors packages/testés : 0 hit).

## §1 — Les 6 défauts de l'audit (`insight-audit-externe-j10-02-triage.md` §1) : correction + preuve

| # | Défaut confirmé | Correction | Preuve |
|---|---|---|---|
| 1 | `human_input="reject"` exécutait quand même l'outil | `human_input.input` devient `AgentHumanInput { decision: 'approve'\|'reject', toolCallId?, input? }` — **deny par défaut** : seul un `approve` explicite émet `run_tool` ; chaque toolCallId non approuvé reçoit un message `tool` explicite `refused by human` | sonde tsx point 1 (2/2 FIXED) + tests `human_input reject`, `approve avec toolCallId` + fixtures `human_reject_refuses_tool_call`, `human_approve_targets_single_tool_call_id` |
| 2 | dédup par nom+args à vie, rappel sans aucun résultat | dédup par **`toolCallId`** (`executedToolCallIds`, `agentToolCallKey` supprimé) ; un rappel du même id reçoit un message `tool` `deduplicated` ; même nom+args avec **nouvel id** = exécution normale | sonde point 2 (3/3 FIXED) + tests dédup id / nouvel id + fixture `recalled_tool_call_id_is_deduplicated` |
| 3 | tour mixte connu+inconnu : le connu lâché sans résultat | partition du tour en `unknown` (message `protocol error` + compteur), `deduped` (message `deduplicated`), `fresh` (exécutés / `waiting_human`) — **un résultat par appel** | sonde point 3 (2/2 FIXED) + test tour mixte + fixture `mixed_known_and_unknown_tools_same_turn` |
| 4 | `block` depuis `tool_call` throw ; `unblock` toujours vers `running` | branches `block` depuis `running`/`tool_call`/`waiting_human` (avec `blockedFrom`) ; `unblock` restaure `blockedFrom` : `tool_call` → `pendingToolCalls` conservés + `run_tool` réémis, `waiting_human` → `request_human` réémis | sonde point 4 (3/3 FIXED) + **test de cohérence qui énumère `AGENT_TURN_ALLOWED_TRANSITIONS` et vérifie chaque paire** + fixtures `block_from_tool_call_then_unblock_reemits_run_tool`, `block_from_waiting_human_then_unblock_restores` |
| 5 | `executeAgentTurnEffects` synchrone, `unhandledRejection` | `async`, `await` chaque handler, try/catch → événement `fail` (`errorClass: 'protocol'`) **renvoyé dans le tableau de retour** `Promise<AgentTurnEvent[]>` à re-dispatcher par le runner (un package pur ne dispatch pas lui-même — écart assumé au « Promise<void> » du prompt, documenté ici) ; arrêt à la 1ʳᵉ erreur | sonde point 5 (1/1 FIXED) + 2 tests async (succès sans fail / rejet → fail protocol) |
| 6 | transcript aplati en texte | `AgentTranscriptMessage` au format J9 `UnifiedChatMessage` : `toolCalls?: {id,name,arguments}[]` sur l'assistant, `toolCallId`+`name` sur les `tool`, `thinking?: {text, signature}[]` optionnel (blocs signés conservés, jamais aplatis) ; types définis dans le package, aucun import croisé | sonde point 6 (2/2 FIXED) + test transcript J9 |

## §2 — Fixtures communes (ARC-1 #23)

12 fixtures existantes maintenues (2 mises à jour pour la nouvelle shape `human_input`,
1 renommée `recalled_tool_call_id_is_deduplicated` avec rappel du **même id**) + **6 fixtures
négatives** : `human_reject_refuses_tool_call`, `human_approve_targets_single_tool_call_id`,
`mixed_known_and_unknown_tools_same_turn`, `block_from_tool_call_then_unblock_reemits_run_tool`,
`block_from_waiting_human_then_unblock_restores`, `invalid_transition_is_rejected`
(`expectedError` — replay identique des deux côtés). Parité rejouée front+back :
jest front `tests/unitaires/agentTurn` **23/23**, back `src/domain/agentTurn` **45/45**
(traces identiques des deux côtés).

## §3 — Relecture adverse (règle audit : non-auteur, avant merge)

**Qui** : relecture adversarial par un agent **non-auteur** du code (session de revue séparée
de l'implémentation), méthode = re-lecture du code livrable + **re-exécution isolée (sonde
`npx tsx`) des 6 points de l'audit externe tels que formulés dans le triage**, sans réutiliser
les tests de l'auteur.

**Quoi testé** (sonde `probe-j10-13` exécutée contre `backend/src/domain/agentTurn/`) :
1. `human_input {decision:'reject'}` → aucun effet `run_tool` + message `tool` de refus pour
   le `toolCallId` concerné : **FIXED** ;
2. rappel du même `toolCallId` → aucun `run_tool` + message `deduplicated` ; nouvel id mêmes
   args → `run_tool` émis : **FIXED** ;
3. tour mixte `web_search` + `delete_database` → le connu exécuté, l'inconnu en
   `protocol error` : **FIXED** ;
4. `block` depuis `tool_call` ne throw plus ; `unblock` → `tool_call` restauré avec
   `run_tool` réémis ; énumération complète de `AGENT_TURN_ALLOWED_TRANSITIONS` → chaque paire
   dispatchée sans throw : **FIXED** ;
5. handler `runTool` rejeté → exactement un événement `fail` `errorClass: 'protocol'`, aucun
   `unhandledRejection` : **FIXED** ;
6. message assistant = `toolCalls: [{id,name,arguments}]` structuré + `thinking: [{text,
   signature}]` conservé : **FIXED**.

**Résultat sonde** : `13/13 FIXED — ALL 6 AUDIT POINTS FIXED`.

**Vérifications croisées** : `tsc --noEmit` 0 front + 0 back ; prettier OK sur les fichiers
modifiés ; `node scripts/ci/guard-agent-turn-isolation.mjs` PASS (+ `--self-test` OK) ;
`npm run audit:workflow-architecture:strict` OK. Note environnementale : le gate
`ci:node25:runtime` exige Node 24.22.1 (`.nvmrc`) — non disponible dans le sandbox local
(Node 22) et **non lié au change** ; à constater en CI.

## §4 — Leçons / règles retenues

- Toute state machine J10 : test de cohérence table↔dispatch qui **énumère** la table (pas de
  branche oubliée) + fixtures négatives rejouées des deux côtés du miroir.
- « Un résultat par tool call » est un invariant de contrat (exécution | erreur |
  `deduplicated` | refus humain explicite) — à propager à US-J10-03 (persistance de la trace).
- `executeAgentTurnEffects` renvoie les événements `fail` plutôt que `void` : le package pur
  reste sans I/O, le runner re-dispatche. À propager au runner US-J10-05.
