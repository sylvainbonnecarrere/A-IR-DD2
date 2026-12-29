# Prompt Vibe — Validation GATE JALON 2 actée + Jalon 3 : snapshots unifiés & Historique dans le flux (US-J10-E06 + E12, gate WF-10)

> **VALIDATION REÇUE — lancer depuis le dernier `origin/main`** (Jalon 2 mergé : PR #172 `39faaee` + lot UX PR #173 `6e79eaa`).
> **Message de @09 (2026-12-29)** : la **gate Jalon 2 est VALIDÉE** — **WF-02…WF-08 verts en CI** (run `52548912646`, spec `EZIM.Jalon2.cycle-vie.e2e.spec.ts`, Phase 3 20 passed), non-régression Gate 1 Parcours + Gate 2 Preuve + semi-E2E OK, zero-secret intact. **Arbitrages F–I actés** (voir `US-AGENTS/GATE-JALON-2-VALIDATION.md` §4) : F = persistance additive champ avec défaut explicite, jamais de migration destructive ; G = `SaveMode` en store UI local par défaut ; H = `Error Trigger` confirmé avec @17, mention d'activation auto sans changement de cycle de vie ; **WF-09 reporté** (aucun type de node Error Trigger n'existe) ; I = `vN` remplace le hash 8 car. en vue principale, lien Monitoring Live au Jalon 4 (WF-11). Continue le plan en cours : **Jalon 3** ci-dessous.
> **Contrat Jalon 3** : `US-AGENTS/GATE-JALON-3-VALIDATION.md` + référentiel `audit-etats-header-snapshots-monitoring-airdd2-v3.md` (§5, §7, §8 WF-10, §9 P10). US : **US-J10-E06** (`US-J10-E06-snapshots-unifies.md`) + **US-J10-E12** (`US-J10-E12-historique-dans-le-flux.md`). Agents : **@15 + @03** (E06) et **@18** (E12), @16 à confirmer pour L. Arbitrage @09.
> **Arbitrages J/K/L déjà actés par @09** (GATE-JALON-3 §3) : **J** = rétention glissante **10 entrées** sur `pre_restore` et `run` ; **K** = « Marquer une version » **inline** dans le panneau Historique, séparé de `S` ; **L** = purge différée des snapshots `run` référencés par le **worker de clôture de run** (@16 à confirmer à l'implémentation).
> Règle commune : PR **ready-for-review dès le 1er push**, branche `vibe/jalon3-<us>-<suffix>`, 6 locales, CI verte au head (`gh pr checks <N>`), ≥1 insight §10 par US, DoD §8. **WF-10 vert en CI** requis pour le verdict. Zero-secret intact ; contrats additifs uniquement (pas de default zod qui casserait le hash) ; pas de `position: absolute` pour le panneau Historique (P10 : colonne latérale flex, suppression du `absolute right-4 top-12`).

## 0. Conditions de départ

1. `git fetch origin main && git checkout -b vibe/jalon3-e06-e12-<suffix> origin/main`.
2. Lire `GATE-JALON-3-VALIDATION.md`, le référentiel v3 §5/§7/§8/§9, `US-J10-E06-snapshots-unifies.md`, `US-J10-E12-historique-dans-le-flux.md`, et l'état post-Jalon-2 : `lifecycle.contract.ts`, `J10PublishMenu`, panneau Historique actuel (`J10AtelierRunControls.tsx`), store releases/snapshots.

## 1. US-J10-E06 — Snapshots unifiés (WF-10)

- Masquage des snapshots `run` (`hiddenFromHistory`), 3 origines `published` / `manual` / `pre_restore`, `vN` immuable, suppressions protégées (version active non supprimable), rétention glissante **10 entrées** (J) sur `pre_restore` et `run`, purge différée par le worker de clôture de run (L, @16).
- Contrat snapshots **v3** : origines `published`/`manual`/`pre_restore` (C5/WF-10 — l'affinage fin est ce Jalon 3, pas plus tôt).
- « Marquer une version » inline dans le panneau Historique (K), séparé du bouton `S`.

## 2. US-J10-E12 — Historique dans le flux (P10)

- Panneau Historique **dans le flux** : supprimer le `absolute right-4 top-12`, colonne latérale flex ; Snapshot en haut (déjà livré C5, vérifier cohérence post-E06).

## 3. Tests et gate

- Spec E2E dédiée Jalon 3 couvrant **WF-10** : snapshot `run` masqué ; restauration crée `pre_restore` ; suppression version active désactivée ; suppression de `v2` sans renumérotation ; panneau non `absolute`.
- Non-régression : `EZIM.Jalon2.cycle-vie.e2e.spec.ts` (WF-02…08), Gate 1 Parcours, Gate 2 Preuve, Phase 3, semi-E2E anti-leak.
- Verdict Jalon 3 proposé à @09 quand WF-10 est vert en CI.

## 4. Hors scope (ne pas embarquer)

- **H6 web_fetch** (US dédiée nouvelles installations : capability sans `webSearchParams`, 422 actionnable UI, scoping du garde-fou — **revue @02-sécurité requise avant cadrage**, garde-fou non affaibli) ; **persistance backend COM** (US séparée) ; Jalon 4 (Monitoring Live WF-11/12) ; Gate 3 ops ; US-SEC ; `ComConnectionsPage` (non montée).

## 5. Livraison

- `GATE-JALON-3-VALIDATION.md` §2 cochée au verdict ; README prompts + §10 ; ≥1 insight par US.
