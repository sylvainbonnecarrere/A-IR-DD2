# Prompt Vibe — US-EZIM-G2-05 : preuve de sortie Gate 2 — identifier en < 1 min workflow, release, trigger, nœud et erreur d'un run historique — Gate 2

> **PRÊT — lancer APRÈS G2-04 livrée** (G2-01 #156, G2-02 #157, G2-03 #160 mergées ; Gate 1 VALIDÉ).
> **Contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/GATES-2-5-CADRE.md` §GATE 2, US **G2-05** : preuve de sortie — un opérateur identifie en **moins d'une minute** le workflow, la release, le trigger, le nœud et l'erreur d'un run historique. Sortie : spec E2E + vidéo ; verdict Gate 2 = @09.
> Agents : **`@08-testeur-e2e`** (lead) + **`@18-canvas-supervision-ui`** + **`@15-architecte-bdd-j10`**.
> Arbitrage `@09`. Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/g2-05-preuve-gate2-<suffix>`, CI verte au head, ≥1 insight, DoD §8. Testids stables (`canvas-mode-*`, `j10-run-history-item-*`, `j10-human-*`, `j10-audit-item-*`).

## 0. Conditions de départ et analyse préalable

1. `git fetch origin main && git checkout -b vibe/g2-05-preuve-gate2-<suffix> origin/main` (après merge de G2-04).
2. Lire le cadre Gate 2 (G2-05) et inventorier au head réel les surfaces déjà livrées : `J10RunSupervisionPanel` (release figée + I/O par nœud + attente humaine, G2-01/03), historique des runs + audit (#151/#154), page Gestion poste de pilotage (G2-04), `GET /runs/:id/trace` (+`pendingHumanSteps`).

## 1. Scénario de preuve E2E (100 % UI si possible)

1. Seed déterministe (API test ou fixtures) : workflow + 2 nœuds + 1 trigger CRON + release publiée + run autonome **en échec** sur un nœud (erreur connue) + run historique.
2. Spec Playwright (projet dédié ou `chromium-gate1-parcours`) : à partir de la page d'accueil, en **moins de 60 s** (timer asserté dans le test) : ouvrir le workflow → mode Historique → ouvrir le run → afficher la release (hash) → le trigger → le nœud en erreur + message. Assertions sur chaque testid + mesure du temps écoulé (`Date.now()` borné à 60 s).
3. Vidéo : activer `video: 'on'` sur ce projet pour la preuve filmée (artefact CI `j10-gate2-preuve-artifacts`).

## 2. Correctifs UX mineurs autorisés

Si le parcours dépasse 60 s à cause d'un parcours UI maladroit (pas d'un manque de données) : correctifs mineurs autorisés (raccourci, badge, lien direct) — **documentés dans l'insight**, jamais de contournement de données (la preuve doit rester 100 % UI sur les vraies surfaces).

## 3. Tests et livraison

- Spec E2E verte en CI (job `j10-e2e-gate1-parcours` ou nouveau job dédié `j10-e2e-gate2-preuve`), artefacts vidéo archivés.
- Non-régression : Gate 1 Parcours + Phase 3 verts.
- `GATES-2-5-CADRE.md` : G2-05 cochée ; **verdict Gate 2 proposé à @09** (preuve CI + vidéo) ; README prompts + §10 ; ≥1 insight (ex. « la preuve < 1 min se mesure par un timer asserté dans la spec, pas à l'œil »).
- PR ready au 1er push, CI verte au head avant merge.

## 4. Hors scope

- Toute nouvelle feature (les surfaces existent : G2-01/02/03/04) ; changements de contrats ; US-SEC ; Gates 3-5 (cadrage après verdict Gate 2).
