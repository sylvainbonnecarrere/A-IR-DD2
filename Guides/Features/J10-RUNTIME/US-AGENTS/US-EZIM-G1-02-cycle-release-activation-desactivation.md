# US-EZIM-G1-02 — Exposer le cycle release → activation → désactivation depuis l'UI (Gate 1)

**Référence décision :** `../backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-02, owner 15, P0 bloquante).
Base code vérifiée : main `4e351e7`.
Base code du cadrage : main `4e351e7`. Branche rebasée sur main `4a40587` (inclut G1-01 #136, G1-06 #137, G1-04 #144).

**État d'avancement :** 🚧 livrée, en revue — PR #140, branche `vibe/ezim-g1-02-deploy-cycle-ad41df` (rebasée). Handoff : G1-03 débloqué au merge.

## 1. Décision et objectif

- **Problème réel prouvé** (backlog EZIM + AUDIT-E §5.2 ; vérifié au head) : les routes existent —
  `POST /api/j10/workflows/:workflowId/releases` (`j10WorkflowDeployments.routes.ts:191`), `GET .../releases` (`:277`),
  `POST .../deployments/activate` (`:306`), `/swap` (`:406`), `/kill-switch` (`:498`), `/kill-switch/clear` (`:553`),
  `GET .../deployments` (`:617`) — mais **aucune route `deactivate`** (grep vide) et **aucun cycle exposé côté client**
  (`services/j10RuntimeService.ts` n'a que `listReleases:216`, `getDeployment:223`, `createRun:230`, `cancelRun`, `replayRun`…).
  L'activation ne peut pas s'accomplir comme un parcours produit ; le seul « arrêt » UI est le kill switch (urgence).
- **Objectif mesurable** : depuis l'UI, **Activer l'automatisation** (use case unique : validation → création de
  release si brouillon modifié → activation atomique) → 200 + `status:'active'` ; **Arrêter l'automatisation** (désactivation
  normale, distincte du kill switch) → 200 `{ status:'inactive', acceptsNewTriggers:false, runningRuns:n }`, runs en cours
  continuent, **aucun nouveau run** après (prouvé E2E) ; états visibles `Manuel | À compléter | Prêt | Actif | En pause/erreur`.
- **Ce que l'US ne fait pas** : ne change pas la machine `WorkflowDeployment` (`not_configured|inactive|active|paused_error`,
  ARC-1 §4.2) ; `Workflow.isActive` reste la **sélection** UI, jamais le statut d'automatisation ; ne touche pas les triggers (G1-03).

## 2. Agent responsable

- **Owner principal** : `@15-architecte-bdd-j10`.
- **Contributeurs** : `@18-canvas-supervision-ui` + `@06-frontend` (client/UI), `@03-backend` (route deactivate), `@07-designer-ux`
  (états et parcours), `@02-securite` (audit kill switch), `@08-testeur-e2e`, `@05-testeur-domaine`.
- **Fichiers sous responsabilité** : `backend/src/routes/j10WorkflowDeployments.routes.ts` (+ route `deactivate`),
  `backend/src/domain/workflow/workflowDeployment.contract.ts` (+ transition `active→inactive`),
  `services/j10RuntimeService.ts` (+ `createRelease`, `activate`, `swap`, `deactivate`, `killSwitch`, `clearKillSwitch`),
  `components/workflow/WorkflowToolbar.tsx` + nouveaux `J10PublishReleaseControls.tsx` / `J10DeploymentControls.tsx`,
  i18n 8 locales, tests, E2E.

## 3. Analyse d'impact

- **Domaine** : `WorkflowDeployment` — transition autorisée `active → inactive` (deactivate, cause + audit) ; contrat additif
  si champ manque (optionnel, sans défaut — hash stable).
- **Persistance** : update atomique conditionnel (`findOneAndUpdate` sur `status`) + audit ; aucune migration.
- **API** : **nouvelle** `POST /api/j10/workflows/:workflowId/deployments/deactivate` (body `{ reason?: string ≤ 500 }`) →
  200 `{ deployment, runningRuns }` ; `POST .../activate` accepte désormais `releaseId` **optionnel** : si absent, le use case
  crée la release depuis le brouillon courant (validation + snapshot + hash) puis active atomiquement (même flux que « publier »).
- **Stores/UI** : `getDeployment` existant ; barre Supervision : « Activer l'automatisation », « Arrêter l'automatisation",
  « Changer de release » (swap), kill switch **séparé** (rouge, confirmation + raison au clear) ; badges d'état.
- **Sécurité** : 403 ownership, 422 `RUNTIME_NOT_WIRED` à l'activation (existant `:362`), 422 `LOCAL_MODEL_NOT_ALLOWED`, audit de
  chaque transition (acteur/raison), rate limit.
- **Compatibilité** : additif ; aucune migration auto ; releases existantes inchangées (hash stable).
- **Documentation** : ARC-1 §5.11 implémenté ; `GATE-1-PARCOURS-E2E.md` étapes publier/activer/désactiver.
- **Tests** : contrat (transitions), route (négatifs), client, composant, E2E.

## 4. Dépendances

- US prérequises : **US-EZIM-G1-01** (le graphe publié/activé doit être le graphe persisté).
- Gates prérequis : Gate 0 validé (preuve Gate 1 en mode local réel : `J10_EFFECT_HANDLERS=wired` + provider/credential Vault réellement résolu).
- Composants réutilisés : routes existantes (191/277/306/406/498/553/617), `buildDeployment`, `clearKillSwitch`,
  `buildReleaseSnapshotFromGraph` + `computeReleaseContentHash`, `workflowIdGate` front.
- Dépendances externes : aucune. Faux provider HTTP réservé aux tests de protocole uniquement.

## 5. Contrats et spécification fonctionnelle

- **Entrées** : `workflowId` ObjectId 24 hex ; activate `{ releaseId?, expectedRevision? }` ; deactivate `{ reason? }`.
- **Sorties** : `deployment` complet + `release` (si créée par le use case) + `runningRuns` (deactivate).
- **États** : `not_configured → inactive → active → paused_error` ; kill switch orthogonal.
- **Transitions autorisées** (contrat) : `inactive→active` activate (release valide + wired + pas de loopback) ;
  `active→active` swap (releaseId différent, journalisé) ; **`active→inactive` deactivate** (ferme les nouveaux triggers,
  runs en cours continuent, `activeReleaseId` conservé) ; kill switch ON = urgence (annulation des runs) ; `paused_error→inactive` après fix.
- **Invariants** : (1) sélection ≠ activation (`Workflow.isActive` = UI seulement) ; (2) `WorkflowDeployment.status` seul décide
  de l'automatisation ; (3) deactivate ≠ kill switch (UI + audit distincts) ; (4) aucune release créée si validation échoue.
- **Ownership** : 403. **Idempotence** : deactivate sur `inactive` → 409 `DEPLOYMENT_NOT_ACTIVE` ; activate sur `active` → 409 `DEPLOYMENT_ALREADY_ACTIVE`.
- **Concurrence** : transitions atomiques conditionnelles ; double clic → un seul gagne (409 pour l'autre).
- **Rétention** : audit conservé ; releases immuables.
- **Payloads** : réponses `{ deployment, release?, runningRuns? }`.

## 6. Erreurs et politique de dégradation

| Cas | Détection | Code HTTP métier | État persistant | Action UI | Retryable | Journalisation |
|---|---|---|---|---|---|---|
| Paramètres invalides | zod | 400 `INVALID_PARAMS` (0 requête si sentinelle, `workflowIdGate`) | inchangé | message | non | — |
| Ownership refusée | middleware | 403 | inchangé | message | non | audit 403 |
| Workflow/release absent | lookup | 404 `WORKFLOW_NOT_FOUND` / `RELEASE_NOT_FOUND` | inchangé | message | non | — |
| Runtime non câblé (activate) | wiring flag | 422 `RUNTIME_NOT_WIRED` | inchangé | bandeau « configurer le mode réel » | oui après config | audit `activate_refused` |
| Release invalide (loopback autonome, graphe invalide) | validation snapshot | 422 `LOCAL_MODEL_NOT_ALLOWED` / 422 `GRAPH_CYCLE` | brouillon conservé, aucune release | message + nœuds concernés | non | audit |
| Déjà active / pas active | condition transition | 409 `DEPLOYMENT_ALREADY_ACTIVE` / `DEPLOYMENT_NOT_ACTIVE` | inchangé | toast état courant | non | — |
| Conflit de révision | expectedRevision | 409 `REVISION_CONFLICT` | inchangé | bannière + Recharger | oui | log |
| Kill switch déjà ON / clear sans raison | check + zod | 409 `KILL_SWITCH_ALREADY_ON` / 422 `KILL_SWITCH_REASON_REQUIRED` | inchangé | toast / champ obligatoire | non | audit |
| Backend indisponible / session expirée | fetch/401 | — / 401 | inchangé | panneau + reconnexion | oui | log front |

Erreurs de validation affichées comme **erreurs métier typées**, jamais comme 500 ; aucun succès affiché sur 4xx/5xx.

## 7. UX et texte utilisateur

- Débutant : un bouton « Activer l'automatisation » (use case unique) ; succès → toast « Automatisation active (release vN, hash…) ».
- « Arrêter l'automatisation » avec confirmation « Les runs en cours continuent (n) — aucun nouveau trigger ».
- États visibles : `Manuel | À compléter | Prêt | Actif | En pause/erreur` (projection UI, pas un contrat de stockage) + `runtimeWired` + kill switch.
- Expert : « Publier » explicite (release seule), swap avec liste des releases (version/date/hash), audit des transitions.
- Interdit : activer sans release valide ; confondre sélection et activation ; modifier le brouillon n'arrête jamais la release active.
- Accessibilité : boutons focusables, aria-live toasts, testids `j10-activate-button`, `j10-deactivate-button`, `j10-publish-button`, `j10-swap-button`, `j10-kill-switch-toggle`, `j10-deployment-status`, `j10-releases-panel`.
- i18n : 8 locales. Backend down/session expirée : état « inconnu — recharger ».

## 8. Plan d'implémentation

1. **Contrat** (`@15`) : transition `active→inactive` + tableau des transitions ; tests exhaustifs (autorisées/interdites).
2. **Persistance** (`@15`) : aucune migration.
3. **Routes** (`@03`) : `POST .../deployments/deactivate` (atomique, audit, `runningRuns`) ; `activate` avec `releaseId?`
   (création de release depuis le brouillon si absent) ; tests négatifs.
4. **Client** (`@06`) : 6 méthodes dans `j10RuntimeService` (+ `workflowIdGate`).
5. **UI** (`@18`/`@07`) : `J10DeploymentControls` + `J10PublishReleaseControls` dans la barre (Atelier: publier/tester ; Supervision: activer/arrêter/swap/kill).
6. **Instrumentation** : audit existant + logs front (sans payload).
7. **Tests** (`@05`/`@08`) : §9.

## 9. Tests obligatoires

- Contrat : chaque transition autorisée/interdite testée.
- Route (mongo mémoire) : deactivate 200 + `runningRuns` + runs continuent ; sur inactive → 409 ; activate sans wired → 422 `RUNTIME_NOT_WIRED` ;
  activate déjà active → 409 ; activate sans releaseId → crée la release (hash 64 hex) + active atomiquement ; loopback → 422 ;
  kill switch ON → `acceptsNewTriggers:false` + runs annulés (distinct de deactivate) ; clear sans raison → 422 ; 403/404.
- Scheduler : après deactivate, aucun nouveau run CRON (lien G1-03).
- Client/composant : boutons selon état ; erreurs §6 → messages ; 422 wired → bandeau.
- E2E (`EZIM.G1.deploy.e2e.spec.ts`) : publier → activer → badge Actif → trigger fire → run créé → **désactiver → 2 fireTimes → aucun nouveau run**.
- Non-régression : `j10Deployments.routes.test.ts`, E2E J10-19 scénario 5, hygiene.

## 10. Livrables attendus

- Route `deactivate` + activate `releaseId?`, contrat MAJ, tests backend ; client (+6 méthodes) ; 2 composants UI ; i18n ;
  E2E ; README US-AGENTS ; `GATE-1-PARCOURS-E2E.md` ; insight §10.

## 11. Définition de fini

- [x] Activer/Arrêter/Swap/Publier/Kill switch exposés dans la barre workflow (`J10DeploymentControls` + `J10PublishReleaseControls`, testids `j10-activate-button`/`j10-deactivate-button`/`j10-publish-button`/`j10-swap-button`/`j10-kill-switch-toggle`/`j10-deployment-status`/`j10-releases-panel`) ; états `Manuel/À compléter/Prêt/Actif/En pause-erreur` visibles (projection UI, contrat inchangé). E2E livré au niveau API (`EZIM.G1.deploy.e2e.spec.ts`) + tests composants UI ; le parcours **100 % UI** est exigé par G1-05.
- [x] Désactivation ferme les nouveaux triggers (`acceptsNewTriggers:false`), laisse les runs en cours (`runningRuns` comptés sur `queued|running|waiting_human|blocked`), **0 nouveau run après** (test scheduler `deployment_not_active` + E2E 409 `DEPLOYMENT_NOT_ACTIVE` au 2e appel).
- [x] Kill switch distinct (UI + audit `kill_switch`/`clear_kill_switch` + raison obligatoire au clear) ; `Workflow.isActive` = sélection UI inchangé, seul `WorkflowDeployment.status` décide (grep + test).
- [x] Erreurs §6 = erreurs métier typées (400/403/404/409/422, 500 `DEPLOYMENT_*_FAILED` logué sans payload) ; CI verte au head PR ; DoD §8 (0 erreur console, job Semi-E2E vert).

## 12. Preuve de livraison

- PR #140, branche rebasée sur main `4a40587` ; `gh pr checks 140` au head final : tous pass/skipping (run CI + Security consignés au §10 du backlog). Revue Vibe : rebase propre (conflits imports `WorkflowToolbar.tsx`/`j10RuntimeService.ts` résolus en gardant les deux côtés), route `deactivate` conforme spec (zod strict, ownership 403/404, 409 `DEPLOYMENT_NOT_ACTIVE`, transaction + audit `deactivate`, kill switch préservé), `activate` avec `releaseId?`/`expectedRevision?` + use case mutualisé `createReleaseFromDraft` (garde `RUNTIME_NOT_WIRED` AVANT création de release — testé), 6 méthodes client avec `workflowIdGate`, i18n ×6, spec E2E API + tests composants/service/routes/scheduler. `insight-23` (renuméroté — 22 pris par G1-04).
- `npx playwright test tests/fonctionnels/EZIM.G1.deploy.e2e.spec.ts --config playwright.j10e2e.config.ts` : cycle complet API (activate sans releaseId → 200 `active` + release hash sha256 → deactivate → 200 `inactive` + `runningRuns` + audit → 409 au 2e deactivate ; hors wired → 422 `RUNTIME_NOT_WIRED` et 0 release créée).
- `npm --prefix backend test -- src/routes/__tests__/j10Deployments.routes.test.ts src/services/j10/__tests__/j10-08-scheduler.test.ts` verts (CI Backend Tests With Mongo).
- Limite assumée : l'E2E de cette US pilote le cycle par API + composants UI testés séparément ; le parcours 100 % UI (clics réels) est la preuve G1-05 (`EZIM.Gate1.parcours.e2e.spec.ts`).
- Passage US suivante : G1-02 merge → G1-03 (triggers UI, prompt `us-ezim-g1-03.prompt.md` prêt).

## 13. Risques et rollback

- **Risque** : confusion arrêt normal / kill switch → UI séparée, confirmations explicites, audit distinct.
- **Risque** : deactivate annule les runs (bug) → test « runs continuent, 0 nouveau run ».
- **Risque** : activation sans wiring en prod → 422 fail-closed existant (test).
- **Rollback** : route additive → retirer les boutons UI suffit ; aucune migration à annuler.
- **Détection** : audit transitions + E2E + alerte si `active` sans trigger armé.
