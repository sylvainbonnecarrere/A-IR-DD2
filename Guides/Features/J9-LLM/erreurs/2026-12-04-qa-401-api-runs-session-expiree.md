# 2026-12-04 — QA : `401 GET /api/runs?workflowId=…` ×3 en console lors de la navigation (compte connecté)

## Symptôme QA (Corrections.md §2b)

```
apiClient.ts:117  GET http://localhost:3001/api/runs?workflowId=69a329818569331e5e37a9b9&limit=50&page=1&sortBy=createdAt&sortOrder=desc 401 (Unauthorized)
GET http://localhost:3001/api/runs?workflowId=… 401 (Unauthorized)
apiClient.ts:117  GET http://localhost:3001/api/runs?workflowId=… 401 (Unauthorized)
```

Compte connecté, navigation entre pages (montage du hook `useWorkflowRunSync` + poll 30 s).

## Diagnostic (cause racine)

Flux existant (déjà en place) : `apiClient` intercepte le 401 → **un seul** refresh dédupliqué
(`refreshStoredSessionPromise`, `utils/authSessionService.ts`) → retry avec le nouveau token ;
si le refresh échoue (refresh token expiré) → `authSessionStorage.clear()` +
`emitAuthSessionDegraded` + le 401 remonte. Les 401 observés viennent de :

1. appels parallèles avant que la promesse de refresh ne soit posée (déjà dédupliqué côté
   `apiClient`) ;
2. **poll 30 s répété après un échec définitif du refresh** tant qu'une session reste
   lisible dans le stockage (ex. `JWT_EXPIRATION` très court côté env QA : le refresh
   « réussit » mais le nouveau token est immédiatement expiré) → rafale de 401 ;
3. `JWT_EXPIRATION` de l'env QA différent du défaut backend **24 h**
   (`backend/src/config/environment.ts:59`).

## Correctif code (US-J9-18, branche `feat/j9-llm-18`)

`hooks/useWorkflowRuntimeState.ts` : après `auth:session-degraded` (échec définitif du
refresh), flag `runSyncSuspended` **par workflow** (niveau module, donc conservé malgré les
remontages du hook en navigation) → le poll `GET /api/runs` n'est plus émis (compteur
d'appels stable) et un **warn unique** est logué :
`session expirée, pollage des runs suspendu jusqu'à reconnexion`.
Reprise du poll dès qu'une reconnexion est signalée : `auth:session-refreshed`
(`emitAuthSessionRefreshed`) ou canal WS repassé à `connected`. Les vraies erreurs (403/500,
401 sans refresh token) restent loguées par `apiClient` — rien n'est masqué.
Tests jest : `tests/hooks/useWorkflowRunSync.run-sync-suspension.test.ts` (suspension,
warn unique, reprise par événement et par reconnexion WS, non-masquage 403) +
`tests/unitaires/apiClient.test.ts` (1 refresh dédupliqué → retry OK ; refresh expiré →
clear + dégradation ; 401 non rafraîchissable toujours loguée).

## Action QA requise (diagnostic env)

Relever la valeur de **`JWT_EXPIRATION`** (alias `JWT_EXPIRY`) dans le `.env` de l'env QA et
l'âge de la session au moment des 401. Défaut backend : **24 h**
(`backend/src/config/environment.ts:59`). Si la valeur QA est < 24 h, les 401 sont un
comportement attendu (session expirée) : avec le flag anti-spam, la console doit rester
propre (1 warn unique, plus de rafale) et la reconnexion doit resynchroniser les runs.

## Leçon retenue

Un poll REST authentifié doit être suspendu après une dégradation de session signalée, et
repris uniquement sur un signal de reconnexion explicite — sinon chaque tick re-déclenche
refresh + 401 en boucle. Toujours aussi demander la valeur des env de durée de vie des
tokens côté QA avant d'enquêter sur un « bug » de 401.
