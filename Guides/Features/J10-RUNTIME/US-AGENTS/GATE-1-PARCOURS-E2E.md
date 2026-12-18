# GATE-1-PARCOURS-E2E — Scénario de preuve obligatoire du Gate 1 (vérité du graphe et parcours complet)

**Gate 1 = VALIDÉ** quand le scénario ci-dessous réussit **dans la même session produit, uniquement depuis l'interface**
(les `GET` de contrôle sont autorisés) — en CI (handlers `wired` + vault de test étiqueté « protocole ») **et** par
l'opérateur sur staging avec un **vrai provider + credential Vault réel** — chaque étape reliée à une preuve code/test.
Règle : **aucun appel HTTP manuel de mutation ni écriture MongoDB directe n'est admis dans la preuve.**
US : `US-EZIM-G1-05-...`. Base : main `4e351e7`.

## Scénario de preuve obligatoire (backlog EZIM §GATE 1)

```text
1. créer ou ouvrir un workflow
2. ajouter deux nœuds et une relation (edge)
3. recharger la page
4. retrouver exactement les nœuds et la relation
5. lancer un test Atelier (bouton Tester)
6. publier une release
7. activer l'automatisation
8. créer ou utiliser un trigger CRON minimal
9. observer le run déclenché
10. désactiver l'automatisation et constater qu'aucun nouveau run n'est créé
```

Preuve renforcée : la release créée **contient l'edge dessinée** (hash vérifié) ; 0 erreur console (DoD §8) ;
0 écriture des champs legacy `Workflow.nodes/edges` ; 0 secret dans les captures.

## Preuve CI (automatique, job `j10-e2e-gate1-parcours`)

- mongo:8.0 service, backend buildé, `J10_EFFECT_HANDLERS=wired` (assert `runtimeWired===true` — preuve refusée sinon),
  `J10_STORAGE_ROOT=/tmp/...`, vault de test + faux provider HTTP local **nommé « protocole »** dans le rapport.
- Spec : `tests/fonctionnels/EZIM.Gate1.parcours.e2e.spec.ts` (config `playwright.j10e2e.config.ts`).
- Commandes : `npx playwright test tests/fonctionnels/EZIM.Gate1.parcours.e2e.spec.ts --config playwright.j10e2e.config.ts` ;
  CI : `gh run view <run-id> --log` (joindre).
- Résultat CI : ☐ vert (run …………) ☐ rouge — preuve : …………

## Preuve opérateur (staging, vrai provider)

- Prérequis : Gate 0 mode prod validé ; egress installé (`gateway-egress-setup.sh` puis `--check`, deux commandes
  séparées) ; worker dédié ; credential Vault **réel** d'un provider cloud.
- Procédure : rejouer les 10 étapes à la main ; capturer chaque étape (UI + codes HTTP).
- Attendu : identique au CI avec run réel (coût/tokens journalisés) ; survie au restart du worker (reprise sans fabrication).
- Résultat opérateur : ☐ conforme ☐ non conforme — head : ………… — captures nettoyées : …………

## Preuve spécifique G1-03 (2026-12-18, Node `24.22.1`)

- Commande : `npx playwright test -c playwright.j10e2e.config.ts` → **9/9** (2 specs G1-03 + 7 non-régressions J10).
- CRON créé depuis le panneau Tim, nœud V2 relu avec sa `triggerKey`, `nextRunAt` visible, run observé puis **0 nouveau
  run pendant deux minutes après désarmement** ; dernier run UI inchangé. Webhook : URL copiée, double POST signé →
  un run, test explicite 202, aucune réponse/capture avec `webhookSecretRef`, `encryptedValue` ou `vault://`.
- Preuves : `../preuves/EZIM-G1-03/README.md` (log complet et cinq captures). Serveurs loopback, handlers `wired`,
  faux provider de protocole : **cela ne vaut pas preuve staging ni parcours Supervision complet G1-05**.

## Tableau étapes ↔ preuves

| # | Étape | Preuve attendue | CI | Opérateur |
|---|---|---|---|---|
| 1-2 | ouvrir + 2 nœuds + 1 edge | testids nœuds/edge | ☐ | ☐ |
| 3-4 | recharger → identique | edge présente UI + `GET /v2/graph` | ☐ | ☐ |
| 5 | test Atelier | run `completed`, trace sans `[j10-stub]` | ☐ | ☐ |
| 6 | publier | 201, `contentHash` 64 hex, contient l'edge | ✅ API E2E #140 (`EZIM.G1.deploy.e2e.spec.ts`) — UI 100 % au Gate 1 par G1-05 | ☐ |
| 7 | activer | 200 `active`, `runtimeWired:true` | ✅ API E2E #140 (activate sans releaseId → release depuis brouillon + hash) ; 422 `RUNTIME_NOT_WIRED` prouvé hors wired — UI par G1-05 | ☐ |
| 8 | trigger CRON minimal | créé via UI, armé, `nextRunAt` | 🟡 Preuve locale G1-03 : création Tim + graphe V2 + toggle armé ; à rejouer dans le parcours CI G1-05 | ☐ |
| 9 | observer le run | Supervision : statut, seq, trace, artefacts | 🟡 Run CRON prouvé par `GET runs` + dernier run UI ; seq/trace/artefacts Supervision restent à G1-05 | ☐ |
| 10 | désactiver → 0 nouveau run | `acceptsNewTriggers:false`, runs en cours continuent, `GET runs` inchangé après 2 fireTimes | ✅ API E2E #140 + scheduler `deployment_not_active` ; 🟡 G1-03 prouve aussi le désarmement UI d'UN trigger → 0 run pendant 2 min ; désactivation UI globale par G1-05 | ☐ |
| — | invariants | 0 écriture legacy, 0 secret, 0 erreur console | ☐ | ☐ |

## Verdict Gate 1

- 09 : ☐ VALIDÉ ☐ NON — date : ………… — head : …………
- Si VALIDÉ : déclencher le cadrage détaillé des Gates 2–5 (`GATES-2-5-CADRE.md` → US exécutables).
- Si NON, écarts : …………
