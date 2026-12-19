# Insight-27 — Anomalies repérées pendant US-EZIM-G1-05 (parcours E2E Gate 1 en CI) — pour @09

## Contexte

US-EZIM-G1-05 (PR #153) a rejoué le parcours Gate 1 complet **uniquement via l'UI** en CI
(`j10-e2e-gate1-parcours`, backend buildé + Mongo 8.0 + handlers `wired` + faux provider HTTP
étiqueté « protocole » `J10_E2E_FAKE_LLM_BASE_URL`). Le parcours a d'abord échoué en local puis en
CI pour des raisons qui dépassent le périmètre strict de l'US ; elles sont consignées ici pour
l'architecte (@09), avec recommandations. **Preuves locales** : 3 exécutions vertes du projet
`chromium-gate1-parcours` après correctifs (~2,6–3,3 min, 0 erreur console, 0 HTTP ≥ 400).

## Anomalies (hors périmètre G1-05, non corrigées dans cette PR sauf mention)

### A1 — Trace worker : « stub US-J10-03 » affiché même avec les handlers RÉELS câblés

- **Fait** : `GenericWorkflowWorker.ts` retourne en dur le message `tour agentique terminé (stub
  US-J10-03)` dans la branche `done`, quel que soit le bundle d'effets utilisé. Un run interactif
  exécuté avec les **vrais** handlers (`wired` + faux provider HTTP appelé, run `completed`) porte
  donc cette mention « stub » dans ses events de trace.
- **Impact** : observabilité trompeuse — un lecteur de trace ne peut pas distinguer un run stub d'un
  run réel à partir de ce message (la preuve Gate 1 doit filtrer sur le marqueur `[j10-stub]` des
  handlers stub, pas sur ce libellé).
- **Recommandation** : faire dépendre le message du type de bundle (stub vs réel), ou retirer le
  suffixe `(stub US-J10-03)` du libellé générique.

### A2 — Instances agent sans prototype exclues silencieusement des snapshots de run/release

> **✅ RÉSOLU PAR US-J10-26** (PR à créer) :
> - **Voie A** : `POST /api/j10/workflows/:workflowId/runs` retourne maintenant **422
>   `RUN_GRAPH_INVALID`** avec `details: issues` quand `buildReleaseSnapshotFromGraph` produit
>   des issues (plus seulement `GRAPH_CYCLE`). Aucun run persisté. La route deployments bloque
>   déjà toutes les issues (`RELEASE_GRAPH_INVALID`).
> - **Voie B** : `POST /api/workflows/:id/v2/instances` exige `prototypeId` (400 sinon, format
>   ObjectId validé) et résout `prototypeVersion` depuis le prototype (`updatedAt`) si absent du
>   body. Ownership prototype vérifié (404 si introuvable ou autre utilisateur).
> - **UI** : composant `J10GraphIssuesError` + i18n ×6 (`j10_graph_cycle`, `j10_graph_invalid_run`,
>   `j10_graph_invalid_release`, `j10_graph_issues_label`) pour afficher les issues lisibles.
> - **Note** : un graphe **vide** (0 nœud V2) produit aussi une issue bloquante — cohérent avec la
>   route deployments. Les tests existants ont été mis à jour pour seeder un nœud trigger.

- **Fait** : `releaseSnapshotBuilder.buildAgentNode` exige `prototypeId` + `prototypeVersion` +
  `llmProvider`/`llmModel` sur l'`AgentInstance` liée. Une instance créée via
  `POST /api/workflows/:id/v2/instances` (payload `agentConfig`) sans prototype voit son nœud
  **absent du snapshot** (issue poussée, nœud ignoré) :
  - en mode stub : le run interactif peut se terminer `completed` **sans exécuter le nœud agent** ;
  - en mode `wired` : `RUNTIME_NOT_RESOLVED: aucun snapshot` → nœud isolé en fan-out, job en échec,
    et event rejeté (`Invalid WorkflowRunEvent: run event payload contains sensitive data`).
- **Impact** : échec opaque ou faux-succès selon le mode ; la validation du snapshot n'est remontée
  qu'en issues non bloquantes à la création du run (seul `GRAPH_CYCLE` produit un 422).
- **Recommandation** : soit bloquer la création de run/release avec les issues de snapshot (422
  détaillé), soit garantir `prototypeId`/`prototypeVersion` sur **tous** les chemins de création
  d'instance (y compris `/v2/instances`).

### A3 — Rate limit 60 req/min/user atteignable par les polls E2E en CI rapide

- **Fait** : `j10RunsRateLimiter` (défaut 60/min/user, confirmé locally : 60×200 puis 429). Le
  parcours Gate 1 + ses polls de contrôle + le polling UI dépassent ce quota dans la minute la plus
  chargée en CI (runner plus rapide que le sandbox local) → 429 sur les GET de contrôle.
- **Recommandation** : documenter que les jobs E2E positionnent `J10_RUNS_RATE_LIMIT_PER_MIN`
  (fait dans le job `j10-e2e-gate1-parcours`, test-only, compte frais par run) ; à terme, envisager
  un limiteur lecture vs mutation séparé pour ne pas pénaliser les lectures de supervision.

### A4 — NativePythonProvisioning en CI : image `airdd2-python-provisioning` absente

- **Fait** : au boot du backend dans la CI, `startup provisioning failed for web_fetch_py@1` —
  image `airdd2-python-provisioning:3.12-ubuntu-noble` introuvable et pull refusé (non bloquant,
  mais `web_fetch` Python indisponible dans les runs CI).
- **Recommandation** (@04/@16) : builder/pousser l'image d'provisioning pour la CI, ou skipper la
  provisioning Python explicitement en environnement de test.

### A5 — (Corrigé dans PR #153, consigné pour la traçabilité) Arête dessinée vers un nœud agent en 422

- **Fait** : le canvas postait l'`instanceId` de l'agent comme `target` de l'edge au lieu de l'id du
  `WorkflowNodeV2` → 422 `INVALID_GRAPH_EDGE` systematic. Corrigé dans `useEdgePersistenceActions`
  (résolution `node-<instanceId>` → id nœud V2 via une lecture unique de `GET /v2/graph` +
  conservation des refs React Flow au store).
- **Recommandation** : le repli API du spec `EZIM.UX.j10-23.e2e.spec.ts` (drag + fallback
  `POST /v2/edges`) **masquait ce bug** — le durcir (asserture du persistance par le geste UI) ou le
  remplacer par un test composant dédié à la création d'edge vers nœud agent.

## Règles notées (réutilisables)

- Une preuve E2E « 100 % UI » doit asserturer **0 HTTP ≥ 400** en plus de 0 erreur console : un repli
  API silencieux peut masquer un bug UI réel (A5).
- Les runs de test en mode `wired` doivent être vérifiés par un **effet observable côté provider**
  (compteur d'appels du faux provider `/calls`), pas seulement par le statut `completed` (A2).
- Toute variable d'env lue par `backend/src` doit figurer dans `backend/.env.example`
  (guard `guard-env-example.mjs`) — y compris les hooks CI-only, avec avertissement « jamais en prod ».
