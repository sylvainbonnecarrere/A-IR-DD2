# J10-RUNTIME — Runtime serveur de workflows (recadré par RAPPORT-ARC-1, 2026-12-08)

Jalon : moteur de domaine unique côté serveur pour les workflows autonomes — releases immuables,
file durable MongoDB, triggers (webhooks HMAC, CRON, events), budgets, observabilité/replay par
`seq`, deux vues canvas (Atelier / Supervision), exception localisée pour les modèles loopback en
interactif navigateur.

- **Cadrage** : `RAPPORT-ARC-1-ARCHITECTURE-RUNTIME.md` (audit architectes 2026-12-08, verdict GO
  conditionnel, 27 critères d'acceptation §14).
- **Plan** : `backlog/j10-plan.md` (phases 0–7 → US-J10-00…12).
- **Hors périmètre J10** (déplacés) : médias/voix/providers → **J11-MEDIAS** (specs prêtes dans
  `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md`) ; Mongoose 9 → jalon infra séparé.
- Contraintes héritées : zero-secret, contrat `domain/llm/` additif, 0 logique runtime dans
  `V2AgentNode`, DoD §8, règles de livraison (PR + CI verte constatée + insight/US).
- **Post-audit (2026-12-17)** : audits A–E dans `audit-livraison/` (décision Option B dans AUDIT-E) ;
  backlog de consolidation EZIM `backlog/j10-backlog-consolidation.md` + rapports ARC-1/ARC-2 ;
  détail opérationnel des Gates 0–1 en US exécutables dans `US-AGENTS/` (cadre contraint Gates 2–5 dans
  `US-AGENTS/GATES-2-5-CADRE.md`).

## Trois modes runtime (US-EZIM-G0-01, Gate 0)

Le mode d'exécution est **explicite** et diagnostiquable sans lire le code :

```bash
npm --prefix backend run runtime:check -- --json   # exit 0 si cohérent, 1 sinon
```

| Mode | `J10_EFFECT_HANDLERS` | `J10_WORKER_MODE` | Comportement | Preuve |
|---|---|---|---|---|
| 1 — Démonstration/simulation (défaut) | absent ou `stub` | `embedded` | fail-closed : activation → **422 `RUNTIME_NOT_WIRED`**, run forcé sur stub → `failed` (classe `security`) | `runtime:check` → `mode:"demo"`, `effectHandlers:"stub"` |
| 2 — Local réel (cloud + Credential Vault) | `wired` | `embedded` | vrais handlers d'effets, credential résolue depuis le vault | `runtime:check` → `mode:"local"`, `effectHandlers:"wired"`, `mongo.status:"ok"`, `migration010:true` |
| 3 — Production | `wired` | `dedicated` (`npm run worker:j10`) + egress contrôlé, Mongo ≥ 7.0, migration 010 | worker dédié, healthcheck `GET /api/j10/admin/metrics` (snapshot < 15 min) | `runtime:check` → `mode:"prod"` ; **exit 1** si `dedicated` sans `wired` |

Règles : un run simulé n'est **jamais** présenté comme preuve de production ;
`runtime:scan` ne scanne que les **images sandbox** (ce n'est pas une preuve de
configuration applicative) ; aucun secret dans `.env.example`, les commandes ou les
logs (guard CI `scripts/ci/guard-env-example.mjs` : parité 1:1 entre les `J10_*`
lues par le code et documentées, zéro valeur ressemblant à un secret).
Variables documentées : `backend/.env.example` (bloc « J10-RUNTIME — les TROIS MODES »).
Preuve de sortie Gate 0 : `US-AGENTS/GATE-0-VALIDATION.md`.
Runbooks : `runbook-j10-03.md` §7.1, `runbook-j10-12-egress.md` (egress = preuve réseau complète au Gate 3).

## Indicateur de statut runtime (US-EZIM-G1-04, Gate 1)

`GET /api/j10/runtime/status` (requireAuth, read-only, rate limité) expose l'état
**réel** du process : `{ effectHandlers, workerMode, storageWritable, mongoVersion,
runtimeReady, status, label, causes }` — `label` = `Simulation` (stub) /
`Runtime prêt` (wired + prérequis OK) / `Runtime bloqué` (wired, prérequis KO +
`causes` en codes courts). **Aucun secret ni chemin absolu** : `storageRoot` n'est
pas exposé (booléen `storageWritable` seul) ; sonde KO → 200 dégradé, jamais 500.
Même source de vérité que le garde `422 RUNTIME_NOT_WIRED` et que `runtimeWired`
(US-J10-21) : les indicateurs ne peuvent pas se contredire.

Côté UI : bandeau global `j10-runtime-status-badge` (poll 30 s + focus, aria-live,
6 locales) + panneau « Préparer le runtime » `j10-runtime-prepare-panel` (3 modes,
commande `runtime:check`, lien `US-AGENTS/GATE-0-VALIDATION.md`, aucun secret saisi) ;
le badge par workflow `automation-badge-not-wired` est réconcilié sur la même source
(store `useJ10RuntimeStatusStore` quand frais, repli `runtimeWired` sinon).

Preuve E2E Gate 1 **refusée en mode stub** : job CI `j10-e2e-gate1-parcours`
(assert shell `J10_EFFECT_HANDLERS=wired` + `runtime:check` coherent + spec
`j10-gate1-runtime-wired.e2e.spec.ts` à sondes réelles → `runtimeReady === true`,
script `npm --prefix backend run test:j10:gate1`, config `jest.gate1.config.js`).
G1-05 branchera le parcours UI complet sur ce job.
