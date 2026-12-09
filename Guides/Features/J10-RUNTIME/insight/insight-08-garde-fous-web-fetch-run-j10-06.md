# Insight 08 — Garde-fous web_fetch au niveau run, annulation propre et replay de trace (US-J10-06)

> Date : 2026-12-09. Auteur : `@03-backend` + `@02-securite` (implémentation US-J10-06).
> Branche : `feat/j10-06`. Portée : Phase 3 — ARC-1 #8/#11 + audit (web_fetch sans
> allowlist au niveau run = SSRF) : allowlist par run, annulation, replay/relecture.

## 1. Ce qui a été livré

| Composant | Fichier | Rôle |
|---|---|---|
| Garde-fou web_fetch pur | `backend/src/services/j10/webFetchGuard.ts` | Normalisation d'allowlist (fail closed), `checkWebFetchUrl` (allowlist + `validateUrl` + IP privée/loopback), fetch borné `createDefaultWebFetcher` (taille max 512 KiB, content-type allowlisté, redirections re-validées une par une) |
| Handlers réels | `backend/src/services/j10/realAgentTurnEffectHandlers.ts` | `runTool` web_fetch : sans allowlist → `WEB_FETCH_NOT_ALLOWED` **avant tout appel réseau** ; résultat borné persisté en 2 artefacts RunWorkspace (méta JSON + body), références relatives uniquement |
| Worker | `backend/src/services/j10/GenericWorkflowWorker.ts` | Contexte d'effets par run (`allowedHosts` résolu depuis le snapshot de release OU la config run du payload de job ; `replayOf`), checkpoint d'annulation dans la boucle, branche `cancelled`, amorçage des effets sautés depuis la trace source |
| Routes | `backend/src/routes/j10Runs.routes.ts`, `j10WorkflowRuns.routes.ts` | `GET /api/j10/runs/:runId/trace` (200), `POST .../cancel` (200/409/403/404), `POST .../replay` (201/409/422 `WEB_FETCH_NOT_ALLOWED`/403/404), `webFetchAllowedHosts` dans le body de création de run (400 si invalide) |
| Store | `backend/src/services/j10/workflowRuntimeStore.ts` | `createRunAtomically(request, { jobPayload })` : la config run (`allowedHosts`, `replayOf`) est portée par le job de queue |
| Tests | `j10-06-webFetchGuard.test.ts`, `j10-06-phase3.test.ts`, `j10Runs-phase3.routes.test.ts` | 422 sans allowlist, 403/404/409 cancel, replay sans ré-exécution (compteur fetch), trace monotone, fetch borné mocké (troncature, redirect bloqué) — Mongo en CI |

## 2. Leçons et règles notées

### 2.1. L'allowlist vit AU NIVEAU RUN, jamais globalement

Résolution (`resolveRunAllowedHosts`) : **snapshot de release autoritaire** pour un
run de release (`releaseId` → `snapshot.networkPolicy.webFetchAllowlist`), sinon
**config run** du payload de job (`allowedHosts`, renseignée via
`webFetchAllowedHosts` à la création du run interactif). Sans allowlist → `web_fetch`
refusé `WEB_FETCH_NOT_ALLOWED` (422 côté route replay ; `tool_result` d'erreur avec
`output.code` côté worker) **avant tout appel réseau** — fail closed, y compris si la
normalisation échoue. `domain/` inchangé (lecture seule) : l'allowlist ne passe pas
par le contrat `WorkflowRun`, mais par le payload du job (Mixed) + le snapshot de
release, tous deux déjà persistés.

### 2.2. Défense en profondeur réseau

`checkWebFetchUrl` enchaîne : allowlist non vide → `validateUrl` (https uniquement,
toute IP littérale bloquée) → contrôle IP privée/loopback explicite
(`isPrivateOrLoopbackIPv4/IPv6`) → correspondance **exacte** sur le hostname (pas de
sous-domaine implicite). Les redirections sont suivies manuellement et **chaque saut
est re-validé** (un redirect vers `169.254.169.254` ou un hôte hors allowlist est
bloqué). Bornes du résultat : 512 KiB max (`truncated=true` au-delà), content-type
allowlisté (`text/*`, `json`, `xml` + suffixes `+json`/`+xml`), timeout 10 s.
Résultat persisté comme artefacts RunWorkspace (`output/web_fetch/<toolCallId>.json`
+ `.body`) — jamais de chemin absolu exposé.

### 2.3. Annulation = état terminal + checkpoint, jamais une suppression

`POST /api/j10/runs/:runId/cancel` : transition `running→cancelled` (tout statut non
terminal autorisé par le contrat), `finishedAt` renseigné, event `run:cancelled`,
**trace conservée**. 409 `RUN_ALREADY_TERMINAL` si déjà terminal, 403 non-owner,
404 inconnu. Le job re-claimé (lease expiré) est **acquitté sans reprise** (le worker
ne reprend jamais un run `cancelled`) ; un run annulé **pendant** l'exécution est
stoppé au prochain checkpoint de la boucle (vérification du statut à chaque tour) —
les effets non exécutés ne le sont jamais.

### 2.4. Replay = NOUVEAU run, effets déjà persistés sautés, jamais de ré-exécution externe

`POST /api/j10/runs/:runId/replay` exige un run source **terminal** (409 sinon) et
crée un nouveau run (`replay:<source>:<uuid>`, nouveau `runId`). Le worker amorce
`persistedKeys` (clés `runEffectIdempotencyKey` recalculées pour le nouveau runId à
partir des seq de la trace source) **et** un ensemble de clés d'effet (`run_tool#tc-1`,
`call_llm#1`…) : tout effet déjà persisté dans la trace source est sauté — le test
« replay sans ré-exécution » assert **compteur fetch inchangé** (1 avant, 1 après).
`GET .../trace` expose la trace rejouable (seq monotone, events, transcript, clés
d'idempotence) en lecture seule. 422 `WEB_FETCH_NOT_ALLOWED` si la trace source
contient des effets `web_fetch` et que l'allowlist résolue pour le run replayé est
vide (un replay ne doit jamais rouvrir une fenêtre SSRF).

### 2.5. Pièges rencontrés

- `toRunContract(mongooseDoc)` laisse `budget` en sous-document Mongoose → le contrat
  Zod `.strict()` rejette (`unrecognized_keys`). Toujours passer par `doc.toObject()`
  avant de re-soumettre un contrat (fait dans la route replay).
- Un hostname « tout numérique » (`127.0.0.1`) matche la regex RFC 1123 des labels :
  la validation Zod des `webFetchAllowedHosts` doit refuser explicitement les IP
  littérales (`isIpAddress`), pas seulement le format.
- Un `tool_result` en erreur ne fait pas échouer le run : la state machine renvoie à un
  tour LLM (jusqu'à `maxConsecutiveToolErrors`) — le code `WEB_FETCH_NOT_ALLOWED`
  reste tracé dans le transcript/outil, le fetcher n'est jamais appelé.
