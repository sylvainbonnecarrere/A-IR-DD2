# Prompt Vibe — US-QA : 429 sur lectures j10 (read-limiter séparé) + synchro live du mode sauvegarde (bouton S)

> **PRÊT — à lancer sur main post-#189 (`88c0aca`).** Branche `vibe/j10-qa-429-save-<suffix>`, worktree séparé.
> **Agents :** @06/@18 (front) + backend pour le limiter + @02 (revue posture rate-limiter) + @09 (verdict).
> **Priorité TODO @09 n°3 + n°4** (deux petits sujets embarqués dans une seule PR, tests séparés).

## 0. Contexte

- **Point QA 6 (2026-12-30)** : erreurs console `GET /api/j10/runs/:id 429` et `GET /api/j10/workflows/:id/deployments 429` — `j10RunsRateLimiter` (60/min/user, `backend/src/middleware/rateLimiter.ts`) s'applique aussi aux **lectures** pollées par le panneau Supervision. Consigne @09 : traiter maintenant (les erreurs console sont bloquantes au DoD §8 quand récurrentes en QA).
- **Bug E08 (recommandations Jalon 5 §1.6)** : `WorkflowSaveButton.tsx:34` lit `saveMode` depuis `useWorkflowSaveStore` (initialisé au montage depuis `localStorage['guest_save_mode']`, `stores/useWorkflowSaveStore.ts:54`) ; la préférence API `PUT /api/user-settings` alimente `useSaveModeStore` via `hooks/useSaveMode.ts` (SettingsModal) et `useWorkflowSaveStore.setSaveMode` (`:75`) n'a **aucun caller** → le bouton S ne suit pas la préférence persistée sans rechargement.

## 1. Partie A — Rate limiter lecture vs mutation (backend)

1. Nouveau limiter `j10RunsReadRateLimiter` (~**300/min/user**, surchargeable par env, pattern `J10_RUNS_RATE_LIMIT_PER_MIN` d'insight-27 A3) dans `backend/src/middleware/rateLimiter.ts`.
2. Appliquer le limiter **lecture** sur les GET des routes j10 qui utilisent aujourd'hui `j10RunsRateLimiter` pour des lectures : `j10WorkflowRuns.routes.ts` (:349 liste, :564 détail, :657 io-preview), `j10WorkflowDeployments.routes.ts` (GET deployments + audit), et toute autre route j10 concernée (faire le grep complet, lister dans le rapport). **Mutations (POST/PUT/DELETE/PATCH) : garder 60/min inchangé.**
3. Tests backend : au-delà de 300/min en GET → 429 ; mutations toujours limitées à 60/min ; env override respecté ; non-régression des tests de limiter existants.
4. **Revue @02 demandée en commentaire de PR** (changement de posture de rate limiting — documenter pourquoi 300/min lecture reste sûr : lectures idempotentes, ownership check inchangé, pas d'énumération possible au-delà du 404/403 existant).

## 2. Partie B — Synchro live du bouton S (front)

1. Une seule source de vérité pour le mode de sauvegarde : le bouton `WorkflowSaveButton` doit refléter la préférence utilisateur persistée (`useSaveModeStore` / API `PUT /api/user-settings`) **sans rechargement** ; `localStorage['guest_save_mode']` reste le fallback **uniquement** pour un utilisateur non authentifié (guest).
2. Implémentation minimale : câbler `useWorkflowSaveStore.setSaveMode` depuis `hooks/useSaveMode.ts` (qui connaît déjà la pref API), ou faire lire le bouton directement le store de la pref — choisir la solution à plus petite surface, la justifier dans le rapport. Ne pas casser le mode guest ni le mode manuel (WF-02 : le clic S émet toujours le PUT — insight-50 règle 3).
3. Tests composants (jest) : changement de pref → bouton S mis à jour sans reload ; guest non authentifié → localStorage ; mode manuel → émission PUT au clic (non-régression WF-02). i18n inchangé (6 locales).

## 3. Hors scope

Annexe A zero-secret (transcript `GET /runs/:runId` — PR séparée), L1-L4, H6, COM/MCP, J11, captures P4, changements de contrats (additif uniquement, optionnel sans défaut zod).

## 4. Contraintes

- PR ready-for-review dès le 1er push ; CI verte au head avant merge ; prettier + Hygiene ratchet 0 warning ; `tsc --noEmit` front+backend ; locks non touchés ; jest `tests/components` + backend mongo verts localement si possible (CI fait foi pour Playwright).
- Revue @09 : CI head + diff + insight §10 avant verdict.

## 5. Fin de livraison — OBLIGATOIRE

1. `Guides/Features/J10-RUNTIME/backlog/recommandations-qa-429-save-<date>.md`.
2. ≥1 insight `Guides/Features/J10-RUNTIME/insight/insight-<n>-qa-429-save-mode.md` + ligne §10 du backlog.
3. Prompt de handoff `backlog/prompts-vibe/<suite>.prompt.md` + ligne `prompts-vibe/README.md`.
4. TODO mis à jour : cocher « point QA 6 (429) » et « bug bouton S » (résolus par PR #xxx).
