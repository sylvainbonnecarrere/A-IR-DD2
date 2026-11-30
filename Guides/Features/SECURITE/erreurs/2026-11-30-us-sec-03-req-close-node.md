# Erreur / comportement inattendu — US-SEC-03 : `req.on('close')` ne détecte PAS l'abort client sur Node ≥ 16

**Statut :** RÉSOLU dans la branche `feat/j8-sec-03` (aucun contournement, fix dans la route).
**Contexte :** implémentation de `POST /api/llm/completions` (SSE), sandbox Node v22.23.5, test d'abort client mid-stream (client `node:http` qui détruit la socket après le premier chunk).

## Symptôme

- `req.on('close')` enregistré dans le handler de route **ne se déclenche jamais** à la destruction de la socket client (vérifié : `server.getConnections()` → 0, mais aucun événement).
- En revanche, un sonde `req.on('close')` enregistrée au niveau `app.use(...)` (avant l'await async de Passport) se déclenche **immédiatement après la fin du body** (`req.complete === true`), avant même le premier chunk de la réponse.

## Cause

Sur Node ≥ 16, `IncomingMessage` émet `'close'` quand le **message est complet** (body lu), pas à la fermeture de la socket. Le handler de route (atteint après l'await async de `passport.authenticate` → lookup DB) enregistre son listener après que l'événement a déjà été émis : il ne verra donc jamais ni la fin du body ni la fermeture réelle de la socket.

## Résolution

Détection d'abort client via la **réponse** : `res.on('close')` + `!res.writableEnded` → `AbortController.abort()` (fin normale = `writableEnded === true` à la fermeture). Implémenté dans `backend/src/routes/llm-completions.routes.ts` ; test d'abort vert (signal du fetch amont mocké bien aborté). Ne pas revenir à `req.on('close')` pour ce cas d'usage (US-SEC-04/05).

## Gate environnemental (rappel, non bloquant)

`npm run ci:node25:runtime` → exit 1 dans le sandbox (Node v22.23.5, pas de gestionnaire de version ; exige Node 24.22.1 pinné) — déjà documenté dans `2026-11-30-us-sec-02-gates-env-sandbox.md`, reproduit à l'identique ici. Aucun changement de code effectué pour le faire passer.
