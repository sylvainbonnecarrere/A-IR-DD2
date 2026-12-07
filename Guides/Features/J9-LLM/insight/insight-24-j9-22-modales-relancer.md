# insight-24 — Modales élargies + « Relancer » réservé aux échecs terminaux (US-J9-22, 2026-12-07)

## §1 — Symptômes (grief QA vague 4, `erreurs/2026-12-07-j9-QA-wave.md` bloc « Design » + review vague 4)

1. Les modales de création/édition de prototype (`AgentFormModal`, gabarit `max-w-md` du `Modal`
   partagé) étaient jugées trop petites/étroites pour le confort.
2. Le bouton « Relancer » de la toolbar était proposé sur tout run terminal (`completed`, `stopped`,
   `failed`, `timed_out`) alors que `POST /executions/:id/retry` ne répond 202 que pour
   `failed`/`timed_out` avec `error.retryable === true` — d'où un 409 `RUN_NOT_RETRYABLE` en console
   à chaque clic sur un run `completed`.

## §2 — Leçons / règles appliquées

1. **Une seule échelle de modale « formulaire agent »** : `AgentConfigurationModal` (instance) était
   déjà en `max-w-6xl` avec scroll interne (`flex-1 overflow-y-auto`) ; le prototype passe au même
   gabarit via un nouveau `size="2xl"` (`max-w-6xl`) du `Modal` partagé — les deux modales restent
   cohérentes. Le `Modal` gagne `max-h-[90vh] flex flex-col` + contenu `overflow-y-auto flex-1 min-h-0`
   : plus aucun débordement viewport quelle que soit la taille, et `w-full m-4` préserve le mobile.
   Ne jamais oublier `min-h-0` sur l'enfant scrollable d'un flex-col, sinon il ne shrink pas.
2. **Le front ne connaît pas `error.retryable`** (le statut exposé par `useWorkflowRunStatus` est la
   chaîne de statut seule) : le gating front se fait donc sur les statuts d'échec terminal
   (`FUNCTION_RUN_RETRYABLE_STATUSES = ['failed','timed_out']`, miroir du test backend
   `sandbox.service.ts`). Un run `failed` avec `error.retryable:false` peut encore produire un 409 —
   le toast d'erreur contrat reste le filet de sécurité (jamais masqué).
3. **Bouton désactivé plutôt que masqué** : dès qu'un run existe et est actif/terminal
   non-quarantaine, « Relancer » reste visible mais `disabled` avec un `title` i18n explicatif
   (`workflow.relaunchDisabled`) — l'utilisateur comprend pourquoi, sans clic parasite vers un 409.
   En quarantaine (`worker_lost`/`quarantined`), le bouton reste masqué : `Reset & Relance`
   (fence-and-retry) est la seule commande pertinente.
4. La policy `resolveRuntimeActionPolicy` reste pure : `canRelaunch = !runtimeBlocked && isRetryableFailure` ;
   la décision d'afficher le bouton (actif ou terminal) se prend dans la toolbar à partir des listes
   de statuts, la policy ne décide que de l'activation.

## §3 — Où développer / pièges

- Tout nouveau statut de run doit être ajouté à `FUNCTION_RUN_*_STATUSES` (`types/function.types.ts`)
  ET répercuté côté backend (`USER_TOOL_RUN_STATUS_VALUES`, test de contrat) + dans la policy ;
  un statut terminal non listé dans `FUNCTION_RUN_RETRYABLE_STATUSES` ne sera jamais relançable.
- Le `Modal` partagé (`components/UI.tsx`) sert toutes les modales : toute évolution de gabarit
  (max-h, flex) s'y fait en un seul endroit, sans toucher la charte sobre néon (`APP_DESIGN.md` §7).
- Piège : `size="2xl"` sans `max-h-[90vh]` laissait le panneau dépasser sur petits écrans ;
  le couple `max-h-[90vh] flex flex-col` + `min-h-0` sur le contenu est le pattern à réutiliser.
