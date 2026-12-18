# Insight-24 — Triggers CRON/webhook configurables et `armed` par trigger (US-EZIM-G1-03)

**Date :** 2026-12-18 · **Owner :** @17-tim-triggers-specialist · **Gate :** 1 · **Réalise :** `insight-vibe-01`.

## Décisions livrées

1. **`armed` vit sur `WorkflowTrigger`, pas dans une map du déploiement.** La proposition initiale envisageait
   `WorkflowDeployment.triggers[triggerKey].armed`. L'état de planification, le circuit breaker et `lastRunAt` sont
   déjà persistés sur `WorkflowTrigger` : y ajouter `armed?: boolean` évite une seconde source de vérité et permet des
   transitions conditionnelles atomiques sur le même document. La lecture utilise `armed !== false` : les documents
   existants restent donc armés par défaut. Le champ est optionnel sans défaut Zod et n'entre pas dans le snapshot ni
   dans le `contentHash` de release.
2. **Quatre états ne sont pas interchangeables** : `enabled` appartient au nœud et à la release, `armed` au déclenchement
   runtime, `deployed` à la release active, `breakpoint` à l'arrêt Atelier de Gate 2. Le panneau rend ces distinctions
   visibles sans introduire de contrôle breakpoint dans G1-03.
3. **Arm/disarm est atomique et audité.** Les filtres conditionnels font gagner un seul writer ; le second reçoit
   `409 TRIGGER_ALREADY_ARMED` ou `TRIGGER_ALREADY_DISARMED`. Armer exige un déploiement actif dont la release contient
   le trigger. Au fire, `armed === false` avance le CRON sans toucher `lastRunAt`, audite `trigger_skipped_disarmed` et
   ne crée aucun run et l'API/UI masque son prochain lancement. Le webhook public répond `409 TRIGGER_DISARMED`
   après vérification HMAC.
4. **Le test explicite n'est pas un dry-run.** Webhook : livraison factice signée avec le secret vault existant, clé
   `test:<uuid>`, réponse 202 et idempotence de livraison ; le payload brut n'est ni persisté ni logué. CRON : run
   `origin: 'manual_test'` sur la release active, réponse 201. Un vrai mode dry-run sans effet de bord reste une
   évolution séparée, comme le proposait `insight-vibe-01`.
5. **Le secret ne franchise aucune API de lecture.** Sa valeur est chiffrée dans `webhook_secrets` et résolue uniquement
   côté serveur. Les réponses de triggers sont whitelistées ; `webhookSecretRef` est aussi retiré du `nodeData` exposé
   par le graphe V2 et des snapshots de release servis par l'API, tout en restant disponible au builder et à
   l'exécution côté serveur. Un PUT du graphe conserve la référence existante côté serveur sans la renvoyer.
   L'URL dérivée ne contient que le `triggerKey`.

## Règles notées

- **Ne pas « simplifier » le claim CRON.** L'unicité `(workflowId, idempotencyKey)` et l'avance conditionnée à
  `nextRunAt === fireTime` restent nécessaires. En concurrence, une erreur Mongo `11000` sur la création du run est
  relue pour retourner le run gagnant en replay, jamais transformée en 500 ni en second run.
- **Le graphe V2 doit préserver le `nodeData` des triggers sans exposer les références sensibles.** `GET /v2/graph`
  utilisait un second sérialiseur qui perdait `triggerKey` ; la création UI persistait donc un nœud dont la clé était
  invisible au rechargement. Le sérialiseur canonique est maintenant partagé pour les triggers et filtre
  `webhookSecretRef` ; les autres types de nœuds conservent la réponse allégée précédente. Les tests couvrent le
  round-trip GET → PUT → PATCH, la non-exposition et la conservation serveur de la référence.
- **Un test webhook est scopé par workflow.** La résolution par `triggerKey` seule est ambiguë puisque l'unicité est
  `(workflowId, triggerKey)` : le test explicite filtre les deux lectures par `workflowId`, avec une preuve à clé
  dupliquée chez deux owners. Les index du vault sont ajoutés par la migration idempotente 014, sans réécrire 012.
- **Une barre d'outils dense doit wrap, pas chevaucher.** Le bouton Triggers a révélé un recouvrement du bouton
  Historique par le badge runtime en 1280 px. La barre utilise `flex-wrap`/`min-h-12` et le panneau se positionne en
  `top-full` ; la non-régression J10-19 qui échouait avant correction passe ensuite.
- **Les effets de chargement ne doivent pas dépendre de la longueur de la liste.** Le refresh du panneau utilise un
  callback stable par workflow ; le cache périmé est affiché seulement s'il contient des triggers. Sinon, chaque
  réponse modifiait l'identité du callback et relançait l'effet.
- **Preuve webhook sans fuite.** L'E2E déchiffre le secret uniquement dans le processus de test, depuis la base Mongo
  jetable, pour produire une signature HMAC. Il ne l'envoie à aucune route de lecture et ne l'écrit dans aucun log ou
  capture.

## Preuve au 2026-12-18 — Node `24.22.1`

- Backend ciblé : **10 suites, 129/129** (contrats, hash, routes négatives, arm/disarm, scheduler, webhooks, graphe V2,
  déploiements et migration 014).
- Frontend ciblé : **8 suites, 57/57** (panneau, palette, toolbar, client, adapter, déploiements).
- Commande Playwright de la CI : **9/9** — création CRON via UI, fire puis zéro nouveau run pendant deux minutes après
  désarmement ; URL webhook copiée, double POST signé → un run, test 202 ; 7 non-régressions J10.
- `ci:node25:runtime` **20/20**, lint **0/0**, hygiene stable, typechecks et builds OK, architecture strict OK,
  `audit:all` PASS, contrat runtime et son self-test, Prettier et 8 guards de sécurité PASS.
- Logs et cinq captures : `../preuves/EZIM-G1-03/README.md`.

## Correctif CI — run `50284146105`

- **Constat.** Le job `Backend Tests With Mongo` échouait sur `j10-21-runtime-reel.test.ts:166` : la raison retournait
  `trigger_not_in_release` au lieu de `runtime_not_wired`. Les nouvelles gardes de présence dans la release et de
  `enabled` avaient été placées avant les gardes historiques, ce qui changeait la priorité des erreurs et de leur audit.
- **Correction.** `admitTriggerRun` conserve le contrôle `armed`, puis rétablit l'ordre historique `runtime_not_wired` →
  déploiement accepteur → présence dans la release → `enabled`. Aucune garde fail-closed n'est supprimée.
- **Preuve locale après correction.** Le test ciblé passe **10/10**, puis la commande exacte
  `npm --prefix backend test -- --runInBand --forceExit` passe : **214 suites, 1 718 tests réussis, 32 skippés** sur
  1 750 tests, contre un échec unique dans le run CI initial.

### Recommandations

1. **Traiter l'ordre des gardes comme un contrat observable.** Toute nouvelle garde de `admitTriggerRun` doit documenter
   sa priorité et ajouter ou adapter un test qui vérifie à la fois `reason`, l'action d'audit et l'absence de run ; il ne
   faut pas déplacer silencieusement les gardes historiques.
2. **Ne pas valider un scheduler partagé par les seuls batches ciblés.** Les 129 tests G1-03 passaient malgré cette
   régression. Toute modification de `triggerScheduler.service.ts` doit exécuter la suite backend complète avec la
   commande CI avant le push, puis surveiller le run du head de la PR.

## Limites / suites

- Le dépôt contient **6 locales** (`fr/en/de/es/pt/ua`), et non les 8 mentionnées par le cadrage : les clés ont été
  ajoutées dans les 6 locales réelles.
- La preuve utilise des handlers `wired` et un faux provider de protocole en loopback. Elle ne valide ni le parcours
  Supervision complet ni le vrai provider staging : ces critères restent à **G1-05**.
- L'édition d'un CRON après création et un véritable dry-run sans effet de bord peuvent faire l'objet d'une US
  ultérieure ; ils ne sont pas silencieusement inclus dans G1-03.
