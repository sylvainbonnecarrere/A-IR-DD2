# Recommandations — US-QA (429 lectures j10 + synchro bouton S) — 2026-12-30

**Branche :** `vibe/j10-qa-429-save` · **PR :** #193 · **TODO @09 :** points n°3 + n°4 (point QA 6 + bug bouton S).

## Partie A — Rate limiter lecture (backend)

**Livré :** `j10RunsReadRateLimiter` (~300/min/user, env `J10_RUNS_READ_RATE_LIMIT_PER_MIN`, 50 en test) appliqué aux **14 routes GET des 7 routeurs** j10 qui utilisaient le limiter de mutation ; mutations inchangées à 60/min. Repli `deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter` : en test, le limiter injecté reste la référence pour les DEUX (aucune suite existante cassée).

**Liste exhaustive des routes basculées (grep complet `j10RunsRateLimiter`) :**
- `j10Admin.routes.ts` : GET `/metrics` (admin)
- `j10Artifacts.routes.ts` : GET `/:workflowId/artifacts`, GET `/:workflowId/artifacts/content`
- `j10Runs.routes.ts` : GET `/:runId/artifacts`, GET `/:runId/artifacts/content`, GET `/:runId/trace`
- `j10RuntimeStatus.routes.ts` : GET `/runtime/status`
- `j10WorkflowDeployments.routes.ts` : GET `/workflows/:id/releases`, GET `/workflows/:id/deployments`, GET `/workflows/:id/deployments/audit`
- `j10WorkflowRuns.routes.ts` : GET `/workflows/:id/runs` (liste), GET `/runs/:runId` (détail), GET `/runs/:runId/nodes/:nodeId/io-preview`
- `j10WorkflowTriggers.routes.ts` : GET `/workflows/:id/triggers`

**Pourquoi 300/min lecture reste sûr (pour la revue @02)** : les lectures sont idempotentes (GET), l'ownership 404/403 anti-oracle est inchangé, la clé du limiter reste le userId JWT (repli IP) — aucune énumération supplémentaire n'est possible au-delà de ce qui existait déjà avec 60/min. Les mutations gardent 60/min, ce qui préserve la protection contre les rafales d'écriture.

**Point d'attention** : `llm-models.routes.ts` (`GET /api/llm/models`) n'utilise PAS `j10RunsRateLimiter` (son propre `deps.rateLimiter`) — hors périmètre, non modifié.

## Partie B — Synchro live bouton S (front)

**Solution choisie (plus petite surface, justifiée)** : synchro dans `hooks/useSaveMode.ts` (`syncWorkflowSaveMode` → `useWorkflowSaveStore.setSaveMode`, 7 sites) + montage de `useSaveMode()` dans `useWorkflowSave` pour charger la pref au montage du canvas. **Justification** : `useWorkflowSave` (auto-save + saveManual) lit AUSSI `useWorkflowSaveStore.saveMode` — faire lire le bouton directement le store de pref aurait créé une divergence entre le bouton et l'auto-save ; une synchro du store corrige les DEUX consommateurs d'un coup.

**Comportement resulting** :
- Authentifié : pref API (`GET/PUT /api/user-settings`) → bouton S + auto-save suivent sans rechargement.
- Guest : `localStorage['guest_save_mode']` reste le fallback (aucune requête API en invité préservée).
- Mode manuel inchangé : le clic S émet toujours la sauvegarde (WF-02, `saveManual` inconditionnel — code non modifié).

## Suites proposées

1. **E2E replay WF-02/WF-03** : la spec replay Jalon 5 définit `guest_save_mode` en localStorage pour WF-03 — avec la synchro, le test pourrait aussi passer par la pref API ; à réévaluer au prochain passage E2E (CI Linux).
2. **Rate limiter** : surveiller en staging que 300/min suffit pour le polling Supervision intensive (plusieurs panneaux + refresh) ; env `J10_RUNS_READ_RATE_LIMIT_PER_MIN` pour ajuster sans redéploiement de code.
3. **Double GET `/api/user-settings`** : `useSaveMode` est maintenant monté à la fois dans `useWorkflowSave` (canvas) et SettingsModal — deux chargements possibles en parallèle (idempotents, limiter lecture 300/min). Une dédup éventuelle (guard `isInitialized`) serait un affinement, pas bloquant.
