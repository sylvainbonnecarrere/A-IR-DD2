# Prompt Vibe — US-EZIM-G1-04 : runtime réel installable et statut visible (Gate 1)

> **PRÊT MAIS LANCEMENT INTERDIT AVANT LA VAGUE PRÉCÉDENTE.**
> Lancer seulement après le merge de **#136 (G1-01)** et **#137 (G1-06)**, depuis le dernier `origin/main`.
> G1-04 pourra alors avancer en parallèle de G1-02. Vérifier les `mergedAt` réels et relire le code mergé entre-temps.
> Agents : **`@16-runtime-engine`** (lead) + **`@03-backend`** + **`@04-cicd-installation`** +
> **`@06-frontend`** + **`@18-canvas-supervision-ui`** + **`@07-designer-ux`** + **`@08-testeur-e2e`**.
> Revue sécurité : `@10` ; arbitrage CI/architecture : `@09`.
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-04-runtime-reel-installable.md`
> (13 sections). Décision : `backlog/j10-backlog-consolidation.md` §EZIM-G1-04.

## 0. Conditions de départ et analyse préalable

1. Confirmer que #136 et #137 sont mergées, puis :
   ```bash
   git fetch origin main
   git checkout -b vibe/ezim-g1-04-<suffix> origin/main
   ```
   Remplacer `<suffix>` par `git config --global vibe.branch-suffix`. Réutiliser une branche de tâche existante seulement
   après inspection ; ne jamais empiler cette US sur une autre branche `vibe/`.
2. Lire la spec, le backlog, `US-AGENTS/README.md`, le runbook des trois modes, les ADR/insights mergés et le workflow CI
   actuel. La base `main 4e351e7`, les lignes et les noms de jobs dans la spec sont historiques : re-vérifier tout au head.
3. Constats au code de préparation, à re-vérifier :
   - les variables J10 dans `.env.example`, `runtime:check` et ses trois modes existent ;
   - `backend/src/services/j10/effectHandlersWiring.ts` expose `isJ10EffectHandlersWired()` et un flag réel positionné au
     boot, distinct de la seule lecture de `J10_EFFECT_HANDLERS` ;
   - `workerMode.ts`, `components/workflow/WorkflowAutomationBadge.tsx` et `automation-badge-not-wired` existent ;
   - aucun endpoint global `GET /api/j10/runtime/status`, store de statut ou préflight Gate 1 réutilisable n’existe ;
   - le job `j10-e2e-gate1-parcours` demandé par la spec n’existe pas encore et les E2E actuels utilisent légitimement
     un worker stub. **Ne pas les faire échouer en changeant globalement leur mode.**

## 1. Arbitrer d’abord la contradiction CI par ADR

La spec demande à la fois un assert dans `j10-e2e-gate1-parcours` et la conservation des anciens E2E, alors que ce job de
parcours appartient à G1-05 et n’existe pas. Avant d’écrire le workflow, faire trancher `@09` et documenter dans l’ADR :

- G1-04 fournit un **préflight runtime réutilisable**, pas le parcours Gate 1 complet ;
- le script `scripts/ci/assert-j10-runtime-wired.mjs` valide un payload de statut et échoue fail-closed si le runtime est
  stub, bloqué, inconnu ou malformé, avec un message explicite « preuve refusée en mode stub/non prêt » ;
- le nouveau job `j10-gate1-runtime-preflight` exécute des self-tests : payload stub refusé, payload bloqué refusé,
  payload malformé refusé, payload wired prêt accepté ; il exécute aussi un préflight réel contre un processus de test
  wired + Mongo + storage temporaire si l’arbitrage retient une sonde réelle dans cette US ;
- G1-05 réutilisera ce même script pour le job `j10-e2e-gate1-parcours` ; G1-04 ne crée pas ce job à la place de G1-05 ;
- les jobs E2E stub existants restent verts et ne sont ni convertis silencieusement en wired ni présentés comme preuve
  d’un provider réel, de Vault réel ou d’un staging opérateur.

Ne pas laisser le préflight dans un skip permanent non justifié : si l’arbitrage diffère, écrire la décision, sa portée et
la condition d’activation dans l’ADR et le README CI.

## 2. Endpoint global read-only `GET /api/j10/runtime/status`

Ajouter une route montée sous `/api/j10/runtime`, avec `requireAuth` et rate limit. Ce statut est global : pas d’ownership
de workflow, mais aucune donnée sensible. Définir un contrat Zod/type partagé ou miroir testé et documenter toute
différence avec les variantes `storageRootWritable`/`storageWritable` de la spec.

Réponse 200 minimale proposée, à figer par l’ADR :

```ts
{
  effectHandlers: 'stub' | 'wired',
  workerMode: 'embedded' | 'dedicated',
  workerRunning?: boolean,
  storageWritable: boolean,
  mongoVersion?: string,
  runtimeReady: boolean,
  label: 'Simulation' | 'Runtime prêt' | 'Runtime bloqué',
  causes: Array<'EFFECT_HANDLERS_STUB' | 'WORKER_NOT_RUNNING' | 'WORKER_STATUS_UNKNOWN' |
    'STORAGE_NOT_WRITABLE' | 'MONGO_UNAVAILABLE' | 'MONGO_VERSION_UNSUPPORTED'>,
  checkedAt: string
}
```

Règles non négociables :

- `effectHandlers` vient de **`isJ10EffectHandlersWired()`**, donc du câblage réel au boot, jamais seulement de
  `process.env.J10_EFFECT_HANDLERS` ;
- stub → `label:'Simulation'`, `runtimeReady:false` ; wired + toutes les sondes requises OK → `Runtime prêt`/`true` ;
  wired + au moins une sonde KO → `Runtime bloqué`/`false` + causes allowlistées ;
- ne pas déduire `workerRunning` du seul `workerMode`. Pour un worker dédié dont l’état ne peut pas être observé,
  appliquer la politique `WORKER_STATUS_UNKNOWN` arbitrée, jamais « prêt » par supposition ;
- aucune racine absolue (même tronquée), aucun `storageRoot`, aucune URI Mongo, aucune variable d’environnement
  brute, aucune stack, aucun message d’erreur brut, aucun credential ou secret dans la réponse. Ne retourner que des codes de cause et une version Mongo sûre ;
- logs serveur assainis, sans chemin absolu ni erreur brute pouvant contenir une URI ;
- sondes bornées par timeout/AbortController. La sonde storage utilise un fichier temporaire unique dans la racine
  configurée, avec écriture/lecture puis suppression dans `finally`, y compris en échec ; aucun résidu ;
- échec de sonde storage/Mongo/worker en mode wired → **200 `Runtime bloqué`**, pas un 500 ; 401 sans authentification ; 429 si le rate
  limit est atteint. Pas de broad catch qui transformerait un statut bloqué en succès ou exposerait l’erreur interne.

L’endpoint est pur en métier : aucune transition de deployment, aucun run, aucune modification de configuration.

## 3. Client, store et dégradation frontend

Ajouter `getRuntimeStatus()` à `services/j10RuntimeService.ts` et un store léger `useJ10RuntimeStatusStore` :

- poll toutes les 30 s **et** refresh au focus, avec cleanup au unmount et protection contre les réponses tardives ;
- réutiliser `gate()`/la reachability : guest ou backend down → zéro requête et zéro erreur console ;
- 401 → état déconnecté/reconnexion via le mécanisme existant ; fetch KO → dernier statut connu explicitement **périmé**,
  puis « statut inconnu » si aucun état n’existe ; ne jamais conserver indéfiniment un « Runtime prêt » stale ;
- pas de token, credential ou configuration sensible dans ce store ; erreurs mappées sans throw non contrôlé.

Tests avec timers mockés : poll, focus, unmount, réponses hors ordre, 401, backend down, guest, statut périmé et retour
backend. Vérifier qu’aucune requête part dans les états interdits.

## 4. UI : trois états et préparation sans ambiguïté

- Bandeau global accessible `aria-live` avec **Simulation** (gris/ambre), **Runtime prêt** (vert) et
  **Runtime bloqué** (rouge + cause courte allowlistée). Testid `j10-runtime-status-badge`.
- Texte Simulation explicite : ce processus exécute des handlers stub et aucune automatisation réelle. Ne jamais présenter
  un run simulé comme réel ; conserver le fail-closed serveur 422 `RUNTIME_NOT_WIRED` et le backstop des runs `failed`/`security`.
- Panneau « Préparer le runtime » : testid `j10-runtime-prepare-panel`, lien vers les trois modes, commandes
  `runtime:check`, prérequis storage/Mongo/worker et runbooks. Aucun champ de saisie de secret dans l’UI.
- Réconcilier `WorkflowAutomationBadge`/`automation-badge-not-wired` avec le nouveau statut : un seul vocabulaire, aucune
  contradiction entre badge de workflow et bandeau global, et conservation des états active/kill-switch/paused_error.
- Backend down/session expirée : statut inconnu/périmé et action recharger/reconnexion, jamais un badge vert résiduel.
- Mettre à jour les **six locales existantes** (`i18n/fr.ts`, `en.ts`, `de.ts`, `es.ts`, `pt.ts`, `ua.ts`) et documenter
  l’écart avec les « 8 locales » de la spec. N’inventer aucune locale.

## 5. Tests obligatoires

- Endpoint : stub → Simulation ; wired + sondes OK → Runtime prêt ; wired + storage KO, Mongo KO, version non prise en charge et
  worker KO/inconnu → Runtime bloqué + cause exacte ; 401 et 429 ; timeout borné ; nettoyage du fichier temporaire après
  succès et après échec.
- Sécurité : assert récursif sur toutes les réponses et logs de test — aucun chemin absolu, URI Mongo, nom/valeur de
  secret, stack ou message brut ; relecture adverse `@10`.
- Contrat : parsing des trois labels, causes inconnues refusées, `runtimeReady` incohérent avec le label refusé.
- Store/composant : trois états, aria-live, testids, poll 30 s/focus, cleanup, statut périmé, guest/backend-down sans
  requête, zéro erreur console et réconciliation avec l’ancien badge.
- Script CI : self-tests stub/bloqué/malformé refusés et wired prêt accepté ; code de sortie non nul et message utile en
  échec ; aucun token affiché. Job `j10-gate1-runtime-preflight` vert au head avec les preuves prévues par l’ADR.
- Non-régression : `runtimeWired` de `GET .../deployments` (US-J10-21) inchangé, activation stub toujours 422, suites
  runtime/worker/admin, E2E stub existants, builds, guards, hygiene et audits. Ne pas modifier le pin Node 24.22.1.

## 6. Documents et livraison

- ADR obligatoire : contrat de statut, significations des sondes, politique worker dédié inconnu, sécurité et surtout
  arbitrage du préflight CI versus `j10-e2e-gate1-parcours`/G1-05.
- Mettre à jour le runbook d’installation des trois modes pour qu’une installation documentée permette d’atteindre le
  statut « Runtime prêt » sans lire le code, sans secret dans l’UI et sans prétendre couvrir staging/egress (Gate 3).
- Ajouter l’insight au prochain numéro disponible au moment du commit (coordonner avec G1-02), le statut US-AGENTS et les
  preuves §11/§12. Ne pas marquer le Gate 1 validé et ne pas déclarer le parcours E2E Gate 1 réalisé.
- Ouvrir une PR **draft dès le premier push** sur `vibe/ezim-g1-04-<suffix>`, titre/corps via fichiers et template du dépôt
  s’il existe. Ne pas passer ready ni merger sans demande explicite.
- Avant « livré » : tests, self-tests CI, Prettier/ESLint/tsc/builds/guards/audits verts ; `gh pr checks <N>` au head final
  tous pass sauf skip nightly justifié. Consigner head SHA, runs, commandes, trois réponses de statut nettoyées et limites.
- Risques surveillés : stub présenté comme réel → flag au boot + trois états + fail-closed et préflight ; fuite de
  chemin/secret → contrat allowlisté, tests récursifs et revue `@10` ; sondes qui pendent ou laissent des fichiers →
  timeouts et cleanup testés ; faux sentiment de validation Gate 1 → ADR et rapport limités au préflight.
- Rollback : endpoint read-only, store et bandeau additifs ; retrait de l’UI/du job nouveau et revert sans migration ni
  changement de données. Conserver le fail-closed serveur existant dans tous les cas.

## 7. Hors scope

Pas de changement des defaults (stub reste le défaut sûr hors prod), pas de suppression du mode démo, pas de vrai provider
ou staging vendu comme acquis, pas de parcours UI Gate 1 complet (G1-05), pas de triggers (G1-03), pas de cycle de
release (G1-02), pas de média et aucune exposition de secret ou de chemin absolu.
