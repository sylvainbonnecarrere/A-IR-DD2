# Prompt Vibe — US-EZIM-G1-02 : cycle release → activation → désactivation depuis l’UI (Gate 1)

> **PRÊT MAIS LANCEMENT INTERDIT AVANT LA VAGUE PRÉCÉDENTE.**
> Lancer seulement après le merge de **#136 (G1-01)** et **#137 (G1-06)**, puis après rebase/création de branche depuis
> le dernier `origin/main`. G1-02 pourra alors avancer en parallèle de G1-04. Vérifier les `mergedAt` réels, pas seulement
> les titres ou les branches.
> Agents : **`@15-architecte-bdd-j10`** (lead) + **`@03-backend`** + **`@06-frontend`** +
> **`@18-canvas-supervision-ui`** + **`@07-designer-ux`** + **`@08-testeur-e2e`** + **`@05-testeur-domaine`**.
> Arbitrage : `@09` ; revue sécurité : `@02`/`@10` pour les transitions et le kill switch.
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-02-cycle-release-activation-desactivation.md`
> (13 sections). Décision : `backlog/j10-backlog-consolidation.md` §EZIM-G1-02.

## 0. Conditions de départ et analyse préalable

1. Confirmer que #136 et #137 sont mergées, puis :
   ```bash
   git fetch origin main
   git checkout -b vibe/ezim-g1-02-<suffix> origin/main
   ```
   Remplacer `<suffix>` par `git config --global vibe.branch-suffix`. Si une branche de tâche existe déjà, la réutiliser
   après inspection ; ne jamais empiler cette US sur une autre branche `vibe/`.
2. Lire la spec, le backlog, `US-AGENTS/README.md`, les ADR et insights mergés depuis la préparation de ce prompt.
   Re-vérifier le head réel : la base `main 4e351e7`, les numéros de lignes et l’inventaire des routes dans la spec sont
   historiques. Ne pas dupliquer une fonction ou une route déjà ajoutée entre-temps.
3. Constats au code de préparation, à re-vérifier :
   - `buildDeploymentDeactivation` et la transition `active → inactive` existent déjà dans
     `backend/src/domain/workflow/workflowDeployment.contract.ts` : **les réutiliser** ;
   - `buildDeploymentActivation`, `buildDeploymentReleaseSwap` et `clearKillSwitch` existent également ;
   - `backend/src/routes/j10WorkflowDeployments.routes.ts` possède releases, activate, swap, kill-switch/clear et GET
     deployment, mais pas la route deactivate ni l’activation sans `releaseId` ;
   - `services/j10RuntimeService.ts` possède `listReleases`/`getDeployment`, pas les six mutations demandées ;
   - les écritures de déploiement actuelles ne suffisent pas à prouver une transition conditionnelle atomique.

## 1. Factoriser le use case de publication/activation

Créer ou compléter le use case serveur partagé par `POST .../releases` et `POST .../deployments/activate`, sans dupliquer
la validation, le snapshot, le hash ou la gestion de version :

1. valider `workflowId`, le body, l’ownership, le graphe persisté V2, le runtime et toutes les préconditions ;
2. si `releaseId` est absent, construire la release depuis le brouillon courant avec
   `buildReleaseSnapshotFromGraph` + `computeReleaseContentHash` ;
3. n’effectuer **aucune écriture** — release, deployment ou audit — si une validation échoue ou si un refus intervient ;
4. activer atomiquement la release et retourner le deployment, la release éventuellement créée et l’audit.

Contrat d’activation :

- `POST /api/j10/workflows/:workflowId/deployments/activate`
- body `{ releaseId?: ObjectId, expectedRevision?: string }` ;
- succès 200 `{ deployment, release?, auditId? }`, avec `acceptsNewTriggers` cohérent si exposé ;
- `releaseId` absent = création à la volée depuis le graphe persisté, pas depuis un état React local non sauvegardé ;
- `expectedRevision` ne doit jamais être un champ inerte : faire arbitrer par `@09` et documenter dans l’ADR sa portée
  exacte (brouillon et/ou deployment) et sa combinaison avec `releaseId`. Tout conflit → 409 `REVISION_CONFLICT`, sans
  écriture et avec action « Recharger » dans l’UI.

Conserver les gardes existantes `RUNTIME_NOT_WIRED` 422, `LOCAL_MODEL_NOT_ALLOWED` 422, `GRAPH_CYCLE` 422 et les erreurs
de release invalide. Une activation sur `active` → 409 `DEPLOYMENT_ALREADY_ACTIVE` ; utiliser le swap pour changer de
release. L’activation ne désactive jamais le kill switch ; la désactivation conserve `activeReleaseId` pour l’historique.

## 2. Ajouter la désactivation normale, distincte du kill switch

Ajouter :

- `POST /api/j10/workflows/:workflowId/deployments/deactivate`
- body `{ reason?: string }`, raison trimée et limitée à 500 caractères ;
- succès 200 :
  ```ts
  {
    deployment,                 // status: 'inactive', activeReleaseId conservé, kill switch préservé
    acceptsNewTriggers: false,
    runningRuns,                // nombre de runs non terminés au moment de la transition
    auditId?
  }
  ```

Réutiliser `buildDeploymentDeactivation`. Compter et préserver les runs `queued`, `running`, `waiting_human` et `blocked` :
ils continuent selon leur politique existante ; la désactivation ne les annule pas. Seul le kill switch conserve sa
sémantique d’urgence/annulation. Après deactivate, le scheduler et tous les triggers refusent tout nouveau run, y compris
si `activeReleaseId` est conservé pour l’historique.

Sur `inactive` ou dans tout état ne permettant pas la transition → 409 `DEPLOYMENT_NOT_ACTIVE`, sans nouvelle écriture. Auditer
l’acteur, la raison, l’ancien/nouvel état et la date. Ne pas journaliser de payload sensible.

## 3. Atomicité, ownership, idempotence et erreurs

- Ownership sur chaque route : 403 pour un workflow d’un autre utilisateur, 404 pour une ressource absente selon la
  politique existante ; rate limit et `requireAuth` conservés.
- Utiliser des updates conditionnels atomiques sur l’état/révision attendus, dans la transaction existante avec le mode
  validate-first standalone. `findOneAndUpdate` doit utiliser `returnDocument: 'after'` (jamais `new:`) et des filtres
  validés/convertis puis `mongoose.sanitizeFilter(...)`.
- Double clic ou deux requêtes concurrentes : un seul gagnant pour activate/deactivate ; l’autre reçoit le 409 métier.
  Deux créations de release concurrentes ne doivent pas produire deux versions identiques ; conserver et mapper
  `RELEASE_VERSION_CONFLICT` 409.
- Couvrir les erreurs de la spec : 400 `INVALID_PARAMS`/`INVALID_BODY`, 403, 404 `WORKFLOW_NOT_FOUND`/
  `RELEASE_NOT_FOUND`, 409 `DEPLOYMENT_ALREADY_ACTIVE`/`DEPLOYMENT_NOT_ACTIVE`/`REVISION_CONFLICT`, 422
  `RUNTIME_NOT_WIRED`/`LOCAL_MODEL_NOT_ALLOWED`/`GRAPH_CYCLE`, et kill switch 409/422 existants.
- Aucune erreur métier ne doit tomber dans un broad catch en 500 ; aucun succès UI sur 4xx/5xx ; aucun secret dans les
  logs ou réponses.

## 4. Client frontend : six méthodes et gardes

Compléter `services/j10RuntimeService.ts` avec des méthodes typées :

1. `createRelease(workflowId, body)` ;
2. `activate(workflowId, { releaseId?, expectedRevision? })` ;
3. `swap(workflowId, { releaseId })` ;
4. `deactivate(workflowId, { reason? })` ;
5. `killSwitch(workflowId)` ;
6. `clearKillSwitch(workflowId, { reason })`.

Réutiliser `apiClient`, `J10Result`, `gate()` et `workflowIdGate` : guest, backend down ou ObjectId sentinelle → aucune
requête et aucune erreur console. Mapper les codes métier dans des types frontend et des messages lisibles, préserver le refresh 401 et
ne jamais stocker de token ou secret dans le store de deployment.

## 5. UI et accessibilité

Ajouter/compléter `J10PublishReleaseControls` et `J10DeploymentControls` dans les emplacements Atelier/Supervision prévus
par la spec :

- parcours débutant unique « Activer l’automatisation » : validation → release si nécessaire → activation ;
- « Publier » explicite pour l’expert, liste des releases avec version/date/hash et « Changer de release » (swap) ;
- « Arrêter l’automatisation » avec confirmation indiquant le nombre de runs qui continuent et la fermeture des triggers ;
- kill switch rouge, visuellement et auditablement distinct, avec confirmation et raison obligatoire au clear ;
- projection UI visible `Manuel | À compléter | Prêt | Actif | En pause/erreur`, sans changer la machine de stockage
  `not_configured|inactive|active|paused_error` ; `Workflow.isActive` reste une sélection UI, jamais le statut runtime ;
- backend down/session expirée : « statut inconnu — recharger », dernier état marqué périmé, pas de faux statut actif ;
- boutons focusables, confirmations accessibles, toasts `aria-live`, contrastes et zéro erreur console.

Testids minimaux : `j10-activate-button`, `j10-deactivate-button`, `j10-publish-button`, `j10-swap-button`,
`j10-kill-switch-toggle`, `j10-deployment-status`, `j10-releases-panel`.

Mettre à jour les **six locales existantes** (`i18n/fr.ts`, `en.ts`, `de.ts`, `es.ts`, `pt.ts`, `ua.ts`) et documenter
l’écart avec les « 8 locales » de la spec. N’inventer aucune langue.

## 6. Tests obligatoires

- Contrat pur : toutes les transitions autorisées/interdites, conservation de `activeReleaseId` et du kill switch,
  deactivate qui n’annule aucun run, erreurs de raison et hash stable si le contrat devient additif.
- Routes Mongo mémoire : succès et tous les négatifs de §3 ; activate sans `releaseId` crée une release dont le hash SHA-256
  contient 64 caractères hexadécimaux puis active ; aucune release après graphe invalide, runtime stub ou conflit ; deactivate 200 avec
  `acceptsNewTriggers:false` et `runningRuns` exact ; inactive → 409 ; 403/404 ; double clic et courses concurrentes.
- Runs : pour chacun des états `queued/running/waiting_human/blocked`, prouver qu’il n’est pas annulé par deactivate ;
  prouver séparément la politique du kill switch. Scheduler : après deactivate, aucun nouveau run CRON/trigger.
- Client/composant : six méthodes, gardes guest/backend-down/ObjectId, boutons par état, messages typés, 422 wired,
  409 double clic, 401 et backend down sans erreur console.
- E2E `tests/fonctionnels/EZIM.G1.deploy.e2e.spec.ts` avec handlers **wired** et credential **Vault réellement résolue**
  dans le harnais de test. Le setup du trigger peut passer par l’API/fixture existante, car son UI appartient à G1-03 ;
  publier, activer, désactiver, swap et kill switch/clear sont pilotés via l’UI ; seul le setup du trigger
  reste autorisé par API/fixture.
- Scénario E2E minimal : publier → activer → badge Actif → trigger `fireTime` → un run créé → désactiver → deux
  `fireTimes` supplémentaires bornés dans le temps → **aucun nouveau run**, tandis que le run déjà accepté continue.
  Ajouter double clic, 409 et backend down. Lectures API autorisées pour les contrôles ; aucune écriture Mongo directe.
- Le faux provider HTTP reste réservé aux tests de protocole et doit être étiqueté comme tel. Cette E2E ne constitue ni
  la preuve UI-only complète du Gate 1 (G1-05), ni une preuve opérateur staging avec vrai provider.
- Non-régression : `j10Deployments.routes.test.ts`, E2E J10-19 scénario 5, suites release/deployment/scheduler, builds,
  guards, hygiene et audits. CI Node 24.22.1 = autorité ; ne pas changer le pin.

## 7. Documents et livraison

- ADR obligatoire pour le use case d’activation à la volée, la portée d’`expectedRevision`, l’atomicité et la sémantique
  deactivate/kill switch ; arbitrage `@09` avant implémentation si le contrat diffère de la spec.
- Ajouter l’insight au prochain numéro disponible au moment du commit (coordonner avec les PR parallèles), le statut
  US-AGENTS, les sections §11/§12 et `GATE-1-PARCOURS-E2E.md` seulement pour les étapes réellement prouvées. Ne pas
  marquer le Gate 1 validé : G1-03, G1-04, G1-05 et la validation `@09` restent nécessaires.
- Ouvrir une PR **draft dès le premier push** sur `vibe/ezim-g1-02-<suffix>`, avec titre/corps via fichiers et le template
  du dépôt s’il existe. Ne pas passer ready ni merger sans demande explicite.
- Avant « livré » : tests et E2E exécutés, Prettier/ESLint/tsc/builds/guards/audits verts, `gh pr checks <N>` au head
  final tous pass sauf skip nightly justifié. Consigner head SHA, runs, commandes, captures nettoyées et limites.
- Risques surveillés : confusion arrêt normal/kill switch → tests UI + audit distincts ; deactivate qui annule les runs →
  tests des quatre états et E2E ; double activation ou versions concurrentes → updates conditionnels et tests de course ;
  fausse preuve de runtime réel → harnais wired + Vault et limites explicites dans le rapport.
- Rollback : route et client additifs, retrait des contrôles UI et revert sans migration ; conserver releases, audits et
  runs existants. Ne jamais rollback en supprimant silencieusement l’historique.

## 8. Hors scope

Pas d’UI de triggers CRON/webhook (G1-03), pas de nouveau statut de deployment, pas de migration, pas de modification du
moteur de run, pas de preuve Gate 1 complète (G1-05), pas de média (Gate 5), pas de secret navigateur et pas de faux
succès « runtime réel » fondé seulement sur une variable d’environnement.
