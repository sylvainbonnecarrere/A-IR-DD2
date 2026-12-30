# TODO — J10-RUNTIME — critiques archi + QA (rapport `J10-RUNTIME/erreurs/j10-archi-report-qa.md`, main `c4b3c04`)

Source : rapport archi/QA remis par l'opérateur (relecture de code de main `777a8cb`, sans exécution).
Chaque point a été **re-vérifié indépendamment par Vibe** (grep/lecture) — colonne « Vérification Vibe ».
Environnement : **pas d'env de prod/release** — seules la sandbox Vibe (Node 22, pas de root/iptables,
Mongo en mémoire) et le poste local de l'opérateur + la CI (Node 24.22.1, mongo:8.0) servent de
validation. Les QA L3 du pare-feu egress restent à rejouer sur le poste local hôte gateway
(runbook-j10-12-egress §3/§7).

## A — Socle runtime (critères de clôture J10, US-J10-21)

| # | Point du rapport | Vérification Vibe (2026-12-11) | Cible | Statut |
|---|---|---|---|---|
| A1 ✅#128 | Garde-fou stub incomplet : rien n'empêche d'**activer un déploiement** sans runtime réel (CRON tire → échoue → circuit breaker `paused_error`). Il faut refuser l'activation en **422** + bandeau UI clair | ✅ CONFIRMÉ : aucun grep `stub/effectHandlersFactory` dans `routes/j10Workflow*.routes.ts`, `triggerScheduler.service.ts`, `workflow.controller.ts` ; worker construit sans fabrique en `server.ts:421` et `j10WorkerMain.ts` | US-J10-21 (garde 422 `RUNTIME_NOT_WIRED` + bandeau) | ✅ FAIT #128 |
| A2 ✅#128 | **Reprise après crash fabriquée** : `synthesizeResumeEvent` invente `[j10-stub] replayed final answer` / `{stub:true, replayed:true}`. Persister les résultats d'effets dans la trace, reprendre depuis eux | ✅ CONFIRMÉ : `GenericWorkflowWorker.ts:746-755` (`'[j10-stub] replayed final answer'`, `{ stub: true, replayed: true }`) | US-J10-21 (résultats persistés, plus de fabrication) | ✅ FAIT #128 |
| A3 ✅#128 | **Ordre trace/effet** : la trace est écrite APRÈS l'exécution de l'effet → effet à bord exécuté 2× après crash. Journaliser l'**intention avant** exécution | ✅ CONFIRMÉ : `GenericWorkflowWorker.ts` ~735-745 (`executeEffects` puis `appendTraceEntry`) | US-J10-21 (intent-then-execute) | ✅ FAIT #128 |
| A4 ✅#128 | **web_fetch hors périmètre US-J10-12** : le pare-feu noyau est scopé `docker0` (sandboxes uniquement) ; `web_fetch` tourne dans le process API/worker, allowlist d'hôtes sans résolution DNS ni épinglage d'IP in-process | ✅ CONFIRMÉ : `webFetchGuard.ts` = allowlist hostname + `validateUrl` (pas d'IP littérale) + blocage private/loopback à la validation, mais fetch in-process ; US-J10-12 ne couvre que docker0 | US-J10-21 (résoudre/valider/épingler l'IP in-process, ou déplacer en sandbox) | ✅ FAIT #128 |
| A5 ✅#128 | **Brouillon non figé** (US-J10-15) : `draftRevision` opaque client, pas de 409 conflit ; le run interactif relit nœuds/arêtes **vivants** à l'exécution (`workflowRuntimeStore.ts:345` lit nodes+edges) → modifier le canvas pendant un run change le graphe ; « rejouer » rejoue un autre graphe | ✅ CONFIRMÉ : `workflowRuntimeStore.ts:341-381` relit les collections vivantes au run | US-J10-21 (snapshot de brouillon figé à la création du run, même constructeur+hash que les releases, stocké sur le run, `expectedRevision` → 409) | ✅ FAIT #128 |
| A6 ✅#128 | **Contexte par nœud** : aucun prompt, entrées amont, tools, agentInstanceId n'atteint le LLM ; le contenu de web_fetch n'est pas renvoyé au modèle | ✅ CONFIRMÉ : `createRealAgentTurnEffectHandlers` (`realAgentTurnEffectHandlers.ts:111`) existe avec options `{runId, ownerUserId, provider, model, workspace, llmCaller, allowedTool, allowedHosts, fetcher}` mais n'est câblé nulle part en prod | US-J10-21 (cœur) | ✅ FAIT #128 |
| A7 ✅#128 | **Tests E2E sur stubs** : « completed » ne prouve rien. Faux fournisseur LLM HTTP + scénarios réels (tir CRON, webhook, approbation humaine, crash mid-run) | ✅ CONFIRMÉ : E2E #116 sur stub ; `synthesizeResumeEvent` prouve la fabrication | US-J10-21 (E2E faux fournisseur LLM + scénarios réels) | ✅ FAIT #128 |

## B — UX remontées par la QA (US-J10-22)

| # | Point du rapport | Vérification Vibe | Cible | Statut |
|---|---|---|---|---|
| B1 ✅#130 | **Deux jeux de commandes** dans `WorkflowToolbar` : V1 (« Annuler / Relancer / Reset-relancer », `executeWorkflow`/`/retry`) coexiste avec J10 (« Lancer / Annuler / Rejouer ») → deux « Annuler », « Relancer » vs « Rejouer » | ✅ CONFIRMÉ : `WorkflowToolbar.tsx` — `SHOW_RUN_CONTROLS=false` ne masque que le bloc `RunControls` (ligne 266) ; `canCancel` (296), `canRelaunch` (313), `canResetAndRelaunch` (323) restent rendus à côté de `J10AtelierRunControls` | US-J10-22 : retirer les commandes V1 de cette barre | ✅ FAIT #130 |
| B2 ✅#130 | **Le mode n'est jamais nommé** dans la barre d'outils (Atelier/Supervision existe dans le store mais aucun indicateur) | ✅ CONFIRMÉ : aucun indicateur de mode dans `WorkflowToolbar.tsx` | US-J10-22 : sélecteur de mode visible (Atelier / En direct / Historique) + couleur + bandeau par mode | ✅ FAIT #130 |
| B3 ✅#130 | Vocabulaire : unifier en « Tester » (nouveau run avec données choisies), « Reprendre depuis l'échec », « Rejouer à l'identique » (même snapshot + mêmes entrées) ; en Supervision seulement Pause / kill switch / Désactiver | à traiter avec B1/B2 | US-J10-22 | ✅ FAIT #130 |

## C — Déclencheurs / points d'arrêt par nœud (proposition validée par l'archi)

| # | Point | Cible | Statut |
|---|---|---|---|
| C1 ✅#130 | Trois notions à ne pas confondre : `enabled` (conception, dans la release) / `armed` (exécution, par déploiement par trigger) / `breakpoint` (Atelier seul, retiré à la publication, exclu du hash — un run de production ne s'arrête jamais dessus) | contrats J10 (champs optionnels sans défaut zod, hash stable) → **US-J10-22** (champs `startNodeId`, `inputs: ArtifactRef[]`, `inputSource`, `enabled`) | ✅ FAIT #130 |
| C2 | Données de test : live / pinned / injected — pinned exclues de la release et du hash, plafonnées, scannées (secrets), stockées comme artefacts ; URL de test webhook distincte (HMAC/idempotence séparés) ; run avec données injectées jamais `production`, source visible en Supervision | UI → **J11-MEDIAS** ; sérialisation pinned/injectée → US-J10-22/J11 | TODO |
| C3 | Réutilisable déjà : orchestrateur prend des entrées `ArtifactRef` ; `blocked`/`unblock`/`human-input` réutilisables pour un point d'arrêt ; « exécuter ce nœud » = sous-graphe d'un nœud ; « jusqu'ici » = tronquer le plan | US-J10-21 (branchement) puis J11 (UI) | TODO |
| C4 | Entrées amont réellement injectées dans le prompt du nœud (A6) | **US-J10-21** | TODO |

## D — Environnement de validation (contrainte actée)

- Pas d'env prod/release : validation = **CI** (Node 24.22.1, mongo:8.0, jobs E2E) + **sandbox Vibe** (Node 22, mongodb-memory-server, batches ciblés) + **poste local opérateur** (QA manuels, pare-feu L3 en root local selon runbook §7).
- Conséquence : l'E2E « faux fournisseur LLM » de US-J10-21 doit tourner **en CI** (service mongo) et en sandbox (memory), jamais supposé de prod.

## Liens

- Rapport source : `Guides/Features/J10-RUNTIME/erreurs/j10-archi-report-qa.md`
- US : §12 du `backlog/j10-backlog.md` (US-J10-21 = 6 critères D, US-J10-22 = B + C1/C2-sérialisation)
- Prompts : `backlog/prompts-vibe/us-j10-21.prompt.md` (à lancer), `us-j10-22.prompt.md` (à rédiger après 21)
