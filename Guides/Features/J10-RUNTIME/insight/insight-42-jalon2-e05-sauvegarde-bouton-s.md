# Insight-42 — US-J10-E05 : auth E2E via addInitScript + baseURL Playwright port 4173

## Contexte

US-J10-E05 (Jalon 2) branche le bouton flottant `S` unifié (manuel / auto /
verrouillé) avec `flushBeforePublish` et toasts dédupliqués. Les specs E2E Jalon 2
ont échoué en CI pour deux raisons d'infrastructure qui sont des patterns
réutilisables :

1. **Login E2E : ne JAMAIS naviguer vers `/login` et filler des inputs.** La page
   de login ne rend pas toujours les champs attendus dans le parcours SPA. Les
   specs qui passent (Jalon 1, Gate 1) injectent le token directement.
2. **URLs E2E : toujours relatives, jamais absolues.** La config Playwright
   définit `baseURL` sur le port **4173** (pas 4000). Une spec qui hardcode
   `http://127.0.0.1:4000` obtient `ERR_CONNECTION_REFUSED`.

## Règles notées (réutilisables)

1. **Auth E2E via `page.addInitScript` + injection `auth_data_v1` dans
   `localStorage`.** Pattern exact (copié de `EZIM.Jalon1.socle-transverse.e2e.spec.ts`
   et `EZIM.Gate1.parcours.e2e.spec.ts`) :
   ```ts
   async function initAuth(page: Page, session: Session): Promise<void> {
     await page.addInitScript((auth) => {
       localStorage.setItem(
         'auth_data_v1',
         JSON.stringify({
           user: { id: auth.userId, email: auth.email },
           accessToken: auth.token,
           refreshToken: auth.refreshToken,
         }),
       );
     }, session);
   }
   ```
   Le token est obtenu via `POST /api/auth/register` (APIRequestContext), pas via
   l'UI de login. Ensuite `page.goto('/chemin')` avec une URL **relative**.
2. **baseURL Playwright = port 4173.** La config `playwright.j10e2e.config.ts`
   définit `frontendPort = 4173` et `baseURL: http://127.0.0.1:4173`. Les specs
   doivent utiliser `page.goto('/chemin')` (URL relative) pour hériter du baseURL.
   **Jamais** d'URL absolue `http://127.0.0.1:4000` — le port 4000 est le port dev
   local, pas le port E2E CI.
3. **Backend E2E = port 3001** (`J10_E2E_BACKEND_URL ?? 'http://127.0.0.1:3001'`).
   Les appels API directs (register, createWorkflow, getDeployment) utilisent
   `request.fetch` avec ce backend, pas le frontend.
4. **Store de sauvegarde unifié (`useWorkflowSaveStore`).** Centralise `saveMode`,
   `indicator`, `isDirty`, `flushSave`/`saveManual`. Le hook `useWorkflowSave`
   enregistre ses handlers dans le store via des **refs** (pas de dependency
   directe sur les callbacks) pour éviter les boucles de re-rendu :
   ```ts
   const handlersRef = useRef({ flushSave, saveManual });
   handlersRef.current = { flushSave, saveManual };
   useEffect(() => {
     registerSaveHandlers({
       flushSave: (...args) => handlersRef.current.flushSave(...args),
       saveManual: (...args) => handlersRef.current.saveManual(...args),
     });
   }, [registerSaveHandlers]);
   ```
   Enregistrer les callbacks directement dans un `useEffect` avec les callbacks en
   dependency cause une boucle infinie (Maximum update depth exceeded).
5. **`flushBeforePublish` (§4.3).** Avant Publier/Réessayer : annuler le debounce
   en attente, sauvegarder immédiatement si `isDirty`, **bloquer la publication +
   toast rouge** si la sauvegarde échoue. Branché via le store (`flushSave` lu par
   `J10PublishMenu`).

## Fichiers (US-J10-E05)

- `stores/useWorkflowSaveStore.ts` — store Zustand sauvegarde unifié
- `hooks/useWorkflowSave.ts` — dirty tracking, auto-save debounce 1-5s, flushSave
- `components/workflow/WorkflowSaveButton.tsx` — 3 rendus §4.2 (manuel / auto /
  verrouillé gris)
- `components/WorkflowCanvas.tsx` — remplacement SavePrototypeButton +
  AutoSaveIndicator par WorkflowSaveButton + useWorkflowSave
- `contexts/NotificationContext.tsx` — `type` déduit du `tone` si non fourni
- Tests : `components/workflow/__tests__/WorkflowSaveButton.test.tsx` (10 tests)
- Spec E2E : `tests/fonctionnels/EZIM.Jalon2.cycle-vie.e2e.spec.ts`
