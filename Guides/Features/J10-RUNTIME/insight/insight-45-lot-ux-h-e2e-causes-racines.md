# Insight-45 — Lot UX H1-H5 + correctifs E2E : causes racines et règles réutilisables

**Contexte :** lot UX `vibe/ux-corrections-carte-gestion` (PR #173), commits `7b2a55ca` (H1-H5), `36e43a25`, `f9c22104`, `628c61ea`. CI Linux verte sur `628c61ea` (35/36, nightly skippé).

## Règles notées (réutilisables)

### E2E Playwright — authentification et store Zustand

1. **Ne jamais faire `page.goto()` sans injection d'auth** : injecter `auth_data_v1` dans `localStorage` via `page.addInitScript` **avant** le `goto`, sinon `loadUserWorkflows` échoue, `currentWorkflowId` reste `null` et les pages métier retournent tôt sans leur `data-testid` (symptôme : `j10-scheduling-page` introuvable).
2. **`page.goto('/')` réinitialise le store Zustand** (`useAppShellStore` / design store) : `currentWorkflowId` devient `null` pendant l'hydratation asynchrone. Dans un scénario multi-étapes, **éviter le `goto` en cours de parcours** ; si un rechargement est nécessaire pour réhydrater le store (ex. nœuds auto-créés côté serveur absents du store client), le faire **explicitement** à l'endroit voulu, puis attendez le `data-workflow-id` du toolbar.
3. **Modale overlay = navigation bloquée** : une modale ouverte (overlay) bloque les clics sidebar. Avant une navigation SPA, fermer la modale (`page.keyboard.press('Escape')`) et assert sa fermeture.

### Contrat backend triggers

4. **`createTriggerBodySchema` webhook est `.strict()`** : seuls `kind` + `name` sont acceptés — **`description` est rejeté (400)**. Aligner le payload des modales sur ce schéma (webhook = nom + explication métier stockée ailleurs ou non envoyée à la création).

### Page Scheduling — fraîcheur des données

5. **Polling nécessaire** : les blocs Scheduling ne se rechargent pas au montage seul ; `lastRunAt` / `nextRunAt` sont mis à jour côté serveur après un run CRON. Ajouter un **polling (15 s)** pour que les infos last/next run s'affichent sans interaction utilisateur. Ne pas confondre : infos en lecture seule = oui, boutons Armer/Désarmer/Tester = non (node-carte uniquement).

### Contrat de testids

6. **Un seul testid par action** : le bouton Tester webhook doit expose `j10-trigger-test-<key>` (pas `j10-webhook-test-<key>`). Documenter les testids partagés spec/UI pour éviter les dérives.

### Persistance position des nodes (H5)

7. **Cause racine** : l'appel `WorkflowService.updateNode` **n'existe pas** (`updateNode` appartient à `WorkflowNodeService`, `PUT /v2/nodes/:nodeId`) → `undefined` à runtime, position jamais persistée, node qui revient à sa position de départ après drag. Toujours vérifier l'existence de la méthode avant de caster.

## Fichiers (US)

- `components/TimSchedulingPage.tsx` — polling 15 s, infos last/next run en lecture seule.
- `components/workflow/J10TriggersPanel.tsx` — webhook : payload strict (kind + name), testid `j10-trigger-test-<key>`, bouton copie + test.
- `hooks/useNodePersistenceActions.ts` — appel typé `WorkflowNodeService.updateNode`.
- `tests/fonctionnels/EZIM.G1.triggers.e2e.spec.ts`, `EZIM.Gate1.parcours.e2e.spec.ts` — helpers auth + réhydratation store.
