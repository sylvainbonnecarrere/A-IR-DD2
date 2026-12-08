# J10-RUNTIME — plan révisé selon RAPPORT-ARC-1 (2026-12-08)

**Cadrage retenu** : `RAPPORT-ARC-1-ARCHITECTURE-RUNTIME.md` (audit architectes, 2026-12-08) est
le document de cadrage de J10-RUNTIME. Verdict : **GO conditionnel** — moteur de domaine unique
côté serveur pour les workflows autonomes, releases immuables, file durable MongoDB, contrat
commun runs interactifs, exception localisée pour les modèles loopback en interactif navigateur.

**Ce qui sort de J10-RUNTIME** (chantiers déplacés, cf. ARC-1 §12 et arbitrage 7) :

- **Médias/voix/capabilities providers** (ex-P1 médias cloud proxied, ex-P2 voix Voxtral,
  ex-P3 matrice complète, ex-P5 thinking signé Gemini) → **J11-MEDIAS** (jalon dédié ; specs
  prêtes dans `J9-LLM/backlog/capabilities-specifiques.md`).
- **Mongoose 9 (major)** (ex-P7, PR #76 clôturée) → jalon infra séparé, jamais mélangé à la
  refonte runtime.

**Ce qui reste dans J10-RUNTIME** : ex-P6 egress sandbox (Phase 7, prérequis bloquant des runs
autonomes), ex-P4 garde-fous web_fetch au niveau run (Phases 3–4), ex-P8 leases Mongo (Phase 2).

## Phases (ARC-1 §11) → US

| Phase | Contenu | US proposées | QA-testable |
|---|---|---|---|
| 0 — Clarification & contrats | terminologie (sélection ≠ déploiement), vues Atelier/Supervision, activation transactionnelle, arrêt gracieux des triggers, politiques missedRuns, **isoler le chantier médias** | US-J10-00 (terminologie + contrats écrits) | non |
| 1 — Domaine pur | `WorkflowRelease`, `WorkflowDeployment`, `WorkflowRun`, package partagé `AgentTurnStateMachine` (sans DOM/Node), transitions, snapshot+hash, événements `seq` | US-J10-01 (contrats purs), US-J10-02 (state machine partagée + fixtures communes front/back) | non (tests) |
| 2 — Persistance & queue | modèles Mongo, indexes idempotents, création atomique de run, `WorkflowRun -> UserToolRun`, `RunWorkspace` isolé par runId, migration artefacts, events/checkpoints, **leases (ex-P8)**, worker générique | US-J10-03 (persistance+queue), US-J10-04 (RunWorkspace + chemins artefacts sûrs) | oui (idempotence, isolation) |
| 3 — Moteur serveur interactif | migration progressive de l'agent loop cloud, endpoints run interactif, replay/relecture, annulation, adaptateurs serveur+navigateur sur la même state machine, outils navigateur via commande sandbox, **0 logique métier dans V2AgentNode**, garde-fous web_fetch run (ex-P4) | US-J10-05 (moteur serveur), US-J10-06 (replay/annulation + web_fetch run) | oui |
| 4 — Activation & releases | validation stricte à la publication, snapshot capabilities/outils, rollback, **blocage modèles `browser` en production**, budgets atomiques + kill switch | US-J10-07 (release immuable + activation atomique) | oui |
| 5 — Tim (triggers) | scheduler Mongo, webhooks HMAC (idempotence), CRON (1 run par fireTime), events internes, concurrence bornée (défaut 1), circuit breaker classifié | US-J10-08 (Tim) | oui |
| 6 — UX canvas | vue Supervision / Atelier, vue par défaut dérivée du statut d'automatisation, `RuntimeWorkflowNodeRenderer` + overlay découplés de V2AgentNode, badges par run/nœud, sélection release observée, replay après reconnexion, `waiting_human`/`blocked` | US-J10-09 (Atelier/Supervision), US-J10-10 (overlay runtime hors V2AgentNode) | oui |
| 7 — Durcissement exploitation | worker dédié (mode embedded en dev), métriques queue/latence, alertes worker perdu, quarantaines, tests de charge, **egress sandbox durci (ex-P6)** | US-J10-11 (worker dédié + métriques), US-J10-12 (egress L3/L4) | oui |

## Critères d'acceptation architecturaux (ARC-1 §14) — 27 scénarios à démontrer

Workflow actif hors navigateur, draft isolé des runs actifs, multi-workflows/multi-runs, idempotence
webhook/CRON, reprise worker, reconnexion WS par `seq`, loopback interactif-only, budget déterministe,
quarantaine, 0 secret dans les events, désactivation propre, releases rejouables, 0 code moteur dans
V2AgentNode, vues Atelier/Supervision, `waiting_human`, badges hors V2AgentNode, fixtures partagées
front/back, isolation scratch/output par run, chemins artefacts sûrs, historique = release du run.

## Axes tranchés / à confirmer

- A1/A2 (médias upload, sandbox) → déplacés avec le chantier J11-MEDIAS / résolus en Phase 7.
- **À confirmer** : ordre des phases (0→7 strictement séquentiel pour le domaine, UX en // dès
  Phase 3 ?) et owner du chantier J11-MEDIAS.
