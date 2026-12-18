# Prompt Vibe — US-J10-25 : audit `run_deleted` visible en Supervision + page Scheduling multi-workflow (post-G1-05)

> **PRÊT — lancer depuis le dernier `origin/main` APRÈS G1-05 validé** (US-J10-24 hydratation livrée entre-temps ; si G1-05 pas encore lancé, ce lot peut tourner en parallèle en évitant les fichiers du parcours E2E Gate 1).
> **Source** : `insight/insight-25-j10-23-ux-atelier-tim-scheduling.md` propositions 2 et 3 (arbitrage @09 : validées comme lot post-Gate 1). La proposition 1 (Monaco ESM / CSP) reste US-SEC — ne PAS la traiter ici.
> Agents : **`@18-canvas-supervision-ui`** (lead) + **`@06-frontend`** + **`@03-backend`** + **`@17-tim-triggers-specialist`** + **`@15-architecte-bdd-j10`** + **`@08-testeur-e2e`**.
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/j10-25-...-<suffix>`, 6 locales existantes, CI verte au head, ≥1 insight, DoD §8.

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/j10-25-audit-multiwf-<suffix> origin/main`.
2. Lire `insight-25` (propositions 2-3) et vérifier au head réel :
   - audit : modèle `backend/src/models/WorkflowDeploymentAudit.model.ts` (append-only, `run_deleted` depuis #151, `deploymentId` nullable) ; vérifier s'il existe une route de LECTURE d'audit (GET) — sinon en ajouter une **additive** (ex. `GET /api/j10/workflows/:workflowId/deployments/audit?limit=50`), requireAuth + ownership + whitelist des champs (jamais de secret), paginée/limitée ;
   - Supervision : `components/workflow/...` overlay run (mode Historique) — où un panneau d'audit serait le plus utile ;
   - Scheduling : `components/TimSchedulingPage.tsx` (#151) — actuellement workflow courant uniquement.

## 1. Panneau d'audit lisible côté Supervision (proposition 3)

1. Route de lecture d'audit si absente : `GET /api/j10/workflows/:workflowId/deployments/audit` — requireAuth + rateLimiter + ownership (403/404 comme les autres routes j10), réponse `{ audits: [...] }` sérialisée via contrat (pas de champ interne), tri desc, `limit` borné (ex. 100 max).
2. UI : panneau/bloc « Audit » dans la vue Supervision (à côté de l'historique des runs), listant action/date/auteur/résumé lisible, **filtrable par action** (dont `run_deleted`), testids stables (`j10-audit-item-<auditId>`), i18n ×6.
3. Tests : route (200 liste paginée, 403 autre proprio, 404, 401, limite respectée), composant (rendu + filtre), non-régression E2E existants.

## 2. Page Scheduling multi-workflow (proposition 2)

1. `TimSchedulingPage` : ajouter un **sélecteur de workflow** en header quand l'utilisateur possède plusieurs workflows (liste via `GET /api/workflows` existante) ; défaut = workflow courant (`useAppWorkflowController`). La page scope alors triggers/runs sur le workflow choisi.
2. Contrats inchangés (les routes triggers prennent déjà `:workflowId`) ; simple filtrage client + appels API scopés. Garde `isValidJ10WorkflowId`/`workflowIdGate` pour le sentinelle.
3. Tests : composant (sélecteur, switch de workflow recharge les blocs), service (appels scopés), E2E léger si pertinent.

## 3. Documents et livraison

- Mettre à jour `insight-25` (propositions 2-3 cochées) + §10 côté revue ; ≥1 nouvel insight.
- PR ready au 1er push, CI verte au head avant merge.

## 4. Hors scope

- Monaco ESM / CSP (US-SEC) ; hydratation graphe V2 (US-J10-24) ; parcours Gate 1 (G1-05) ; cron 6 champs ; kill switch / désactivation (déjà livrés) ; toute écriture legacy `Workflow.nodes/edges`.
