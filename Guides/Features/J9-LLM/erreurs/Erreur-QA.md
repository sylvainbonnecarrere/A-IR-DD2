## Erreur 1 
1. Chargement de la page :

- Il y a des erreurs en console des le démarrage du serveur et le chargement de la page.
Voici la console "Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-ut6vP4936M784DHlawNHSN1+tnihLZV+DYPjnvvnkYU='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
(index):19 Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
(index):18  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
(index):22  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
(index):18  POST http://127.0.0.1:4000/api/csp-report 404 (Not Found)
(index):22  POST http://127.0.0.1:4000/api/csp-report 404 (Not Found)
react-dom_client.js?v=3ea2b5c6:15803 Download the React DevTools for a better development experience: https://react.dev/link/react-devtools
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002"
- Les capabilities listées pour plusieurs modeles sont inacceptables, il en manque la plupart. Ex : OpenAI. 

2. Utilisateur test2ATtest.fr sur un workflow vide
- Il y a des erreurs en console des le démarrage du serveur et le chargement de la page.
Voici la console "Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-ut6vP4936M784DHlawNHSN1+tnihLZV+DYPjnvvnkYU='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
(index):19 Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
(index):18  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
(index):22  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
(index):18  POST http://127.0.0.1:4000/api/csp-report 404 (Not Found)
(index):22  POST http://127.0.0.1:4000/api/csp-report 404 (Not Found)
react-dom_client.js?v=3ea2b5c6:15803 Download the React DevTools for a better development experience: https://react.dev/link/react-devtools
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002
- Le testeur se connecte avec son compte test2, malgré les erreurs du 1, il clique sur sur parametres et arrive par défaut sur les parametres LLM. Il peut sélectionner un Cloud LLM mais si l'enregistrement provoque une erreur formulaire elle n'est pas traitée en validator et signalée a l'utilisateur. L'utilisateur peut enregistrer le modele. Cependant a l'étape suivante lorsqu'il créé un prototype il n'a pas acces a la liste complete des modeles.


3. Utilisateur testATtest.fr sur un workflow deja existant
- Il y a des erreurs en console des le démarrage du serveur et le chargement de la page.
Voici la console "Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-ut6vP4936M784DHlawNHSN1+tnihLZV+DYPjnvvnkYU='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
(index):19 Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
(index):18  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
(index):22  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
(index):18  POST http://127.0.0.1:4000/api/csp-report 404 (Not Found)
(index):22  POST http://127.0.0.1:4000/api/csp-report 404 (Not Found)
react-dom_client.js?v=3ea2b5c6:15803 Download the React DevTools for a better development experience: https://react.dev/link/react-devtools
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002
- Le testeur se connecte avec son compte test2, malgré les erreurs du 1, il clique sur sur parametres et arrive par défaut sur les parametres LLM. Il peut sélectionner un Cloud LLM mais si l'enregistrement provoque une erreur formulaire elle n'est pas traitée en validator et signalée a l'utilisateur. L'utilisateur peut enregistrer le modele. Cependant a l'étape suivante lorsqu'il créé un prototype il n'a pas acces a la liste complete des modeles

- Les capabilities listées pour plusieurs modeles sont inacceptables, il en manque la plupart. Ex : Anthropic. En revanche certains modeles comme gemini ont une liste plus complete mais c'etait le cas avant la feature donc c'est probableent un héritage.     


## Anciennes Résolutions 2026-12-03 (branche fix/qa-2026-12-03-console-errors)

1. **CSP via meta ignorée** → la balise meta CSP est supprimée de `index.html` (interdite par
   les navigateurs) ; le header `Content-Security-Policy-Report-Only` est désormais posé en
   dev/preview par `vite.config.ts` (`server.headers`/`preview.headers`, mêmes directives que
   helmet backend), vérifié en local : header présent, plus de meta. Prod : inchangé (helmet).
2. **401 GET /api/runs en console** → `useWorkflowRunSync` ne appelle plus `/api/runs`
   (requireAuth) sans session stockée (guest / hydratation en cours) — test de gating ajouté.
3. **Toggles LLM tous OFF + warning controlled/uncontrolled (UI.tsx:221)** → deux causes :
   - le merge du SettingsModal perdait `enabled` (champ absent du littéral) → restauré ;
   - le boot ne lisait que `/api/llm/credentials/status` sans le toggle `enabled` → le statut
     vault expose désormais `enabled` (contrat + `listStatus`), mappé côté front
     (`credentialStatusToLLMApiKey`). Tests : gating runs, `buildRuntimeConfigsFromApiKeys`,
     contrat backend `GET /status` (enabled true/false).

## Résolutions vague 2 — 2026-12-03 (branche fix/qa-2026-12-03-credentials-400)

4. **POST /api/llm/credentials → 400 à l'enregistrement** :
   - cause principale côté testeur : clé de test < 8 caractères → 400 `too_small`, mais le front
     affichait un « HTTP 400 » opaque. Fix : pré-validation client (min 8, message explicite) +
     `parseErrorBody` expose désormais le `details[].message` du contrat Zod ;
   - trou latent corrigé : une valeur masquée ('…' maskedHint ou '•' legacy) pouvait être
     postée comme une vraie clé et écraser la credential réelle dans le vault → refus 400
     explicite côté backend (`ApiKeyValueSchema.refine`) + helper front `isMaskedSecretValue`
     ('…' ET '•') utilisé partout (settings, modales, service). Vérifié en live : masquée → 400,
     courte → 400 avec détail, valide → 201.

## Résolutions vague 3 — 2026-12-03 (branche fix/qa-2026-12-03-wave3)

5. **Violations CSP « inline script » au chargement (dev)** → les 2 scripts inline (importmap
   `index.html` + preamble react-refresh injecté en dev) sont désormais autorisés par **hash
   sha256** dans le header CSP de `vite.config.ts` (hash importmap calculé dynamiquement depuis
   index.html ; hash preamble épinglé) — plus de 'unsafe-inline'. Même hashes ajoutés côté helmet
   (`server.ts`). Vérifié en live : header servi avec les 2 hashes.
6. **`POST /api/csp-report` → 404 (vite :4000) / NotSameOrigin (cross-origin)** → report-uri
   **relatif uniquement** (`/api/csp-report`) + proxy Vite `/api` → `http://localhost:3001` en
   dev ET preview : le rapport part en same-origin. Vérifié en live : `GET :4000/api/health` → 200
   via le proxy.
7. **Erreur formulaire non signalée à l'utilisateur à l'enregistrement** → validation AVANT
   sauvegarde dans `SettingsModal` (`validateLLMConfigsForSave`, helper pur testé) : provider
   cloud activé sans clé en vault = clé requise (min 8) ; erreurs affichées **inline en rouge
   sous le champ** (`role="alert"`) + notification ; effacées à la saisie. Tests 6/6.
8. **Warning React Flow nodeTypes (WorkflowCanvas.tsx:1285)** → non bloquant : `NODE_TYPES`/
   `EDGE_TYPES` sont déjà des constantes gelées au niveau module (ligne 80-84) ; à re-vérifier
   visuellement après rebuild, aucune action code requise si le warning persiste (cosmétique).
9. **« Pas accès à la liste complète des modèles » à la création d'un prototype** → périmètre
   **US-J9-10** (migration des écrans sur le catalogue hybride `GET /api/llm/models`) : la liste
   déroulante prototype utilise encore `llmModels.ts` statique. Délégué à US-J9-10
   (prompt `us-j9-10.prompt.md`, agents `@13-providers-llm` + `@06-frontend`) — à lancer quand
   la campagne QA atteindra les écrans prototype/agent (ou dès maintenant si souhaité).
