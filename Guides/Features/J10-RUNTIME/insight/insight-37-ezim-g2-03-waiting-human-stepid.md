# Insight-37 — Gate 2 / G2-03 : waiting_human utilisable par stepId dans la Supervision

## Ce qui a été décidé

- **`GET /api/j10/runs/:runId/trace` enrichi d'un champ `pendingHumanSteps[]`** :
  extrait les events `run:waiting_human` non résolus (pas d'event `run:human_input`
  avec même `stepId`/`toolCallId` ultérieur). Chaque étape expose
  `{ stepId?, nodeId?, toolCallId?, occurredAt }`. Champ additif, whitelist sérialisée,
  jamais de secret.
- **`POST /api/j10/runs/:runId/human-input` accepte `stepId?` additif** (max 160,
  sans default zod — hash stable) :
  - 409 `STEP_NOT_WAITING_HUMAN` si le `stepId` ne correspond à aucune attente en cours ;
  - `stepId` persisté dans l'event `run:human_input` et dans le job de reprise ;
  - sans `stepId` → comportement US-J10-10 inchangé (non-régression).
- **UI `J10RunSupervisionPanel`** : section repliable « Attente humaine » dans le flux
  (règle A2 — pas d'overlay absolu), visible quand `run.status === 'waiting_human'`
  et `pendingHumanSteps.length > 0`. Par étape : textarea (max 4000, compteur) +
  boutons Approuver/Rejeter. Testids : `j10-human-step-<key>`,
  `j10-human-input-<key>`, `j10-human-approve-<key>`, `j10-human-reject-<key>`.
  Soumission → `submitHumanInput` → toast + reload (le run repasse `running`).
- **i18n ×6** avec préfixe `human*` (`humanWaitingTitle`, `humanInputPlaceholder`,
  `humanApprove`, `humanReject`, `humanInputDone`, `humanInputDoneMessage`).

## Règle architecturale (à retenir pour les gates suivants)

> **La réponse humaine est scopée au stepId.** Quand un run est en `waiting_human`,
> chaque étape en attente est identifiée par son `stepId` (ou `toolCallId`) dans la trace.
> La Supervision expose ces étapes et permet de répondre par étape — pas de décision
> globale implicite quand plusieurs attentes coexistent.

## Risques levés

- **Décision globale au lieu d'une décision par étape** : interdit — le `stepId` est
  validé côté serveur (409 si inconnu) et persisté dans l'event + le job de reprise.
- **Payload complet en log** : interdit — seul `decision`/`stepId`/`toolCallId` sont
  persistés dans l'event whitelisté ; le texte libre `input` reste côté serveur
  (job de reprise uniquement), jamais dans l'event.
