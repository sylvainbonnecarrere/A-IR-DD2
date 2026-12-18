# Prompt Vibe — US-EZIM-G1-05 : parcours E2E de vérité en CI (Gate 1)

> **PRÊT MAIS LANCEMENT INTERDIT AVANT LES MERGES DE G1-01, G1-02, G1-03 ET G1-04.**
> G1-01 (#136), G1-06 (#137), G1-04 (#144) sont mergés ; il manque **#140 (G1-02)** et **G1-03**.
> Lancer seulement quand les quatre US G1-01…G1-04 sont mergées sur `origin/main` (vérifier les `mergedAt`
> réels), puis créer la branche depuis le dernier `origin/main`.
> Agents : **`@08-testeur-e2e`** (lead) + **`@18-canvas-supervision-ui`** (testids) +
> **`@17-tim-triggers-specialist`** (trigger CRON test) + **`@16-runtime-engine-specialist`** (wiring CI,
> assert) + **`@04-cicd-installation`** (job, env, vault de test) + **`@02-securite`** (aucun secret dans
> logs/captures) + **`@09`** (validation gate).
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-05-parcours-e2e-verite-ci.md`
> (13 sections). Décision : `backlog/j10-backlog-consolidation.md` §EZIM-G1-05. Le job
> `j10-e2e-gate1-parcours` existe déjà (livré par #144 avec l'assert « preuve refusée en mode stub ») :
> cette US branche le **parcours UI complet** dessus.

## 0. Conditions de départ et analyse préalable

1. Confirmer que #136, #137, #140, #144 et la PR G1-03 sont mergées, puis :
   ```bash
   git fetch origin main
   git checkout -b vibe/ezim-g1-05-<suffix> origin/main
   ```
   Remplacer `<suffix>` par `git config --global vibe.branch-suffix`.
2. Lire la spec, `US-AGENTS/README.md`, `GATE-1-PARCOURS-E2E.md`, les insights 20/21/22, et re-vérifier le
   head réel (les testids de la spec sont ceux des US G1-01…G1-04 — les confirmer dans le code mergé :
   `canvas-edge-<id>`, `j10-launch-button`, `j10-publish-button`, `j10-activate-button`,
   `j10-deactivate-button`, `j10-trigger-*`, `canvas-mode-*`, `j10-runtime-status-badge`).
3. Règle absolue : **aucun appel HTTP manuel de mutation ni écriture Mongo dans la preuve** — le parcours
   passe 100 % par l'UI ; seules les lectures de contrôle (GET runs/deployment/releases/`/v2/graph`) et le
   **setup** (compte test, workflow, credential vault) passent par API.

## 1. Harnais CI (`@04` + `@16`)

- Étendre le job existant `j10-e2e-gate1-parcours` (`.github/workflows/ci.yml`) : mongo:8.0, build backend,
  env `J10_EFFECT_HANDLERS=wired` + `J10_STORAGE_ROOT=/tmp/...`, **seed CI** : compte test frais par run,
  credential provider en **vault de test** (créée/supprimée par le job), faux provider HTTP local **étiqueté
  « protocole » dans le rapport**.
- Asserts conservés et renforcés : step shell `J10_EFFECT_HANDLERS==wired` (« preuve refusée en mode stub »),
  `runtime:check` cohérent, puis spec avec sondes réelles → `runtimeReady === true` **avant** le parcours.
- Le job ne doit pas casser `j10-e2e-playwright` (Phase 3) ni `j10-e2e-real-llm` : la spec gate1 reste dans
  `jest.gate1.config.js` pour la partie backend ; la partie Playwright va dans `playwright.j10e2e.config.ts`
  (nouveau projet/suite `EZIM.Gate1.*`) lancée par le même job après le build front, ou job dédié — décider
  et documenter dans l'ADR/rapport ; timeout 120 s par étape, **retries 0** (stabilité prouvée, pas masquée).

## 2. Spec E2E (`@08`) — `tests/fonctionnels/EZIM.Gate1.parcours.e2e.spec.ts`

Parcours unique de vérité, 100 % UI, assertions sur **testids** (pas sur le texte brut, i18n) :

1. ouvrir/créer le workflow de test (setup API autorisé) ;
2. dessiner **2 nœuds** + **1 edge** sur le canvas (drag ou API de devônement de test — décider, documenter) ;
3. **recharger** la page → retrouver nœuds + edge (preuve G1-01 : `canvas-edge-<id>` présent) ;
4. « Tester » (`j10-launch-button`) → run manuel observé (overlay/supervision) ;
5. « Publier » (`j10-publish-button`) → release créée ; **preuve que la release contient l'edge dessinée**
   (GET releases + hash + GET `/v2/graph`, lecture seule) ;
6. « Activer » (`j10-activate-button`) → badge Actif ; assert `runtimeWired === true` via
   `GET /api/j10/runtime/status` (lecture) ;
7. trigger CRON 1 min (UI G1-03) → attendre le fireTime (borné 120 s) → **1 run créé** (GET runs, 1 run par
   fireTime) → observer le run en Supervision ;
8. « Désactiver » (`j10-deactivate-button`) → 2 fireTimes bornés → **0 nouveau run** ;
9. 0 erreur console navigateur (DoD §8), 0 secret dans les artefacts CI (grep logs/vidéos en step CI).

Chaque étape : assertion explicite, échec = test rouge avec capture/vidéo (aucun succès partiel).

## 3. Preuve et documents

- Remplir `US-AGENTS/GATE-1-PARCOURS-E2E.md` : scénario, commandes exactes rejouables, run CI du job
  `j10-e2e-gate1-parcours` (`gh run view <id> --log`), vidéo jointe au verdict, **rapport opérateur staging
  séparé** (vrai provider + Vault réel — le provider de test CI ne vaut pas validation réelle, étiqueter).
- Insight au prochain numéro disponible (coordonner — `insight-22` pris par G1-04, `insight-23` probablement
  pris par G1-03) ; `US-AGENTS/README.md` ; §11/§12 de l'US.
- **Ne pas marquer le Gate 1 validé seul** : la validation Gate 1 reste une décision `@09` après revue de la
  preuve CI + rapport opérateur.
- PR **ready-for-review dès le premier push** sur `vibe/ezim-g1-05-<suffix>` ; titre/corps via fichiers /tmp.
- Avant « livré » : E2E rejouée 2× stable, `gh pr checks <N>` au head tous pass/skipping, guards/audits/builds
  verts, captures nettoyées (0 secret). Consigner head SHA, runs, commandes, limites.

## 4. Tests obligatoires

- E2E Gate 1 complet ci-dessus (préconditions : backend buildé, Mongo 8.0, wired, vault de test).
- Non-régression : `J10.US-J10-19.e2e.spec.ts`, `j10-e2e-real-llm`, suites routes/scheduler — inchangés et verts.
- Adverse : couper le réseau au provider mid-run → run `failed` propre, pas de hang ; rerun CI stable.
- Sécurité : grep des artefacts CI (logs + vidéos) → aucun secret ; job `No Secret In localStorage` vert.

## 5. Hors scope

Ne remplace pas `J10.US-J10-19.e2e.spec.ts` ni `j10-e2e-real-llm` ; ne modifie pas le moteur de run, les
contrats, ni `V2AgentNode` ; pas de média (Gate 5) ; pas de modification des autres jobs CI (ajout/extension
ciblée uniquement) ; pas de preuve opérateur staging à la place du CI (les deux sont requis, séparés).

## 6. Risques et rollback

- Provider de test CI pris pour une preuve réelle → étiquetage « protocole » + preuve opérateur séparée
  obligatoire dans `GATE-1-PARCOURS-E2E.md`.
- Flakiness CRON en CI → `* * * * *` + attente bornée 120 s + alternative bouton « Tester » du trigger ;
  le parcours garde la désactivation (0 nouveau run).
- Secret dans les vidéos → nettoyage + grep CI + relecture `@02`.
- Rollback : le job est désactivable seul (`if:`) ; aucune donnée modifiée — rollback = retrait de la spec/job.
