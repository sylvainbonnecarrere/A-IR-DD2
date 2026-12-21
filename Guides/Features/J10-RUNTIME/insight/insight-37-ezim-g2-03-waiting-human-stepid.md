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

## Retours CI & recommandations (PR #160, 3 itérations)

### 1. CodeQL — requêtes Mongo avec valeurs user-controlled

**Problème** : `WorkflowRunEvent.find({ ..., stepId: input.stepId })` → alerte
"Database query built from user-controlled sources" (2 alertes high).

**Solution** (pattern établi par le code `toolCallId` existant) : interroger avec
des **clés sûres uniquement** (`runId` + `type`), puis **filtrer en JS** :

```typescript
// ❌ Évite — valeur user dans la requête Mongo
const events = await WorkflowRunEvent.find({ runId, type: 'run:waiting_human', stepId: input.stepId });

// ✅ Pattern CodeQL-safe
const candidates = await WorkflowRunEvent.find({ runId, type: 'run:waiting_human' }).lean();
const events = candidates.filter((e) => e.stepId === input.stepId);
```

**Recommandation** : pour tout nouveau champ user-controlled dans une requête Mongo,
suite ce pattern (clés sûres en requête + comparaison en JS). Et ajouter une
validation regex zod en défense en profondeur (`AGENT_HUMAN_STEP_ID_RE`).

### 2. Schémas zod stricts des payloads d'events

**Problème** : `RunLifecycleEventPayloadSchema` est `.strict()` et ne connaît pas
`toolCallId` → `ValidationError: unrecognized_keys: ["toolCallId"]` dans les tests.

**Leçon** : les champs d'event comme `stepId`, `nodeId` vont en **top-level** de
l'event (via `buildRunEventVariant`), PAS dans le `payload`. Le payload suit son
propre schéma strict (`RunLifecycleEventPayloadSchema` = `{ message, reason,
errorClass, progress, stage }` ; `HumanInputEventPayloadSchema` = `{ decision,
toolCallId, message }`).

**Recommandation** : avant d'ajouter un champ à un payload d'event, vérifier le
schéma zod correspondant. Si le champ doit être corrélé entre events, le mettre
en top-level (comme `stepId`).

### 3. Tests backend — utiliser les builders du contrat

**Problème** : `WorkflowRunEvent.create({ ... })` direct → `ValidationError` car
champs requis (`eventId`, `workflowId`, `occurredAt`) manquants.

**Solution** : utiliser `buildWorkflowRunEvent({ runId, workflowId, seq }, { type, ... })`
puis `WorkflowRunEvent.fromContract(event).save()` — le builder remplit les champs
requis et valide via le schéma zod.

**Recommandation** : ne jamais appeler `Model.create()` directement pour les
entités du contrat J10 — toujours passer par les builders (`buildWorkflowRun`,
`buildWorkflowRunEvent`) + `fromContract().save()`.

### 4. Hygiene Gate — Prettier bloquant

**Problème** : 4 fichiers non formatés → Hygiene Gate en échec.

**Solution** : `npx prettier --write <fichiers>` avant chaque push.

**Recommandation** : lancer `npx prettier --write` sur les fichiers modifiés
avant de committer (ou configurer un pre-commit hook).

