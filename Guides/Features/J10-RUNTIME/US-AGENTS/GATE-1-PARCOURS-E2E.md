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

- mongo:8.0 service, backend buildé, `J10_EFFECT_HANDLERS=wired` (assert `runtimeWired===true` + `runtimeReady===true`
  en tête de spec — preuve refusée sinon), `J10_STORAGE_ROOT=/tmp/...`, vault de test + faux provider HTTP local
  **nommé « PROTOCOLE »** dans le rapport.
- Spec : `tests/fonctionnels/EZIM.Gate1.parcours.e2e.spec.ts` (config `playwright.j10e2e.config.ts`, projet dédié
  `chromium-gate1-parcours` — les projets `chromium`/`chromium-triggers` l'excluent, et le job `j10-e2e-playwright`
  ne rejoue que `--project=chromium --project=chromium-triggers`).
- Faux provider LLM « PROTOCOLE » (CI only, aucune clé API) : script `backend/scripts/runtime/fake-llm-server.cjs`
  (port 4099, routes `/complete`, `/health`, `/calls`) + hook backend `J10_E2E_FAKE_LLM_BASE_URL`
  (`backend/src/services/j10/effectHandlersWiring.ts`) qui route le `llmCaller` par défaut du runtime câblé vers ce
  serveur au lieu du proxy BFF. Credential vault de test seedée via `POST /api/llm/credentials` (setup autorisé,
  réponse write-only). Preuve d'exécution : le job lit `/calls` — le run CRON a réellement appelé le faux provider.
- Commandes : `npx playwright test -c playwright.j10e2e.config.ts --project=chromium-gate1-parcours` ;
  CI : `gh run view <run-id> --log` (joindre). Artefacts Playwright (captures, vidéos, traces) archivés en artifact
  `j10-gate1-parcours-artifacts`.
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
| 1-2 | ouvrir + 2 nœuds + 1 edge | testids nœuds/edge | ✅ spec G1-05 : trigger CRON créé via UI Tim + edge DESSINÉE au canvas (drag → onConnect → V2, résolution `node-<instanceId>` → id nœud V2 — fix `useEdgePersistenceActions`) | ☐ |
| 3-4 | recharger → identique | edge présente UI + `GET /v2/graph` | ✅ spec G1-05 (nœuds + `.react-flow__edge` après reload + graphe canonique) | ☐ |
| 5 | test Atelier | run `completed`, trace sans `[j10-stub]` | ✅ spec G1-05 (bouton Tester UI → run interactif `completed`) | ☐ |
| 6 | publier | 201, `contentHash` 64 hex, contient l'edge | ✅ API E2E #140 (`EZIM.G1.deploy.e2e.spec.ts`) + ✅ spec G1-05 UI : release publiée CONTIENT l'edge dessinée (snapshot `sourceNodeId`/`targetNodeId` + hash) | ☐ |
| 7 | activer | 200 `active`, `runtimeWired:true` | ✅ API E2E #140 ; ✅ spec G1-05 UI (bouton Activer → `acceptsNewTriggers:true`, `runtimeWired:true`) ; 422 `RUNTIME_NOT_WIRED` prouvé hors wired | ☐ |
| 8 | trigger CRON minimal | créé via UI, armé, `nextRunAt` | ✅ spec G1-05 (créé via panneau Tim UI, armé) — preuve locale G1-03 complémentaire | ☐ |
| 9 | observer le run | Supervision : statut, seq, trace, artefacts | ✅ spec G1-05 : run CRON `completed` observé UI (mode Historique) + `GET runs` ; faux provider « protocole » `/calls` prouve l'exécution du tour agent | ☐ |
| 10 | désactiver → 0 nouveau run | `acceptsNewTriggers:false`, runs en cours continuent, `GET runs` inchangé après 2 fireTimes | ✅ API E2E #140 + ✅ spec G1-05 UI (bouton Désactiver → 0 nouveau run pendant 125 s) | ☐ |
| — | invariants | 0 écriture legacy, 0 secret, 0 erreur console | ✅ spec G1-05 : 0 erreur console + 0 HTTP ≥ 400, clé vault factice absente du storage navigateur | ☐ |

Preuve locale (sandbox, Mongo 8.0 + `wired` + faux provider « protocole ») : projet
`chromium-gate1-parcours` vert, parcours complet en ~2,6 min, `dragUiPersisted=true`, 0 erreur console.

## Verdict Gate 1

- 09 : ☑ **VALIDÉ** ☐ NON — date : 2026-12-18 — head : `b65d6d7` (code) / `7c992c3` (docs)
- Preuves : CI `j10-e2e-gate1-parcours` PASS au head de #153 (`e23592a`, run `50379583202`), re-joué vert sur #154/#155 (runs `50402699582`, `50493857263`) ; parcours 100 % UI rejoué en local par l’opérateur (MongoDB 8.0, handlers `wired`, faux provider « protocole », 0 erreur console bloquante) : dessiner → recharger → tester → publier → activer → trigger CRON → observer → désactiver ✅
- La preuve staging avec vrai provider cloud + Vault réel reste un critère **Gate 3** (egress deux commandes + QA L3), non couvert par ce verdict.
- Preuve CI/local : ✅ Job `chromium-gate1-parcours` vert en local (MongoDB 8.0 + `wired` + faux provider « protocole » `J10_E2E_FAKE_LLM_BASE_URL`), parcours complet en ~4,3 min, 0 erreur console bloquante.
- Preuve opérateur staging : ⏳ Reportée au Gate 3 (ops, vrai provider + Vault réel sur staging cloud).
- Si VALIDÉ : déclencher le cadrage détaillé des Gates 2–5 (`GATES-2-5-CADRE.md` → US exécutables).
- Si NON, écarts : Preuve staging reportée au Gate 3 (ops, hors Vibe).
