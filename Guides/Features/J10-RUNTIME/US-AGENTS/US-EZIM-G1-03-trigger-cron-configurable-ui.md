# US-EZIM-G1-03 — Rendre le trigger CRON configurable par l'utilisateur (+ webhook, armed, URL de test) (Gate 1)

**Référence décision :** `../backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-03, owner 17, P0 bloquante).
Base code vérifiée : main `4e351e7`.

## 1. Décision et objectif

- **Problème réel prouvé** (backlog EZIM + AUDIT-E §5.4/§4.7 ; vérifié au head) : le scheduler CRON est implémenté
  (`backend/src/services/j10/triggerScheduler.service.ts`, claim atomique `(scheduleId, fireTime)`, `missedRuns`) et le
  récepteur webhook existe (`POST /api/j10/webhooks/:triggerKey`, `j10Webhooks.routes.ts:55`, HMAC + idempotence de livraison,
  `WorkflowTrigger` unique `(workflowId, triggerKey)`, `webhookSecretRef` en `vault://` uniquement) — mais **aucune route de
  liste/armement** (grep routes vide) et **aucune UI Tim J10** (`components/TimSubMenu.tsx`, `TimEventsPage.tsx` = V1).
  `armed` n'existe pas encore dans le contrat (`workflowRelease.contract.ts:167-172` : `enabled` ≠ `armed`).
- **Objectif mesurable** : depuis l'UI (palette + graphe V2 nœud `kind:'trigger'` + page Tim), créer/configurer un **CRON minimal**
  (expression, timezone, `missedRuns`, nom), persister, voir son statut (**configuré / armé / désarmé / bloqué**) et le
  **prochain lancement**, lancer une **action de test explicite**, exposer l'**URL de test webhook** ; un trigger **désarmé ne
  crée aucun run** ; doublons `(scheduleId, fireTime)` impossibles ; état visible en Atelier et page Gestion.
- **Ce que l'US ne fait pas** : pinned/injected/breakpoint restent **hors Gate 1** ; pas de MCP/Nango ; le run autonome exécute
  toujours la release figée.

## 2. Agent responsable

- **Owner principal** : `@17-tim-triggers-specialist`.
- **Contributeurs** : `@18-canvas-supervision-ui` + `@07-designer-ux` (UI palette/Tim), `@15-architecte-bdd-j10` (contrat + `armed?`),
  `@03-backend` + `@06-frontend` (routes + client), `@02-securite` (HMAC, secret jamais exposé), `@08`, `@05`.
- **Fichiers sous responsabilité** : `backend/src/domain/workflow/workflowTrigger.contract.ts`, `backend/src/models/WorkflowTrigger.model.ts`,
  `backend/src/services/j10/triggerScheduler.service.ts`, `backend/src/services/j10/webhookReceiver.service.ts`,
  **nouveau** `backend/src/routes/j10WorkflowTriggers.routes.ts` (+ mount `routes/index.ts`), `services/j10RuntimeService.ts`,
  `components/Tim*` (+ nouveau `J10TriggersPanel.tsx`), palette nœuds, i18n, tests, E2E.

## 3. Analyse d'impact

- **Domaine** : contrat trigger — `armed?: boolean` **additif optionnel sans défaut** (défaut effectif `true` à la lecture ;
  `armed` **exclu du `contentHash`** de la release, comme `breakpoint`) ; distinction documentée `enabled` (nœud, exécution)
  × `armed` (runtime, déclenchement) × `deployed` (déploiement actif) × `breakpoint` (arrêt, Gate 2).
- **Persistance** : champ `armed` sur `WorkflowTrigger` (optionnel, pas de migration lourde) ; audit arm/disarm/test.
  Les index du vault webhook sont créés par la migration idempotente `014_j10_webhook_secrets.ts`
  (`npm --prefix backend run migrate:j10-webhook-secrets`), sans modifier de données existantes.
- **API** (nouvelles routes, `requireAuth` + ownership + rate limit) :
  - `GET /api/j10/workflows/:workflowId/triggers` → 200 liste **sans secret** (`webhookSecretRef` jamais servi ; `webhookUrl` publique dérivée) ;
  - `POST /api/j10/workflows/:workflowId/triggers` (création `{ kind:'cron', cronExpression, timezone, missedRuns, name? }` | `{ kind:'webhook' }`,
    secret créé auto dans le vault → `webhookSecretRef`) ;
  - `POST .../triggers/:triggerKey/arm` et `/disarm` → 200 + audit ; 409 `TRIGGER_ALREADY_ARMED`/`TRIGGER_ALREADY_DISARMED` ; 404 `TRIGGER_NOT_FOUND` ;
  - `POST .../triggers/:triggerKey/test` → webhook : 202 `{ testDeliveryId }` (livraison HMAC signée, clé `test:<uuid>`, payload factice **jamais persisté**) ;
    cron : run de test `origin:'manual_test'` sur la release active → 201 `{ runId }` ; 422 `DEPLOYMENT_NOT_ACTIVE` si pas déployé.
- **Stores/UI** : panneau Tim J10 + entrée palette « Trigger » ; testids `j10-trigger-item-<key>`, `j10-trigger-arm-toggle-<key>`,
  `j10-trigger-test-<key>`, `j10-webhook-url`, `j10-trigger-next-run`.
- **Sécurité** : HMAC existant ; rate limit renforcé sur `/test` ; secret vault:// uniquement ; jamais de payload webhook persisté ni logué.
- **Compatibilité** : triggers existants sans `armed` → `armed` effectif `true` ; hash releases inchangé.
- **Tests** : contrat, routes négatifs, scheduler (désarmé → 0 run), webhook (double livraison → 1 run), composant, E2E.

## 4. Dépendances

- US prérequises : **US-EZIM-G1-02** (un trigger s'arme sur un déploiement ; activation/désactivation UI requises).
- Composants réutilisés : `WorkflowTrigger` model, scheduler, webhook receiver (US-J10-08), nœuds `kind:'trigger'`, vault, audit, `workflowIdGate`.
- Dépendances externes : aucune.

## 5. Contrats et spécification fonctionnelle

- **Entrées** : création CRON `{ cronExpression, timezone, missedRuns:'skip'|'runOnce', name? }` / webhook `{ }` ; arm/disarm sans body ; test sans body.
- **Sorties** : trigger sérialisé sans secret + `webhookUrl` + `nextRunAt` recalculé ; test → 202/201 + id.
- **États** : par trigger — `enabled` (graphe) × `armed` (runtime) × déploiement ; statuts UI `configuré | armé | désarmé | bloqué`.
- **Transitions** : arm `false→true` (409 si déjà) ; disarm inverse ; scheduler : `armed===false` → skip + audit `trigger_skipped_disarmed`, **0 run**.
- **Invariants** : (1) `triggerKey` unique/workflow ; (2) claim `(scheduleId, fireTime)` = 1 run/fireTime même multi-workers ;
  (3) webhook : 202 rapide + idempotence de livraison ; (4) secret = `vault://…` uniquement ; (5) `armed` hors hash release.
- **Ownership** : 403. **Idempotence** : double livraison webhook → 1 run ; double arm → 409.
- **Concurrence** : arm/disarm atomiques conditionnels ; 2 onglets → un gagne, 409 pour l'autre.
- **Rétention** : payloads webhook jamais stockés ; events TTL 30 j ; audit arm/disarm conservé.

## 6. Erreurs et politique de dégradation

| Cas | Détection | Code HTTP métier | État persistant | Action UI | Retryable | Journalisation |
|---|---|---|---|---|---|---|
| Cron invalide / timezone inconnue | zod + parser | 422 `INVALID_CRON_EXPRESSION` / `INVALID_TIMEZONE` | aucun | message champ | non | — |
| Ownership refusée | middleware | 403 | inchangé | message | non | audit 403 |
| Trigger absent | lookup | 404 `TRIGGER_NOT_FOUND` | inchangé | message | non | — |
| Déjà armé/désarmé | findOneAndUpdate conditionnel | 409 `TRIGGER_ALREADY_ARMED` / `TRIGGER_ALREADY_DISARMED` | inchangé | toast | non | audit |
| Trigger désarmé au fire | check `armed` scheduler | — (skip) | `lastRunAt` non MAJ | badge « désarmé » | oui (arm) | audit skip |
| Armer sur déploiement inactif | check deployment | 422 `DEPLOYMENT_NOT_ACTIVE` | inchangé | message « activer d'abord » | oui | — |
| Double livraison webhook | clé idempotence | 202 | **1 seul run** | — | non | event duplicate |
| Run concurrent interdit | enveloppe atomique | — | run existant | « run déjà en cours » | oui | audit |
| Secret non vault:// | validation | 422 `WEBHOOK_SECRET_NOT_VAULT` | aucun | message | non | log sans valeur |
| Vault indisponible (création webhook) | résolution vault KO | 503 `VAULT_UNAVAILABLE` | aucun | panneau + retry | oui | log (ref seule) |
| Test rate-limité | rate limiter | 429 + `Retry-After` | aucun | toast | oui | — |
| Backend down / session expirée | fetch/401 | — / 401 | inchangé | panneau + reconnexion | oui | log front |

Fail-closed : aucun run créé si une précondition échoue ; aucun broad catch.

## 7. UX et texte utilisateur

- Parcours débutant : palette « Trigger » → CRON « toutes les minutes » → armé par défaut → « prochaine exécution » affichée → bouton **Tester**.
- Page Tim du workflow : liste des triggers (kind, triggerKey, état armé/désarmé/bloqué, prochain lancement, dernier run),
  toggle Armé/Désarmé, **Copier l'URL webhook** + **Envoyer un test** (202).
- Distinctions visibles : `enabled` (nœud actif) vs `armed` (déclenchement) vs déployé vs breakpoint (Gate 2, masqué ici).
- Messages : « Trigger désarmé — aucun run ne sera créé » ; « Test envoyé (202) » ; cron invalide → message sur le champ.
- Interdit : voir/copier le secret webhook (jamais servi) ; armer si déploiement inactif (422).
- Accessibilité : toggle = bouton aria-pressed ; testids stables. i18n : 6 locales présentes (`fr/en/de/es/pt/ua`).
- Backend down/session expirée : liste en cache local « périmé » + reconnexion.

## 8. Plan d'implémentation

1. **Contrat** (`@15`+`@17`) : `armed?: boolean` additif (hors hash) + doc enabled/armed/deployed/breakpoint + tests hash stable.
2. **Persistance** (`@15`) : champ `armed` optionnel + audit ; validate-first si index ajouté.
3. **Routes** (`@03`+`@17`) : `j10WorkflowTriggers.routes.ts` (GET/POST/arm/disarm/test) + mount ; scheduler check `armed`.
4. **Client** (`@06`) : méthodes triggers (+ `workflowIdGate`).
5. **UI** (`@07`/`@18`) : `J10TriggersPanel` (Tim) + entrée palette + nœud trigger dans le graphe V2.
6. **Instrumentation** : audit arm/disarm/test (sans payload) ; métrique runs/trigger.
7. **Tests** (`@05`/`@08`) : §9.

## 9. Tests obligatoires

- Contrat : `armed` optionnel → hash inchangé ; matrice enabled×armed testée.
- Routes (mongo mémoire) : liste **sans secret** (assert) ; cron invalide → 422 ; arm → 200 + audit ; double arm → 409 ; disarm + fire CRON → **0 run** + audit skip ;
  test webhook → 202 + 1 run (double POST même clé → 1 run) ; test cron → 201 run `manual_test` ; arm sans déploiement actif → 422 ; 403/404.
- Scheduler : trigger désarmé jamais de run ; `(scheduleId, fireTime)` = 1 run (2 workers simulés).
- Composant : panneau, toggle, test, copie URL. E2E (`EZIM.G1.triggers.e2e.spec.ts`) : créer CRON 1 min via UI → armé → activer → run créé au fireTime →
  désarmer le trigger → 2 min → **0 nouveau run** ; webhook : copier URL → POST signé → 202 + run.
- Non-régression : `j10Webhooks.routes.test.ts`, scheduler, J10-19 E2E, hygiene.

## 10. Livrables attendus

- Contrat + model + route triggers + mount, migration 014 du vault, scheduler check armed, client, panel UI + palette, i18n,
  tests (contrat/routes/migration/composant/E2E), README US-AGENTS, `GATE-1-PARCOURS-E2E.md` (étape trigger),
  insight §10 (réalise insight-vibe-01 : armed + URL test webhook).

## 11. Définition de fini

- [x] Trigger CRON créé depuis l'UI (palette/graphe/persisté), statut + prochain lancement visibles en Atelier et page Gestion.
- [x] Désarmé → 0 run (test + E2E) ; armé + déploiement actif → run idempotent ; doublons `(scheduleId, fireTime)` impossibles.
- [x] URL webhook copiable + test signé 202 ; double livraison → 1 run ; secret jamais exposé (test réponse).
- [x] `armed` additif, hors hash (test) ; `enabled`/`armed`/`deployed`/`breakpoint` distincts (doc + UI).
- [ ] Erreurs §6 testées ; CI verte au head PR ; DoD §8.

## 12. Preuve de livraison

- `npx playwright test -c playwright.j10e2e.config.ts` sous Node `24.22.1` → **9/9** (2 G1-03 + 7 non-régressions).
- Batch backend ciblé → **10 suites, 129/129** (migration 014 incluse) ; batch frontend ciblé → **8 suites, 57/57**.
- Node `24.22.1` → **20/20** ; lint, hygiene, contrats, architecture strict, audits, builds, Prettier et **8/8 guards** OK.
- Logs et captures : [`../preuves/EZIM-G1-03/README.md`](../preuves/EZIM-G1-03/README.md) — panneau Tim armé avec
  `nextRunAt`, test webhook 202, dernier run avant/après désarmement.
- Passage US suivante : G1-03 merge → **G1-05** (parcours E2E complet) ; G1-04 est déjà livrée (#144).

## 13. Risques et rollback

- **Risque sécurité** : fuite du secret webhook → vault:// uniquement, jamais servi/logué, test réponse + relecture `@02`.
- **Risque** : trigger désarmé qui tire → check `armed` scheduler + test + audit skip.
- **Risque** : double run webhook → idempotence de livraison testée.
- **Rollback** : routes additives + champ optionnel → retirer le panneau UI suffit ; `armed` défaut true = rétrocompatible.
- **Détection** : audit + métrique runs/trigger + E2E.
