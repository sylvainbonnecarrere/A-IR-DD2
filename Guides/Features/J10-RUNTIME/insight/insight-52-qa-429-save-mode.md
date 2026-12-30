# Insight-52 — US-QA : read-limiter 429 séparé + synchro live du mode sauvegarde (bouton S)

**Contexte :** TODO @09 priorités n°3 + n°4 (point QA 6 : 429 console sur lectures pollées ; bug E08 : bouton S ne suivait pas la pref persistée). PR #193, branche `vibe/j10-qa-429-save`.

## Règles notées (réutilisables)

### 1. Rate limiting : limiter de lecture séparé, repli injecté en test

- **Deux postures** : mutations restent bridées (60/min/user), lectures pollées (Supervision) passent sur un limiter dédié (~300/min, env `J10_RUNS_READ_RATE_LIMIT_PER_MIN`, pattern insight-27 A3). 300/min lecture reste sûr : GET idempotents, ownership 404/403 anti-oracle inchangé, clé userId JWT.
- **Pattern d'injection préservant les tests** : `readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter` — quand un test injecte `rateLimiter` (noop), les DEUX limiters retombent sur l'injecté : aucune suite existante ne change de comportement. Routeurs 100% GET : supprimer le const `rateLimiter` devenu inutilisé (eslint 0 warning).
- **Audit exhaustif** : grep de TOUS les usages du limiter avant de classifier GET/mutation route par route — la liste des routes basculées va dans le rapport de recommandations.

### 2. Synchro de stores : corriger AU STORE, pas au composant

- Le bug E08 (`useWorkflowSaveStore.setSaveMode` sans caller) avait DEUX consommateurs du store (`WorkflowSaveButton` ET `useWorkflowSave` auto-save/saveManual). **Faire lire le bouton directement la pref aurait divergence bouton/auto-save** — la synchro au store (`useSaveMode` → `useWorkflowSaveStore.setSaveMode`, 7 sites) corrige les DEUX d'un coup, surface minimale.
- **Charger la pref au bon niveau** : `useSaveMode` n'était monté que dans SettingsModal → la pref API n'était lue que si Settings s'ouvrait. Le monter dans `useWorkflowSave` (canvas) charge la pref au montage, sans requête en invité (guest = localStorage uniquement).
- **Tests composants de synchro** : harness montant le hook + bouton ; mocks `contexts/AuthContext` (variable `mock*` pour le hoisting jest), `fetch` global ; assertions `waitFor` sur le testid qui change de rendu. Non-régression WF-02 : clic S → `onSaveManual` appelé en mode manuel.

### 3. Leçons

- TODO @09 : cocher les points résolus avec le n° de PR dans le fichier `Guides/TODO/J10-RUNTIME-reste-a-faire.md` (points 3+4 de la priorisation + entrée bug E08).
- Une PR peut embarquer deux petits sujets @09 avec tests séparés (pattern validé ici) — mais exécution séquentielle si même fichier de routes (ici les deux parties touchent des fichiers distincts, pas de conflit).
