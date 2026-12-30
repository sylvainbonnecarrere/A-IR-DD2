# Prompt Vibe — « Jalon 5 » = phase E5 (replay global WF-01…WF-13 + verdict @09 avant J11-MEDIAS) — US-J10-E08

> **PRÊT — à lancer APRÈS validation de la gate Jalon 4** (PR #176 en cours : US-J10-E07 + contrat P8 en revue @02 ; plafonds actés, voir §0b). Le découpage officiel (`backlog/j10-plan-etats-monitoring.md`) : Jalon 1–4 livrés/validés, puis **E5 — Preuve & verdict avant J11** = US-J10-E08 : spec E2E `tests/e2e/workflow-lifecycle-and-monitoring.spec.ts` couvrant **WF-01…WF-13** + job CI dédié ; verdict @09 → **J11-MEDIAS débloqué**. Agents : **@08-testeur-e2e** (lead) + **@05** + **@09** (revue). Arbitrage @09.
> **Instruction propriétaire pour cette session : être EXHAUSTIF et PRUDENT** — chaque gate WF-01…WF-13 couvert par un test nommé, preuves en CI, aucune régression tolérée ; ne rien casser (lecture seule du code applicatif, la spec et le job CI sont les seuls changements autorisés, plus docs).
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/jalon5-e08-replay-<suffix>`, CI verte au head (`gh pr checks <N>`), ≥1 insight §10, DoD §8. Non-régression : toutes les suites existantes (Jalon2 WF-02…08, Jalon3 WF-10, Jalon4 WF-11/12, Gate 1 Parcours, Gate 2 Preuve, Phase 3, semi-E2E anti-leak, zero-secret gates).

## 0. Conditions de départ

1. `git fetch origin main && git checkout -b vibe/jalon5-e08-replay-<suffix> origin/main` — **après** merge de la gate Jalon 4.
2. Lire `j10-plan-etats-monitoring.md` §3 (E5), l'audit v3 §8 (définition WF-01…WF-13), les specs existantes (`EZIM.Jalon2.cycle-vie`, `EZIM.Jalon3.snapshots-historique`, Jalon4 quand livré, `EZIM.Gate1.parcours`, `EZIM.Gate2.preuve`), et `playwright.j10e2e.config.ts` (testMatch) + `.github/workflows/ci.yml` (job Phase 3).

## 0b. Plafonds zero-secret actés (arbitrage propriétaire, position @02 retenue)

Pour débloquer la validation de l'amendement P8 : **16 Ko plafond absolu total ; 4 Ko par entrée/sortie ; 512 car./champ ; profondeur 5 ; 50 clés/objet ; 20 éléments/tableau** (contrat figé `CONTRAT-ZERO-SECRET-APERCU-IO.md` §1 amendé selon la revue @02 `REVUE-02-CONTRAT-P8.md` §3). Toute valeur différente = corriger ce §0b et amender le contrat avec revue @02 dans la même PR.

## 1. US-J10-E08 — spec replay global WF-01…WF-13

- Créer/étendre la spec `tests/e2e/workflow-lifecycle-and-monitoring.spec.ts` (ou reprendre les specs existantes et les agréger) : **chaque gate WF-01…WF-13 a un test nommé et vert en CI**, dans un job dédié (ex. `j10-e2e-wf-replay-global`) + conservé dans Phase 3 si pertinent.
- Mapping explicite WF-xx → scénario → spec existante (Jalon 2/3/4, Gate 1/2) ou nouveau test à écrire ; aucun gate sans preuve.
- Rapport de couverture (table WF-xx → test → résultat CI) dans le dossier de gate.

## 2. Verdict et livraison

- `GATE-JALON-4-VALIDATION.md` complété + nouveau verdict E5 proposé à @09 : WF-01…WF-13 verts en CI + preuve → J11-MEDIAS.
- Non-régression complète verte au head.

## 3. Fin de livraison — OBLIGATOIRE (instruction propriétaire)

Créer et pousser avant clôture de session :
1. **Fichier de recommandations** de l'agent (risques restants, suites proposées, ordre avant J11) ;
2. **Insights §10** (≥1) : couverture WF, flakes rencontrés (ex. insight-27 A4 image docker), leçons ;
3. **Le prompt de handoff** pour l'agent suivant (fichier `backlog/prompts-vibe/` + README), incluant l'état des arbitrages en attente.

## 4. Hors scope

- Toute modification applicative (spec + job CI + docs uniquement) ; Jalon 4 en cours (#176) ; sécurité L1–L4 / H6 / COM backend / MCP ; Gate 3 ops ; J11-MEDIAS elle-même (ne s'ouvre qu'après verdict @09 E5).
