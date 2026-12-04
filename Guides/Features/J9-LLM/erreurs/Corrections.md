

1. Etat actuel a corriger sur github : 
- 5 PR ouverts a traiter : 
  - PR #1 : chore(deps): bump zustand from 5.0.15 to 5.1.0
  - PR #2 : bump vite from 8.3.5 to 8.4.0
  - PR #3 : bump mongoose from 8.24.9 to 9.13.1 in /backend
  - PR #4 : US-J9-09 — Prototype vs instance : detach-on-edit (prototypeId, prototypeVersion, customizedFields)
  - PR #5 : US-J9-10 — Migration des écrans depuis le catalogue + dépréciation/alias UX (suppression llmModels.ts)

2. Erreurs javascript
a- Démarrage de l'application 
- (index):4 Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-ut6vP4936M784DHlawNHSN1+tnihLZV+DYPjnvvnkYU='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
- (index):19 Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com'. Either the 'unsafe-inline' keyword, a hash ('sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='), or a nonce ('nonce-...') is required to enable inline execution. The policy is report-only, so the violation has been logged but no further action has been taken.
- (index):18  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
- (index):22  POST http://localhost:3001/api/csp-report net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin 204 (No Content)
react-dom_client.js?v=3ea2b5c6:15803 Download the React DevTools for a better development experience: https://react.dev/link/react-devtools
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002
devWarn @ reactflow.js?v=3ea2b5c6:3046
(anonymous) @ reactflow.js?v=3ea2b5c6:6614
mountMemo @ react-dom_client.js?v=3ea2b5c6:5125
useMemo @ react-dom_client.js?v=3ea2b5c6:14295
exports.useMemo @ react-4hkZzRew.js?v=3ea2b5c6:757
useNodeOrEdgeTypes @ reactflow.js?v=3ea2b5c6:6611
GraphView @ reactflow.js?v=3ea2b5c6:6621
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4398
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
updateSimpleMemoComponent @ react-dom_client.js?v=3ea2b5c6:5631
updateMemoComponent @ react-dom_client.js?v=3ea2b5c6:5606
beginWork @ react-dom_client.js?v=3ea2b5c6:6459
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<GraphView>
exports.createElement @ react-4hkZzRew.js?v=3ea2b5c6:640
ReactFlow @ reactflow.js?v=3ea2b5c6:7014
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateForwardRef @ react-dom_client.js?v=3ea2b5c6:5595
beginWork @ react-dom_client.js?v=3ea2b5c6:6453
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<ReactFlow>
exports.jsxDEV @ react_jsx-dev-runtime.js?v=3ea2b5c6:200
WorkflowCanvasInner @ WorkflowCanvas.tsx:1285
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
updateSimpleMemoComponent @ react-dom_client.js?v=3ea2b5c6:5631
updateMemoComponent @ react-dom_client.js?v=3ea2b5c6:5606
beginWork @ react-dom_client.js?v=3ea2b5c6:6459
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<WorkflowCanvasInner>
exports.jsxDEV @ react_jsx-dev-runtime.js?v=3ea2b5c6:200
WorkflowCanvas @ WorkflowCanvas.tsx:1518
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
updateSimpleMemoComponent @ react-dom_client.js?v=3ea2b5c6:5631
updateMemoComponent @ react-dom_client.js?v=3ea2b5c6:5606
beginWork @ react-dom_client.js?v=3ea2b5c6:6374
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<...>
exports.jsxDEV @ react_jsx-dev-runtime.js?v=3ea2b5c6:200
(anonymous) @ RobotPageRouter.tsx:149
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
beginWork @ react-dom_client.js?v=3ea2b5c6:6389
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopSync @ react-dom_client.js?v=3ea2b5c6:9042
renderRootSync @ react-dom_client.js?v=3ea2b5c6:9026
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performSyncWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:9840
flushSyncWorkAcrossRoots_impl @ react-dom_client.js?v=3ea2b5c6:9757
processRootScheduleInMicrotask @ react-dom_client.js?v=3ea2b5c6:9778
(anonymous) @ react-dom_client.js?v=3ea2b5c6:9851
WorkflowCanvas.tsx:1285 [React Flow]: It looks like you've created a new nodeTypes or edgeTypes object. If this wasn't on purpose please define the nodeTypes/edgeTypes outside of the component or memoize them. Help: https://reactflow.dev/error#002
devWarn @ reactflow.js?v=3ea2b5c6:3046
(anonymous) @ reactflow.js?v=3ea2b5c6:6614
mountMemo @ react-dom_client.js?v=3ea2b5c6:5125
useMemo @ react-dom_client.js?v=3ea2b5c6:14295
exports.useMemo @ react-4hkZzRew.js?v=3ea2b5c6:757
useNodeOrEdgeTypes @ reactflow.js?v=3ea2b5c6:6611
GraphView @ reactflow.js?v=3ea2b5c6:6622
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4398
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
updateSimpleMemoComponent @ react-dom_client.js?v=3ea2b5c6:5631
updateMemoComponent @ react-dom_client.js?v=3ea2b5c6:5606
beginWork @ react-dom_client.js?v=3ea2b5c6:6459
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<GraphView>
exports.createElement @ react-4hkZzRew.js?v=3ea2b5c6:640
ReactFlow @ reactflow.js?v=3ea2b5c6:7014
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateForwardRef @ react-dom_client.js?v=3ea2b5c6:5595
beginWork @ react-dom_client.js?v=3ea2b5c6:6453
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<ReactFlow>
exports.jsxDEV @ react_jsx-dev-runtime.js?v=3ea2b5c6:200
WorkflowCanvasInner @ WorkflowCanvas.tsx:1285
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
updateSimpleMemoComponent @ react-dom_client.js?v=3ea2b5c6:5631
updateMemoComponent @ react-dom_client.js?v=3ea2b5c6:5606
beginWork @ react-dom_client.js?v=3ea2b5c6:6459
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<WorkflowCanvasInner>
exports.jsxDEV @ react_jsx-dev-runtime.js?v=3ea2b5c6:200
WorkflowCanvas @ WorkflowCanvas.tsx:1518
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
updateSimpleMemoComponent @ react-dom_client.js?v=3ea2b5c6:5631
updateMemoComponent @ react-dom_client.js?v=3ea2b5c6:5606
beginWork @ react-dom_client.js?v=3ea2b5c6:6374
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopConcurrentByScheduler @ react-dom_client.js?v=3ea2b5c6:9142
renderRootConcurrent @ react-dom_client.js?v=3ea2b5c6:9125
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performWorkOnRootViaSchedulerTask @ react-dom_client.js?v=3ea2b5c6:9832
performWorkUntilDeadline @ react-dom_client.js?v=3ea2b5c6:36
<...>
exports.jsxDEV @ react_jsx-dev-runtime.js?v=3ea2b5c6:200
(anonymous) @ RobotPageRouter.tsx:149
react_stack_bottom_frame @ react-dom_client.js?v=3ea2b5c6:14140
renderWithHooksAgain @ react-dom_client.js?v=3ea2b5c6:4455
renderWithHooks @ react-dom_client.js?v=3ea2b5c6:4404
updateFunctionComponent @ react-dom_client.js?v=3ea2b5c6:5773
beginWork @ react-dom_client.js?v=3ea2b5c6:6389
runWithFiberInDEV @ react-dom_client.js?v=3ea2b5c6:942
performUnitOfWork @ react-dom_client.js?v=3ea2b5c6:9146
workLoopSync @ react-dom_client.js?v=3ea2b5c6:9042
renderRootSync @ react-dom_client.js?v=3ea2b5c6:9026
performWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:8676
performSyncWorkOnRoot @ react-dom_client.js?v=3ea2b5c6:9840
flushSyncWorkAcrossRoots_impl @ react-dom_client.js?v=3ea2b5c6:9757
processRootScheduleInMicrotask @ react-dom_client.js?v=3ea2b5c6:9778
(anonymous) @ react-dom_client.js?v=3ea2b5c6:9851

b- Erreurs apparaissant lors de la navigation de l'utilisateur :
- apiClient.ts:117  GET http://localhost:3001/api/runs?workflowId=69a329818569331e5e37a9b9&limit=50&page=1&sortBy=createdAt&sortOrder=desc 401 (Unauthorized)
- GET http://localhost:3001/api/runs?workflowId=69a329818569331e5e37a9b9&limit=50&page=1&sortBy=createdAt&sortOrder=desc 401 (Unauthorized)
- apiClient.ts:117  GET http://localhost:3001/api/runs?workflowId=69a329818569331e5e37a9b9&limit=50&page=1&sortBy=createdAt&sortOrder=desc 401 (Unauthorized)
- Corrigé US-J9-18 (feat/j9-llm-18) : anti-spam post-échec refresh — après un échec définitif du refresh, le poll /api/runs est suspendu par workflow (warn unique « session expirée, pollage des runs suspendu jusqu'à reconnexion ») et reprend à la reconnexion. Diagnostic env QA : relever JWT_EXPIRATION (défaut 24 h) — voir erreurs/2026-12-04-qa-401-api-runs-session-expiree.md

3. Fenetre 'Parametres', onglet "Parametres LLM"
a- Le fonctionnement du champ de modification de la clé n'est pas propre et professionnel. 
L'utilisateur ne voit pas ce qu'il tape pour insérer ou modifier sa clé et le fait que ce soit un champ mot de passe déclenche la popup "Voulez vous sauvegarder ce mot de passe ?" du navigateur, ce qui ne sert a rien en plus d'être dangereux et contre intuitif pour l'utilisateur.
Maintenant que l'application permet de modifier la clé directement dans l'interface, il serait préférable d'utiliser un champ texte normal pour créer ou modifier la clé, plutôt qu'un champ mot de passe. A part lors de la saisie, l'utilisateur ne le verra jamais une fois enregistrée.

b- Pour le test, j'ai un deux LLM locaaux (Qwen etMistral) configurés sur un ancien compte. L'un est sur LMStudio et l'autre sur Ollama.
Celui sur http://192.168.56.1:1234 (Qwen sur Ollama) ne fonctionne plus, j'ai le message "Hôte "192.168.56.1" non autorisé — loopback uniquement (localhost, 127.0.0.1, [::1]) ; sous-domaines, IP déguisées et DNS externe refusés" dans les parametres LLM. Sur un agent configuré avec ce LLM local sur la carte du workflow, il ne marche plus et renvoie une erreur sur un test de chat.
 
 4. Gestion des capabilities - Livrables attendus par les QA

  J9 est en échec total pour la QA. C'est une feature centrale de l'application, il faut donc l'aborder avec soin et être certain de fournire une solution totalement fonctionnelle et fiable.
  Le chef de projet signale que s'il est compliqué de faire fonctionner l'ancien et le nouveau systeme en même temps, il est possible par commodité de demander a la QA de supprimer leurs aciens prototypes et instances d'agent sur le workflow.  
  Le document en préparation Guides\Features\J9-LLM\backlog\proposition-capabilities-hors-settings.md évoque plusieurs solutions, celle retenue est la B : prototype + agent, source = descripteur modèle ∩ provider. Il faut cependant affiner le document pour être sûr de couvrir tout le périmetre dans l'application, puis créer le backlog de correction. L'architecte devra fournir les détails de sa soluton pour entretenir le statut vault, les capabilities, les boutons decapabilities sur les instances d'agents sur la carte du workflow et les fenêtres associées avec leur formulaire pour chaque modele de provider.
  Il faut aussi y ajouter les livrables attendus par les tests QA finaux :
  a- sur la modale Parametres/Parametres des LLMs : on n'affiche plus et on enregistre plus les capabilities. Cela n'a pas de sens car les capabilities sont liés a un modele et non un provider.
  b- La gestion des capabilities peut être faite sur les prototypes ou sur les instances d'agents sur la carte du workflow. Les capabilities sélectionnées sur une instance d'agent de la carte du workflow ont aussi une incidence sur l'affichage de boutons du bloc de l'agent permettant a l'utilisateur de les utiliser en 'live'. C'est le cas actuellement avec Gemini par exemple, puisqu'il a des boutons pour la génération/modification d'images, de vidéos, un bouton lié aux fonctionnalités de la map, un bouton de recherche web. Une des complexités de la correction est de lier correctement ces boutons aux capacities de chaque modele de provider quand elles sont sélectionnées et d'avoir le formulaire adéquat (ex : il est probable que les options different pour la création d'images entre un modele Gemini et un modele OpenAI). 
  c- Il est probable lors de l'implémentation et des tests de ces corrections que l'on ait de nouvelles capabilities qui ne sont pas encore gérées (ex : la commande vocale pour les prompts). Dans ce cas il faudra les noter dans un fichier 'capabilities-specifiques.md' et nous les traiterons a la fin.
  d- Attendu en test QA 1 : l'utilisateur ne voit plus et n'enregistre pas de capabilities sur la modale de configuration Parametres/Parametres des LLM.
  e- Attendu en test QA 2 :  l'utilisateur créé ou modifie un prototype, lorsqu'il séléctionne un llm (provider), le champ select modele est mis a jour dynamiquement et affiche tous les modeles actifs actuels. Lorsque l'utilisateur a choisi un modele, toutes les capabilities liées a ce modele apparaissent dynamiquement. L'utilisateur peut sélectionner celles qu'il souhaite et les enregistrer.
  f- Attendu en test QA 3 :  l'utilisateur modifie une instance d'agent sur la carte du workflow, il clique sur le bouton 'configuration de l'instance'. Sur l'onglet Configuration, lorsqu'il séléctionne un llm (provider), le champ select modele est mis a jour dynamiquement et affiche tous les modeles actifs actuels. Lorsque l'utilisateur a choisi un modele, toutes les capabilities liées a ce modele apparaissent dynamiquement. L'utilisateur peut sélectionner celles qu'il souhaite et les enregistrer. L'utilisateur vérifira sur plusieurs modeles en sélectionnant des capabilities nécéssitant un bouton s'il apparait bien dans le bloc de l'instance d'agent sur la carte du workflow (ex : bouton de création/modification d'image). Si le bouton apparait bien, il testera alors l'ouverture du panel lié au bouton et le formulaire lié a la capability de ce modele.
  g- Attendu en test QA 4 : le testeur vérifira lorsqu'il sélectionne un LLM dans la gestion de prototype ou d'instance d'agent si les modeles proposés sont bien a jour, ainsi que les capabilities proposées.
  h- Sur l'onglet Configuration, lorsque l'utilisateur modifie la configuration d'une instance, il serait souhaitable si c'est possible d'ajouter dans le bloc 'Paramètres du modèle XXX' un champ pour limiter le prix ou le nombre de tokens utilisable par cette instance d'agent.
  i- Il serait souhaitable de profiter de cette correction pour intégrer dans les LLMs Amazon avec leur nouveau modele Ergo.


