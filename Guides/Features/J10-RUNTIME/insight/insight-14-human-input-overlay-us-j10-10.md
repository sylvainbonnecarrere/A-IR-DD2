# Insight 14 — waiting_human bout-en-bout : endpoint typé par toolCallId + overlay de décision hors V2AgentNode (US-J10-10)

## Constat

US-J10-09 livrait l'overlay de supervision (badges live par `runId`/`nodeId`) mais aucun
moyen de RÉPONDRE à un run `waiting_human` : le worker émettait `run:waiting_human` et
la state machine (US-J10-13) savait consommer un event `human_input` typé par
`toolCallId`, or **aucun endpoint HTTP n'existait** et le worker ne savait pas reprendre
un run `waiting_human` (la boucle s'arrêtait, `synthesizeResumeEvent` renvovoyait null).
ARC-1 #21/#27 imposent en plus : badges/actions `waiting_human` rendus **hors de
V2AgentNode**, et une étape `waiting_human` n'accepte que la réponse au contrat attendu.

## Décision

- **Endpoint additif unique** `POST /api/j10/runs/:runId/human-input` (routes j10) :
  body Zod **strict** = exactement le contrat domaine `AgentHumanInput`
  (`AgentHumanInputSchema` posé dans `domain/workflow/workflowRun.contract.ts`, à côté
  du type pur `AgentHumanInput` du package miroir `agentTurn` resté pur et byte-identique
  front/back — gate `guard-agent-turn-isolation` PASS). Codes : 422 body invalide,
  404/403/401, **409 `RUN_NOT_WAITING_HUMAN`**, rate limit, 200 avec **idempotence par
  `toolCallId`** (dédup AVANT le check de statut : une requête rejouée après succès
  rejoue le résultat, 200 `replayed:true` — un résultat par tool call, #21).
- **Jamais de secret dans un event** : l'event persisté `run:human_input` ne contient
  que la whitelist `decision` + `toolCallId` (+ `message` borné) ; le **texte libre
  `input` ne transite que dans le payload du job de reprise** (Mongo serveur, jamais
  exposé au front ni au socket). Le scan sensitive-data du contrat re-valide de toute
  façon (fail-closed).
- **Re-dispatch propre** : `enqueueRunFollowUpJob` crée un job avec `jobId`/`idempotencyKey`
  **distincts** du job initial déjà acquitté (index unique `jobId` — réutiliser
  `job-<runId>` aurait été un doublon silencieux). Le worker, au claim, lit
  `payload.humanInput`, le **re-valide par le schéma du contrat**, et injecte
  l'event `human_input` dans la machine restaurée depuis la trace (tranche verticale
  ET nœud de graphe) : unblock → reprise du run, effets idempotents (clés de trace).
- **Overlay de décision hors V2AgentNode** : `RuntimeNodeOverlay` (wrapper inchangé,
  V2AgentNode 0 ligne modifiée — grep vérifié) affiche des badges néon par état et,
  en `waiting_human`, un bouton « Décider » ouvrant un panneau approve/reject + input
  optionnel. Les erreurs **409/422 sont affichées** dans le panneau ; après un 200,
  reconstitution REST immédiate (`hydrateRun`, dé-dup `seq`) puis event socket
  `run:progressed` (le tailer mappe `run:human_input` → `run:progressed`, statut exposé
  `running`).
- **Fallback REST** : si le socket est down mais le backend joignable, poll
  `GET /api/j10/runs/:runId` toutes les 5 s pour le run actif (gated `isBackendDown()` =
  zéro requête quand le backend est down, zéro erreur console navigateur).
- **Sanitize render** : tout payload affiché (message/errorCode/stage) passe par le
  wrapper DOMPurify `sanitizeHtml` et est rendu en texte React échappé — gate
  `guard-sanitized-render` PASS.

## Pièges évités

- Ré-enqueue avec le même `jobId` (`job-<runId>`) : index unique → doublon silencieux,
  le worker ne reprendrait jamais. D'où `followup:` + suffixe `human-input-<seq>`.
- Check de statut avant la dédup toolCallId : un retry après succès aurait reçu 409
  au lieu du résultat rejoué. La dédup passe **avant**.
- Persister le texte libre `input` dans l'event : risque de secret dans un event
  rejoué au socket. Whitelist stricte + texte libre réservé au job serveur.
- Logique dans `V2AgentNode` : interdite (#27) — tout passe par le wrapper + store.

## Suivi

US-J10-13 (state machine `unblock` bout-en-bout) et US-J10-11 (worker dédié prod) :
vérifier en QA que le job de reprise est bien claimé en mode `dedicated` (le relais
socket reste porté par le process API, cf. US-J10-17).
