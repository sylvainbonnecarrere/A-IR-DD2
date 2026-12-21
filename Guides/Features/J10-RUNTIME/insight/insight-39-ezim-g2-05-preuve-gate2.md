# Insight-39 — Gate 2 / G2-05 : preuve de sortie — identifier en < 1 min

## Ce qui a été décidé

- **Spec E2E `EZIM.Gate2.preuve.e2e.spec.ts`** (projet Playwright `chromium-gate2-preuve`,
  job CI `j10-e2e-gate2-preuve`) : un opérateur identifie en **< 60 s** (timer
  `Date.now()` asserté dans le test, attaché en artefact `gate2-proof-timer.json`)
  le workflow, la release (hash court), le trigger (triggerKey), le nœud en erreur
  et le message d'erreur d'un run historique — 100 % UI sur les vraies surfaces.
- **Vidéo `video: 'on'`** sur le projet `chromium-gate2-preuve` — artefacts CI
  `j10-gate2-preuve-artifacts` (vidéo + captures + timer).
- **Run en échec déterministe** : le faux provider LLM « protocole»
  (`fake-llm-server.cjs`) retourne **500** pour tout `model` contenant « fail » ;
  le hook `effectHandlersWiring.ts` propage le message d'erreur du body
  (`fake llm HTTP 500: E2E_GATE2_SIMULATED_ERROR…`). La spec seed un prototype avec
  `llmModel: 'fake-fail-model'` → run CRON autonome en `failed` avec erreur connue.
- **Correctif UX mineur autorisé (§2 de l'US)** : le `triggerKey` est affiché dans
  l'item historique (`j10-run-history-trigger-<runId>`, `J10AtelierRunControls`) —
  l'origin seul (« cron ») ne permettait pas d'identifier LE trigger. Documenté ici.
- **Setup 100 % API** (autorisé §1) : user + workflow + prototype + instance
  from-prototype + credential vault + trigger CRON + edge V2 (`POST /v2/edges`) +
  activation atomique (crée la release) + désactivation pour rendre le run
  « historique » (badge avec hash).

## Règle architecturale (à retenir)

> **La preuve < 1 min se mesure par un timer asserté dans la spec E2E, pas à l'œil.**
> Le timer démarre au `page.goto('/')` et s'arrête à la dernière assertion UI ; il
> est attaché en artefact JSON pour la revue @09. Le setup (seed) est hors timer.

## Risques levés

- **Run en échec non déterministe** : interdit — le faux provider LLM échoue sur un
  model name dédié (`fake-fail-model`), erreur connue `E2E_GATE2_SIMULATED_ERROR`
  assertée via API de contrôle puis via l'UI.
- **Badge release sans hash** : le badge n'affiche le hash qu'en mode « historique »
  (release non active) — la spec désactive le deployment après le run pour garantir
  l'affichage du hash court.
