# GATE — Jalon 3 « Snapshots unifiés (`Historique` dans le flux) » — dossier de validation

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` (§5, §7, §8 `WF-10`, §9 `P10`).
**Base code :** main `82289088` · **Branche des US :** `vibe/ux-review-2026-12-21` · **Date :** 2026-12-29.
**Prérequis :** gate Jalon 2 **validée avec recommandations** (2026-12-29).
**Règle EZIM :** aucune implémentation ni passage au Jalon 4 sans **validation de cette gate par @09**.

## 1. US du Jalon 3 et gates Playwright

| US | Contenu | Gates WF | Owner |
|---|---|---|---|
| **US-J10-E06** `US-J10-E06-snapshots-unifies.md` | Snapshots : masquage `run` (`hiddenFromHistory`), 3 origines `published`/`manual`/`pre_restore`, `vN` immuable, suppressions protégées, rétention, purge différée | **WF-10** | @15 + @03 |
| **US-J10-E12** `US-J10-E12-historique-dans-le-flux.md` | Panneau `Historique` **dans le flux** (P10) : suppression `absolute right-4 top-12` (`J10AtelierRunControls.tsx:467`), colonne latérale flex | **WF-10** (layout) | @18 |

## 2. Critères de gate (après implémentation des 2 US)

- [ ] **WF-10** vert en CI : snapshot `run` masqué ; restauration crée `pre_restore` ; suppression de la version active désactivée ; suppression de `v2` sans renumérotation ; panneau **non** en `position: absolute`.
- [ ] Non-régression : `j10-e2e-gate1-parcours`, `j10-e2e-gate2-preuve`, G1-02, G2-01/G2-02 (`RUN_RETRY_TARGET_CHANGED` préservé).
- [ ] 0 erreur console ; CI verte au head ; ≥1 insight §10 par US ; zero-secret intact.

## 3. Points d'arbitrage à trancher par @09 **avant** validation

| # | Point | Recommandation |
|---|---|---|
| **J** | **US-J10-E06** : rétention glissante « ex. 10 entrées » sur `pre_restore` et `run` — valeur exacte. | Fixer à **10 entrées** par défaut, configurable plus tard. |
| **K** | **US-J10-E06** : « Marquer une version » (libellé court optionnel) — formulaire. | **Inline dans le panneau** `Historique` (pas de modale), séparé de l'enregistrement `S`. |
| **L** | **US-J10-E06** : purge différée des snapshots `run` référencés par un run actif/en quarantaine — déclencheur. | Purge par le **worker de clôture de run** (@16 à confirmer), après passage hors `queued`/`running`/`worker_lost`/`quarantined`. |

## 4. Verdict de gate

- **Verdict @09 : ✅ Validée avec recommandations — 2026-12-29.**
- **Arbitrages actés** (recommandations retenues) :
  - **J** : rétention glissante fixée à **10 entrées** sur `pre_restore` et `run` (US-J10-E06).
  - **K** : **« Marquer une version » inline** dans le panneau `Historique`, séparé de `S` (US-J10-E06).
  - **L** : purge différée des snapshots `run` référencés par le **worker de clôture de run** (@16 à confirmer à l'implémentation, US-J10-E06).
- **Prochaine étape :** implémentation des US du Jalon 3 (branches + PR draft + CI verte, gate `WF-10` prouvée), puis **Jalon 4** (`BOS → Monitoring Live` 2 onglets — US-J10-E07/E13 + P7/P8/P8b, gates `WF-11`, `WF-12` lien) selon `GATE-JALON-4-VALIDATION.md`.
