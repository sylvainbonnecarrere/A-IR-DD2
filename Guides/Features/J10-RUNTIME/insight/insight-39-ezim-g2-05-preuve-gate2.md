# Insight-39 — Gate 2 / G2-05 : preuve de sortie — identifier en < 1 min

## Ce qui a été décidé

- **Spec E2E `EZIM.Gate2.preuve.e2e.spec.ts`** (projet Playwright `chromium-gate2-preuve`,
  job CI `j10-e2e-gate2-preuve`) : un opérateur identifie en **< 60 s** (timer
  `Date.now()` asserté dans le test, attaché en artefact `gate2-proof-timer.json`)
  le workflow, la release (hash court), le trigger (triggerKey), le nœud en erreur
  et le message d'erreur d'un run historique — 100 % UI sur les vraies surfaces.
- **Vidéo `video: 'on'`** sur le projet `chromium-gate2-preuve` — artefacts CI
  `j10-gate2-preuve-artifacts` (vidéo + captures + timer).
- **Fixture Mongo déterministe** (§1 « API test ou fixtures ») : le run autonome en
  échec est seedé directement en base (`workflow_runs` + `workflow_run_events` via
  le driver Mongo du backend) avec statut `failed` et events `step:failed` /
  `run:failed` (erreur connue `fake llm HTTP 500` sur le nœud agent). Le setup
  workflow + release + trigger passe par l'API (routes existantes).
- **Correctif UX mineur autorisé (§2 de l'US)** : le `triggerKey` est affiché dans
  l'item historique (`j10-run-history-trigger-<runId>`, `J10AtelierRunControls`) —
  l'origin seul (« cron ») ne permettait pas d'identifier LE trigger.

## Règle architecturale (à retenir)

> **La preuve < 1 min se mesure par un timer asserté dans la spec E2E, pas à l'œil.**
> Le timer démarre au `page.goto('/')` et s'arrête à la dernière assertion UI ; il
> est attaché en artefact JSON pour la revue @09. Le setup/fixture est hors timer.

## Anomalies découvertes hors scope (à traiter en US dédiée)

> **✅ ANOMALIES SOLDÉES PAR US-J10-29 (PR #163)** : mapping unique errorClass vers
> l'enum contrat (plus de cast `as never`) + `sanitizeRuntimeSystemMessage` (messages
> runtime jamais rejetés, vrais secrets toujours bloqués) + garde-fou `appendRunEvent`.
> Règles : insight-40. Bout en bout prouvé : faux provider HTTP 500 → run `failed`.

La tentative de produire un run en échec via le worker (faux provider LLM en 500)
a révélé deux bugs pré-existants du runtime J10, NON corrigés dans cette PR
(hors scope G2-05 — preuve de sortie) :

1. **`step:failed` persistait `errorClass: 'provider'`/`'tool'` hors enum du contrat
   run event** (`GenericWorkflowWorker.ts`, cast `as never`) → `Invalid WorkflowRunEvent`
   zod à l'exécution. Tout run en erreur LLM du worker échoue ainsi au lieu de
   passer proprement en `failed`.
2. **Message d'erreur long = faux positif « sensitive data » (haute entropie)** :
   le scan du contrat (`looksLikeHighEntropySecret`, ≥ 32 car. à entropie ≥ 4.5
   bits/car) peut rejeter des messages d'erreur système longs et faire throw
   `appendRunEvent`, bloquant la transition du run en `failed`.

**Recommandation** : US dédiée de durcissement du worker J10 (mapping errorClass
uniqué + revue des faux positifs du scan sensitive data sur les messages système).
