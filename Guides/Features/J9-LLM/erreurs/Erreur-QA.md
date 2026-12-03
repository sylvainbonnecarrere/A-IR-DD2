## Erreur 1 
1. Chargement de la page :

Console : The report-only Content Security Policy 'default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com; style-src 'self' 'unsafe-inline' https://aistudiocdn.com; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss: http://localhost:* http://127.0.0.1:* https://aistudiocdn.com; worker-src 'self' blob:; child-src blob:; frame-src blob:; object-src 'none'; base-uri 'self'; report-uri /api/csp-report http://localhost:3001/api/csp-report' was delivered via a <meta> element, which is disallowed. The policy has been ignored.

2. Utilisateur test2ATtest.fr sur un workflow vide
Le testeur se connecte avec son compte test2, malgré l'erreur 1, il clique sur sur parametres et arrive par défaut sur les parametres LLM. Erreurs console navigateur:
apiClient.ts:117  GET http://localhost:3001/api/runs?workflowId=6a437dfaf50f4f41921fe5c1&limit=50&page=1&sortBy=createdAt&sortOrder=desc 401 (Unauthorized)
UI.tsx:221 A component is changing a controlled input to be uncontrolled. This is likely caused by the value changing from a defined to undefined, which should not happen. Decide between using a controlled or uncontrolled input element for the lifetime of the component. More info: https://react.dev/link/controlled-components

3. Utilisateur testATtest.fr sur un workflow deja existant
Le testeur se connecte avec le compte test sur un workflow existant. Il a aussi l'erreur 1 mais continue et clique sur les parametres. Dans les parametres LLM, alors que certains sur son compte sont renseignes, tous les boutons 'on/off' des LLMs sont a off. En plus il a une erreur javascript.
UI.tsx:221 A component is changing a controlled input to be uncontrolled. This is likely caused by the value changing from a defined to undefined, which should not happen. Decide between using a controlled or uncontrolled input element for the lifetime of the component. More info: https://react.dev/link/controlled-components

