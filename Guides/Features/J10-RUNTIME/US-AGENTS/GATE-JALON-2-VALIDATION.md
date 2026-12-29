# GATE — Jalon 2 « Cycle de vie (6 états), sauvegarde et bouton flottant `S` » — dossier de validation

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` (§3, §4.2, §4.3, §7, §8, §9).
**Base code :** main `82289088` · **Branche des US :** `vibe/ux-review-2026-12-21` · **Date :** 2026-12-29.
**Prérequis :** gate Jalon 1 **validée avec recommandations** (2026-12-29).
**Règle EZIM :** aucune implémentation ni passage au Jalon 3 sans **validation de cette gate par @09**.

## 1. US du Jalon 2 et gates Playwright

| US | Contenu | Gates WF | Owner |
|---|---|---|---|
| **US-J10-E01** `US-J10-E01-cycle-vie-6-etats.md` | Contrat `WorkflowLifecycleState` (6 états) + transitions + persistance serveur de `publishing` (survit reload) | **WF-06**, **WF-08** | @15 + @03 |
| **US-J10-E02** `US-J10-E02-ui-cycle-vie.md` | UI : diodes/libellés/surfaces 6 états + menu de publication (ex-`En direct`) — exception `Error Trigger` **reportée (WF-09, voir §5)** | **WF-05**, **WF-07**, **WF-08** | @18 |
| **US-J10-E05** `US-J10-E05-sauvegarde-bouton-S.md` | Bouton `S` / auto-save 1–5 s / pastille verrouillée + `flushBeforePublish` + toasts dédupliqués | **WF-02**, **WF-03**, **WF-04**, **WF-05**, **WF-06** | @06 |
| **US-J10-E11** `US-J10-E11-gestion-cartes.md` | Gérer ses workflows : `vN` (P6), note mode invité (P6b), `Activer l'atelier` / `Publier` depuis carte `Désactivé` | **WF-05** (+ `WF-11` lien au Jalon 4) | @06 |

## 2. Critères de gate (après implémentation des 4 US)

- [ ] **WF-02 à WF-08** verts en CI (`tests/fonctionnels/EZIM.Jalon2.cycle-vie.e2e.spec.ts`). **WF-09 reportée — voir §5.**
- [ ] Non-régression : `j10-e2e-gate1-parcours`, `j10-e2e-gate2-preuve`, G1-02/G1-03/G2-04, semi-E2E anti-leak.
- [ ] 0 erreur console ; CI verte au head de chaque PR ; ≥1 insight §10 par US livrée ; zero-secret intact.

## 3. Points d'arbitrage à trancher par @09 **avant** validation

| # | Point | Recommandation |
|---|---|---|
| **F** | **US-J10-E01** : persistance additive de l'état serveur (`publishing` inclus) — forme de migration Mongo. | Champ **additif** avec défaut explicite, jamais de migration destructive. |
| **G** | **US-J10-E05** : `SaveMode` manual/auto — emplacement de la configuration. | **Store UI local par défaut** (pas de préférence serveur au Jalon 2). |
| **H** | **US-J10-E02** : détection de l'`Error Trigger` (type de node existant ?) pour l'exception `workshop`. | Confirmer le type de node avec @17 ; mention d'activation automatique sans changement de cycle de vie. |
| **I** | **US-J10-E11** : `vN` **remplace** le hash 8 car. en vue principale (P6 ajustée) ; hash en détail technique. | Valider ; lien Monitoring Live assertion pleine au Jalon 4 (`WF-11`). |

## 4. Verdict de gate

- **Verdict @09 : ✅ Validée avec recommandations — 2026-12-29.**
- **Arbitrages actés** (recommandations retenues) :
  - **F** : persistance de l'état serveur en champ **additif** avec défaut explicite, jamais de migration destructive (US-J10-E01).
  - **G** : `SaveMode` manual/auto en **store UI local par défaut** (US-J10-E05).
  - **H** : détection de l'`Error Trigger` confirmée avec **@17** ; mention d'activation automatique sans changement de cycle de vie (US-J10-E02).
  - **I** : **`vN` remplace le hash 8 car. en vue principale**, hash en détail technique ; assertion du lien Monitoring Live au Jalon 4 (`WF-11`, US-J10-E11).
- **Prochaine étape :** implémentation des US du Jalon 2 (branches + PR draft + CI verte, gates **WF-02…WF-08** prouvées — **WF-09 reportée, §5**), puis **Jalon 3** (snapshots unifiés, `Historique` dans le flux — US-J10-E06/E12 + P10, gate `WF-10`) selon `GATE-JALON-3-VALIDATION.md`.

## 5. Report acté — WF-09 « Error Trigger » (2026-12-29)

- **Décision @09 :** **WF-09 est reportée** hors du Jalon 2. Le Jalon 2 se valide avec **WF-02…WF-08**.
- **Motif :** aucun type de node `Error Trigger` n'existe dans le codebase (`WORKFLOW_TRIGGER_KIND_VALUES = ['cron', 'webhook']` — ni `ErrorTrigger`, `errorTrigger` ou `error_trigger`). L'exception « workflow `workshop` contenant un node `Error Trigger` reste en `workshop` » ne peut donc pas être implémentée ni testée en l'état.
- **Report :** US dédiée avec **@17**, à traiter avec le **second audit TIM/scheduler** (ne pas mélanger les sujets, consigne @09 du 2026-12-21). Aucune implémentation d'un type `Error Trigger` dans ce Jalon.
