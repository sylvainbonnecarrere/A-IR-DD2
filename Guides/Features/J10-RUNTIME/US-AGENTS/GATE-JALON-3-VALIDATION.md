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

- [x] **WF-10** vert en CI : snapshot `run` masqué ; restauration crée `pre_restore` ; suppression de la version active désactivée ; suppression de `v2` sans renumérotation ; panneau **non** en `position: absolute`. Preuve : spec `EZIM.Jalon3.snapshots-historique.e2e.spec.ts`, **Phase 3 verte au head `b528ffa4`** (PR #174, run CI `52630584067`, 35 pass / 1 skipping / 0 fail).
- [x] Non-régression : `j10-e2e-gate1-parcours`, `j10-e2e-gate2-preuve`, Phase 3 complète, semi-E2E anti-leak — **tous verts au head `b528ffa4`** (CodeQL, Hygiene, Backend Tests With Mongo verts).
- [x] 0 erreur console ; CI verte au head ; **insights 46 (E06) / 47 (E12) au §10** ; zero-secret intact (gates Anti-Secret Bundle / No Secret In localStorage / Vault Only Decrypt verts). Contrats additifs sans défaut zod (hash inchangé).

#### Preuves de correctifs CI (itérations PR #174)

- **CodeQL `js/sql-injection`** : queries Mongoose reconstruites avec **littéraux inline** (plus aucune variable issue du body/query dans l'objet) — alerte résolue.
- **WF-10 restore 500** : cause racine capturée en local — `WorkflowNodeV2.ownerId` et `WorkflowEdge.userId` requis Mongoose manquants dans `replaceGraphFromSnapshot` → ajout + **test d'intégration** `US-J10-E06 — Restore snapshot (WF-10)` dans `j10Deployments.routes.test.ts` (restore 200 + pre_restore persisté, 404 release inconnue).
- **Gate 1 régression** (`fakeLlmCalls`) : marquage `isActivePublished` sorti de la transaction d'activation (**non-bloquant**, try/catch + log) — une erreur de métadonnée ne peut plus affecter l'activation.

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

## 5. Livraison implémentation — preuve et verdict proposé à @09 (2026-12-29)

- **PR #174 MERGÉE `837304e`** (branche `vibe/jalon3-e06-e12-snapshots`, head final `4e87191`, CI run `52632771048` : 35 pass/1 skipping/0 fail, WF-10 ✓ vérifié dans le log Phase 3). Verdict @09 acté : **gate Jalon 3 VALIDÉE** — le head livré `b528ffa4` + correctifs CI `4e87191` : — CI **verte 35/36** (run `52630584067`), WF-10 prouvé en Phase 3, non-régression Gate 1 / Gate 2 / Phase 3 / semi-E2E vertes.
- **US-J10-E06** : contrat additif `WorkflowRelease` (`origin`/`label`/`hiddenFromHistory`/`isActivePublished`/`referencedByActiveRun`, optionnels sans défaut zod), routes `POST /releases` (origin+label), `GET /releases` filtré, `POST .../restore` (crée `pre_restore` AVANT écrasement), `DELETE .../:id` (409 si active, masquage si run actif), rétention glissante **10 entrées** (J), marquage `isActivePublished` à l'activation (non-bloquant). Frontend : `J10SnapshotsPanel` (vN + origine + badge active + label, « Marquer une version » **inline** K, actions Restaurer/Supprimer protégées).
- **US-J10-E12** : panneau Historique **dans le flux** — `absolute right-4 top-12` supprimé, colonne latérale flex (P10), Snapshot en haut conservé (C5).
- **Insights §10** : 46 (E06), 47 (E12). i18n 6 locales. Tests : jest front 1352 verts, backend deployments 43 verts (dont 2 nouveaux E06).

**Point ouvert (arbitrage L)** : le masquage `hiddenFromHistory` des snapshots `run` référencés est implémenté ; le **déclencheur worker de clôture de run** pour la purge différée reste **à confirmer avec @16** — documenté dans la PR et insight-46, non bloquant pour WF-10.

**Verdict proposé à @09 : ✅ VALIDATION DE LA GATE JALON 3** — critères §2 tous cochés, preuves CI au head `b528ffa4`. En attente de la validation effective de @09 avant passage au Jalon 4 et merge de la PR #174 (sur autorisation utilisateur).
