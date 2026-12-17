# US-EZIM-G1-05 — Tester le parcours E2E de vérité en CI (Gate 1)

**Référence décision :** `../backlog/j10-backlog-consolidation.md` §GATE 1 (EZIM-G1-05, owner 08, P0 bloquante).
Base code vérifiée : main `4e351e7`.

## 1. Décision et objectif

- **Problème réel prouvé** (backlog EZIM §GATE 1 + AUDIT-E §3.2/§7.5) : le scénario de preuve Gate 1
  (`créer/ouvrir → 2 nœuds + 1 relation → recharger → retrouver → tester → publier → activer → trigger CRON →
  observer le run → désactiver → aucun nouveau run`) n'est aujourd'hui prouvable que par morceaux (routes seules,
  stubs, appels HTTP manuels). Règle : **aucun appel HTTP manuel de mutation ni écriture Mongo dans la preuve**.
- **Objectif mesurable** : un **job CI Playwright unique et stable** rejoue le parcours **uniquement via l'UI**
  contre le backend buildé + Mongo 8.0 + handlers **câblés** (`J10_EFFECT_HANDLERS=wired`, assert `runtimeWired===true`
  avant le parcours — preuve refusée en mode stub), avec une credential de test/vault de test générée comme dépendance
  d'intégration (le faux provider HTTP reste dans les suites de protocole, nommé comme tel). Preuve que **la release créée
  contient l'edge dessinée**.
- **Ce que l'US ne fait pas** : ne remplace pas `J10.US-J10-19.e2e.spec.ts` ni `j10-e2e-real-llm` ; la preuve opérateur
  staging avec **vrai provider** reste consignée dans `GATE-1-PARCOURS-E2E.md` (le CI avec provider de test ne vaut pas
  validation provider réelle).

## 2. Agent responsable

- **Owner principal** : `@08-testeur-e2e`.
- **Contributeurs** : `@18-canvas-supervision-ui` (testids UI), `@17-tim-triggers-specialist` (trigger CRON test),
  `@16-runtime-engine` (wiring CI, assert), `@04-cicd-installation` (job, env, vault de test), `@02-securite` (aucun secret
  dans logs/captures), `@09` (validation gate).
- **Fichiers sous responsabilité** : `tests/fonctionnels/EZIM.Gate1.parcours.e2e.spec.ts` (nouveau),
  `playwright.j10e2e.config.ts` (réutilisé), `.github/workflows/ci.yml` (job `j10-e2e-gate1-parcours`),
  seed CI (compte test, vault provider de test, faux provider HTTP local étiqueté), `US-AGENTS/GATE-1-PARCOURS-E2E.md`.

## 3. Analyse d'impact

- **Domaine/contrats/persistance** : aucun changement (créations de test via setup uniquement).
- **API** : le parcours passe par l'UI ; seules les lectures de contrôle (`GET runs`, `GET deployment`, `GET releases`, `GET /v2/graph`) et le **setup** (création compte/workflow/credential) passent par API.
- **Stores/UI** : testids des US G1-01…G1-04 (`canvas-edge-<id>`, `j10-launch-button`, `j10-publish-button`, `j10-activate-button`,
  `j10-deactivate-button`, `j10-trigger-*`, `canvas-mode-*`, `j10-runtime-status-badge`).
- **Sécurité** : compte frais par run (rate limit), credential vault de test créée/supprimée par le job, captures nettoyées,
  0 secret en localStorage (assert existant), CSP inchangé.
- **CI** : job `j10-e2e-gate1-parcours` (mongo:8.0 service, build backend, env wired + `J10_STORAGE_ROOT=/tmp/...`,
  faux provider HTTP **dans le réseau de test**, étiqueté « protocole » dans le rapport).
- **Documentation** : `GATE-1-PARCOURS-E2E.md` (scénario + preuves CI + rapport opérateur staging).

## 4. Dépendances

- US prérequises : **US-EZIM-G1-01, G1-02, G1-03, G1-04** mergées ; Gate 0 validé.
- Composants réutilisés : `playwright.j10e2e.config.ts`, pattern job `j10-e2e-playwright`, `j10-e2e-real-llm` (faux provider),
  routes J10, UI G1-01…04.
- Dépendances externes autorisées : faux provider HTTP **uniquement en CI, nommé « protocole »** ; preuve opérateur = vrai provider.

## 5. Contrats et spécification fonctionnelle

- **Entrées** : setup CI (compte test, workflow, 2 nœuds agent avec provider vault de test, credential vault) ; le parcours UI.
- **Sorties** : run créé par le trigger, observé, puis 0 nouveau run après désactivation.
- **États** : assertions à chaque étape (UI testids + GET de contrôle).
- **Invariants** : 0 mutation API hors setup ; 0 lecture Mongo ; 0 erreur console (DoD §8) ; 0 écriture legacy
  `Workflow.nodes/edges` ; release publiée contient l'edge dessinée (vérifié via hash + GET releases) ; 1 run par fireTime.
- **Idempotence** : scénario rejouable (workflow frais par run CI).
- **Payloads** : codes attendus par étape (201/200, 409 `DEPLOYMENT_ALREADY_ACTIVE` si double, 422 sur stub refusé).

## 6. Erreurs et politique de dégradation

| Cas | Détection | Code HTTP métier | État persistant | Action UI | Retryable | Journalisation |
|---|---|---|---|---|---|---|
| Étape UI indisponible | testid timeout | — | — | échec test + capture/vidéo | non | log Playwright |
| Mode stub détecté | assert `runtimeWired!==true` | — | — | job échoue « preuve refusée en mode stub » | non | log CI |
| Publication refusée (cycle) | 422 `GRAPH_CYCLE` | 422 | brouillon | message | non | audit |
| Activation refusée (non câblé) | 422 `RUNTIME_NOT_WIRED` | 422 | inchangé | bandeau | oui | audit |
| Trigger désarmé au fire | skip | — | 0 run | badge | oui | audit skip |
| Double livraison webhook | idempotence | 202 | 1 run | — | — | event |
| Run concurrent interdit | enveloppe | — | run existant | message | oui | audit |
| Worker perdu mid-run | heartbeat | run `worker_lost` → reprise | event | overlay | oui | event + log |
| Annulation en course | cancel | 200/409 `RUN_ALREADY_TERMINAL` | terminal | overlay | non | event |
| Backend down mid-test / session expirée | 5xx / 401 | — | — | échec propre / reconnexion harness | oui | log |

Le scénario échoue dès qu'une assertion tombe — aucun succès partiel.

## 7. UX et texte utilisateur

- Le scénario valide le parcours débutant réel (ouvrir → dessiner → connecter → recharger → tester → publier → activer →
  trigger → observer → désactiver → aucun nouveau run), 100 % UI.
- Assertions sur testids (robuste i18n), pas sur le texte brut. Parcours clavier possible (Tab/Entrée) sur les boutons principaux.

## 8. Plan d'implémentation

1. **Harnais CI** (`@04`) : job `j10-e2e-gate1-parcours` (mongo:8.0, build, env wired + storage /tmp, seed vault test +
   faux provider local étiqueté, assert wired).
2. **Spec** (`@08`) : `EZIM.Gate1.parcours.e2e.spec.ts` — étapes du scénario, assertions UI + GET contrôle, 0 erreur console,
   preuve release contient l'edge, 0 nouveau run après désactivation.
3. **Preuve opérateur** (`@08` + opérateur) : `GATE-1-PARCOURS-E2E.md` rempli sur staging avec vrai provider + Vault réel.
4. **Non-régression** : anciennes specs e2e restent vertes.

## 9. Tests obligatoires

- E2E Gate 1 (le scénario) : préconditions (backend buildé, mongo, wired, vault test) ; action (parcours UI) ; attendu (chaque étape,
  run observé, 0 nouveau run après désactivation) ; preuve (log + vidéo + codes).
- Non-régression : `J10.US-J10-19.e2e.spec.ts`, job `j10-e2e-real-llm` inchangés et verts.
- Adverse : couper le réseau au provider mid-run → run `failed` propre, pas de hang ; rerun CI stable (timeout 120 s, retries 0).
- Sécurité : grep artefacts CI (logs/vidéos) → aucun secret ; `SEC.no-secret-in-browser` vert.

## 10. Livrables attendus

- `tests/fonctionnels/EZIM.Gate1.parcours.e2e.spec.ts`, job `ci.yml` `j10-e2e-gate1-parcours`, seed CI,
  `US-AGENTS/GATE-1-PARCOURS-E2E.md` (scénario + rapport CI + rapport opérateur staging rempli),
  README US-AGENTS (Gate 1 = VALIDÉ quand CI + opérateur OK), insight §10.

## 11. Définition de fini

- [ ] Parcours Gate 1 complet exécuté **uniquement via l'UI** en CI, stable, vert au head PR.
- [ ] Preuve que la release contient l'edge dessinée ; 0 nouveau run après désactivation ; 0 erreur console ; 0 secret dans les artefacts.
- [ ] Preuve opérateur staging (vrai provider + Vault réel) consignée ; **Gate 1 VALIDÉ par 09** → déclenche le cadrage détaillé Gates 2–5.

## 12. Preuve de livraison

- `gh run view <run-id> --log` du job `j10-e2e-gate1-parcours` + vidéo Playwright jointe au verdict.
- Commandes exactes du job (rejouables) + procédure opérateur de `GATE-1-PARCOURS-E2E.md`.
- Passage : Gate 1 validé → US Gates 2–5 (voir `GATES-2-5-CADRE.md`).

## 13. Risques et rollback

- **Risque** : provider de test CI pris pour une preuve réelle → étiquetage « protocole » + preuve opérateur séparée obligatoire.
- **Risque** : flakiness CRON en CI → `* * * * *` + attente bornée 120 s + alternative : test manuel du trigger (bouton Tester) — le parcours garde la désactivation.
- **Risque** : secret dans les vidéos → nettoyage + grep CI + relecture `@02`.
- **Rollback** : job désactivable seul (`if:`) ; aucune donnée modifiée.
- **Détection** : job CI à chaque PR EZIM + rapport Gate 1 archivé.
