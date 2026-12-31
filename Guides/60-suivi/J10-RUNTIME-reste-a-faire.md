# J10-RUNTIME — Synthèse des insights et reste à faire (post #128, main `e5a9e2d`)

Insights J10 récoltés : `insight-00` à `insight-17` + audit externe + triage + correctif 13 — tous
évalués au §10 du backlog. Ce fichier = **ce qui reste à faire**, classé par **complexité /
faisabilité / ordre d'exécution** (demandé par l'opérateur le 2026-12-11 après merge #128).

## ✅ Ordre 1 — TERMINÉ : US-J10-22 livrée #130 (`a40c497`) — J10 clôturé côté code

| Item | Source | Complexité | Faisabilité | Notes |
|---|---|---|---|---|
| US-J10-22 : nettoyage en-tête Atelier/Supervision — retirer commandes V1 (`RunControls`/`Annuler`/`Relancer`/`Reset-relancer` de `WorkflowToolbar.tsx:266-330`), sélecteur de mode visible (Atelier/En direct/Historique) + bandeau, vocabulaire unique « Tester / Reprendre depuis l'échec / Rejouer à l'identique », Supervision = Pause/kill switch/Désactiver seulement | rapport archi/QA §B (B1-B3, vérifié) | moyenne (front + i18n) | haute | prompt `us-j10-22.prompt.md` à rédiger, branche `feat/j10-22`, après #128 |
| US-J10-22 : champs contrat optionnels C1 — `startNodeId`, `inputs: ArtifactRef[]`, `inputSource`, `enabled` (enabled/armed/breakpoint disjoints ; breakpoint exclu release+hash) | rapport §C (C1) | faible (additif, optionnel sans défaut zod — hash stable) | haute | même US |
| Rebrancher le scénario E2E 422 `WEB_FETCH_NOT_ALLOWED` **via HTTP réel** (handlers réels câblés depuis #128 — la note du Handoff US-J10-19 le demandait) | insight-10 (batterie E2E) + #128 | faible | haute | peut entrer dans US-J10-22 ou fix dédié |
| E2E réel web_fetch allowlisté (fetch in-process, IP épinglée) en CI | insight-17 C5 | moyenne (réseau CI) | moyenne | job dédié, domaine de test fixe |

## 🟠 Ordre 2 — Opérations (hors code, sur le poste local / staging)

| Item | Source | Complexité | Ordre |
|---|---|---|---|
| Installer le pare-feu egress sur l'hôte gateway **staging** : `sudo backend/docker/gateway-egress-setup.sh` puis `--check` (deux commandes séparées), restart gateway, rejouer QA L3 runbook §7, puis prod en fenêtre | runbook-j10-12-egress §3/§4/§7 | opérationnelle (root) | **avant tout rollout prod** |
| Onglet Security : dismisser les 3 faux positifs CodeQL (US-J10-04) + alertes Dependabot withdrawn (API 403 pour le token Vibe → action manuelle) | §10/§12 | faible | dès que possible |
| Checklist prod : MongoDB ≥ 7.0 (driver 7.9.1), `J10_WORKER_MODE=dedicated` + process `worker:j10` déployé, healthcheck = fraîcheur snapshot métriques < 15 min | runbook INFRA-MONGOOSE-9 + #125 | opérationnelle | avant rollout prod |

## 🟡 Ordre 3 — J11-MEDIAS (prochain jalon) — **tête de file : `armed` par trigger** (proposition Vibe `insight/insight-vibe-01-proposition-armed-triggers.md` : contrat déploiement + arm/disarm audité + scheduler + toggle Supervision, avec URL de test webhook §C2)

| Item | Source | Complexité | Faisabilité | Ordre |
|---|---|---|---|---|
| UI de nœud : activer/désactiver, épingler (pinned), point d'arrêt (breakpoint), URL de test webhook, choix live/pinned/injected | rapport §C2 → J11 | haute (UX + contrats) | haute (branchements existent : ArtifactRef, blocked/unblock/human-input, sous-graphe 1 nœud = startNodeId, tronquer le plan) | jalon J11, prompts à écrire (backlog j11-backlog.md) |
| J11-MEDIAS complet (médias) | j11-backlog.md | haute | haute | après J10-22 |

## 🟢 Ordre 4 — Durcissements différés (peuvent attendre)

| Item | Source | Complexité | Faisabilité | Ordre |
|---|---|---|---|---|
| Isolation egress **stricte par run** (chaînes iptables par IP source de conteneur au lieu de l'ipset partagé refcounté) — nécessite changement de protocole create/start du gateway | insight-16 (risque résiduel accepté) | moyenne/haute | moyenne (root, protocole) | après install staging stable |
| Majors deps à revue dédiée : **eslint 9→10** (migration config flat), **jsdom 26→27+ / jest 31** (node-domexception/whatwg-encoding dépréciés) | #127 (warnings restants) | moyenne | moyenne (risque régression) | jalon infra dédié, PAS dans J10/J11 |
| US-SEC post-J9 : `POST /api/llm-configs` refuse `apiKey` (chemin canonique credentials), CSP Report-Only → enforce, JWT localStorage → cookie HttpOnly | §12 | moyenne/haute (CSP enforce peut casser) | moyenne | planifié post-J10/J11 |
| Clôture documentaliste J9 | §12 | faible | haute | prompt prêt `cloture-j9-documentaliste.prompt.md` |
| Tri dependabot hebdo (règle : CI verte au head + lock dual-npm + audit 0) | règle §10 | faible | haute | continu |

## 📏 Règles transversales retenues des insights J10 (à propager partout)

Contrat = optionnel sans défaut zod (hash stable) · lease = contrat · standalone ≠ replica set →
validate-first · un résultat par tool call · fail re-dispatchés par le runner · tout `fs.*`
d'artefact via `resolveRunArtifactPath` · `// codeql[...]` ligne au-dessus · PR ready dès le 1er push,
jamais de push direct sur main · tests négatifs + relecture adverse non-auteur sur tout contrat ·
fail-closed en chaîne (allowlist vide → `none`, activation refusée 422) · intent-then-execute
(trace en 2 temps, jamais de fabrication) · snapshot figé à la création du run + révision serveur
(409) · IPs résolues/validées/épinglées (anti-rebinding) · dédup externe `runEffectIdempotencyKey` ·
picomatch/glob/… : audit à 0 via overrides, warnings dépréciés restants = majors documentés ·
pitèges tests (insight-17) : seeds en `beforeEach`, handlers de test doivent `record`,
`toolCallId` humain = ObjectId/UUID, `allowedHosts` propagé au job de reprise, messages d'erreur
concis (scan entropie = faux positifs possibles).

## 📌 Relevé insight-27 (post-G1-05, PR #153 `6b981c2`) — anomalies pour @09, à cadrer dans Gates 2-5 / J11

- **A1 — Trace worker : libellé « stub US-J10-03 » même avec handlers réels câblés** (`GenericWorkflowWorker.ts`, branche `done`). Impact : observabilité trompeuse. Recommandation : message dépendant du bundle (stub vs réel), ou retirer le suffixe ; la preuve Gate 1 filtre sur le marqueur `[j10-stub]` des handlers stub.
- **A2 — RÉSOLU par US-J10-26 (PR #155 `b65d6d7`) : issues de snapshot bloquantes + prototypeId requis. insight-30 A4 — RÉSOLU par US-J10-27 (PR #158) : migration additive « orphaned » des instances legacy sans prototype (migration 015 idempotente `snapshotStatus`, nœud canvas cassé + CTA rattachement, insight-35)** (`releaseSnapshotBuilder.buildAgentNode` exige `prototypeId`/`prototypeVersion`) : run stub peut finir `completed` sans exécuter le nœud ; en `wired` → `RUNTIME_NOT_RESOLVED` + event rejeté. **Faux-succès potentiel = priorité haute.** Recommandation : 422 détaillé à la création du run/release sur issues de snapshot, ou garantir `prototypeId`/`prototypeVersion` sur TOUS les chemins de création d'instance (`/v2/instances` inclus).
- **A3 — Rate limit 60 req/min/user atteint par les polls E2E en CI rapide** (429 sur GET de contrôle). Fait : `J10_RUNS_RATE_LIMIT_PER_MIN=600` dans le job de test uniquement (défaut prod inchangé). À terme : limiteur lecture vs mutation séparé.
- **A4 — `NativePythonProvisioning` en CI : image `airdd2-python-provisioning:3.12-ubuntu-noble` absente** (`startup provisioning failed for web_fetch_py@1`, non bloquant). Recommandation (@04/@16) : builder/pousser l'image pour la CI, ou skip explicite du provisioning Python en environnement de test.
- **A5 — corrigé dans #153** : arête dessinée vers un nœud agent partait en 422 `INVALID_GRAPH_EDGE` (canvas postait l'`instanceId` au lieu de l'id `WorkflowNodeV2`) → `useEdgePersistenceActions` résout `node-<instanceId>` → id V2 via `GET /v2/graph`. Règle retenue : un repli API silencieux dans un spec E2E peut masquer un bug UI réel → les preuves « 100 % UI » doivent aussi asserturer **0 HTTP ≥ 400**.

## 📌 Relevé insight-29 (post-US-J10-25, PR #154 `b909e34`) — pour @09 / ops

- **A3 — CI ops** : job Hygiene Gate resté ~10 min en file derrière les jobs E2E longs, puis run annulé en vol sans exécution des checks. Proposition : Hygiene Gate en prérequis (`needs`) des jobs E2E, ou timeout de file — éviter les annulations en vol qui bloquent une PR sans preuve.
- **A5 — dette d'API** : `GET /deployments` expose le journal d'audit NON borné tandis que `GET /deployments/audit?limit=` est borné. Décision : les deux conservées (compat) ; déprécier l'exposé non borné au profit de la route dédiée = candidat ultérieur (non cassant).
- **Règle entérinée (A2)** : aucun nouvel overlay absolu dans la bande droite de la carte ; panneaux secondaires = sections repliables dans le flux, repliées par défaut (2 interceptions de pointer events confirmées en E2E pendant US-J10-25).
- insight-28 prop. restantes : pagination réelle du journal d'audit (curseur `occurredAt`) ; panneau audit aussi en mode « En direct » — candidats si besoin.

## 📌 Post-G2-01 (PR #156 `0e884b7`) — actions @09 + insight-32

- **GitGuardian (action @09, dashboard)** : incident « Generic High Entropy Secret » — mot de passe E2E local `SecurePassword123!` commité sur main en `d0a17fe`, supprimé au head (`31fb6ce`). À marquer résolu/révoqué dans le dashboard GitGuardian (secret jetable local, plus présent au head ; pas de réécriture d'historique). Tant que non résolu, le check GitGuardian reste rouge sur les PR/main.
- **insight-32 recommandations** : (1) image Docker `airdd2-python-provisioning` à builder/pousser pour la CI ou mocker le provisioning Python en Phase 3 (= insight-27 A4) ; (2) split specs stub/wired (les attentes `RUNTIME_NOT_WIRED` supposent un env stub) ; (3) revue des autres configs Playwright (`playwright.config.ts`, `playwright.live.config.ts`) pour le même pattern d'override d'env hardcodé ; (4) scan repo des secrets hardcodés restants (fallbacks JWT/encryption `not-for-production` à documenter).
- **Règle retenue (insight-32)** : dans une config Playwright partagée, JAMAIS d'override hardcodé d'env sensibles (handlers/LLM/Mongo/storage) — pass-through `...process.env`, les jobs CI fournissent leurs valeurs.

## 📌 Recommandations des agents #157/#158 — à solder avant les prochaines US (re-solliciter les mêmes agents si besoin)

- **US « reattach-in-place » LIVRÉE — PR #159 `9d0341b` (US-J10-28)** (insight-34 soldé) : `PUT /api/workflows/:id/v2/instances/:instanceId/prototype` (ownership, `prototypeId` + `prototypeVersion` résolu + `snapshotStatus:'ok'`) répare une instance orpheline SANS supprimer son nœud — débloque le graphe (run/release repasse à 201). 409 `INSTANCE_NOT_ORPHANED` si déjà réparée. Insight-36.
- **Règles infra tests backend** (insight-34) : seed via driver raw ⇒ cleanup `deleteMany({})` explicite en `beforeEach` (le setup global ne voit que les collections enregistrées par Mongoose) ; seeds raw legacy ⇒ `executionId` explicites uniques (index unique sinon E11000) ; pas d'`import()` dynamique sous Jest CJS (imports statiques).
- **Règle G2-02 (insight-33)** : run autonome = replay depuis sa release figée (`releaseId`), 409 `RELEASE_NOT_FOUND` si indisponible, jamais de repli brouillon ; `draftSnapshot` réservé aux runs interactifs.
- **Règle J10-27 (insight-35)** : migration = additive + idempotente + testée standalone, jamais silencieuse ; marquage `snapshotStatus` plutôt que fabrication de `prototypeId`.

## 📌 Post-G2-05 (PR #162 squash `d09b31b`, insight-39) — anomalies vérifiées en revue

- **US-J10-29 RÉSOLUE (PR #163, en revue)** — anomalies insight-39 soldées : mapping unique errorClass enum + sanitizer messages système + garde-fou store (insight-40). Initialement : **US-J10-29 LIVRÉE — PR #163 `78a8241` (anomalies soldées, insight-40)** — était : (`us-j10-29-worker-durcissement-errorclass-sensitive.prompt.md`) : (1) `step:failed` persiste `errorClass` « provider »/« tool » hors enum zod (`GenericWorkflowWorker.ts:638`, cast `as never`) → `Invalid WorkflowRunEvent`, run bloqué au lieu de `failed` — mapper via `JOB_ERROR_CLASS_BY_TURN_ERROR` comme `run:failed` ; (2) scan haute entropie (≥ 32 car, ≥ 4,5 bits/car) rejette les longs messages d'erreur système → chemin runtime tronqué+hashé jamais rejeté, vrais secrets toujours bloqués (ne pas affaiblir le scan globalement).
- **Flaky** : `minimize-restore.semi-e2e.spec.ts:171` — assertion géométrique sur drag React Flow (~10 px, flottants) ; 8/9 runs verts. Piste : `settleBox` plus robuste ou retry du drag. Aucun lien avec G2-05.
- **Règle merge** : branche avec commits de debug revertés dans l'arbre final → merge en **squash** + fermeture manuelle de la PR avec commentaire (fait pour #162).

## 📌 Clôture J10 — conditions et points ouverts (rapport doc PR #175, 2026-12-29)

- **Condition non négociable (§4.3 du rapport)** : aucune US « persistance backend COM » ni MCP tant que les lots sécurité **L1–L4** ne sont pas soldés (@02 owner) : L1 = apiKey `llm-configs` + local-llm/lmstudio `optionalAuth` ; L2 = JWT `localStorage` → cookie HttpOnly ; L3 = CSP bloquante ; L4 = pare-feu egress staging (ops).
- **Fin de chantier point 5 sécurité (2026-12-31)** : tous les lots soldés (L1 #205, H6(a,b) #207, L3 #208, L2 #209, L3b #210, H6(c) #211 ; L4 ops **non soldé** : self-test local OK `732fb8d8`, install + `--check` staging à faire avec @04) — dossier de revue groupée @02/@03/@10 + proposition de verdict de déblocage §4.3 (lever sous 2 gardes : revue groupée + QA staging DoD §8) + cadrage COM/MCP + plan QA staging préparés sur PR `vibe/sec-fin-chantier-synthese` — **arbitrage @09 en attente** ; condition §4.3 à cocher après avis @02/@03/@10 + QA staging. Point 6 use-cases triggers PM/QA reste le seul bloqueur J11-MEDIAS.
- **Lot L1 (chantier point 5)** : ✅ **PR #205 mergée `21b41a8`** (2026-12-31) — 3a refus `apiKey` 422 `API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT` + 3b requireAuth routes local-llm/lmstudio + `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` obligatoire en `dedicated` (fail-closed exit 1) ; fix @09 header Authorization detect-capabilities ; revue @02 VALIDATION #issuecomment-8241935127 + verdict @09 VALIDÉ #issuecomment-8241743174 ; CI head `75eaec9` 37/1/0. **Note ops @02** : positionner `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` en prod avant le prochain redémarrage. Lot suivant : **H6**. Guest 401 proxy local = accepté (fail-closed voulu, US séparée si flux guest identifié).
- **H6 web_fetch** : ◐ **PR #207(a,b) mergée `dd23f4d`** (lot H6(a,b), 2026-12-31) — H6(a) 'Web Fetch Tool' non attribuée par défaut sans `webSearchParams` (fallback prototype + helpers pure validateur) ; H6(b) 422 `WEB_FETCH_GUARDRAILS_MISSING` actionnable UI (issues `instanceName`, forward `j10RuntimeService`, composant `J10WebFetchGuardrailsError` + `WebSearchParamsModal`, wire Publier + activation, i18n fr/en/es/de) ; garde-fou non affaibli. Tests 20/20 backend + 5/5 front, non-régression verte, tsc/eslint/prettier clean. insight-56 §10 + reco + handoff L3. **H6(c) (scoping du garde-fou aux agents utilisant réellement web_fetch) : HORS SCOPE — revue @02-sécurité OBLIGATOIRE avant**, lot dédié (après L3/L2, revue @02 obligatoire).
- **Lot L3 (CSP bloquante prod + Monaco ESM bundlé)** : ✅ **PR #208 mergée `28926d4`** (2026-12-31) — CSP `reportOnly = NODE_ENV !== production`, jamais `unsafe-eval`, Monaco ESM local (plus de CDN jsdelivr, cause racine languages greffés), spec J7 filet 503 zéro-CDN ; revue @02 VALIDATION + verdict @09 VALIDÉ ; CI head `1a7f85a` 37/1/0. **Vigilances non bloquantes tracées (@09 2026-12-31)** : (1) topologie serving `frontend-dist` en prod — QA staging DoD §8 à faire pour que la CSP bloquante s’applique au document servi ; (2) violation CSP eval au startup en dev (Report-Only) — à confirmer en staging. Lot suivant : **L2** (handoff `us-j10-sec-l2-jwt-cookie.prompt.md`), L3b (scoping connect-src) possible en parallèle.
- **Lot L2 (JWT localStorage → cookie HttpOnly)** : ✅ **PR #209 mergée `b009db9`** (2026-12-31) — cookies HttpOnly `access_token`/`refresh_token` + `GET /api/auth/me`, holder mémoire + purge one-shot `auth_data_v1`, locks non touchés, `authReadRateLimiter` /me+/logout ; 6 fix @09 en CI (CORS credentialed semi-E2E, VITE_API_URL same-site, contexte anon boucle 401, intercepteur 401 sur accessToken, CodeQL, prettier) ; CI head `0c72433` 37/1/0 ; verdict @09 VALIDÉ #issuecomment-8257825799 ; insight-58 §10 + règles @09. **Restants : L3b** (amendement @02 endossé), **H6(c)** (revue @02 avant code), **L4** ops staging. Synthèse : `backlog/synthese-chantier-point5-securite-2026-12-31.md`.
- **Lot H6(c) (scoping garde-fou web_fetch au graphe V2 câblé)** : ✅ **PR #211 mergée `ccffe1d`** (2026-12-31, base main `a0e391c9`) — proposition `PROPOSITION-SCOPING-H6C.md` validée @02 avant code (#issuecomment-8260894027) ; critère C1+C2 (nœud agent V2 présent ET câblé par arête V2, legacy exclu) ; paramètre optionnel fail-safe ; **même scope** sur releases/activate et UpdateWorkflowUseCase (test croisé) ; faux positifs orphelin/isolé supprimés ; non-affaiblissement prouvé (422 toujours pour câblé sans garde-fous + runtime US-J10-06 fail-closed). CI head `afd137b` 37/1/0, revue @02 conformité #issuecomment-8261284753, verdict @09 #issuecomment-8261995980. insight-60 §10 + reco. **Restants après H6(c) : L3b (PR #210 en revue), L4** ops staging puis **revue groupée @02/@03/@10 + synthèse** (déblocage COM/MCP §4.3).
- **Lot L3b (scoping CSP connect-src)** : ✅ **PR #210 mergée `0698c2c`** (2026-12-31, rebasé `11cbe99`) — schémas nus `ws:`/`wss:` supprimés au profit de sources ws/wss scopées loopback + `http://[::1]:*` (directive actée @09 + amendement @02 #issuecomment-8254751719) ; gate CI `guard-csp-connect-src.mjs` (allowlist stricte bidirectionnelle + self-test) ; test backend allowlist exacte 3/3. CI head `11cbe99` 37/1/0, revue @02 #issuecomment-8260774189, verdict @09 #issuecomment-8262316895. insight-59 §10 + reco. **QA staging DoD §8 CSP bloquante après déploiement** (temps réel socket.io, SSE, LLM locaux — seul filet réel). **Restants après L3b : L4** ops staging puis **revue groupée @02/@03/@10 + synthèse** (déblocage COM/MCP §4.3) — H6(c) déjà mergée `ccffe1d`. QA staging DoD §8 après merge.
- **Arbitrage L (Jalon 3)** : purge différée des snapshots `run` par le worker de clôture de run — à confirmer avec @16 (masquage `hiddenFromHistory` déjà en place, non bloquant pour WF-10).
- PR #175 (docs J1-docs + analyse gains partie 1) : revue VALIDÉE, CI verte head `7c23829` — **à merger sur autorisation @09**.

- **Licence P0 (2026-12-30)** : MIT annoncée publiquement (badge README + §licence), aucun `LICENSE` sur main, aucune validation propriétaire explicite enregistrée → **EN ATTENTE confirmation @09**. Process lancé : PR #179 (P0, CI verte), #180 (P1, CI verte), #181 (livraison/handoff, Gate 1 Parcours en fail = flake docker connu insight-27 A4 → rerun). 5 questions d'arbitrage dans PR #180 (découpage P5, archivage 22 historiques, langue README P2, captures P4 manuelles vs script, règle P6 n°2) — bloquent P3–P5.

- **Arbitrages J1-docs actés 2026-12-30** : Q1 P5 en 2 étapes ✅ ; Q2 archivage 22 = valider la liste puis `git mv` ✅ ; Q3 README EN + `README.fr.md` ✅ ; Q4 captures P4 **EN ATTENTE** (après validation livrable, avant J11) ; Q5 règle P6 n°2 ✅ immédiate.
- **@09 : pas de passage direct à J11** — use-cases triggers (chef de projet + QA) à fournir après les gates/backlogs en cours, avant J11. J11-MEDIAS reste bloqué au verdict E5 + ces use-cases.
- QA : runbook `Guides/QA/commandes-tests-qa.md` (commandes + checklist manuelle).

- **QA 2026-12-30, point 6 (429)** : `GET /api/j10/runs/:id` et `GET /api/j10/workflows/:id/deployments` renvoient 429 (Too Many Requests) car `j10RunsRateLimiter` 60/min s'applique aussi aux lectures pollees par le panneau Supervision. Non bloquant pour les gates (@09 : traiter plus tard) — piste : rate limiter lecture séparé plus permissif (ex. 300/min) sur les GET, 60/min conservé sur les mutations, revue @02 avant changement de posture.

- ~~**Bug applicatif repéré en E08 (replay WF, hors scope, lecture seule)**~~ **RÉSOLU par PR #193 (2026-12-30)** : synchro live du mode sauvegarde du bouton S — `WorkflowSaveButton` lit `saveMode` depuis `useWorkflowSaveStore` (init au montage depuis `localStorage['guest_save_mode']`) ; la préférence API (`PUT /api/user-settings`) alimente `useSaveModeStore` (SettingsModal) et `useWorkflowSaveStore.setSaveMode` n'a **aucun caller** → le mode du bouton ne suit pas la préférence persistée sans rechargement. À investiguer (proposé @06/@18) — cf. recommandations Jalon 5 §1.6 + insight-50.

## Priorisation @09 — 2026-12-30 (post gates Jalon 1→5 validées, main `5d5993f`)

- ~~**🔴 BLOQUANT (QA 2026-12-30, avant le point 5 et avant J5/J6)**~~ **RÉSOLU — PR #203 mergée `60e338c` (2026-12-31)** — chantier TIM : chantier TIM `us-j10-qa-tim-nodes-independance-ux.prompt.md` — indépendance trigger/node (bug critique : supprimer le node carte supprime le prototype), modale nom d'instance, page Scheduling (Déployé sur la carte : N / Armés : N / statut lifecycle en header), dimensions node (largeur+typo = agents, hauteur = moitié), header noir pleine largeur + plein écran, Tester masqué sur cron + toasts arm/test. À lancer AVANT `us-j10-sec-l1-l4-h6-chantier-securite.prompt.md`. Livré : 6 points (insight-53, recommandations-qa-tim-nodes-2026-12-31.md) — **point 5 sécurité L1-L4/H6 DÉBLOQUÉ**.

Ordre proposé pour la suite :

1. **Merge #189 (P3 docs) + lancement P5/P6** (agent doc, handoff prêt `us-j1-docs-p5-p6-rangement-gouvernance.prompt.md`) — docs-only, aucun risque. *(en attente autorisation merge @09)*
2. **US sécu zero-secret annexe A** : correctif lecture `GET /runs/:runId` — transcript brut jamais exposé (sanitizer partagé Jalon 4, ordre caviarder→tronquer→sérialiser, fail-closed `500 ZEROSECRET_PREVIEW_UNAVAILABLE`, tests §3 du contrat) — PR séparée, @03, revue @02. **À faire avant J11** et avant toute exposition de la route.
3. ~~**US QA 429**~~ **FAIT par PR #193 (2026-12-30)** : rate limiter lecture séparé (GET ~300/min, env `J10_RUNS_READ_RATE_LIMIT_PER_MIN`) vs mutations (60/min) sur les 14 routes GET des 7 routeurs j10 — corrige les erreurs console 429 du panneau Supervision (point QA 6) — revue @02 demandée en commentaire PR.
4. ~~**Fix bouton S**~~ **FAIT par PR #193 (2026-12-30)** : synchro live du mode sauvegarde (`useSaveMode` → `useWorkflowSaveStore.setSaveMode`, 7 sites + montage dans `useWorkflowSave`) — embarqué avec le point 3 dans la même PR, tests composants séparés.
5. **L1–L4 + H6 avec @02** — bloquent COM backend/MCP (condition non négociable §4.3) : L1 apiKey `llm-configs` refusé 422 + `requireAuth` local-llm/lmstudio (livré #205), L2 JWT localStorage→cookie HttpOnly (livré #209), L3 CSP enforce, L4 egress staging (ops, 2 commandes) ; H6 web_fetch = revue @02 avant cadrage. **L4 testé en local Docker Desktop 2026-12-31 (@09) : Option A NON APPLICABLE** — VM `docker-desktop` sans `docker0` (`wsl -d docker-desktop -u root sh -c 'ip link show docker0'` → `can't find device`) ni binaires `iptables`/`ip6tables`/`ipset` sur le PATH root ; cas prévu runbook §2 (Option B fallback si hôte sans iptables). Sécurité locale garantie par fail-closed (gateway sans `ipset` → runs `restricted` rétrogradés `--network=none`, aucun egress). **L4 à exécuter sur l'hôte staging Linux réel** (docker0 + root + ipset) : 2 commandes sudo d'origine + `--check` + QA L3 §7. **Self-test script exécuté en local 2026-12-31 : `self-test OK (airdd2-egress-allowed, AIRDD2-EGRESS, AIRDD2-EGRESS-V6, docker0)`, exit 0** (Git Bash) — script validé.
6. **Use-cases triggers PM/QA** (externe, owner) → seul bloqueur restant de **J11-MEDIAS** (verdict E5 acté #188 ; handoff prêt `us-ezim-jalon5-verdict-e5-j11.prompt.md`). Pas d'ouverture J11 avant.
7. **Arbitrage L** (@16) : purge différée des snapshots `run` par le worker de clôture — à trancher (peu coûteux, masquage `hiddenFromHistory` déjà en place).
8. **Dette infra — jalon dédié** (pas dans J10/J11) : image docker `airdd2-python-provisioning` à builder/pousser (flake CI insight-27 A4 / insight-32), majors eslint 10 / jsdom 27+ / jest 31, flaky drag `minimize-restore.semi-e2e.spec.ts:171` (insight-39), Hygiene Gate en `needs` des E2E (insight-29 A3), déprécier `GET /deployments` audit non borné (insight-29 A5), libellé « stub » trompeur (insight-27 A1), egress strict par run (insight-16, après staging stable).
9. **Ops Gate 3 / prod** : egress staging (2 commandes), worker dédié `J10_WORKER_MODE=dedicated`, Mongo ≥ 7.0, healthcheck < 15 min, checklist prod — avant tout rollout prod. + dismissals Security tab (CodeQL FPs, owner manuel).
10. **P4 captures + parcours B install propre (date/durée) + 3 cas d'usage docs exécutés** — après validation du livrable, avant J11 (arbitrage n°4 EN ATTENTE).

- **Suivi immédiat exigé par @02 sur #191 (avec @03, avant J11)** : amendement du contrat zero-secret §1 — le fallback de troncature globale peut dépasser le plafond 16 Ko jusqu'à ~2× (32 Ko avec quotes denses/multi-octets), la convention « +100 » ne tient qu'en ASCII faible densité → **troncature byte-exacte OU reclassement formel du plafond** dans `CONTRAT-ZERO-SECRET-APERCU-IO.md` + test dans la même PR + revue @02 (gouvernance §5). + **tracer `perEntryBytes` (4 Ko par I/O) défini dans le contrat mais jamais appliqué** dans `zeroSecretSerializer.service.ts`. Non bloquant pour la merge (fallback opère sur du JSON déjà caviardé, l'échappement ne peut pas ré-exposer de secret ; défaut pré-existant Jalon 4) — mais à solder en priorité avec @03.

- **~~Suivi dette Prettier pré-existante~~ RÉSOLU par PR #197 (`1ade9d2`) : reformatage global délibéré (293 fichiers, format-only) + 2 micro-fixes CodeQL — le gate format:changed ne bloquera plus sur la dette. Origine : incident Hygiene PR #196 (versions main restaurées à l'époque). `components/TabIconNeon.tsx` + `index.css` échouent déjà au check Prettier sur main → ouvrir une **PR chore de reformatage délibéré** + mise à jour des commentaires de chemins concernés. Ne jamais embarquer ce reformatage dans une PR docs.
- **Arbitrage REFONTE tranché @09 (2026-12-30)** : `Guides/Features/REFONTE/` **reste en place** — chemin protégé n°2 (`scripts/ci/collect-ci-report.mjs` le lit) ; lot dédié ultérieur (après use-cases triggers) avec mise à jour du script CI dans la même PR.
- **Lots 3b/3c (étude PR #194)** : 3b = J10-RUNTIME → `10-runtime-j10` (218 fichiers, 76 refs dont 20 hors Guides) en **3-4 sous-PR après stabilisation des use-cases triggers** (point 6) ; 3c = J9-LLM → `20-llm-j9` (54 fichiers) **en dernier**, après vérification prioritaire de `backend/src/migrations/009_agent_capabilities_backfill.ts` (référence un chemin Guides déplacé) et arbitrage @01/@13 sur l'emplacement stable de `capabilities-specifiques.md`.
- **P6 (gouvernance AGENTS.md + dossier adr/)** : prompt prêt à préparer au lancement @09. P4 captures : toujours en pause (arbitrage n°4, avant J11).
