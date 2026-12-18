# Prompt Vibe — US-EZIM-G1-03 : trigger CRON configurable (+ webhook, armed, URL de test) (Gate 1)

> **PRÊT MAIS LANCEMENT INTERDIT AVANT LE MERGE DE #140 (G1-02).**
> Lancer seulement après le merge de **#140 (US-EZIM-G1-02)**, puis création/rebase de branche depuis le
> dernier `origin/main`. Vérifier les `mergedAt` réels, pas seulement les titres ou les branches.
> G1-01 (#136), G1-06 (#137) et G1-04 (#144) sont déjà mergés sur main — ne pas les rouvrir.
> Agents : **`@17-tim-triggers-specialist`** (lead) + **`@15-architecte-bdd-j10`** (contrat `armed?`) +
> **`@03-backend`** + **`@06-frontend`** + **`@18-canvas-supervision-ui`** + **`@07-designer-ux`** +
> **`@02-securite`** (HMAC, secret jamais exposé) + **`@08-testeur-e2e`** + **`@05-testeur-domaine`**.
> Arbitrage : `@09` ; revue sécurité : `@10` avant merge des routes triggers.
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-03-trigger-cron-configurable-ui.md`
> (13 sections). Décision : `backlog/j10-backlog-consolidation.md` §EZIM-G1-03. Cette US réalise
> `insight-vibe-01` (armed par trigger + URL de test webhook).

## 0. Conditions de départ et analyse préalable

1. Confirmer que #140 est mergée (`gh pr view 140 --json state`), puis :
   ```bash
   git fetch origin main
   git checkout -b vibe/ezim-g1-03-<suffix> origin/main
   ```
   Remplacer `<suffix>` par `git config --global vibe.branch-suffix`. Ne jamais empiler cette US sur une
   autre branche `vibe/`.
2. Lire la spec, le backlog consolidation, `US-AGENTS/README.md`, `ADR-001`, `insight-20/21/22` mergés,
   et re-vérifier le head réel : les numéros de lignes de la spec (`j10Webhooks.routes.ts:55`,
   `workflowRelease.contract.ts:167-172`) sont historiques.
3. Constats au code de préparation, à re-vérifier :
   - scheduler CRON déjà implémenté : `backend/src/services/j10/triggerScheduler.service.ts` (claim atomique
     `(scheduleId, fireTime)`, `missedRuns`) ;
   - récepteur webhook existant : `POST /api/j10/webhooks/:triggerKey` (`j10Webhooks.routes.ts`), HMAC +
     idempotence de livraison, `WorkflowTrigger` unique `(workflowId, triggerKey)`, `webhookSecretRef` en
     `vault://` uniquement ;
   - **aucune route de liste/armement** et **aucune UI Tim J10** (`components/TimSubMenu.tsx`,
     `TimEventsPage.tsx` = V1) ;
   - `armed` n'existe pas encore dans le contrat `workflowTrigger.contract.ts` (`enabled` ≠ `armed`).

## 1. Contrat : `armed?` additif, hors hash

1. Ajouter `armed?: boolean` **optionnel, sans défaut zod** sur le contrat trigger
   (`workflowTrigger.contract.ts` + miroir front si existant) : `armed` est **exclu du `contentHash`** de la
   release (comme `breakpoint`) — test de stabilité de hash obligatoire (champ absent = hash inchangé).
2. Documenter la distinction 4 notions : `enabled` (nœud, exécution) × `armed` (runtime, déclenchement) ×
   déployé (déploiement actif, G1-02) × `breakpoint` (arrêt, **Gate 2 — masqué ici**).
3. Défaut effectif à la lecture : trigger existant sans `armed` = `armed` effectif `true` (rétrocompatible).
4. Matrice `enabled` × `armed` testée au niveau contrat/orchestrateur.

## 2. Persistance et scheduler

1. Champ `armed` optionnel sur `WorkflowTrigger` (pas de migration lourde ; validate-first si index ajouté).
2. Scheduler : au fire, si `armed === false` → **skip + audit `trigger_skipped_disarmed`, 0 run créé**,
   `lastRunAt` non mise à jour. Le claim `(scheduleId, fireTime)` reste : 1 run/fireTime même multi-workers.
3. Audit arm/disarm/test (acteur, triggerKey, ancien/nouveau, date) — **jamais de payload webhook**.

## 3. Routes (nouvelles, `requireAuth` + ownership + rate limit)

Nouveau `backend/src/routes/j10WorkflowTriggers.routes.ts` (+ mount dans `routes/index.ts` ou `server.ts`
selon le pattern J10) :

- `GET /api/j10/workflows/:workflowId/triggers` → 200 liste **sans secret** (`webhookSecretRef` jamais servie ;
  `webhookUrl` publique dérivée exposée) + `nextRunAt` recalculé ;
- `POST .../triggers` — création `{ kind:'cron', cronExpression, timezone, missedRuns, name? }` |
  `{ kind:'webhook' }` ; webhook : secret créé auto dans le vault → `webhookSecretRef` `vault://…` ;
  422 `INVALID_CRON_EXPRESSION` / `INVALID_TIMEZONE` ; 503 `VAULT_UNAVAILABLE` si le vault est KO à la création ;
- `POST .../triggers/:triggerKey/arm` et `/disarm` → 200 + audit ; 409 `TRIGGER_ALREADY_ARMED` /
  `TRIGGER_ALREADY_DISARMED` (update conditionnel atomique, un gagnant) ; 404 `TRIGGER_NOT_FOUND` ;
  armer sur déploiement inactif → 422 `DEPLOYMENT_NOT_ACTIVE` ;
- `POST .../triggers/:triggerKey/test` (rate limit renforcé, 429 + `Retry-After`) :
  webhook → 202 `{ testDeliveryId }` (livraison HMAC signée, clé `test:<uuid>`, payload factice **jamais
  persisté ni logué**) ; cron → run de test `origin:'manual_test'` sur la release active → 201 `{ runId }`,
  422 `DEPLOYMENT_NOT_ACTIVE` si pas déployé.

Erreurs : 403 ownership, 404, 409, 422 ci-dessus ; aucun broad catch en 500 ; aucun secret dans logs/réponses.

## 4. Client frontend

Compléter `services/j10RuntimeService.ts` : `listTriggers`, `createTrigger`, `armTrigger`, `disarmTrigger`,
`testTrigger` — avec `apiClient`, `J10Result`, `gate()` et `workflowIdGate` (guest / backend down / ObjectId
sentinelle → aucune requête, aucune erreur console). Mapper les codes métier en messages lisibles ; jamais de
secret/token dans le store.

## 5. UI et accessibilité

- Panneau Tim J10 (`J10TriggersPanel.tsx`) + entrée palette « Trigger » + nœud `kind:'trigger'` dans le graphe V2 :
  liste (kind, triggerKey, état armé/désarmé/bloqué, prochain lancement, dernier run), toggle Armé/Désarmé,
  « Copier l'URL webhook », « Envoyer un test ».
- Parcours débutant : palette « Trigger » → CRON « toutes les minutes » → armé par défaut → « prochaine
  exécution » affichée → bouton **Tester**.
- Messages : « Trigger désarmé — aucun run ne sera créé », « Test envoyé (202) », cron invalide → message champ.
- Interdit : voir/copier le secret webhook (jamais servi — test de réponse) ; armer si déploiement inactif.
- Backend down/session expirée : liste en cache « périmée » + reconnexion. Toggle = bouton `aria-pressed` ;
  testids stables : `j10-trigger-item-<key>`, `j10-trigger-arm-toggle-<key>`, `j10-trigger-test-<key>`,
  `j10-webhook-url`, `j10-trigger-next-run`.
- i18n : les **six locales existantes** (`fr/en/de/es/pt/ua`) — ne pas en inventer.

## 6. Tests obligatoires

- Contrat : `armed` optionnel → hash inchangé ; matrice `enabled` × `armed`.
- Routes (Mongo mémoire) : liste sans secret (assert sur le corps sérialisé) ; cron invalide → 422 ; arm → 200 +
  audit ; double arm → 409 ; disarm + fire CRON → **0 run** + audit skip ; test webhook → 202 + 1 run (double POST
  même clé → 1 run) ; test cron → 201 run `manual_test` ; arm sans déploiement actif → 422 ; 403/404.
- Scheduler : trigger désarmé jamais de run ; `(scheduleId, fireTime)` = 1 run (2 workers simulés).
- Composant : panneau, toggle, test, copie URL.
- E2E `tests/fonctionnels/EZIM.G1.triggers.e2e.spec.ts` : créer CRON 1 min via UI → armé → activer (UI G1-02) →
  run créé au fireTime → désactiver → 2 min → **0 nouveau run** ; webhook : copier URL → POST signé → 202 + run.
- Non-régression : `j10Webhooks.routes.test.ts`, scheduler, E2E J10-19, hygiene, guards, audits.
- Handlers **wired** + credential Vault réellement résolue dans le harnais E2E (faux provider HTTP réservé aux
  suites de protocole, étiqueté comme tel).

## 7. Documents et livraison

- Insight au prochain numéro disponible au moment du commit (coordonner avec les PR parallèles — `insight-22`
  est pris par G1-04) ; statut `US-AGENTS/README.md` ; §11/§12 de l'US ; étape « trigger » de
  `GATE-1-PARCOURS-E2E.md` **uniquement si réellement prouvée**. Ne pas marquer le Gate 1 validé (G1-05 +
  validation `@09` restent nécessaires).
- PR **ready-for-review dès le premier push** sur `vibe/ezim-g1-03-<suffix>` (les drafts ne déclenchent aucun
  run `pull_request`) ; titre/corps via fichiers /tmp + heredoc quoté + template du dépôt s'il existe.
- Avant « livré » : tests + E2E exécutés, Prettier/ESLint/tsc/builds/guards/audits verts, `gh pr checks <N>` au
  head final tous pass/skipping (skip = nightly uniquement). Consigner head SHA, runs, commandes, captures
  nettoyées, limites.
- Rollback : routes additives + champ optionnel → retirer le panneau UI suffit ; `armed` défaut true =
  rétrocompatible. Ne jamais supprimer silencieusement l'historique d'audit.

## 8. Hors scope

Pas de pinned/injected/breakpoint (Gate 2), pas de MCP/Nango, pas de changement du moteur de run, pas de
nouvelle route de déploiement (G1-02), pas de preuve Gate 1 complète (G1-05), pas de média (Gate 5), pas de
secret navigateur, pas de log de payload webhook.
